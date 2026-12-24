// Standalone caracal rig audit. Values marked mm are geometric distances in millimetres.
const fs=require('node:fs'),assert=require('node:assert/strict')
const b=fs.readFileSync(process.argv[2]||'models/caracal-godot/caracal.glb')
assert.equal(b.toString('ascii',0,4),'glTF');assert.equal(b.readUInt32LE(4),2);assert.equal(b.readUInt32LE(8),b.length)
const offset=28+b.readUInt32LE(12),doc=JSON.parse(b.toString('utf8',20,offset-8))
assert.equal(doc.buffers[0].byteLength,b.length-offset)
const {min,max,sqrt,cos,sin,abs,hypot}=Math
const precision=x=>+Number(x).toFixed(2),mm=x=>precision(x*1000),time=i=>precision(i/30)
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
const yarn=names.indexOf('Yarn'),meal=names.indexOf('Meal')
const surfaces=doc.meshes[0].primitives.map((m,i)=>{
 const {POSITION:p,JOINTS_0:j,WEIGHTS_0:w}=m.attributes, v=acc[p],joint=acc[j],weight=acc[w],tri=acc[m.indices]
 assert(joint.length===weight.length&&v.length/3===weight.length/4&&tri.length%3===0)
 assert(joint.every(q=>q<43));assert(tri.every(q=>3*q<v.length))
 for(let a=0;a<joint.length;a+=4)assert(abs(weight[a]+weight[a+1]+weight[a+2]+weight[a+3]-1)<.0002)
 return {v,joint,weight,tri,out:new Float64Array(v.length),roots:m.extras?.animalParkFur}
})
const body=surfaces[0],fur=surfaces[3]
const roots=fur?.roots?view(fur.roots.bufferView):null
const {v,tri,out}=body
assert.deepEqual(surfaces.map(m=>m.tri.length/3),[200000,2560,3264,33624,26848],'Caracal triangles per surface')
assert(tri instanceof Uint32Array&&tri.some(i=>i>65535),'Expected 32-bit body indices')
assert.equal(new Set(tri).size,v.length/3,'Unreferenced body vertices')
const {NORMAL:normal,TEXCOORD_0:uv}=doc.meshes[0].primitives[0].attributes
assert(acc[normal].length===v.length&&acc[uv].length===2*v.length/3,'Body normals or UVs missing')
// Weld UV seams by position. Each body edge must occur in both directions exactly once.
function checkBodyEdges(){
 const points=new Map(),edges=new Map(),weld=new Uint32Array(v.length/3)
 for(let i=0;i<v.length;i+=3){
  const key=v[i]+','+v[i+1]+','+v[i+2]
  if(!points.has(key))points.set(key,points.size)
  weld[i/3]=points.get(key)
 }
 for(let i=0;i<tri.length;i++){
  const a=weld[tri[i]],b=weld[tri[i%3===2?i-2:i+1]],key=min(a,b)*points.size+max(a,b)
  const sign=a<b?1:-1,previous=edges.get(key)
  assert(a!==b&&(previous===undefined||previous===-sign),'Collapsed, reversed or overlapping body edge')
  edges.set(key,previous===undefined?sign:0)
 }
 assert.equal(edges.size,tri.length/2,'Open body seam')
 assert.equal(points.size-edges.size+tri.length/3,2,'Body topology changed')
}
checkBodyEdges()
// Upper envelope of the actual food triangles over a 0.5 mm grid, in the rigid meal bone frame.
const gridsize=400,step=.0005,food=new Float64Array(gridsize*gridsize)
for(const m of surfaces){
 for(let p=0;p<m.tri.length;p+=3){
  let a=m.tri[p],b=m.tri[p+1],c=m.tri[p+2]
  if(m.joint[4*a]!==meal)continue
  a*=3;b*=3;c*=3
  const p0=m.v,X=p0[a]/step+200,Z=p0[a+2]/step+200,dx=(p0[b]-p0[a])/step,dz=(p0[b+2]-p0[a+2])/step,ex=(p0[c]-p0[a])/step,ez=(p0[c+2]-p0[a+2])/step
  const det=dx*ez-ex*dz
  if(abs(det)<1e-8)continue
  for(let i=max(0,Math.ceil(X+min(0,dx,ex)));i<=min(399,X+max(0,dx,ex));i++)
  for(let j=max(0,Math.ceil(Z+min(0,dz,ez)));j<=min(399,Z+max(0,dz,ez));j++){
   const u=((i-X)*ez-(j-Z)*ex)/det,v=((j-Z)*dx-(i-X)*dz)/det
   if(u<0||v<0||u+v>1)continue
   food[j*gridsize+i]=max(food[j*gridsize+i],p0[a+1]*(1-u-v)+p0[b+1]*u+p0[c+1]*v)
  }
 }
}
const prop=new Set([yarn,meal])
const limbs=['ForeDigits.L','ForeDigits.R','HindDigits.L','HindDigits.R'].map(name=>({name,verts:[],pad:[],floor:1}))
let muzzle=[],jaw=[],kibble=[],ballR=0,mealTop=0
for(let mesh of surfaces){
 for(let i=0;i<mesh.v.length;i+=3){
 let j=4*i/3,idx=mesh.joint[j],x=mesh.v[i],y=mesh.v[i+1],z=mesh.v[i+2];
 if(idx===yarn){ballR=max(ballR,hypot(x,y,z));continue}
 if(idx===meal){if(hypot(x,z)<.065)mealTop=max(mealTop,y);continue}
 if(mesh!==body)continue;
 if(y<.066){let foot=limbs[(x>0?0:1)+(z<0?2:0)];foot.verts.push(i);foot.floor=min(foot.floor,y)}
 if(y>.315&&z>.25&&abs(x)<.071)muzzle.push(i)
 for(let k=0;k<4;k++)if(mesh.weight[j+k]>.25&&names[mesh.joint[j+k]]==='Jaw')jaw.push(i)
 }
}
for(let foot of limbs){foot.pad=foot.verts.filter(i=>v[i+1]<foot.floor+.003);assert(foot.pad.length)}
console.log('vertices',surfaces.map(m=>m.v.length/3),'bodyTriangles',tri.length/3,'triangles',surfaces.reduce((s,m)=>s+m.tri.length/3,0),'tufts',fur?.roots?.count||0,'ballRadius',mm(ballR),'bowlTop',mm(mealTop),'mm')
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
 if(seen.has(k)||prop.has(body.joint[4*a])||prop.has(body.joint[4*b]))continue;
 seen.add(k);const l=squared(v,3*a,3*b);
 if(l>.000001)edges.push(3*a,3*b,1/l)
}
const anchors=[]
assert(roots&&fur.roots.recordBytes===16&&roots.length===fur.roots.count*16,'Invalid fur records')
let assigned=0
for(let k=0;k<roots.length;k+=16){
 let t=roots.readUInt32LE(k)*3,i=roots.readUInt32LE(k+4)*3
 const u=roots.readUInt16LE(k+10)/65535,v=roots.readUInt16LE(k+12)/65535
 const count=roots.readUInt16LE(k+8)
 assert(t+2<tri.length&&u+v<=1.0000001&&i===assigned*3&&(count===4||count===6),'Invalid fur attachment '+k/16)
 assigned+=count
 anchors.push(i,tri[t]*3,tri[t+1]*3,tri[t+2]*3,1-u-v,u,v)
}
assert.equal(assigned*3,fur.v.length,'Unmatched fur vertices')
function furDist(i,a,b,c,A,B,C){const h=fur.out;let s=0;for(let j=0;j<3;j++){const f=(h[i+j]+h[i+j+3])*.5-out[a+j]*A-out[b+j]*B-out[c+j]*C;s+=f*f}return s}
function feet(foot){
 let floor=1,x=0,z=0;
 for(let i of foot.verts)floor=min(floor,out[i+1]);
 for(let i of foot.pad){x+=out[i];z+=out[i+2]}
 return [x/foot.pad.length,floor,z/foot.pad.length]
}
function drift(clip,n){
 let stats=[]
 const radius=+(process.env.RADIUS||doc.asset.extras.turnRadius||.61),stride=+(process.env.STRIDE||doc.asset.extras.stride||.4)
 for(let [k,limb] of limbs.entries()){
  let last,ms=0,M=0,dist=0,longest=0,points=[],run=0
  for(let i=0;i<n*2;i++){
   let [x,y,z]=clip[i%n][k],a=i/n*stride/radius
   let xw=(radius+x)*cos(a)-z*sin(a),zw=(radius+x)*sin(a)+z*cos(a)
   if(y<=.0015){
    if(last){
     let s=hypot(last[0]-xw,last[1]-zw)
     ms=max(s,ms);dist+=s;longest=max(longest,dist)
     for(let q of points)M=max(M,hypot(q[0]-xw,q[1]-zw))
    }
    last=[xw,zw];points.push(last)
   }else{last=null;dist=0;points=[]}
  }
  stats.push([clip.slice(0,n).filter(row=>row[k][1]<=.0015).length,mm(M),mm(ms)])
 }
 return stats
}
function gaps(verts,m,r){
 let d=99,at=[]
 for(let i of verts){
 let x=out[i]-m[12],y=out[i+1]-m[13],z=out[i+2]-m[14],p=hypot(x,y,z)-r
 if(p<d){d=p;at=[x,y,z].map(mm)}
 }
 return [d,...at]
}
assert.deepEqual(doc.animations.map(a=>a.name).sort(),['Eat','Play','Walk'])
assert(!process.argv[3] || doc.animations.some(a=>a.name===process.argv[3]), 'Unknown animation')
assert.equal(anchors.length/7,15713,'Fur attachment count')
// Regression guard for the feeding and play rigs. These limits describe
// this animation, not anatomical measurements of a live animal.
function checkNeck(name,tracks,n){
 if(name!=='Eat' && name!=='Play')return
 let error=0, earDelta=0, lean=0, relative=0
 const idx=bone=>names.indexOf(bone)
 for(const bone of ['Neck','Head']){
  const j=idx(bone),{translation:T,rotation:R}=tracks[j],rest=hypot(...nodes[j].translation)
  for(let f=0;f<=n;f++){
   error=max(error,abs(rest-hypot(T[3*f],T[3*f+1],T[3*f+2])))
   relative=max(relative,2*Math.acos(min(1,abs(R[f*4+3]))))
  }
 }
 const left=tracks[idx('Ear.L')].rotation,right=tracks[idx('Ear.R')].rotation
 for(let f=0;f<=n;f++){
  // The rotations around X should differ as each ear changes direction.
  earDelta=max(earDelta,abs(left[4*f]-right[4*f]))
  lean=max(lean,abs(left[4*f]),abs(right[4*f]))
 }
 console.log(name,'neck length deviation mm',mm(error),'largest local rotation deg',precision(relative*180/Math.PI))
 assert(error<.0001,'Cervical segments change length')
 if(name==='Eat')assert(relative<.25,'Excessive rotation between neighbouring neck joints')
 assert(earDelta>.01 && lean>.12,'Ears should adjust separately with head pitch')
}
// A 3D joint test alone misses silhouette overlap. Project the distal
// near-ear pencil against the shoulder in the visitor's default view.
// Yaw from ar-raccoon.ts, pitch and framing from ar-raccoon-renderer.ts.
function earSilhouette(){
 const tips=surfaces[2],pencil=[],shoulder=[],head=names.indexOf('Head')
 for(let i=0;i<tips.v.length;i+=3)if(tips.v[i]>0 && tips.v[i+1]>.667)pencil.push(i)
 for(let i=0;i<v.length;i+=3)if(v[i+1]>.295 && v[i+1]<.465 && v[i+2]>0 && v[i+2]<.215)shoulder.push(i)
 assert(pencil.length && shoulder.length,'Missing ear or shoulder samples')
 const c=cos(.646),s=sin(.646),cp=cos(.208),sp=sin(.208)
 const edge=new Float64Array(1201)
 let lift=0
 function project(p,i,tip){
  const x=p[i],y=p[i+1]-.31,z=p[i+2],along=s*x+c*z,depth=1.75-cp*along-sp*y
  const u=(x*c-z*s)/depth,row=600+Math.round(2000*(cp*(y+lift)-sp*along)/depth)
  if(!tip){edge[row]=min(edge[row],u);return}
  // Sample a narrow band around the projected hair to span vertex gaps.
  for(let k=-4;k<=4;k++)if(edge[row+k]<=u)return true
  return false
 }
 return frame=>{
  deform(tips)
  lift=min(.089,max(0,(.472-transform[head][13])*.281))
  edge.fill(Infinity)
  for(const i of shoulder)project(out,i,false)
  assert(!pencil.some(i=>project(tips.out,i,true)), 'Ear pencil crosses shoulder at frame '+frame)
 }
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
  assert(maxDelta<15,'Sudden change in flexion')
  if(action==='Walk'){
   console.log('  peak lateral elbow/knee bend deg',precision(maxSide))
   assert(maxSide<2,'Knee or elbow swings sideways on turn')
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
 checkNeck(name,tracks,n)
 const legs=limbAudit(name)
 const checkProfile=name==='Eat'?earSilhouette():null
 let abnormal=0,worst=0,frameWorst=0,maxJump=0,maxJumpFrame=-1,firstStep=0,endStep=0,previous=Float64Array.from(out)
 let problem=0,spikes=new Map()
 let maxR=0,covered=0,loose=0,sample=0,maxEdge=1,info,footage=[],hits=[],jawHits=[],gapDetail=[],radiusPeak=0
 for(let f=0;f<=n;f++){
  apply(f,tracks)
  legs.sample(f)
  deform(body)
  if(checkProfile)checkProfile(f)
  if(anchors.length) {
   deform(fur)
   for(let j=0;j<anchors.length;j+=7){
    const d=furDist(anchors[j],anchors[j+1],anchors[j+2],anchors[j+3],anchors[j+4],anchors[j+5],anchors[j+6])
    if(d>maxR){maxR=d;sample=f;problem=anchors[j+1]}
    if(d>1e-6)loose++
    covered++
   }
  }
  if(f>0){
   let jump=0;
   for(let p=0;p<out.length;p+=3){
    if(!roots&&prop.has(body.joint[4*p/3]))continue;
    const dx=out[p]-previous[p],dy=out[p+1]-previous[p+1],dz=out[p+2]-previous[p+2]
    jump=max(jump,dx*dx+dy*dy+dz*dz)
   }
   if(jump>maxJump){maxJump=jump;maxJumpFrame=f}
   if(f===1)firstStep=jump
   if(f===n)endStep=jump
  }
  previous.set(out)
  abnormal=0
  for(let i=0;i<edges.length;i+=3){
    let a=edges[i],b=edges[i+1],r=squared(out,a,b)*edges[i+2]
    if(r>4){
     abnormal++
     const key=(Math.floor(v[a+1]*12))+'~'+Math.floor(v[a+2]*12)
     if(!spikes.has(key)||spikes.get(key)[0]<r)spikes.set(key,[r,a,b,f])
    }
    if(r>maxEdge){maxEdge=r;info=[f,a/3,b/3,[v[a],v[a+1],v[a+2]].map(mm),mm(sqrt(1/edges[i+2])),mm(sqrt(r/edges[i+2]))]}
  }
  if(abnormal>worst){worst=abnormal;frameWorst=f}
  footage.push(limbs.map(feet))
  if(name==='Eat'){
   const m=transform[meal],scale=hypot(m[0],m[1],m[2])
   let scoop=(arr)=>{
    let d=99,p=[]
    for(let i of arr){
     const x=out[i]-m[12],z=out[i+2]-m[14],y=out[i+1]-m[13]
     const h=food[gridsize*(200+Math.round(z/(step*scale)))+200+Math.round(x/(step*scale))]||0
     let g=y-h*scale
     if(hypot(x,z)<.076*scale&&h>.032&&g<d){d=g;p=[x,y,z].map(mm)}
    }
    return [d,time(f),...p]
   }
   hits.push(scoop(muzzle));jawHits.push(scoop(jaw))
  }
  if(name==='Play'){
   const m=transform[yarn],r=ballR*hypot(m[0],m[1],m[2])
   let f1=gaps(limbs[0].verts,m,r),f2=gaps(limbs[1].verts,m,r)
   let a=f1[0]<f2[0]?f1:f2
   hits.push([a[0],time(f),a===f1?'L':'R',...a.slice(1)])
   if(abs(f-31)<=3||abs(f-121)<=3)gapDetail.push(mm(a[0]))
  }
 }
 legs.finish()
 console.log(name,n+1,'frames seam',seam,'maxStretch',precision(sqrt(maxEdge)),'[frame,v1,v2,restXYZmm,oldmm,newmm]',JSON.stringify(info))
 console.log('  worst count of edges >2x',worst,'of',edges.length/3,'frame',frameWorst,'step displacement mm peak/frame and seam in-out',mm(sqrt(maxJump)),maxJumpFrame,mm(sqrt(endStep)),mm(sqrt(firstStep)))
 if(anchors.length)console.log('  maxRootGap mm',mm(sqrt(maxR)),'frame',sample,'>1mm',loose,'of',covered)
 if(process.env.DETAIL){
  const pos=i=>[v[i],v[i+1],v[i+2]].map(mm)
  const weights=i=>Array.from(body.joint.subarray(i*4/3,i*4/3+4)).map((j,k)=>names[j]+' '+precision(body.weight[i*4/3+k])).filter(t=>!t.endsWith(' 0')).join('/')
  console.log('  worst root near',pos(problem))
  for(let [r,a,b,f] of [...spikes.values()].sort((a,b)=>b[0]-a[0]).slice(0,7)){
   console.log(' ',precision(sqrt(r))+'x',pos(a),'frame '+f,weights(a),'vs',weights(b))
  }
 }
 const extrema=limbs.map((_,k)=>{let ys=footage.map(f=>f[k][1]);return [mm(min(...ys)),mm(max(...ys))]})
 console.log('  min+max sole Y mm (FL FR HL HR)',JSON.stringify(extrema))
 assert(!loose && maxR<=1e-6,'Fur root separation over 1 mm')
 assert(extrema.every(([low])=>Math.abs(low)<.5),'Feet must reach the ground without sinking')
 if(name==='Walk'){
  const stance=drift(footage,n)
  console.log('  stance [ground frames,maxDriftMm,maxDeltaMm]',JSON.stringify(stance))
  assert(stance.every(([frames,d])=>frames>0 && frames<n && d<.5),'Walking contact or foot slide')
 }
 if(name==='Play'||name==='Eat')assert(hits.length>0,'Missing prop contact data')
 if(hits.length){
 const closest=a=>[a.slice(0,n/2),a.slice(n/2)].map(b=>{let [d,...rest]=b.sort((x,y)=>x[0]-y[0])[0];return [d>10?'no overlap':mm(d),...rest]})
 console.log('  minGap [mm,time,sample mm relative to prop]',JSON.stringify(closest(hits)))
 if(jawHits.length)console.log('  jaw minGap',JSON.stringify(closest(jawHits)))
 if(name==='Eat')assert(jawHits.length && closest(jawHits).every(([d])=>Math.abs(d)<3),'Jaw outside feeding range')
 if(name==='Play')assert(closest(hits).every(([d])=>Math.abs(d)<2),'Paws missed the ball')
 if(gapDetail.length)console.log('  distance to yarn (frames 28-34 & 118-124)',gapDetail.join(','))
 }
}
for(const a of doc.animations)if(!process.argv[3]||process.argv[3]===a.name)test(a)
