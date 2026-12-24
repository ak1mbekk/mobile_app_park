// Bind the approved standing mesh without retopologizing the UVs or
// synthesizing any body parts. Everything in the solver is in centimetres.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const {cos,sin,abs,hypot,PI}=Math;
const sub=(a,b)=>a.map((x,i)=>x-b[i]),mul=(a,n)=>a.map(x=>x*n);
const sat=x=>Math.min(1,Math.max(0,x));
function smooth(a,b,x){const t=sat((x-a)/(b-a));return t*t*(3-2*t)}
const bones=[],bind={},ids={};
function joint(name,p,parent){
 ids[name]=bones.length;bind[name]=p;bones.push({name,p,parent});
}
joint('Root',[0,0,0]);
joint('Pelvis',[0,41,-29],'Root');
joint('Spine',[0,41,-8],'Pelvis');
joint('Chest',[0,42,13],'Spine');
joint('Neck',[0,53,22],'Chest');
joint('Head',[0,63,29],'Neck');
joint('Jaw',[0,59.9,36.2],'Head');
const tag=s=>s>0?'.L':'.R';
const chain=(f,s)=>['Upper','Lower','Ankle','Digits','Toe'].map(part=>(f?'Fore':'Hind')+part+tag(s));
for (const s of [1,-1]){
 joint('Ear'+tag(s),[s*10.4,74.9,24.5],'Head');
 joint('Eye'+tag(s),[s*9.15,72.7,35.9],'Head');
 for(const f of [true,false]){
  const names=chain(f,s);
  // Asymmetric bind stance. Each hock and pad has its own centreline.
  const pts=f?[[11.1,40.5,17.4],[10.9,24,10.6],[10.8,8,14.4],[11.65,2.1,18.3],[12,1.3,23]]:
   s>0?[[14,41,-30.8],[13.2,25.9,-26.4],[11.7,10.9,-42.7],[12.3,2.1,-38.5],[12.4,1.3,-34.2]]:
       [[14,41,-27.9],[14.5,25.1,-21.6],[13.6,10.9,-34.7],[15.9,2.1,-28.3],[16.4,1.3,-24.4]];
  pts.forEach(([x,y,z],i)=>joint(names[i],[s*x,y,z],i?names[i-1]:f?'Chest':'Pelvis'));
 }
}
joint('Grass',[0,0,0],'Root');
joint('Bite',[0,0,0],'Root');
for(let i=1;i<=10;i++)joint('Drop'+i,[0,0,0],'Root');
const data=[],views=[],accessors=[];let size=0;
function addBytes(buf){
 const len=buf.length,index=views.push({buffer:0,byteLength:len,byteOffset:size})-1,pad=(-len)&3;
 data.push(buf,Buffer.alloc(pad));size+=len+pad;return index;
}
function accessor(a,type,componentType=5126,bounds=false){
 const C=componentType===5126?Float32Array:componentType===5125?Uint32Array:componentType===5123?Uint16Array:Uint8Array;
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
 const prop=ids[name]>=ids.Grass;
 return {name,translation:mul(parent?sub(p,bind[parent]):p,.01),...(children.length?{children}:{}),...(prop?{scale:[.0001,.0001,.0001]}:{})};
});
const invBinds=accessor(bones.flatMap(({p})=>[1,0,0,0,0,1,0,0,0,0,1,0,...mul(p,-.01),1]),'MAT4');
// Godot solves the limb chains and records body and prop poses together.
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'park-capybara-'));
// A portable source bundle keeps this generator next to project.godot.
const bundled=fs.existsSync(new URL('./bake.gd',import.meta.url));
const project=fileURLToPath(new URL(bundled?'./':'../models/capybara-godot/',import.meta.url));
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
// Many joints share a constant unit scale or a rest rotation. Keep the
// complete channel list, but store each distinct track only once.
const tracks=new Map();
const animations=['Walk','Eat','Shake'].map(name=>{
 const frames=baked[name];
 if(frames.length<2||JSON.stringify(frames[0])!==JSON.stringify(frames.at(-1)))throw Error('Bad clip '+name);
 const input=accessor(frames.map((_,n)=>n/30),'SCALAR',5126,true);
 const samplers=[],channels=[];
 for(const node of joints)for(const [k,path] of ['translation','rotation','scale'].entries()){
  const samples=frames.flatMap(p=>p[bones[node].name][k]);
  const key=k+':'+createHash('sha256').update(new Float32Array(samples)).digest('hex');
  if(!tracks.has(key))tracks.set(key,accessor(samples,k===1?'VEC4':'VEC3'));
  const output=tracks.get(key);
  const sampler=samplers.push({input,output,interpolation:'LINEAR'})-1;
  channels.push({sampler,target:{node,path}});
 }
 return {name,channels,samplers};
});

const source=fs.readFileSync(new URL(bundled?'./Capybara-Park.glb':'../art-source/ar-animals/capybara/Capybara-Park.glb',import.meta.url));
const sha=createHash('sha256').update(source).digest('hex');
if(sha!=='3d9bcaa556e32e8cf1ec7a60a3bf758fb21ef655cf3aa5e78140deecca62c349')throw Error('Use Capybara-Park.glb with the approved vertex layout');
const offset=28+source.readUInt32LE(12);
const body=JSON.parse(source.toString('utf8',20,offset-8));
const view=i=>{
 const v=body.bufferViews[i];return source.subarray(offset+v.byteOffset,offset+v.byteOffset+v.byteLength);
};
const vbuf=view(3),ibuf=view(4);
const vertices=new Float32Array(vbuf.buffer,vbuf.byteOffset,vbuf.length/4);
const tri=new Uint32Array(ibuf.buffer,ibuf.byteOffset,ibuf.length/4);
const pos=[],normal=[],tex=[],unique=[],weld=new Map(),index=[];
function weights([x,y,z]){
 const side=x>0?1:-1,k=abs(x),f=z>0,m={};
 function put(name,v){if(v>1e-8)m[name]=(m[name]||0)+v}
 function pair(a,b,t,v){put(a,(1-t)*v);put(b,t*v)}
 const [upper,lower,heel,pad,toe]=chain(f,side);
 const footSlot=f?smooth(1.3,8.5,z)*smooth(34,21,z):smooth(-10,-25,z)*smooth(-52,-42,z);
 const shoulder=footSlot*smooth(1.3,8.5,k)*smooth(42,19.5,y);
 // Follow the inner surface down to the underside of each shoulder.
 // Keep the low abdomen on the spine even where it is level with the elbow.
 const leg=1-(1-shoulder)*(1-smooth(17,12.6,y));
 const toes=smooth(1.55,5.75,y-.34*(z-bind[pad][2]));
 const wrist=f?smooth(5.1,11.3,y):smooth(7,14.3,y);
 const elbow=f?smooth(16.2,31.8,y):smooth(17.6,33,y);
 pair(lower,upper,elbow,leg*toes*wrist);
 put(heel,leg*toes*(1-wrist));
 pair(pad,toe,smooth(.3,4.2,z-bind[pad][2]),leg*(1-toes));
 const trunk=1-leg;
 // Diagonal divisions are fitted to the nape, jowls and the under-chin.
 const skull=smooth(56,73,y+.51*z)*smooth(5,25,z)*smooth(40,54,y);
 const neck=smooth(40,59,y+.4*z)*smooth(-1,15,z);
 const back=trunk*(1-skull)*(1-neck);
 if(z<-8)pair('Pelvis','Spine',smooth(-30,-8,z),back);
 else pair('Spine','Chest',smooth(-8,12,z),back);
 put('Neck',trunk*(1-skull)*neck);
 const head=trunk*skull;
 const ear=smooth(73.5,78,y)*smooth(4.5,9.3,k)*smooth(31,26,z);
 const blink=smooth(3.12,.8,hypot(k-9.15,(y-72.7)*1.12,(z-35.9)*.74));
 const jaw=smooth(61,56.5,y-.08*(z-46))*smooth(36,45.5,z)*smooth(12,6.1,k);
 put('Ear'+tag(side),head*ear);
 put('Eye'+tag(side),head*blink);
 put('Jaw',head*jaw);
 put('Head',head*(1-ear-blink-jaw));
 return m;
}
for(let j=0;j<vertices.length;j+=8){
 const p=[vertices[j],vertices[j+1],vertices[j+2]],key=p.join();
 const q=mul(p,100);
 if(!weld.has(key)){
  weld.set(key,unique.length);
  const y=q[1];
  unique.push({q,near:new Set(),mask:smooth(5,16,y)*smooth(69,49,y),weights:weights(q)});
 }
 index.push(weld.get(key));
 pos.push(...p);normal.push(vertices[j+3],vertices[j+4],vertices[j+5]);tex.push(vertices[j+6],vertices[j+7]);
}
// Diffuse weights only along welded surface edges. No sharing between
// points separated by open space or across the bottom of the feet.
for(let i=0;i<tri.length;i+=3)for(let k=0;k<3;k++){
 const a=index[tri[i+k]],b=index[tri[i+(k+1)%3]];
 unique[a].near.add(b);unique[b].near.add(a);
}
const active=unique.filter(v=>v.mask>0);
for(const node of active){
 node.links=Array.from(node.near,i=>[unique[i],1/Math.max(.15,hypot(...sub(node.q,unique[i].q)))**1.5]);
 const sum=node.links.reduce((s,[,f])=>s+f,0);
 node.links.forEach(pair=>pair[1]/=sum);
}
for(let pass=0;pass<15;pass++){
 for(const node of active){
  const w={},mix=.65*node.mask;
  function collect(m,t){for(const k in m)if(m[k]*t>1e-7)w[k]=(w[k]||0)+m[k]*t}
  collect(node.weights,1-mix);
  for(const [nb,p] of node.links)collect(nb.weights,p*mix);
  node.next=w;
 }
 for(const v of active)v.weights=v.next;
}
for(const v of unique){
 const top=Object.entries(v.weights).sort((a,b)=>b[1]-a[1]).slice(0,4);
 const sum=top.reduce((s,[,w])=>s+w,0);
 if(!sum||top.some(([k])=>ids[k]==null))throw Error('Missing weight');
 v.j=[0,0,0,0];v.w=[0,0,0,0];
 top.forEach(([k,w],i)=>{v.j[i]=ids[k];v.w[i]=w/sum});
}
const attributes={
 POSITION:accessor(pos,'VEC3',5126,true),NORMAL:accessor(normal,'VEC3'),TEXCOORD_0:accessor(tex,'VEC2'),
 JOINTS_0:accessor(index.flatMap(i=>unique[i].j),'VEC4',5121),
 WEIGHTS_0:accessor(index.flatMap(i=>unique[i].w),'VEC4')
};
const primitives=[{attributes,indices:accessor(tri,'SCALAR',5125),material:0}];
const images=body.images.map(i=>({...i,bufferView:addBytes(view(i.bufferView))}));
const textures=body.textures;
const materials=[{...body.materials[0],name:'Capybara',pbrMetallicRoughness:{...body.materials[0].pbrMetallicRoughness,metallicFactor:0,roughnessFactor:.97}}];

// Curved, folded grass blades with a darker midrib. The short bundle
// at the lips is independent of the rooted blades on the ground.
let seed=123809;
const rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function accessory(name,roughness,make){
 const p=[],n=[],c=[],j=[],w=[],f=[];
 function pt(bone,x,y,z,nx,ny,nz,col){
  const l=hypot(nx,ny,nz);
  n.push(nx/l,ny/l,nz/l);p.push(.01*x,.01*y,.01*z);j.push(ids[bone],0,0,0);w.push(1,0,0,0);
  c.push(...col.map(x=>(x/255)**2.2));return p.length/3-1;
 }
 make(pt,f);
 primitives.push({material:materials.length,indices:accessor(f,'SCALAR',5123),attributes:{
   POSITION:accessor(p,'VEC3',5126,true),NORMAL:accessor(n,'VEC3'),COLOR_0:accessor(c,'VEC3'),
   JOINTS_0:accessor(j,'VEC4',5121),WEIGHTS_0:accessor(w,'VEC4')
 }});
 materials.push({name,doubleSided:true,pbrMetallicRoughness:{metallicFactor:0,roughnessFactor:roughness}});
}
accessory('Grass',.98,(point,faces)=>{
 for(const bite of [false,true])for(let i=0;i<(bite?8:170);i++){
  const a=rng()*PI*2,r=Math.sqrt(rng()),x=cos(a),z=sin(a);
  const height=bite?6+7*rng():6+(1-r*.75)*(6+10*rng());
  const width=.50+.56*rng(),lean=4+6*rng();
  const base=[[83,122,42],[123,152,55],[55,107,48],[101,137,47],[133,153,62]][i%5];
  let prev;
  for(let k=0;k<=6;k++){
   const u=k/6,blade=[];
   for(let h of [-1,0,1]){
    const across=width*h*(1-.98*u*u);
    const along=lean*u*u+(h===0?.12:0);
    const bx=bite?x*u*6:12*x*r, bz=bite?(height+2)*u:9*z*r;
    blade.push(point(bite?'Bite':'Grass',bx+across*z+x*along,
     bite? -.10*height*u-4.1*u*u:height*(1.35*u-.41*u*u),bz-across*x+z*along,
     .48*x+.35*z*h,.57+u,.48*z-.35*x*h,mul(base,(.62+.60*u)*(h===0?.86:1.))));
   }
   if(prev)for(let a=0;a<2;a++)faces.push(prev[a],blade[a],blade[a+1],prev[a],blade[a+1],prev[a+1]);
   prev=blade;
  }
 }
});
// Drops stretch along their velocity. The highlight travels with the skin.
accessory('Water',.18,(pt,faces)=>{
 for(let i=1;i<=10;i++)for(let d=0;d<3;d++){
  const name='Drop'+i;
  const r=(.91+.43*rng())*(d===0?1:.55);
  let prev=[];
  for(let k=0;k<=7;k++){
   const a=PI*(k/7-.5),y=sin(a),ring=[];
   for(let j=0;j<9;j++){
    const b=2*PI*j/9,x=cos(a)*cos(b),z=cos(a)*sin(b);
    const col=[49+108*(y+1)*.5,147+68*(y+1)*.5,211+40*(y+1)*.5];
    ring.push(pt(name,r*x+d*1.45,r*y*1.55-d*3.4,r*z+d*1.78,x,.72*y,z,col));
   }
   if(k)for(let j=0;j<9;j++){
    const t=(j+1)%9;
    if(k>1)faces.push(prev[j],ring[j],prev[t]);
    if(k<7)faces.push(prev[t],ring[j],ring[t]);
   }
   prev=ring;
  }
 }
});
const gltf={
 asset:{version:'2.0',generator:'AnimalPark • Capybara | Godot 4',extras:{...body.nodes[0].extras,variant:'Animated',species:'capybara',stride:.46,turnRadius:1.05,bakedTurn:true,sourceGLB:sha}},
 scene:0,scenes:[{nodes:[0,nodes.length]}],nodes:[...nodes,{name:'Capybara',mesh:0,skin:0}],
 meshes:[{name:'Capybara',primitives}],materials,images,textures,samplers:body.samplers,
 skins:[{joints,inverseBindMatrices:invBinds,skeleton:0}],
 animations,accessors,bufferViews:views,buffers:[{byteLength:size}]
};
const word=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b};
let json=Buffer.from(JSON.stringify(gltf));json=Buffer.concat([json,Buffer.alloc(-json.length&3,32)]);
const binary=Buffer.concat([Buffer.from('glTF'),word(2),word(28+json.length+size),word(json.length),Buffer.from('JSON'),json,word(size),Buffer.from('BIN\0'),...data]);
const dest=path.join(project,'capybara.glb');
fs.writeFileSync(dest,binary);
if(!bundled)fs.writeFileSync(new URL('../public/demo/assets/ar/capybara.glb',import.meta.url),binary);
console.log({file:dest,triangles:primitives.reduce((t,p)=>t+accessors[p.indices].count/3,0),joints:joints.length,bytes:binary.length});
