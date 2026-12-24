// Adaptive subdivision of the existing continuous, skinned body. The geometry
// of a split edge is shared by all UV islands. Only UVs and shading normals
// are interpolated separately on the two sides of a texture seam.
import assert from 'node:assert/strict';

const {hypot,min,max}=Math;
const plus=(a,b)=>a.map((v,k)=>v+b[k]);
const minus=(a,b)=>a.map((v,k)=>v-b[k]);
const mul=(a,s)=>a.map(v=>v*s);
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>mul(a,1/(hypot(...a)||1));
const at=(p,i)=>p.slice(3*i,3*i+3);
const key=(a,b)=>min(a,b)*1048576+max(a,b);

function read(source) {
  const offset=28+source.readUInt32LE(12);
  const doc=JSON.parse(source.toString('utf8',20,offset-8));
  const parts=doc.bufferViews.map(v=>Buffer.from(source.subarray(offset+(v.byteOffset||0),offset+(v.byteOffset||0)+v.byteLength)));
  function array(id) {
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],p=parts[a.bufferView];
    const Type={5126:Float32Array,5121:Uint8Array,5123:Uint16Array,5125:Uint32Array}[a.componentType];
    assert(Type&&!a.byteOffset&&!v.byteStride&&!a.sparse);
    assert.equal(a.count*({SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type])*Type.BYTES_PER_ELEMENT,p.length);
    return Array.from(new Type(p.buffer,p.byteOffset,p.length/Type.BYTES_PER_ELEMENT));
  }
  function replace(id,data,type) {
    const a=doc.accessors[id],dims={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];
    if(type)a.componentType=type;
    const Type={5126:Float32Array,5121:Uint8Array,5125:Uint32Array}[a.componentType];
    const out=new Type(data);
    assert(out.every(Number.isFinite));
    a.count=out.length/dims;
    if(a.min||a.max){
      a.min=Array(dims).fill(Infinity);a.max=Array(dims).fill(-Infinity);
      for(let i=0;i<out.length;i++){
        const d=i%dims;
        a.min[d]=min(a.min[d],out[i]);a.max[d]=max(a.max[d],out[i]);
      }
    }
    parts[a.bufferView]=Buffer.from(out.buffer);
  }
  function pack(){
    const data=[];
    let size=0;
    for(const [i,p] of parts.entries()){
      const v=doc.bufferViews[i],pad=(-p.length)&3;
      v.byteOffset=size;v.byteLength=p.length;
      data.push(p,Buffer.alloc(pad));size+=p.length+pad;
    }
    doc.buffers[0].byteLength=size;
    const json=Buffer.from(JSON.stringify(doc)),padding=(-json.length)&3;
    const h=Buffer.alloc(20),b=Buffer.alloc(8);
    h.write('glTF');h.writeUInt32LE(2,4);h.writeUInt32LE(28+json.length+padding+size,8);
    h.writeUInt32LE(json.length+padding,12);h.write('JSON',16);
    b.writeUInt32LE(size);b.write('BIN\0',4);
    return Buffer.concat([h,json,Buffer.alloc(padding,32),b,...data]);
  }
  return {doc,parts,array,replace,pack};
}

// A cubic Hermite edge evaluated at its midpoint. Limit displacement near
// creases and steep corners, and keep the original contact plane of each sole.
function splitPoint(a,b,na,nb,floor){
  const chord=minus(b,a),middle=mul(plus(a,b),.5);
  const height=hypot(...chord);
  if(middle[1]<floor+.004||dot(na,nb)<.35)return middle;
  const delta=mul(minus(mul(nb,dot(nb,chord)),mul(na,dot(na,chord))),.125);
  const limit=min(.00125,.075*height);
  return plus(middle,mul(delta,min(1,limit/(hypot(...delta)||1))));
}
function skinMidpoint(joints,weights,a,b){
  const w=new Map();
  for(const id of [a,b])for(let q=4*id;q<4*id+4;q++)if(weights[q]>0){
    w.set(joints[q],(w.get(joints[q])||0)+weights[q]);
  }
  const entries=[...w];
  const top=entries.sort(([i,p],[j,q])=>q-p||i-j).slice(0,4);
  const sum=top.reduce((s,[,v])=>s+v,0);
  assert(sum>0);
  for(let i=0;i<4;i++){joints.push(top[i]?.[0]??0);weights.push((top[i]?.[1]??0)/sum)}
}

// A caracal hair stores its parent triangle and two barycentric coordinates.
// Locate the child in the original triangle's parameter space. Translate the
// complete strand with its anchor, preserving its embedded depth and curl.
function transferFur(fur,children,uv,old,ids,positions){
  const {records,points}=fur;
  for(let o=0;o<records.length;o+=16){
    const t=records.readUInt32LE(o),first=records.readUInt32LE(o+4),count=records.readUInt16LE(o+8);
    const u=records.readUInt16LE(o+10)/65535,v=records.readUInt16LE(o+12)/65535;
    let found=false;
    for(let i=children[t];i<children[t+1];i++){
      const [x,y,b,d,c,e]=uv.slice(i*6,i*6+6);
      const det=(b-x)*(e-y)-(c-x)*(d-y);
      const s=((u-x)*(e-y)-(v-y)*(c-x))/det;
      const r=((v-y)*(b-x)-(u-x)*(d-y))/det;
      if(min(s,r,1-s-r)<-4/65535)continue;
      const S=max(0,min(65535,Math.round(s*65535))),R=max(0,min(65535-S,Math.round(r*65535)));
      records.writeUInt32LE(i,o);records.writeUInt16LE(S,o+10);records.writeUInt16LE(R,o+12);
      for(let k=0;k<3;k++){
        const value=(faces,q,a,b)=>positions[3*faces[q*3]+k]*(1-a-b)+positions[3*faces[q*3+1]+k]*a+positions[3*faces[q*3+2]+k]*b;
        const shift=value(ids,i,S/65535,R/65535)-value(old,t,u,v);
        for(let j=first;j<first+count;j++)points[j*3+k]+=shift;
      }
      found=true;break;
    }
    assert(found,'Missing child at fur root '+o/16);
  }
}

function refine(mesh,target){
  const {p,n,u,j,w,tri,fur,floor}=mesh;
  const welded=new Map(),vertices=[],normal=[],edges=new Map();
  for(let i=0;i<p.length/3;i++){
    const xyz=at(p,i),name=xyz.join();
    if(!welded.has(name)){welded.set(name,normal.length);normal.push([0,0,0])}
    const id=welded.get(name);
    vertices.push(id);
    normal[id]=plus(normal[id],at(n,i));
  }
  for(let i=0;i<normal.length;i++)normal[i]=unit(normal[i]);
  for(let i=0;i<tri.length;i++){
    const a=tri[i],b=tri[i%3===2?i-2:i+1],A=vertices[a],B=vertices[b],k=key(A,B);
    assert(A!==B);
    if(edges.has(k)){
      const e=edges.get(k);
      assert(e.a===B&&e.b===A&&!e.closed,'Open or overlapping edge');
      e.closed=true;
      continue;
    }
    const start=at(p,a),end=at(p,b),chord=minus(end,start);
    const na=normal[A],nb=normal[B],curve=1-dot(na,nb);
    const y=.5*(start[1]+end[1]),z=.5*(start[2]+end[2]);
    // Reserve additional samples for the face, paws, and articulated joints.
    const head=y>(fur ? .38:.20)&&z>(fur ? .135:.14);
    const focus=head?1.9:y<.09?1.6:y<(fur ? .29:.14)?1.21:1;
    const score=focus*dot(chord,chord)*(1+min(2,curve*7));
    edges.set(k,{a:A,b:B,first:a,last:b,score,closed:false});
  }
  const order=[...edges.values()];
  assert(order.every(e=>e.closed),'Body has a boundary');
  // Keep the original edge when its midpoint needs more than four bones.
  // Removing the fifth influence can stretch the seated raccoon's hip.
  if(!fur){
    let size=0;
    for(const edge of order){
      const ids=new Set();
      for(const i of [edge.first,edge.last]){
        for(let q=4*i;q<4*i+4;q++)if(w[q]>1e-8)ids.add(j[q]);
      }
      if(ids.size<=4)order[size++]=edge;
    }
    order.length=size;
    target=min(target,tri.length/3+2*size);
  }
  const added=(target-tri.length/3)/2;
  assert(Number.isInteger(added)&&added>0&&added<=order.length);
  if(added<order.length)order.sort((a,b)=>b.score-a.score);
  for(let i=0;i<added;i++){
    const e=order[i];
    e.point=splitPoint(at(p,e.first),at(p,e.last),normal[e.a],normal[e.b],floor).map(Math.fround);
  }
  const output=[],corners=[],children=[],cache=new Map();
  function mid(a,b){
    const edge=edges.get(key(vertices[a],vertices[b]));
    if(!edge.point)return -1;
    const k=key(a,b);
    if(cache.has(k))return cache.get(k);
    const index=p.length/3;cache.set(k,index);
    p.push(...edge.point);
    n.push(...unit(plus(at(n,a),at(n,b))));
    u.push((u[a*2]+u[b*2])*.5,(u[a*2+1]+u[b*2+1])*.5);
    skinMidpoint(j,w,a,b);
    return index;
  }
  const coords=[[0,0],[1,0],[0,1],[.5,0],[.5,.5],[0,.5]];
  for(let i=0;i<tri.length;i+=3){
    const a=tri[i],b=tri[i+1],c=tri[i+2];
    const ids=[a,b,c,mid(a,b),mid(b,c),mid(c,a)];
    if(fur)children.push(output.length/3);
    const emit=(x,y,z)=>{
      output.push(ids[x],ids[y],ids[z]);
      if(fur)corners.push(...coords[x],...coords[y],...coords[z]);
    };
    const count=Number(ids[3]>=0)+Number(ids[4]>=0)+Number(ids[5]>=0);
    if(!count){emit(0,1,2);continue}
    if(count===3){emit(0,3,5);emit(3,1,4);emit(5,4,2);emit(3,4,5);continue}
    let A=0;
    while(ids[3+A]<0||(count===2&&ids[3+(A+1)%3]<0))A++;
    const B=(A+1)%3,C=(A+2)%3,M=3+A,N=3+B;
    if(count===1){emit(A,M,C);emit(M,B,C);continue}
    emit(M,B,N);
    const dist=(x,y)=>hypot(...minus(at(p,ids[x]),at(p,ids[y])));
    if(dist(A,N)<dist(M,C)){emit(A,M,N);emit(A,N,C)}
    else{emit(A,M,C);emit(M,N,C)}
  }
  assert.equal(output.length/3,target);
  if(fur){
    children.push(target);
    transferFur(fur,children,corners,tri,output,p);
  }
  mesh.tri=output;
}

// The original raccoon folds back through itself just underneath the tail.
// Fair only that narrow attachment, with fixed boundaries. Weld UV copies
// for the solve and leave the artist's weights, UVs and vertex order intact.
function fairTail({p,n,tri}){
  const keys=new Map(),index=[],vertices=[],affected=new Map();
  for(let i=0;i<p.length/3;i++){
    const point=at(p,i),key=point.join();
    if(!keys.has(key)){
      const id=vertices.length;
      keys.set(key,id);vertices.push(point);
      const [x,y,z]=point;
      const d=hypot(x/.057,(y-.188)/.029,(z+.216)/.023);
      if(d<1)affected.set(id,{w:.65*min(1,(1-d)*3),near:new Set(),normal:[0,0,0]});
    }
    index.push(keys.get(key));
  }
  const edges=tri.map(i=>index[i]);
  for(let i=0;i<edges.length;i++){
    affected.get(edges[i])?.near.add(edges[i%3===2?i-2:i+1]);
  }
  for(let step=0;step<6;step++){
    for(const [id,part] of affected){
      let sum=[0,0,0];
      for(const j of part.near)sum=plus(sum,vertices[j]);
      part.next=plus(mul(vertices[id],1-part.w),mul(sum,part.w/part.near.size));
    }
    for(const [id,part] of affected)vertices[id]=part.next;
  }
  for(let i=0;i<edges.length;i+=3){
    const ids=edges.slice(i,i+3);
    if(!ids.some(j=>affected.has(j)))continue;
    const [a,b,c]=ids.map(j=>vertices[j]);
    const face=unit(cross(minus(b,a),minus(c,a)));
    for(const j of ids){
      const part=affected.get(j);
      if(part)part.normal=plus(part.normal,face);
    }
  }
  index.forEach((id,i)=>{
    const part=affected.get(id);
    if(!part)return;
    const avg=unit(part.normal);
    for(let k=0;k<3;k++){
      p[3*i+k]=Math.fround(vertices[id][k]);
      n[3*i+k]=avg[k];
    }
  });
}

export function refineAnimal(binary,species){
  const {doc,parts,array,replace,pack}=read(binary);
  const cat=species==='caracal';
  assert(cat||species==='raccoon');
  const surfaces=doc.meshes[cat?0:1].primitives,body=surfaces[0],attr=body.attributes;
  const mesh={p:array(attr.POSITION),n:array(attr.NORMAL),u:array(attr.TEXCOORD_0),j:array(attr.JOINTS_0),w:array(attr.WEIGHTS_0),
    floor:doc.accessors[attr.POSITION].min[1],tri:array(body.indices)};
  const original=mesh.tri.length/3;
  assert.equal(original,cat?74976:35704,'Use the original rigged surface');
  if(cat){
    const info=surfaces[3].extras.animalParkFur;
    assert(info.recordBytes===16&&info.count===15713);
    mesh.fur={records:parts[info.bufferView],points:array(surfaces[3].attributes.POSITION)};
  }
  if(!cat)fairTail(mesh);
  while(mesh.tri.length/3<200000)refine(mesh,min(200000,4*mesh.tri.length/3));
  replace(attr.POSITION,mesh.p);replace(attr.NORMAL,mesh.n);replace(attr.TEXCOORD_0,mesh.u);
  replace(attr.JOINTS_0,mesh.j);replace(attr.WEIGHTS_0,mesh.w);replace(body.indices,mesh.tri,5125);
  if(cat)replace(surfaces[3].attributes.POSITION,mesh.fur.points);
  doc.asset.extras={...doc.asset.extras,species,bodyTriangles:mesh.tri.length/3,baseTriangles:original};
  return pack();
}

