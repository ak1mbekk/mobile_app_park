// Standalone capybara rig audit. Values marked mm are geometric distances in millimetres.
const fs=require('node:fs'),assert=require('node:assert/strict')
const b=fs.readFileSync(process.argv[2]||(fs.existsSync(__dirname+'/capybara.glb')?__dirname+'/capybara.glb':__dirname+'/../models/capybara-godot/capybara.glb'))
assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);assert.equal(b.readUInt32LE(8),b.length)
const offset=28+b.readUInt32LE(12),doc=JSON.parse(b.toString('utf8',20,offset-8))
assert.equal(doc.buffers[0].byteLength,b.length-offset)
const {min,max,sqrt,cos,sin,abs,hypot}=Math
const precision=x=>+Number(x).toFixed(2),mm=x=>precision(x*1000)
function view(i){let {byteOffset:o=0,byteLength:n}=doc.bufferViews[i];assert(o%4===0&&n+o<=b.length-offset);return b.subarray(offset+o,offset+o+n)}
const acc=doc.accessors.map(a=>{
 const T={5126:Float32Array,5121:Uint8Array,5123:Uint16Array,5125:Uint32Array}[a.componentType]
 const buf=view(a.bufferView),w={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type],n=a.count*w,k=a.byteOffset||0
 assert.ok(k+n*T.BYTES_PER_ELEMENT<=buf.length)
 const out=new T(buf.buffer,buf.byteOffset+k,n);assert(out.every(Number.isFinite));return out
})
const skin=doc.skins[0],nodes=skin.joints.map(i=>doc.nodes[i]),names=nodes.map(n=>n.name)
assert.equal(nodes.length,43);assert.equal(new Set(names).size,43)
const inv=acc[skin.inverseBindMatrices],parent=skin.joints.map((node,j)=>{const k=nodes.findIndex(n=>n.children?.includes(node));assert(k<j);return k})
const surfaces=doc.meshes[0].primitives.map((m,i)=>{
 const {POSITION:p,JOINTS_0:j,WEIGHTS_0:w}=m.attributes, v=acc[p],joint=acc[j],weight=acc[w],tri=acc[m.indices]
 assert(joint.length===weight.length&&v.length/3===weight.length/4&&tri.length%3===0)
 assert(joint.every(q=>q<43));assert(tri.every(q=>3*q<v.length))
 for(let a=0;a<joint.length;a+=4)assert(abs(weight[a]+weight[a+1]+weight[a+2]+weight[a+3]-1)<.0002)
 return {v,joint,weight,tri,out:new Float64Array(v.length)}
})
const [body,grass,drops]=surfaces
const {v,out,tri}=body
assert.equal(tri.length/3,220052)
assert.equal(doc.asset.extras.species,'capybara')
assert.deepEqual(doc.animations.map(a=>a.name),['Walk','Eat','Shake'])
const limbs=['ForeDigits.L','ForeDigits.R','HindDigits.L','HindDigits.R'].map(name=>({name,verts:[],pad:[],floor:1}))
const lips=[]
for(let i=0;i<v.length;i+=3){
 const x=v[i],y=v[i+1],z=v[i+2]
 if(y<.055){
   const foot=limbs[(x>0?0:1)+(z<0?2:0)]
   foot.verts.push(i);foot.floor=min(foot.floor,y)
 }
 if(z>.45&&y<.615&&abs(x)<.065)lips.push(i)
}
for(const foot of limbs){
 foot.pad=foot.verts.filter(i=>v[i+1]<foot.floor+.003)
 assert(foot.pad.length)
}
const transform=nodes.map(()=>new Float64Array(16)),palette=nodes.map(()=>new Float64Array(16)),local=new Float64Array(16)
function mult(out,a,b,off=0){for(let i=0;i<16;i+=4){let j=off+i;for(let k=0;k<4;k++)out[i+k]=a[k]*b[j]+a[4+k]*b[j+1]+a[8+k]*b[j+2]+a[12+k]*b[j+3]}}
function apply(frame,tracks){
 const q=frame*4,t=frame*3
 for(let k=0;k<nodes.length;k++){
  const R=tracks[k].rotation,S=tracks[k].scale,T=tracks[k].translation
  const x=R[q],y=R[q+1],z=R[q+2],w=R[q+3],sx=S[t],sy=S[t+1],sz=S[t+2]
  assert(abs(x*x+y*y+z*z+w*w-1)<.0002)
  local[0]=(1-2*(y*y+z*z))*sx;local[1]=2*(x*y+w*z)*sx;local[2]=2*(x*z-w*y)*sx
  local[4]=2*(x*y-w*z)*sy;local[5]=(1-2*(x*x+z*z))*sy;local[6]=2*(y*z+w*x)*sy
  local[8]=2*(x*z+w*y)*sz;local[9]=2*(y*z-w*x)*sz;local[10]=(1-2*(x*x+y*y))*sz
  local[12]=T[t];local[13]=T[t+1];local[14]=T[t+2];local[15]=1
  if(parent[k]<0)transform[k].set(local);else mult(transform[k],transform[parent[k]],local)
  mult(palette[k],transform[k],inv,k*16)
 }
}
function deform({v,joint,weight,out}){
 for(let i=0,j=0;i<v.length;i+=3,j+=4){
  const x=v[i],y=v[i+1],z=v[i+2]
  let X=0,Y=0,Z=0
  for(let k=j;k<j+4;k++){
   let f=weight[k];if(f===0)continue;
   const m=palette[joint[k]]
   X+=f*(x*m[0]+y*m[4]+z*m[8]+m[12])
   Y+=f*(x*m[1]+y*m[5]+z*m[9]+m[13])
   Z+=f*(x*m[2]+y*m[6]+z*m[10]+m[14])
  }
  out[i]=X;out[i+1]=Y;out[i+2]=Z
 }
}
function squared(array,a,b){let x=array[a]-array[b],y=array[a+1]-array[b+1],z=array[a+2]-array[b+2];return x*x+y*y+z*z}
const edges=[],seen=new Set()
for(let i=0;i<tri.length;i++){
 let a=tri[i],b=tri[i%3===2?i-2:i+1]
 if(a>b)[a,b]=[b,a]
 const k=a*v.length+b
 if(seen.has(k))continue;
 seen.add(k);const l=squared(v,3*a,3*b);
 if(l>.000001)edges.push(3*a,3*b,1/l)
}
function feet(foot){
 let floor=1,x=0,z=0;
 for(let i of foot.verts)floor=min(floor,out[i+1]);
 for(let i of foot.pad){x+=out[i];z+=out[i+2]}
 return [x/foot.pad.length,floor,z/foot.pad.length]
}
function drift(clip,n){
 let stats=[]
 const radius=+(doc.asset.extras.turnRadius),stride=+(doc.asset.extras.stride)
 for(let k=0;k<limbs.length;k++){
  let last,ms=0,M=0,points=[]
  for(let i=0;i<n*2;i++){
   let [x,y,z]=clip[i%n][k],a=i/n*stride/radius
   let xw=(radius+x)*cos(a)-z*sin(a),zw=(radius+x)*sin(a)+z*cos(a)
   if(y<=.0015){
    if(last){
     let s=hypot(last[0]-xw,last[1]-zw)
     ms=max(s,ms)
     for(let q of points)M=max(M,hypot(q[0]-xw,q[1]-zw))
    }
    last=[xw,zw];points.push(last)
   }else{last=null;points=[]}
  }
  stats.push([clip.slice(0,n).filter(row=>row[k][1]<=.0015).length,mm(M),mm(ms)])
 }
 return stats
}
// Use the four actual joint chains, not the shape of the silhouette.
// +Z is forward in the bind pose. During Walk compare to the tangent
// at each foot, since the four paws follow different arcs.
function limbAudit(action){
 const degrees=180/Math.PI
 const chains=limbs.map(({name})=>{
  const joints=['Upper','Lower','Ankle','Digits','Toe'].map(s=>names.indexOf(name.replace('Digits',s)))
  assert(joints.every((j,i)=>j>=0 && (!i||parent[j]===joints[i-1])),name+' chain')
  return {name,joints,rest:joints.slice(1).map(j=>hypot(...nodes[j].translation))}
 })
 let maxLengthError=0,maxSide=0,maxDelta=0
 function sample(frame){
  for(const leg of chains){
   const {name,joints,rest}=leg,fore=name.startsWith('Fore')
   const pose=joints.map(j=>transform[j])
   const yaw=action==='Walk' ? -Math.atan2(pose[3][14],doc.asset.extras.turnRadius+pose[3][12]) : 0
   const pitch=[],side=[]
   for(let i=0;i<4;i++){
    const a=pose[i],b=pose[i+1],x=b[12]-a[12],y=b[13]-a[13],z=b[14]-a[14]
    const length=hypot(x,y,z)
    maxLengthError=max(maxLengthError,abs(length-rest[i]))
    pitch.push(degrees*Math.atan2(x*sin(yaw)+z*cos(yaw),-y))
    side.push(degrees*Math.asin((x*cos(yaw)-z*sin(yaw))/length))
   }
   const bend=pitch[1]-pitch[0],label=action+' '+name+' frame '+frame
   assert(fore ? bend>0 : bend<0,label+' reversed elbow or knee')
   if(!fore)assert(pitch[2]>pitch[1],label+' reversed hock')
   if(action==='Walk')maxSide=max(maxSide,abs(side[1]-side[0]))
   // The final sample repeats frame zero, so this includes the loop seam.
   const angles=[bend,pitch[2]-pitch[1],pitch[3]]
   if(leg.last)angles.forEach((v,i)=>{maxDelta=max(maxDelta,abs(v-leg.last[i]))})
   leg.last=angles
  }
 }
 function finish(){
  console.log(action,'max link error mm',+(maxLengthError*1000).toFixed(4),
   'max flexion/toe change deg per frame',precision(maxDelta))
  assert(maxLengthError<.00005,'Limb segment length changed')
  assert(maxDelta<18,'Sudden change in flexion')
  if(action==='Walk'){
   console.log('  peak lateral elbow/knee bend deg',precision(maxSide))
   assert(maxSide<4,'Knee or elbow swings sideways on turn')
  }
 }
 return {sample,finish}
}
function test(anim){
 const {name,samplers,channels}=anim,times=acc[samplers[0].input],n=times.length-1
 const tracks=nodes.map(()=>({}))
 let seam=0;
 for(let {target:{node,path},sampler:i} of channels){
  let j=skin.joints.indexOf(node),s=samplers[i],values=acc[s.output],w=path==='rotation'?4:3;
  assert(j>=0&&s.input===samplers[0].input&&s.interpolation==='LINEAR'&&values.length===(n+1)*w&&!(path in tracks[j]))
  tracks[j][path]=values
  for(let k=0;k<w;k++)seam=max(seam,abs(values[k]-values[n*w+k]))
 }
 assert(channels.length===nodes.length*3&&times.every((t,i)=>abs(30*t-i)<.00001))
 assert(seam<.00001)
 const legs=limbAudit(name),feetFrames=[]
 let peakStretch=1,at,peakCount=0,below=0,biteHeight=0,headMin=1,high=0,angle=0
 const hits=[1,1],seenDrops=new Set()
 for(let f=0;f<=n;f++){
  apply(f,tracks)
  legs.sample(f)
  deform(body)
  feetFrames.push(limbs.map(feet))
  let count=0
  for(let i=0;i<edges.length;i+=3){
   const a=edges[i],b=edges[i+1],r=squared(out,a,b)*edges[i+2]
   if(r>4)count++
   if(r>peakStretch){peakStretch=r;at=[f,[v[a],v[a+1],v[a+2]].map(mm)]}
  }
  peakCount=max(peakCount,count)
  const head=transform[names.indexOf('Head')]
  headMin=min(headMin,head[13]);high=max(high,head[13]);angle=max(angle,abs(head[1]))
  for(let i=1;i<out.length;i+=3)below=min(below,out[i])
  for(const item of [grass,drops]){
   deform(item)
   for(let i=1;i<item.out.length;i+=3)assert(item.out[i]>-.001,name+' prop below ground at '+f)
  }
  for(let j=names.indexOf('Grass');j<names.length;j++){
    const m=transform[j],scale=hypot(m[0],m[1],m[2])
    if(scale<.001)continue
    if(names[j].startsWith('Drop')){
     assert.equal(name,'Shake');seenDrops.add(j)
    }else{
     assert.equal(name,'Eat')
     if(names[j]==='Bite')biteHeight=max(biteHeight,m[13])
    }
  }
  if(name==='Eat'){
   const k=f<n/2?0:1
   for(const i of lips){
    const x=out[i],z=out[i+2]-.509
    if(hypot(x,z)<.116)hits[k]=min(hits[k],out[i+1])
   }
  }
 }
 legs.finish()
 const levels=limbs.map((_,k)=>{const a=feetFrames.map(r=>r[k][1]);return [mm(min(...a)),mm(max(...a))]})
 console.log(name,n+1,'frames, sole min/max mm',levels,'body min Y',mm(below),'head range',mm(headMin),mm(high),'roll',precision(angle))
 console.log('  peak edge ratio',precision(sqrt(peakStretch)),at,'max count >2x',peakCount,'of',edges.length/3)
 assert(below>-.001,'Body below floor')
 if(name==='Walk'){
  const stance=drift(feetFrames,n)
  console.log('  ground frames, drift and max delta mm',stance)
  assert(stance.every(([frames,d])=>frames>=n*.5&&frames<n&&d<1),'Lost stance or sliding')
  assert(feetFrames.every(row=>row.filter(p=>p[1]<=.0015).length>=2),'Lost support on turn')
 }else{
  assert(feetFrames.every(row=>row.every(([x,y,z],i)=>{
   let start=feetFrames[0][i]
   return y<.0015 && hypot(x-start[0],z-start[2])<.001
  })),'Feet move in place')
 }
 if(name==='Eat'){
  console.log('  muzzle in grass mm',hits.map(mm),'bite raised to mm',mm(biteHeight))
  assert(hits.every(x=>x<.16)&&biteHeight>.32,'Missing feeding contact or bite')
 }
 if(name==='Shake')assert(seenDrops.size===10&&angle>.20,'No visible shake or droplets')
}
for(const anim of doc.animations)if(!process.argv[3]||anim.name===process.argv[3])test(anim)
