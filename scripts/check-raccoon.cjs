'use strict';
// CPU regression audit of the actual skinned meshes at the guide's sample rate.
// node scripts/check-raccoon.cjs [new.glb] [Raccoon-Base.glb]
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {abs, min, max, sqrt, hypot} = Math;
const round = x => +x.toFixed(4);
const mm = x => round(x*1000);
const names = ['Fore.L','Fore.R','Hind.L','Hind.R'];
const project = path.resolve(__dirname, '..');
const candidate = process.argv[2] || path.join(project,'public/demo/assets/ar/raccoon.glb');
const reference = process.argv[3] || path.join(project,'art-source/ar-animals/raccoon/Raccoon-Base.glb');

function read(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.toString('ascii',0,4),'glTF');
  assert.equal(b.readUInt32LE(4),2);
  assert.equal(b.readUInt32LE(8),b.length);
  const start = 28+b.readUInt32LE(12);
  const doc = JSON.parse(b.toString('utf8',20,start-8));
  assert.equal(doc.buffers[0].byteLength,b.length-start);
  function block(index) {
    const {byteOffset=0,byteLength,byteStride}=doc.bufferViews[index];
    assert(!byteStride && byteOffset+byteLength<=b.length-start);
    return b.subarray(start+byteOffset,start+byteOffset+byteLength);
  }
  const acc=doc.accessors.map(a=>{
    const T={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType];
    const data=block(a.bufferView),off=a.byteOffset||0;
    const count=a.count*{SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type];
    assert(T && count>0 && off+count*T.BYTES_PER_ELEMENT<=data.length);
    const out=new T(data.buffer,data.byteOffset+off,count);
    assert(out.every(Number.isFinite),'Non-finite data in '+file);
    return out;
  });
  const skin=doc.skins[0], ids=skin.joints;
  assert.equal(ids.length,39);
  const joints=ids.map(id=>doc.nodes[id]);
  const bone=joints.map(j=>j.name);
  const parent=ids.map((n,i)=>{
    const p=joints.findIndex(j=>j.children?.includes(n));
    assert(i===0?p===-1:p>=0&&p<i,'Expected parent-first joints');
    return p;
  });
  assert.equal(bone[38],'Berry');
  assert.equal(bone[6],'Jaw');
  const clips={};
  for(const a of doc.animations) {
    const time=acc[a.samplers[0].input], frames=time.length;
    assert.equal(frames,{Walk:33,Eat:196,Rest:211}[a.name]);
    assert(time.every((t,i)=>abs(30*t-i)<.0001));
    const tracks=joints.map(()=>({}));
    for(const {target,sampler} of a.channels){
      const s=a.samplers[sampler], track=tracks[ids.indexOf(target.node)];
      const {path:key}=target, arr=acc[s.output], width=key==='rotation'?4:3;
      assert(track && !(key in track) && s.input===a.samplers[0].input && s.interpolation==='LINEAR');
      assert.equal(arr.length,frames*width);
      track[key]=arr;
      // The guide plays the first third of Rest once before looping the breaths.
      const k=a.name==='Rest'?70*width:0;
      let direct=0,opposite=0;
      for(let d=0;d<width;d++){
        const end=arr[arr.length-width+d];
        direct=max(direct,abs(arr[k+d]-end));
        opposite=max(opposite,abs(arr[k+d]+end));
      }
      assert((width===4?min(direct,opposite):direct)<1e-5,'Open loop '+a.name);
    }
    assert.equal(a.channels.length,3*joints.length);
    clips[a.name]={time,frames,tracks};
  }
  assert.deepEqual(Object.keys(clips).sort(),['Eat','Rest','Walk']);
  function mesh(m) {
    const a=m.attributes,p=acc[a.POSITION],n=acc[a.NORMAL],uv=acc[a.TEXCOORD_0];
    const w=acc[a.WEIGHTS_0],j=acc[a.JOINTS_0],tris=acc[m.indices],count=p.length/3;
    assert(n.length===p.length && j instanceof Uint8Array && j.length===count*4 && w.length===j.length);
    assert((tris instanceof Uint16Array||tris instanceof Uint32Array)&&tris.length%3===0);
    assert(tris.every(i=>i<count) && j.every(k=>k<39));
    for(let i=0;i<w.length;i+=4){
      assert(abs(w[i]+w[i+1]+w[i+2]+w[i+3]-1)<.0001,'Weight sum');
      for(let d=0;d<4;d++) assert(w[i+d]>=0 && w[i+d]<=1,'Invalid weight');
    }
    return {p,n,uv,j,w,tris,count,out:new Float64Array(p.length)};
  }
  const body=mesh(doc.meshes[1].primitives[0]),fruit=mesh(doc.meshes[0].primitives[0]);
  const triangles=doc.meshes.reduce((s,m)=>s+m.primitives.reduce((t,q)=>t+acc[q.indices].length/3,0),0);
  const coat=doc.materials[doc.meshes[1].primitives[0].material].pbrMetallicRoughness.baseColorTexture;
  const atlas=block(doc.images[doc.textures[coat.index].source].bufferView);
  return {body,fruit,clips,atlas,bone,parent,inv:acc[skin.inverseBindMatrices],triangles};
}

function sq(p,i,j){
  const x=p[i]-p[j],y=p[i+1]-p[j+1],z=p[i+2]-p[j+2];
  return x*x+y*y+z*z;
}
function geometry({body,bone}){
  const {p,n,uv,w,j,tris,count}=body;
  assert(uv && uv.length===2*count && uv.every(v=>v>=0&&v<=1),'UV outside coat');
  if(count>65535)assert(tris instanceof Uint32Array,'High-resolution body requires 32-bit indices');
  const weld=new Map(),index=new Uint32Array(count),edges=[],hips=[],links=new Map();
  const feet=names.map(()=>[]),pads=names.map(()=>[]),jaw=[];
  const root=Array.from(index,(_,i)=>i);
  function find(x){while(root[x]!==x){root[x]=root[root[x]];x=root[x];}return x;}
  for(let i=0;i<count;i++){
    const a=i*3,key=p[a]+','+p[a+1]+','+p[a+2];
    assert(abs(hypot(n[a],n[a+1],n[a+2])-1)<.0002,'Non-unit normal');
    if(!weld.has(key))weld.set(key,i);
    const k=index[i]=weld.get(key);
    if(k!==i){
      assert(sq(n,a,3*k)<1e-7,'Split normal across UV seam');
      for(let d=0;d<4;d++){
        assert(abs(w[i*4+d]-w[k*4+d])<1e-5 && (w[i*4+d]<1e-6||j[i*4+d]===j[k*4+d]),'Skin split at UV seam');
      }
    }
    let peak=i*4;
    for(let s=1;s<4;s++)if(w[i*4+s]>w[peak])peak=i*4+s;
    const name=bone[j[peak]];
    if(name==='Jaw')jaw.push(a);
    if(p[a+1]<.058 && /^(Fore|Hind)/.test(name)){
      const f=(name.startsWith('Fore')?0:2)+(name.endsWith('.L')?0:1);
      feet[f].push(a);
      if(p[a+1]<.0032)pads[f].push(a);
    }
  }
  assert(jaw.length && pads.every(s=>s.length>0),'Empty jaw or pad');
  const hip=i=>p[i+1]>.06 && p[i+1]<.22 && p[i+2]<-.02 && p[i+2]>-.19;
  // Weld only for topology and edge statistics. UV seam vertices remain
  // separate in the deformation pass, just as on the phone.
  for(let i=0;i<tris.length;i++){
    const a=index[tris[i]],b=index[tris[i%3===2?i-2:i+1]];
    assert.notEqual(a,b,'Collapsed edge');
    const key=min(a,b)*count+max(a,b);
    if(links.has(key)){
      assert.equal(links.get(key),b,'Non-manifold edge or inconsistent winding');
      links.set(key,-1);
      continue;
    }
    links.set(key,a);
    root[find(a)]=find(b);
    const len=sq(p,3*a,3*b);
    if(len>1e-6)edges.push(3*a,3*b,1/len);
    if(len>4e-6 && hip(3*a) && hip(3*b))hips.push(3*a,3*b,1/len);
  }
  for(const s of links.values())assert.equal(s,-1,'Open edge');
  for(const k of weld.values())assert.equal(find(k),find(index[0]),'Disconnected body');
  assert.equal(weld.size-links.size+tris.length/3,2,'Unexpected body topology');
  return {feet,pads,jaw,edges,hips,seams:count-weld.size};
}

function multiply(dst,a,b,off=0){
  for(let i=0;i<16;i+=4)for(let k=0;k<4;k++){
    const p=off+i;
    dst[i+k]=a[k]*b[p]+a[k+4]*b[p+1]+a[k+8]*b[p+2]+a[k+12]*b[p+3];
  }
}
function pose(rig){
  const world=rig.bone.map(()=>new Float64Array(16));
  const palette=world.map(()=>new Float64Array(16)),local=new Float64Array(16);
  function sample(tracks,f){
    const t=3*f,q=4*f;
    for(let i=0;i<tracks.length;i++){
      const {translation:T,scale:S,rotation:R}=tracks[i],p=rig.parent[i];
      const x=R[q],y=R[q+1],z=R[q+2],w=R[q+3],sx=S[t],sy=S[t+1],sz=S[t+2];
      assert(abs(x*x+y*y+z*z+w*w-1)<.0001);
      local[0]=(1-2*(y*y+z*z))*sx;local[1]=2*(x*y+w*z)*sx;local[2]=2*(x*z-w*y)*sx;
      local[4]=2*(x*y-w*z)*sy;local[5]=(1-2*(x*x+z*z))*sy;local[6]=2*(y*z+w*x)*sy;
      local[8]=2*(x*z+w*y)*sz;local[9]=2*(y*z-w*x)*sz;local[10]=(1-2*(x*x+y*y))*sz;
      local[12]=T[t];local[13]=T[t+1];local[14]=T[t+2];local[15]=1;
      if(p<0)world[i].set(local);else multiply(world[i],world[p],local);
      multiply(palette[i],world[i],rig.inv,i*16);
    }
  }
  function deform({p,w,j,out}){
    for(let i=0,k=0;i<p.length;i+=3,k+=4){
      const x=p[i],y=p[i+1],z=p[i+2];
      let X=0,Y=0,Z=0;
      for(let d=k;d<k+4;d++){
        const r=w[d];if(!r)continue;
        const m=palette[j[d]];
        X+=r*(x*m[0]+y*m[4]+z*m[8]+m[12]);
        Y+=r*(x*m[1]+y*m[5]+z*m[9]+m[13]);
        Z+=r*(x*m[2]+y*m[6]+z*m[10]+m[14]);
      }
      out[i]=X;out[i+1]=Y;out[i+2]=Z;
    }
  }
  return {world,sample,deform};
}

// Signed clearance along the ray from the apple centre to the nearest
// skinned jaw or paw vertex. Intersect the actual fruit skin triangles,
// excluding the stem and leaf. Negative values denote overlap.
function gap(verts,body,fruit,center){
  let near=Infinity,dx,dy,dz;
  const cx=center[12],cy=center[13],cz=center[14];
  for(const k of verts){
    const x=body[k]-cx,y=body[k+1]-cy,z=body[k+2]-cz,d=x*x+y*y+z*z;
    if(d<near){near=d;dx=x;dy=y;dz=z;}
  }
  const p=fruit.out,F=fruit.tris;
  let hit=0;
  for(let i=0;i<F.length;i+=3){
    const a=3*F[i],b=3*F[i+1],c=3*F[i+2];
    const ex=p[b]-p[a],ey=p[b+1]-p[a+1],ez=p[b+2]-p[a+2];
    const fx=p[c]-p[a],fy=p[c+1]-p[a+1],fz=p[c+2]-p[a+2];
    const hx=dy*fz-dz*fy,hy=dz*fx-dx*fz,hz=dx*fy-dy*fx;
    const det=ex*hx+ey*hy+ez*hz;
    if(abs(det)<1e-22)continue;
    const tx=cx-p[a],ty=cy-p[a+1],tz=cz-p[a+2];
    const u=(tx*hx+ty*hy+tz*hz)/det;
    if(u<0||u>1)continue;
    const qx=ty*ez-tz*ey,qy=tz*ex-tx*ez,qz=tx*ey-ty*ex;
    const v=(dx*qx+dy*qy+dz*qz)/det;
    if(v<0||u+v>1)continue;
    hit=max(hit,(fx*qx+fy*qy+fz*qz)/det);
  }
  assert(hit>0,'Missing apple surface');
  return sqrt(near)*(1-hit);
}
function stance(steps) {
  const count=steps.length-1, n=names.length;
  return Array.from({length:n},(_,i)=>{
    let contact=0,maxSlip=0,base;
    for(let f=0;f<count*2;f++){
      let [low,x,z]=steps[f%count][i];
      // The guide bends this straight contact track onto R=.48 m.
      // Undo the treadmill before measuring the same point on the pad.
      z+=.30*f/count;
      if(low>.0008){base=undefined;continue;}
      if(f<count)contact++;
      if(!base)base=[x,z];
      maxSlip=max(maxSlip,hypot(x-base[0],z-base[1]));
    }
    assert(contact>0&&contact<count,'Missing stance or swing');
    return [names[i],contact,mm(maxSlip)];
  });
}
function stretch(edges,out){
  let peak=0;
  for(let i=0;i<edges.length;i+=3)peak=max(peak,sq(out,edges[i],edges[i+1])*edges[i+2]);
  return sqrt(peak);
}
function audit(rig){
  const {body,fruit,clips}=rig;
  const {feet,pads,jaw,edges,hips,seams}=geometry(rig);
  const {world,sample,deform}=pose(rig);
  const {out}=body;
  const stats={triangles:body.tris.length/3,sceneTriangles:rig.triangles,vertices:body.count,uvCopies:seams};
  for(const [name,{tracks,frames}] of Object.entries(clips)){
    let floor=Infinity,support=-Infinity,maxStretch=0,hip=0,peakFrame=0;
    let lastScale=0,previousBite=-2,groups=0,contact=[],grip=[[],[]],steps=[];
    for(let f=0;f<frames;f++){
      sample(tracks,f);
      deform(body);
      let low=Infinity;
      for(let i=1;i<out.length;i+=3)low=min(low,out[i]);
      floor=min(floor,low);
      const points=feet.map((verts,k)=>{
        let y=Infinity,x=0,z=0;
        for(const v of verts)y=min(y,out[v+1]);
        for(const v of pads[k]){x+=out[v];z+=out[v+2];}
        return [y,x/pads[k].length,z/pads[k].length];
      });
      support=max(support,min(...points.map(p=>p[0])));
      if(name==='Walk')steps.push(points);
      const peak=stretch(edges,out);
      if(peak>maxStretch){maxStretch=peak;peakFrame=f;}
      if(name==='Eat'){
        if(f===85)hip=stretch(hips,out);
        const scale=tracks[38].scale[3*f];
        const bite=scale-lastScale<-.001&&scale>.02;
        const carrying=f/(frames-1)>=.35&&f/(frames-1)<=.63;
        if(bite || carrying)deform(fruit);
        if(bite){
          if(f!==previousBite+1)groups++;
          previousBite=f;
          contact.push(gap(jaw,out,fruit,world[38]));
        }
        if(carrying)for(let k=0;k<2;k++)grip[k].push(gap(feet[k],out,fruit,world[38]));
        lastScale=scale;
      }
    }
    const result=stats[name]={frames,floorMm:mm(floor),maxSupportHeightMm:mm(support),maxStretch:round(maxStretch),peakFrame};
    if(name==='Walk')result.stance=stance(steps);
    if(name==='Eat'){
      const range=arr=>[mm(min(...arr)),mm(max(...arr))];
      Object.assign(result,{hip:round(hip),groups,biteFrames:contact.length,jawMm:range(contact),gripMm:grip.map(range)});
    }
  }
  return stats;
}
const old=read(reference),next=read(candidate);
assert.deepEqual(next.bone,old.bone);
assert.deepEqual(next.parent,old.parent);
assert.deepEqual(next.inv,old.inv);
assert.deepEqual(next.clips,old.clips);
assert(next.atlas.equals(old.atlas),'Different coat atlas');
// The only allowed edit to an existing position or normal is at the
// original self-intersection under the tail. Test in the source space.
let moved=0,tailDistance=0;
for(let i=0;i<old.body.p.length;i+=3){
  const {p,n}=old.body,x=p[i],y=p[i+1],z=p[i+2];
  const delta=hypot(x-next.body.p[i],y-next.body.p[i+1],z-next.body.p[i+2]);
  const changedNormal=n[i]!==next.body.n[i]||n[i+1]!==next.body.n[i+1]||n[i+2]!==next.body.n[i+2];
  if(delta||changedNormal){
    assert(abs(x)<.06 && y>.15 && y<.225 && z>-.24 && z<-.18,'Source edit outside tail root at '+i/3);
    moved++;
    tailDistance=max(tailDistance,delta);
  }
}
for(const key of ['uv','j','w']){
  const ref=old.body[key],dst=next.body[key].subarray(0,ref.length);
  assert(Buffer.from(dst.buffer,dst.byteOffset,dst.byteLength).equals(Buffer.from(ref.buffer,ref.byteOffset,ref.byteLength)),'Changed original '+key);
}
const before=audit(old),after=audit(next);
console.log(JSON.stringify({before,after,tailRoot:{changed:moved,maxMoveMm:mm(tailDistance)}},null,2));
assert.equal(before.triangles,35704,'Use the original skinned raccoon as reference');
assert.equal(after.triangles,200000,'Body triangle budget');
assert.equal(after.sceneTriangles,200652,'Unexpected fruit mesh');
// Existing high strain is localized at the shoulder and the nape.
// Compare the refined edges to their base clip instead of silently
// permitting a new outlier. Distances below are millimetres.
for(const name of ['Walk','Eat','Rest']){
  const a=before[name],b=after[name];
  assert(b.floorMm>=max(-1,a.floorMm-.25),name+' sinks into the floor');
  assert(b.maxSupportHeightMm<=min(1,a.maxSupportHeightMm+.15),name+' loses floor contact');
  assert(b.maxStretch<=a.maxStretch*1.12,name+' develops a new stretch outlier');
}
for(const [i,[foot,frames,slip]] of after.Walk.stance.entries()){
  const baseline=before.Walk.stance[i];
  assert.equal(frames,baseline[1],foot+' stance changed');
  assert(slip<=baseline[2]+.15,foot+' pad slipped');
}
const eat=after.Eat;
assert.equal(eat.groups,5,'Missing bites');
assert.equal(eat.biteFrames,before.Eat.biteFrames,'Bite timing');
for(const [i,[lo,hi]] of [eat.jawMm,...eat.gripMm].entries()){
  const source=[before.Eat.jawMm,...before.Eat.gripMm][i];
  assert(lo>=source[0]-1 && hi<=1,'Apple contact lost or excessive penetration');
}
// Match bake_eat.py's seated-pose check on all new hip edges >2 mm.
assert(eat.hip<=2,'Excessive hip stretch in seated pose');
console.log('RACCOON_OK');
