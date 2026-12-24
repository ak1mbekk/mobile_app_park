import { refineAnimal } from './refine-animal.mjs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
// Bind the approved, continuous caracal mesh. Keep its original UVs, whiskers,
// ear pencils, fur root records and colours. Lengths in the solver are cm.
import fs from 'node:fs';
import {deflateSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
const {sin,cos,PI,exp,abs,sqrt,hypot}=Math, tau=2*PI;
const add=(a,b)=>a.map((x,i)=>x+b[i]), sub=(a,b)=>a.map((x,i)=>x-b[i]);
const mul=(a,s)=>a.map(x=>s*x),mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
const norm=a=>mul(a,1/(hypot(...a)||1)),cross=([a,b,c],[d,e,f])=>[b*f-c*e,c*d-a*f,a*e-b*d];
const sat=t=>Math.max(0,Math.min(t,1));
function smooth(a,b,x){const t=sat((x-a)/(b-a));return t*t*(3-2*t)}
let seed=432187;
const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const V=[],F=[],bones=[],ids={},bind={};
const suffix=s=>s===1?'.L':'.R';
function joint(name,p,parent){
 ids[name]=bones.length;bind[name]=p;
 bones.push({name,parent,p});
}

joint('Root',[0,0,0]);
joint('Pelvis',[0,35.6,-14.5],'Root');
joint('Spine',[0,35.4,0],'Pelvis');
joint('Chest',[0,35.6,14.4],'Spine');
joint('Neck',[0,42,19.65],'Chest');
joint('Head',[0,51.25,25.15],'Neck');
const tail=[[0,35.3,-21],[0,32.4,-23.3],[0,29,-24.6],[0,25.9,-26],[0,23.8,-28],[0,22.55,-30.7],[0,22.6,-33.1],[0,23.6,-35.7]];
tail.forEach((v,i)=>joint('Tail'+(i+1),v,i?'Tail'+i:'Pelvis'));
const chain=(fore,s)=>['Upper','Lower','Ankle','Digits','Toe'].map(n=>(fore?'Fore':'Hind')+n+suffix(s));
for(const side of [-1,1]){
 const tag=suffix(side);

 joint('Ear'+tag,[side*5.45,56.2,24.3],'Head');
 joint('Tip'+tag,[side*8.42,64.95,25.95],'Ear'+tag);
 for(const fore of [true,false]){
  const names=chain(fore,side);
  const pts=fore?[[35.6,14.7],[21.5,13.3],[5.3,14.3],[1.94,16.33],[1.45,19.13]]:[[35.3,-15.0],[23,-12.1],[13.6,-17.7],[2.12,-14.58],[1.45,-12.20]];
  pts.forEach(([y,z],i)=>joint(names[i],[side*(fore?5.55:5.86),y,z],i?names[i-1]:fore?'Chest':'Pelvis'));
 }
}
joint('Eye.R',[-3.61,53.15,30.74],'Head');
joint('Eye.L',[3.61,53.15,30.74],'Head');
joint('Jaw',[0,47.79,28.32],'Head');
const w=(n,m=n,t=0)=>({[n]:1-sat(t),...(n===m?{}:{[m]:sat(t)})});
function vertex(p,col,weights){
 const noise=(random()-.5)*14;
 V.push({p,col:col.map(c=>Math.min(255,Math.max(0,c+noise))),weights,n:[0,0,0]});
 return V.length-1;
}
const triangles=(a,b,c,d)=>F.push([a,b,c],[a,c,d]);
const bridge=(a,b)=>a.forEach((x,i)=>{const j=(i+1)%a.length;triangles(x,a[j],b[j],b[i])});
function cap(ring,first=false){
 const center=mul(ring.reduce((p,i)=>add(p,V[i].p),[0,0,0]),1/ring.length);
 const {col,weights}=V[ring[0]],v=vertex(center,col,weights);
 ring.forEach((p,i)=>{const q=ring[(i+1)%ring.length];F.push(first?[v,q,p]:[v,p,q])});
}
// The only procedural accessories are the same yarn and food dish as the previous scene.
{
 joint('Yarn',[0,0,0],'Root');
 joint('Meal',[0,0,0],'Root');
 const yarnSkin=w('Yarn'), dishSkin=w('Meal');
 // Closed surfaces of revolution in a local right-handed frame, +Y up.
 function lathe(rows,count,make){
  let prev;
  for(const row of rows){
   const ring=Array.from({length:count},(_,i)=>make(row,tau*i/count,i));
   if(prev)bridge(prev,ring);else cap(ring,true);
   prev=ring;
  }
  cap(prev);
 }
 // A dark wound core visible in the small gaps between five crossing hanks.
 const plum=[135,21,49],berry=[212,37,69],rose=[247,99,107];
 lathe(Array.from({length:35},(_,i)=>PI*((i+.095)/34.19-.5)),64,(b,a)=>{
  const phase=13*b+.72*sin(2*a+.41)*cos(b)+.21*cos(4*a-.6);
  const twist=sin(phase)**2;
  const r=4.64+.145*twist;
  return vertex([r*sin(a)*cos(b),r*sin(b),r*cos(a)*cos(b)],mix(plum,berry,.04+.86*twist),yarnSkin);
 });
 // Each strand is a continuous loop. A flattened section tucks the underside
 // into the previous winding while keeping its outer ridge well defined.
 const strand=[[-.49,-.095,.27],[-.35,-.031,.72],[0,0,1],[.35,-.031,.80],[.49,-.095,.3],[0,-.64,.04]];
 function wind(axis,level,count,shift,hue){
  const Y=norm(axis), X=norm(cross(Y,[0,0,1])), Z=cross(X,Y);
  for(let n=0;n<count;n++){
   const lean=shift+(n-(count-1)*.5)*.117;
   let first,prev;
   for(let i=0;i<48;i++){
    const a=tau*i/48, wave=.048*sin(a*2+hue)+.015*cos(3*a+1.6*hue);
    const outward=add(mul(X,sin(a)),mul(Z,cos(a)));
    const ring=strand.map(([side,drop,light])=>{
     const angle=lean+wave+.119*side;
     const ply=sin(17*a+2*n+3*side+hue);
     const r=level+drop+.012*ply+.008*cos(6*a+n);
     const color=mix(mix(plum,berry,Math.min(1,1.56*light)),rose,sat((light-.51)*1.65+.13*ply-.018*n+.026*hue));
     return vertex(mul(add(mul(outward,cos(angle)),mul(Y,sin(angle))),r),color,yarnSkin);
    });
    if(prev)bridge(prev,ring);else first=ring;
    prev=ring;
   }
   bridge(prev,first);
  }
 }
 wind([.3,1,.04],4.86,6,.45,.2);
 wind([1,-.38,.57],4.96,6,-.46,1.3);
 wind([-.2,.31,1],5.05,6,.21,2.4);
 wind([.87,1,-.57],5.14,6,-.31,.6);
 wind([.88,-.54,-.22],5.23,6,.07,1.6);
 // Thrown ceramic: inset foot, softly flared wall, rolled rim and interior.
 const foot=[29,56,52],jade=[55,109,98],sea=[85,142,127],
       lip=[242,221,176],cream=[247,234,201],inside=[204,176,132];
 lathe([
  [4.85,.13,foot],[5.41,.13,foot],[5.56,0,foot],[5.97,0,foot],[6.06,.22,foot],
  [6.43,.34,[37,75,68]],[6.94,.57,jade],[7.38,.97,jade],[7.82,1.58,jade],
  [8.14,2.22,sea],[8.46,3.05,sea],[8.52,3.22,jade],[8.56,3.28,lip],
  [8.67,3.39,cream],[8.7,3.58,cream],[8.64,3.72,cream],[8.49,3.80,cream],
  [8.26,3.78,lip],[8.12,3.68,lip],[8.03,3.46,inside],[7.78,2.65,inside],
  [7.43,1.94,inside],[6.73,1.21,inside],[5.7,.87,inside],[4.12,.80,inside]
 ],48,([r,y,c],a)=>vertex([sin(a)*r,y,cos(a)*r],c,dishSkin));
 // Feed underneath the individual bites fills the dish down to the inner wall.
 lathe([[5.52,.90],[6.52,1.27],[7.2,2.04],[7.65,2.87],[7.66,3.24],[5,3.52],[2,3.75]],
  32,([r,y],a)=>vertex([r*sin(a),y,r*cos(a)],[91,41,26],dishSkin));
 // Rounded triangular bites with a slight bevel and toastier edges.
 for(const [d,number,height,offset] of [[6.56,17,4.35,.04],[4.18,11,4.89,.33],[2.01,6,5.18,.78],[0,1,5.39,0]]){
  for(let i=0;i<number;i++){
   const a=tau*i/number+offset,angle=random()*tau;
   const top=height-.32*random(),x=d*sin(a),z=d*cos(a);
   const baked=mix([128,53,35],[176,83,44],random());
   const size=d<2.1?.98:1.13;
   lathe([[.68,2.98,.49],[1,top-.42,.78],[.91,top-.16,.92],[.58,top,1.05]],8,([r,y,k],q)=>{
    const l=size*r*(1+.11*cos(q*3)+.052*sin(2*q+angle));
    return vertex([x+l*sin(q+angle),y+.075*sin(q),z+l*cos(q+angle)],mul(baked,k),dishSkin);
   });
  }
 }
}

for(const [a,b,c] of F){
 const p=V[a].p;
 const normal=cross(sub(V[b].p,p),sub(V[c].p,p));
 for(const k of [a,b,c])V[k].n=add(V[k].n,normal);
}

// Tangential guard hair texture, multiplied by the painted vertex colours.
function texture(){
 const n=512,scan=Buffer.alloc(n*(1+n*3));
 for(let j=0;j<n;j++)for(let i=0;i<n;i++){
  const k=1+(1+3*n)*j+3*i;
  const h=243+7*sin(i*1.72+.44*j+.65*sin(i))+.54*(random()-.5)*24+4*sin(2.85*i-.09*j);
  scan.fill(Math.min(255,Math.round(h)),k,k+3);
 }
 const int=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n>>>0);return b};
 function chunk(name,data){
  const payload=Buffer.concat([Buffer.from(name),data]);
  let crc=-1;
  for(const byte of payload){
   crc^=byte;
   for(let i=0;i<8;i++)crc=crc&1?0xedb88320^(crc>>>1):crc>>>1;
  }
  return Buffer.concat([int(data.length),payload,int(~crc)]);
 }
 const header=Buffer.concat([int(n),int(n),Buffer.from([8,2,0,0,0])]);
 return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
const data=[],views=[],accessors=[];let size=0;
function addBytes(buf){
 const len=buf.length,index=views.push({buffer:0,byteLength:len,byteOffset:size})-1,pad=(-len)&3;
 data.push(buf,Buffer.alloc(pad));size+=len+pad;return index;
}
function accessor(a,type,componentType=5126,bounds=false){
 const C=componentType===5126?Float32Array:componentType===5123?Uint16Array:Uint8Array;
 const arr=new C(a),bufferView=addBytes(Buffer.from(arr.buffer));
 const n=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16})[type];
 const entry={bufferView,componentType,type,count:a.length/n};
 if(bounds){
  entry.min=Array(n).fill(Infinity);entry.max=Array(n).fill(-Infinity);
  arr.forEach((v,i)=>{entry.min[i%n]=Math.min(v,entry.min[i%n]);entry.max[i%n]=Math.max(v,entry.max[i%n]);});
 }
 if(!arr.every(Number.isFinite)||!Number.isInteger(entry.count))throw Error('Invalid accessor');
 return accessors.push(entry)-1;
}
const joints=bones.map((_,i)=>i);
const nodes=bones.map(({name,parent,p})=>{
 const children=joints.filter(i=>bones[i].parent===name);
 return {name,translation:mul(parent?sub(p,bind[parent]):p,.01),...(children.length?{children}:{})};
});
const invBinds=accessor(bones.flatMap(({p})=>[1,0,0,0,0,1,0,0,0,0,1,0,...mul(p,-.01),1]),'MAT4');
const records=[],remap=new Map();
const trianglesIndex=F.flatMap(face=>face.map(k=>{
 if(!remap.has(k))remap.set(k,records.push(V[k])-1);
 return remap.get(k);
}));
const weights=records.map(v=>{
 const list=Object.entries(v.weights).filter(e=>e[1]>0);
 if(list.length>4 || abs(list.reduce((t,e)=>t+e[1],0)-1)>.0001)throw Error('Weights');
 return list.concat(Array(4-list.length).fill(['Root',0]));
});
const attrib={
 POSITION:accessor(records.flatMap(v=>mul(v.p,.01)),'VEC3',5126,true),
 NORMAL:accessor(records.flatMap(v=>norm(v.n)),'VEC3'),
 TEXCOORD_0:accessor(records.flatMap(({p:[x,y,z]})=>[(x+z*.87)/30,(y+z*.54)/31]),'VEC2'),
 COLOR_0:accessor(records.flatMap(v=>v.col.map(c=>(c/255)**2.2)),'VEC3'),
 JOINTS_0:accessor(weights.flatMap(v=>v.map(([k])=>ids[k])),'VEC4',5121),
 WEIGHTS_0:accessor(weights.flatMap(v=>v.map(([,weight])=>weight)),'VEC4')
};
if(records.length>65535)throw Error('16-bit vertex limit');
const indices=accessor(trianglesIndex,'SCALAR',5123);
// Godot solves the limb chains and records body and prop poses together.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'park-caracal-'));
// A portable source bundle keeps this generator next to project.godot.
const bundled=fs.existsSync(new URL('./bake.gd',import.meta.url));
const project=fileURLToPath(new URL(bundled?'./':'../models/caracal-godot/',import.meta.url));
const rig=path.join(dir,'rig.json'),output=path.join(dir,'clips.json');
let baked;
try {
 fs.writeFileSync(rig,JSON.stringify(bones));
 execFileSync(process.env.GODOT || 'godot', ['--headless','--path',project,'--log-file',path.join(dir,'bake.log'),'--script','res://bake.gd','--',rig,output],{stdio:'inherit',timeout:45000,windowsHide:true});
 baked=JSON.parse(fs.readFileSync(output,'utf8'));
} finally {
 for(const f of [rig,output,path.join(dir,'bake.log')]) if(fs.existsSync(f))fs.unlinkSync(f);
 if(!fs.readdirSync(dir).length)fs.rmdirSync(dir);
}
const animations=['Walk','Eat','Play'].map(name=>{
 const frames=baked[name];
 if(frames.length<2||JSON.stringify(frames[0])!==JSON.stringify(frames.at(-1)))throw Error('Bad clip '+name);
 const input=accessor(frames.map((_,n)=>n/30),'SCALAR',5126,true);
 const samplers=[],channels=[];
 for(const node of joints)for(const [k,path] of ['translation','rotation','scale'].entries()){
  const samples=frames.flatMap(p=>p[bones[node].name][k]);
  const output=accessor(samples,k===1?'VEC4':'VEC3');
  const sampler=samplers.push({input,output,interpolation:'LINEAR'})-1;
  channels.push({sampler,target:{node,path}});
 }
 return {name,channels,samplers};
});
const imageView=addBytes(texture());

// The approved source is already triangulated. It has a continuous epidermis
// across UV seams. Use model coordinates to assign the same weights on each side.
const source=fs.readFileSync(new URL(bundled?'./Caracal-Fur.glb':'../art-source/ar-animals/caracal/Caracal-Fur.glb',import.meta.url));
const offset=28+source.readUInt32LE(12);
const body=JSON.parse(source.toString('utf8',20,offset-8));
const surfaces=body.meshes[0].primitives;
const view=i=>{
 const v=body.bufferViews[i];return source.subarray(offset+v.byteOffset,offset+v.byteOffset+v.byteLength);
};
function read(i){
 const a=body.accessors[i],b=view(a.bufferView),T=a.componentType===5126?Float32Array:Uint16Array;
 if(a.componentType!==5126&&a.componentType!==5123)throw Error('Unexpected mesh format');
 return new T(b.buffer,b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT);
}
const floor=body.accessors[surfaces[0].attributes.POSITION].min[1];
const bindAt=(x,y,z)=>[x*38,(y-floor)*38,z*38];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function tailJoint(p){
 let best=Infinity,at=0;
 for(let k=0;k<tail.length-1;k++){
  const a=tail[k],v=sub(tail[k+1],a);
  const t=sat(dot(v,sub(p,a))/dot(v,v)),d=hypot(...sub(p,add(a,mul(v,t))));
  if(d<best){best=d;at=k+t}
 }
 return at;
}
function regionWeights(p,surface){
 const [x,y,z]=p,k=abs(x),side=x>=0?1:-1,tag=suffix(side);
 const m={};
 const put=(name,v)=>{if(v>1e-8)m[name]=(m[name]||0)+v};
 const pair=(a,b,t,v)=>{put(a,v*(1-t));put(b,v*t)};
 if(surface===1)return {Head:1};
 if(surface===2)return {['Tip'+tag]:1};
 const distal=smooth(-18.65,-22.2,z)*smooth(4.5,2.4,k)*smooth(40,34.8,y);
 const tailWeight=z< -24.3 ? 1:distal;
 if(tailWeight>0){
   const f=tailJoint(p),i=Math.min(6,Math.floor(f));
   pair('Tail'+(i+1),'Tail'+(i+2),f-i,tailWeight);
 }
 const front=z>0;
 
 
 const axilla=smooth(.65,4.63,k)*smooth(2.4,9.3,abs(z))*smooth(23.2,17.2,abs(z));
 const legMask=(1-smooth(21.3,24.0,y))*(1-axilla)+axilla*(1-smooth(22.8,37.5,y));
 const leg=(1-tailWeight)*legMask;
 if(leg>0){
   const [upper,lower,ankle,digits,toe]=chain(front,side);
   const elbow=front?smooth(16.1,26.8,y):smooth(16.6,29,y);
   const wrist=front?smooth(4.3,8.4,y):smooth(9.68,16.75,y);
   const pad=front?smooth(2.35,5.85,y-.33*(z-14.4)):smooth(2.85,7.63,y-.19*(z+15.2));
   pair(lower,upper,elbow,leg*wrist*pad);
   put(ankle,leg*(1-wrist)*pad);
   pair(digits,toe,smooth(0,2.3,z-bind[digits][2]),leg*(1-pad));
 }
 const trunk=Math.max(0,1-tailWeight-leg);
 const skull=y+.75*z;
 const nape=smooth(39.4,46.6,y)*smooth(58.1,48,y)*smooth(28,16,z);
 const head=trunk*smooth(55.8,65.6,skull)*smooth(10.5+1.9*nape,19+2.9*nape,z);
 const neck=(trunk-head)*smooth(43,58.4,skull)*smooth(3.0,17+3.2*nape,z);
 const spine=trunk-head-neck;
 if(z<0)pair('Pelvis','Spine',smooth(-17,2,z),spine);
 else pair('Spine','Chest',smooth(-1.7,15,z),spine);
 put('Neck',neck);
 if(head){
   const ear=smooth(54,62,y)*smooth(0,5,k)*smooth(31,27,z);
   const jaw=smooth(48.50,46.26,y)*smooth(28,33,z)*smooth(6.7,3.8,k);
   const eye=smooth(2.3,1.42,hypot(k-3.61,1.39*(y-53.15-.22*(k-3.61))))*smooth(27.5,30.2,z);
   pair('Ear'+tag,'Tip'+tag,smooth(62.1,65,y),head*ear);
   put('Eye'+tag,head*eye);put('Jaw',head*jaw);
   put('Head',head*(1-ear-jaw-eye));
 }
 return m;
}
function compress(map){
 const pairs=Object.entries(map).filter(a=>a[1]>1e-6).sort((a,b)=>b[1]-a[1]).slice(0,4);
 const sum=pairs.reduce((s,[,weight])=>s+weight,0);
 if(!sum||!Number.isFinite(sum)||pairs.some(([id])=>ids[id]==null)) throw Error('Bad vertex weights');
 return pairs.map(([key,v])=>[key,v/sum]);
}
const indices0=read(surfaces[0].indices),bodyWeights=[];
const fur=surfaces[3].extras.animalParkFur,roots=view(fur.bufferView);
function groomWeights(count){
 const result=Array(count);
 for(let o=0;o<roots.length;o+=fur.recordBytes){
   const t=roots.readUInt32LE(o)*3,first=roots.readUInt32LE(o+4),n=roots.readUInt16LE(o+8);
   const b=roots.readUInt16LE(o+10)/65535,c=roots.readUInt16LE(o+12)/65535;
   const mix={};
   [1-b-c,b,c].forEach((a,i)=>{
    for(const [id,w] of bodyWeights[indices0[t+i]])mix[id]=(mix[id]||0)+w*a;
   });
   result.fill(compress(mix),first,first+n);
 }
 if(result.includes(undefined))throw Error('Missing tuft root');
 return result;
}
// Relax skin gradients on the welded body, so UV seams and the two
// sides of a folded joint never exchange weights across empty space.
function soften(p){
 const nodes=[],index=[],lookup=new Map();
 for(let j=0;j<p.length;j+=3){
   const q=bindAt(p[j],p[j+1],p[j+2]),key=q.map(v=>Math.round(v*1e5)).join(':');
   if(!lookup.has(key)){
     const [x,y,z]=q;
     const mask=smooth(14,22,y)*(1-smooth(48,54,y))*(1-smooth(17,24,z))*(1-smooth(16,21,-z));
     lookup.set(key,nodes.length);
     nodes.push({q,mask,near:new Set(),weights:regionWeights(q,0)});
   }
   index.push(lookup.get(key));
 }
 for(let j=0;j<indices0.length;j+=3){
   for(let k=0;k<3;k++){
     const a=index[indices0[j+k]],b=index[indices0[j+(k+1)%3]];
     if(a!==b){nodes[a].near.add(b);nodes[b].near.add(a)}
   }
 }
 const active=nodes.filter(n=>n.mask>1e-4);
 for(const n of active){
   n.links=Array.from(n.near,i=>[nodes[i],1/Math.max(.075,hypot(...sub(n.q,nodes[i].q)))**1.65]);
   const sum=n.links.reduce((s,[,f])=>s+f,0);
   for(const link of n.links)link[1]/=sum;
 }
 // Spread the moving upper arm's influence over the inner shoulder.
 // Use mesh neighbours, never the nearby opposite leg or the paw pads.
 const shoulders=active.filter(n=>{
   const [x,y,z]=n.q;
   n.shoulder=smooth(16,23,y)*smooth(35,27,y)*smooth(0,7,z)*smooth(22,16,z)*smooth(9,4,abs(x));
   return n.shoulder>1e-4;
 });
 for(let pass=0;pass<115;pass++){
   const region=pass<45?active:shoulders;
   for(const n of region){
      const blend=.74*n.mask*(pass<45?1:n.shoulder), m={};
      const accumulate=(w,r)=>{for(const key in w)m[key]=(m[key]||0)+w[key]*r};
      accumulate(n.weights,1-blend);
      for(const [nb,f] of n.links)accumulate(nb.weights,blend*f);
      n.next=m;
   }
   for(const n of region)n.weights=n.next;
 }
 // Taper the least influential weights before the four-joint mobile limit.
 // At the inner shoulder the elbow blends into the upper arm, leaving
 // room for the chest and spine along the middle of the sternum.
 for(const {q:[x,y],weights:w} of active){
   for(const s of [-1,1]){
     const a='ForeUpper'+suffix(s),b='ForeLower'+suffix(s);
     if(!w[a])continue;
     const keep=smooth(-1.9,1.8,s*x),loss=(1-keep)*(w[a]+(w[b]||0));
     w.Chest=(w.Chest||0)+loss;
     const limb=(w[a]+(w[b]||0))*keep;
     w[b]=(w[b]||0)*keep*(1-smooth(20.3,25.4,y)*(1-smooth(2,4.2,abs(x))));
     w[a]=limb-w[b];
   }
 }
 return index.map(i=>compress(nodes[i].weights));
}
const primitives=surfaces.map((surface,i)=>{
 const attr=surface.attributes,p=read(attr.POSITION),vertices=p.length/3,positions=[],joints=[],weights=[];
 const mapped=i===3?groomWeights(vertices):i===0?soften(p):null;
 for(let k=0;k<vertices;k++){
   const q=bindAt(p[k*3],p[k*3+1],p[k*3+2]);
   const values=mapped?mapped[k]:compress(regionWeights(q,i));
   if(!i)bodyWeights.push(values);
   for(let c=0;c<4;c++){
     joints.push(values[c]?ids[values[c][0]]:0);
     weights.push(values[c]?.[1]||0);
   }
   positions.push(...mul(q,.01));
 }
 const attributes={
   POSITION:accessor(positions,'VEC3',5126,true),
   NORMAL:accessor(read(attr.NORMAL),'VEC3'),
   JOINTS_0:accessor(joints,'VEC4',5121),
   WEIGHTS_0:accessor(weights,'VEC4')
 };
 if(attr.TEXCOORD_0!==undefined)attributes.TEXCOORD_0=accessor(read(attr.TEXCOORD_0),'VEC2');
 const out={attributes,indices:accessor(read(surface.indices),'SCALAR',5123),material:surface.material};
 if(i===3)out.extras={animalParkFur:{...fur,bufferView:addBytes(roots)}};
 return out;
});
const images=body.images.map(image=>({...image,bufferView:addBytes(view(image.bufferView))}));
const textures=body.textures.slice(),materials=body.materials.slice();
const sourceTexture=textures.push({source:images.push({bufferView:imageView,mimeType:'image/png'})-1})-1;
const propMaterial=materials.push({name:'Wool and bowl',doubleSided:true,pbrMetallicRoughness:{baseColorTexture:{index:sourceTexture},metallicFactor:0,roughnessFactor:.94}})-1;
primitives.push({attributes:attrib,indices,material:propMaterial});
const gltf={
 asset:{version:'2.0',generator:'AnimalPark • Caracal | Godot 4',extras:{...body.asset.extras,species:'caracal',stride:.40,bakedTurn:true,turnRadius:.61,restPose:false}},
 scene:0,scenes:[{nodes:[0,nodes.length]}],nodes:[...nodes,{name:'Caracal',mesh:0,skin:0}],
 meshes:[{name:'Caracal',primitives}],
 materials,images,textures,
 skins:[{joints,inverseBindMatrices:invBinds,skeleton:0}],
 animations,accessors,bufferViews:views,buffers:[{byteLength:size}]
};
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
let json=Buffer.from(JSON.stringify(gltf));json=Buffer.concat([json,Buffer.alloc(-json.length&3,32)]);
const baseRig=Buffer.concat([Buffer.from('glTF'),word(2),word(28+json.length+size),word(json.length),Buffer.from('JSON'),json,word(size),Buffer.from('BIN\0'),...data]);
const binary=refineAnimal(baseRig,'caracal');
const dest=path.join(project,'caracal.glb');
fs.writeFileSync(dest,binary);
if(!bundled)fs.writeFileSync(new URL('../public/demo/assets/ar/caracal.glb',import.meta.url),binary);
console.log({file:dest,triangles:200000+primitives.slice(1).reduce((t,p)=>t+accessors[p.indices].count/3,0),joints:joints.length,bytes:binary.length});
