import {roomMap, type Point3} from './ar-room'

const speciesIndex={raccoon:0,caracal:1,capybara:2}
export type Species=keyof typeof speciesIndex
export function roam(species:Species,origin:Point3,initial:number) {
  const map=roomMap(origin,speciesIndex[species],initial)
  const {api,state}=map.core
  const pose={get x(){return state[0]},get z(){return state[1]},get yaw(){return state[2]}}
  return {
    observe:map.update, pose, mask:map.mask,
    prepare(dt:number,walk:boolean){
      const tempo=api.prepare(dt,Number(walk))
      return {idle:tempo===0,tempo:tempo||1}
    },
    advance:api.advance,
    get curve(){return state[3]},get look(){return state[4]},
    get turning(){return state[5]===1},get needsSpace(){return state[6]===1},
    get ready(){return state[7]===1},get width(){return state[8]},get front(){return state[9]},
  }
}
