// Usage: node check-fur.cjs Caracal-Park.glb Caracal-Fur.glb
const fs=require('node:fs'),assert=require('node:assert/strict')
function read(name) {
  const b=fs.readFileSync(name);
  assert.equal(b.toString('ascii',0,4),'glTF')
  assert.equal(b.readUInt32LE(4),2)
  assert.equal(b.readUInt32LE(8),b.length)
  const offset=b.readUInt32LE(12)+28
  const gltf=JSON.parse(b.toString('utf8',20,offset-8))
  assert.equal(b.length-offset,gltf.buffers[0].byteLength)
  function view(i){
    const {byteOffset:o,byteLength:n}=gltf.bufferViews[i]
    assert.ok(o%4===0&&n+o<=b.length-offset)
    return b.subarray(offset+o,offset+o+n)
  }
  function access(i){
    const a=gltf.accessors[i],data=view(a.bufferView)
    const type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType]
    const value=new type(data.buffer,data.byteOffset,data.length/type.BYTES_PER_ELEMENT)
    assert.equal(value.length,a.count*({SCALAR:1,VEC2:2,VEC3:3})[a.type])
    assert(value.every(Number.isFinite))
    return value
  }
  const surfaces=gltf.meshes[0].primitives.map(p=>{
    const f=access(p.indices),v=access(p.attributes.POSITION)
    assert(f.every(x=>x<v.length/3))
    assert.equal(f.length%3,0)
    return {f,v,n:access(p.attributes.NORMAL),uv:p.attributes.TEXCOORD_0===undefined?null:access(p.attributes.TEXCOORD_0),root:p.extras?.animalParkFur}
  })
  return {surfaces,view}
}
const old=read(process.argv[2]||'Caracal-Park.glb')
const next=read(process.argv[3]||'Caracal-Fur.glb')
assert.equal(next.surfaces.length,4)
for(let i=0;i<3;i++){
  const a=old.surfaces[i],b=next.surfaces[i]
  for(const key of ['v','n','uv','f']){
    if(!a[key]){assert.equal(b[key],null);continue}
    assert.equal(a[key].length,b[key].length)
    assert(a[key].every((v,k)=>v===b[key][k]))
  }
}
const {f:tri,v:body}=next.surfaces[0],{v:verts,root,uv}=next.surfaces[3]
assert(uv.every(x=>x>=0&&x<=1))
const records=next.view(root.bufferView)
assert.equal(records.length,root.count*16)
let assigned=0,maximum=0
for(let offset=0;offset<records.length;offset+=16){
  const face=3*records.readUInt32LE(offset),first=records.readUInt32LE(offset+4)
  const count=records.readUInt16LE(offset+8)
  const u=records.readUInt16LE(offset+10)/65535,v=records.readUInt16LE(offset+12)/65535
  assert(u+v<=1.0000001&&first===assigned&&face<tri.length&&(count===4||count===6))
  let delta=[0,1,2].map(j=>{
    const skin=body[tri[face]*3+j]*(1-u-v)+body[tri[face+1]*3+j]*u+body[tri[face+2]*3+j]*v
    return (verts[3*first+j]+verts[3*first+3+j])/2-skin
  })
  let err=Math.hypot(...delta)
  maximum=Math.max(maximum,err)
  assert(err<.00067)
  assigned+=count
}
assert.equal(assigned,verts.length/3)
console.log({tufts:root.count,assigned,maxRootOffset:maximum,triangles:next.surfaces.map(s=>s.f.length/3)})
