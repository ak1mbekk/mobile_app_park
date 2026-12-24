import {arCore} from './ar-core'
// All scene input uses metres, Y up. Only the depth image is in screen
// coordinates. A map lives for one placement, never across camera sessions.
export type Point3 = {x:number; y:number; z:number}
export type RoomPacket = {floor:number[]; walls:number[]; furniture:number[][]; wallPolygons?:number[][]; wallIds?:number[]; furnitureIds?:number[]}
export type DepthPacket = {w:number; h:number; mm:string; ageMs?:number}
export type RoomFrame = {
  projection:number[]; view:number[]; eye:number[]
  room?:RoomPacket; depth?:DepthPacket
}
type Depth = {w:number; h:number; mm:Uint16Array}
export type Occlusion = {depth?:Depth; triangles:Float32Array; viewProjection:Float32Array}

const min=Math.min, max=Math.max, abs=Math.abs
const valid=(v:unknown,n:number)=>Array.isArray(v)&&v.length<=n&&v.every(x=>Number.isFinite(x)&&abs(x)<1000)
const polygon=(p:number[])=>valid(p,128)&&p.length>=6&&p.length%2===0
const empty=new Float32Array(0)

// The bridge sends little-endian millimetres. Reject malformed or oversize
// packets locally so a missing optional sensor never closes the camera.
export function readDepth(packet:DepthPacket):Depth|undefined {
  const {w,h,mm}=packet
  if(!Number.isInteger(w)||!Number.isInteger(h)||min(w,h)<2||max(w,h)>128||
     typeof mm!=='string'||mm.length!==4*Math.ceil(w*h*2/3))return
  let bytes:string
  try {bytes=atob(mm)} catch {return}
  if(bytes.length!==w*h*2)return
  const pixels=new Uint16Array(w*h)
  for(let i=0;i<pixels.length;i++) pixels[i]=bytes.charCodeAt(2*i) | (bytes.charCodeAt(2*i+1)<<8)
  return {w,h,mm:pixels}
}

type Snapshot={view:number[];projection:number[];eye:number[];time:number;width:number;height:number}
function snapshot(f:RoomFrame,now:number):Snapshot|undefined{
  if(!valid(f.view,16)||f.view.length!==16||!valid(f.projection,16)||f.projection.length!==16||
    !valid(f.eye,3)||f.eye.length!==3||Math.min(abs(f.projection[0]),abs(f.projection[5]))<.1)return
  return {view:f.view.slice(),projection:f.projection.slice(),eye:f.eye.slice(),time:now,
    width:globalThis.innerWidth||390,height:globalThis.innerHeight||844}
}
function drift(prev:Snapshot,next:Snapshot,near:number){
  if(prev.width!==next.width||prev.height!==next.height)return Infinity
  const p=next.projection, q=prev.projection
  let sum=0
  for(let i=0;i<11;i++)if(i%4!==3)sum+=(prev.view[i]-next.view[i])**2
  // Frobenius norm of the relative rotation gives 2*sqrt(2)*sin(angle/2).
  const angle=2*Math.asin(min(1,Math.sqrt(sum/8)))
  const dx=next.eye[0]-prev.eye[0],dy=next.eye[1]-prev.eye[1],dz=next.eye[2]-prev.eye[2]
  const focal=max(abs(p[0])*next.width,abs(p[5])*next.height)/2
  return focal*(angle+Math.hypot(dx,dy,dz)/near)+
    max((abs(p[0]-q[0])+abs(p[8]-q[8]))*next.width,(abs(p[5]-q[5])+abs(p[9]-q[9]))*next.height)/2
}

export function roomMap(origin:Point3,species=0,yaw=0) {
  const core=arCore(species,yaw)
  const {api,vertices,pixels,camera}=core
  const mask:Occlusion={triangles:empty,viewProjection:new Float32Array(16)}
  let revision=0,stamp:Snapshot|undefined,near=.2
  const history:Snapshot[]=[]
  // Include all observed poses since exposure. A phone may have stopped
  // turning by the time the delayed sensor packet reaches the bridge.
  function aligned(current:Snapshot,age:number,range:number){
    if(age===0)return true
    let later=current
    for(let i=history.length-1;i>=0;i--){
      const sampled=history[i]
      const dt=later.time-sampled.time
      if(dt<=0)continue
      if(dt>120)return false
      const part=min(1,(later.time-current.time+age)/dt)
      if(drift(current,later,range)+part*drift(later,sampled,range)>3)return false
      if(sampled.time<=current.time-age)return true
      later=sampled
    }
    return false
  }
  function horizontal(poly:number[],y:number,id:number,offset:number){
    for(let i=offset,k=0;i<poly.length;i+=2){
      vertices[k++]=poly[i];vertices[k++]=y;vertices[k++]=poly[i+1]
    }
    api.surface(offset,id,(poly.length-offset)/2)
  }
  function surfaces(room:RoomPacket) {
    if(polygon(room.floor))horizontal(room.floor,origin.y,0,0)
    if(valid(room.walls,6*32)&&room.walls.length%6===0){
      for(let i=0;i<room.walls.length;i+=6){
        const [a,b,c,d,lo,hi]=room.walls.slice(i,i+6)
        if(hi<=lo||hi<origin.y||Math.hypot(c-a,d-b)>50)continue
        vertices.set([a,lo,b,c,lo,d,c,hi,d,a,hi,b])
        api.surface(2,0,4)
      }
    }
    if(Array.isArray(room.wallPolygons))for(const [i,p] of room.wallPolygons.slice(0,32).entries()){
      if(!valid(p,192)||p.length<9||p.length%3)continue
      vertices.set(p)
      api.surface(2,room.wallIds?.[i]||0,p.length/3)
    }
    if(Array.isArray(room.furniture))for(const [i,p] of room.furniture.slice(0,24).entries()){
      if(valid(p,129)&&p.length>=7&&p.length%2)horizontal(p,p[0],room.furnitureIds?.[i]||0,1)
    }
  }
  function update(frame:RoomFrame,anchor:Point3,now:number) {
    origin=anchor
    api.begin(now,anchor.x,anchor.y,anchor.z)
    if(frame.room)surfaces(frame.room)
    const current=snapshot(frame,now)
    const age=frame.depth?.ageMs??0
    if(stamp&&(!current||now-stamp.time>120||drift(stamp,current,near)>3)){
      mask.depth=stamp=undefined
    }
    if(frame.depth&&current&&Number.isFinite(age)&&age>=0&&age<=120){
      const depth=readDepth(frame.depth)
      if(depth){
        let closest=5000
        for(const z of depth.mm)if(z>=200&&z<closest)closest=z
        const range=closest*.001
        if(aligned(current,age,range)){
          pixels.set(depth.mm)
          camera.set(current.view);camera.set(current.projection,16);camera.set(current.eye,32)
          api.depth(depth.w,depth.h)
          mask.depth=depth;near=range
          stamp={...current,time:now-age}
        }
      }
    }
    if(current){
      history.push(current)
      while(history.length>32||(history.length>1&&history[1].time<now-120))history.shift()
    }else history.length=0
    const next=api.finish()
    if(revision!==next){revision=next;mask.triangles=core.triangles()}
  }
  return {update,clearance:api.clearance,core,mask,get revision(){return revision}}
}
