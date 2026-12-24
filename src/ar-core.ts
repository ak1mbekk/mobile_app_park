import {binary} from './ar-core.generated'
interface Api {
  memory:WebAssembly.Memory
  init(species:number,yaw:number):void
  buffer(kind:number):number
  begin(time:number,x:number,y:number,z:number):void
  surface(kind:number,id:number,vertices:number):void
  depth(w:number,h:number):void
  finish():number
  mesh_len():number
  clearance(x:number,z:number):number
  prepare(dt:number,walk:number):number
  advance(distance:number):void
}
let compiled:WebAssembly.Module|undefined
export function prepareCore(){
  return compiled??=new WebAssembly.Module(Uint8Array.from(atob(binary),c=>c.charCodeAt(0)))
}
// Share only the immutable program. Replacing a placement drops its entire
// grid, depth history, triangles and steering state together.
export function arCore(species:number,yaw:number) {
  const api=new WebAssembly.Instance(prepareCore(),{}).exports as unknown as Api
  api.init(species,yaw)
  const memory=api.memory.buffer
  const vertices=new Float32Array(memory,api.buffer(0),64*3)
  const pixels=new Uint16Array(memory,api.buffer(1),128*128)
  const camera=new Float32Array(memory,api.buffer(2),35)
  const state=new Float32Array(memory,api.buffer(4),10)
  const triangles=()=>new Float32Array(memory,api.buffer(3),api.mesh_len())
  return {api,vertices,pixels,camera,state,triangles}
}
