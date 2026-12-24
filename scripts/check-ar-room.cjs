'use strict';
// node --test scripts/check-ar-room.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {buildSync}=require('esbuild');
const root=path.join(__dirname,'..');
const bundle=buildSync({
  stdin:{contents:`export {roomMap,readDepth} from './src/ar-room';
    export {roam} from './src/ar-roam';
    export {skeleton,parse} from './src/ar-raccoon-rig';`,resolveDir:root},
  bundle:true,format:'esm',write:false
}).outputFiles[0].contents;
const api=import('data:text/javascript;base64,'+Buffer.from(bundle).toString('base64'));
const origin={x:0,y:0,z:0};
const rect=(a,b,c,d)=>[a,b,c,b,c,d,a,d];
const square=r=>({floor:rect(-r,-r,r,r),walls:[],furniture:[]});
const camera={
  projection:[1,0,0,0,0,1,0,0,0,0,-1.001,-1,0,0,-.06,0],
  view:[1,0,0,0,0,1,0,0,0,0,1,0,0,-1,-2,1],eye:[0,1,2]
};
function depthAt(rows,mm=1200){
  const w=64,h=64,buf=Buffer.alloc(w*h*2);
  for(const [x,y] of rows)buf.writeUInt16LE(mm,2*(x+y*w));
  return {w,h,mm:buf.toString('base64')};
}

test('world coordinates, partial occluders, a table and a vertical wall',async()=>{
  const {roomMap}=await api;
  const offset={x:5,y:-1,z:-2};
  const m=roomMap(offset);
  m.update({room:{floor:rect(2,-5,8,1),walls:[4,-4,4,0,-1,1],
    furniture:[[-.2,...rect(5.5,-2,6.5,-1)]]}},offset,0);
  assert.equal(m.mask.triangles.length,36);
  assert.equal(m.clearance(-1,0),0);
  assert.equal(m.clearance(1,.5),0);
  assert.ok(m.clearance(0,0)>.32);
  assert.equal(m.clearance(3.2,0),0);
  m.update({},offset,1900);
  assert.equal(m.clearance(0,0),0);
  assert.equal(m.mask.triangles.length,0);
});

test('screen depth -> room, single outlier, stale mask, obstacle removal',async()=>{
  const {roomMap,readDepth}=await api;
  const m=roomMap(origin);
  const post=depthAt([[31,46],[32,46],[31,47],[32,47],[31,48],[32,48]]);
  assert.equal(readDepth(post).mm[31+46*64],1200);
  for(const mm of ['@','!!!!','AAAA',post.mm.slice(1)])assert.equal(readDepth({...post,mm}),undefined);
  m.update({...camera,room:square(3),depth:depthAt([[32,46]])},origin,0);
  assert.ok(m.clearance(0,.8)>.7);
  m.update({...camera,depth:post},origin,110);
  assert.equal(m.clearance(0,.8),0);
  assert.ok(m.clearance(0,-.8)>.6);
  assert.ok(m.mask.depth);
  m.update({...camera,eye:[.2,1,2]},origin,150);
  assert.equal(m.mask.depth,undefined);
  // A floor pixel at this same world position clears the obstacle early.
  m.update({...camera,depth:depthAt([[31,58],[32,58]])},origin,220);
  m.update({...camera},origin,900);
  assert.equal(m.mask.depth,undefined);
  assert.ok(m.clearance(0,.8)>.7);
});

test('rotated and translated camera projects a depth obstacle to the correct side',async()=>{
  const {roomMap}=await api;
  const m=roomMap(origin);
  const frame={...camera,view:[0,0,1,0,0,1,0,0,-1,0,0,0,0,-1,-2,1],eye:[2,1,0]};
  m.update({...frame,room:square(3),depth:depthAt([[31,46],[32,46],[31,47],[32,47]])},origin,0);
  assert.equal(m.clearance(.8,0),0);
  assert.ok(m.clearance(-.8,0)>.7);
});

for (const species of ['raccoon','caracal','capybara']) {
  // Exercise the same gait blend and actual stride lengths as the app.
  let model;
  async function simulate(roomAt,seconds,inspect,rate=24){
    const {parse,roam,skeleton}=await api;
    if(!model){
      const f=fs.readFileSync(path.join(root,'public/demo/assets/ar',species+'.glb'));
      model=parse(f.buffer.slice(f.byteOffset,f.byteOffset+f.length));
    }
    const rig=skeleton(model),walk=roam(species,origin,0);
    rig.play('Idle',false);rig.advance(0);
    const dt=1/rate;
    let still=true,total=0,stops=0,turns=0,prior=false;
    for(let i=0;i<seconds*rate;i++){
      const time=i*dt, prev={...walk.pose};
      walk.observe(i%Math.round(rate/3)===0?{room:roomAt(time)}:{},origin,time*1000);
      // The confirmed suggestion is the first visible stance. Distance begins
      // here, including the first animated frame, not at the rejected hit.
      if(i===0)Object.assign(prev,walk.pose);
      const step=walk.prepare(dt,true);
      if(still!==(step.idle||walk.turning)){
        still=step.idle||walk.turning;
        rig.play(still?'Idle':'Walk',true);
        if(still)stops++;
      }
      rig.advance(dt*step.tempo,walk.look);
      walk.advance(rig.travel);
      const p=walk.pose;
      const d=Math.hypot(p.x-prev.x,p.z-prev.z);
      const delta=Math.atan2(Math.sin(p.yaw-prev.yaw),Math.cos(p.yaw-prev.yaw));
      assert.ok(d<=dt*.43 && (i===0||Math.abs(delta)<dt*1.65),'discontinuous route');
      if(walk.turning&&!prior)turns++;
      prior=walk.turning;
      total+=d;
      inspect?.(walk,time,d);
      if(i%rate===0)assert.ok(rig.palette.every(Number.isFinite));
    }
    return {total,stops,turns};
  }
  test(species+' avoids furniture and a wall while staying on the mapped floor',async()=>{
    const r={...square(2.6),furniture:[[.73,...rect(-.42,1.25,.42,1.91)]],walls:[-1,-1.3,1,-1.3,0,2]};
    const {total,stops}=await simulate(()=>r,36,({pose:{x,z}})=>{
      assert.ok(Math.max(Math.abs(x),Math.abs(z))<2.5);
      assert.ok(Math.abs(x)>.54||z<1.13||z>2.03);
      assert.ok(Math.abs(x)>1.11||Math.abs(z+1.3)>.11);
    });
    assert.ok(total>4,'walked '+total);
    assert.ok(stops>0);
  });
  test(species+' has space to turn at a suggested spot near a long edge',async()=>{
    const r={...square(2),floor:rect(-.05,-2,2,2)}
    const {total}=await simulate(()=>r,30,undefined,30)
    assert.ok(total>3,'walked '+total)
  });
  test(species+' keeps avoiding a table outside view for thirty seconds',async()=>{
    const r={...square(3),furniture:[[.75,...rect(-1.6,1.1,1.6,1.9)]]}
    const {total}=await simulate(t=>t<.3?r:square(3),30,({pose:{x,z}})=>{
      assert.ok(Math.abs(x)>1.6||z<1.1||z>1.9)
    },30)
    assert.ok(total>3)
  });
  test(species+' brakes, turns in a small room and keeps walking',async()=>{
    const {total,turns,stops}=await simulate(()=>square(1),32,({pose:p})=>{
      assert.ok(Math.max(Math.abs(p.x),Math.abs(p.z))<.88);
    },30);
    assert.ok(total>1.3,'walked '+total);
    assert.ok(turns>=1||stops>=2);
  });
  test(species+' waits for a new scan and resumes without teleporting',async()=>{
    let waited=false,back=0;
    await simulate(t=>square(t>=3&&t<7?.22:2),12,(walk,t,d)=>{
      if(t>5&&t<7){assert.equal(d,0);waited||=walk.needsSpace;}
      if(t>8)back+=d;
    });
    assert.ok(waited&&back>.35);
  });
}

test('obstacle IDs survive misses and reorder, but expire without new evidence',async()=>{
  const {roomMap}=await api
  const m=roomMap(origin), blank=square(3)
  const items=Array.from({length:9},(_,i)=>[.8,...rect(-.17,.35+i*.26,.17,.55+i*.26)])
  const ids=items.map((_,i)=>i+1)
  m.update({room:{...blank,furniture:items,furnitureIds:ids}},origin,0)
  m.update({room:{...blank,furniture:items.reverse(),furnitureIds:ids.reverse()}},origin,350)
  for(const ms of [700,1050,1400]){
    m.update({room:blank},origin,ms)
    assert.equal(m.mask.triangles.length,9*18)
    assert.equal(m.clearance(0,.44),0)
  }
  m.update({room:blank},origin,2100)
  assert.equal(m.mask.triangles.length,0)
  assert.equal(m.clearance(0,.44),0)
  m.update({room:blank},origin,31000)
  assert.ok(m.clearance(0,.44)>1)
})

test('retain exact triangular contour and discard stale or rotating depth',async()=>{
  const {roomMap}=await api
  const m=roomMap(origin)
  const wall=[-1,0,1,1,0,1,1,2,1]
  const depth=depthAt([[31,46],[32,46],[31,47],[32,47]])
  m.update({...camera,room:{...square(3),wallPolygons:[wall]},depth:{...depth,ageMs:300}},origin,0)
  assert.deepEqual([...m.mask.triangles],wall)
  assert.equal(m.mask.depth,undefined)
  m.update({...camera,depth},origin,110)
  assert.ok(m.mask.depth)
  const a=5*Math.PI/180,c=Math.cos(a),s=Math.sin(a)
  m.update({...camera,view:[c,0,s,0,0,1,0,0,-s,0,c,0,0,-1,-2,1]},origin,200)
  assert.equal(m.mask.depth,undefined)
})

for (const species of ['raccoon','caracal','capybara']) {
  test(species+' suggests a safe position near edge, refuses tiny patches, never silently relocates',async()=>{
    const {roam}=await api
    const m=roam(species,origin,0)
    m.observe({room:square(.18)},origin,0)
    assert.equal(m.ready,false)
    m.observe({room:{...square(2),floor:rect(-.05,-2,2,2)}},origin,350)
    assert.ok(m.ready&&m.pose.x>.15)
    const p={...m.pose}
    m.prepare(.03,true)
    m.observe({room:square(.15)},origin,700)
    m.advance(.01)
    assert.deepEqual({...m.pose},p)
    const other=roam(species,origin,0)
    other.observe({room:square(2)},origin,0)
    assert.equal(other.pose.x,0)
    assert.deepEqual({...m.pose},p)
  })
}

test('wall spans the whole collision band, thin obstacles between rows still block',async()=>{
  const {roomMap}=await api
  for(const wall of [
    [-1,-.2,0,1,-.2,0,1,2.4,0,-1,2.4,0],
    [0,-.2,-1,0,-.2,1,0,2.4,1,0,2.4,-1],
  ]){
    const m=roomMap(origin)
    m.update({room:{...square(3),wallPolygons:[wall]}},origin,0)
    assert.equal(m.clearance(0,0),0)
  }
  const m=roomMap(origin)
  m.update({room:{...square(2),furniture:[[.6,...rect(-1,.01,1,.07)]]}},origin,0)
  assert.equal(m.clearance(0,.04),0)
})

test('old depth after a quick turn and stop is rejected, repeated anchor adjustments clear old depth cells',async()=>{
  const {roomMap}=await api
  const m=roomMap(origin)
  const depth=depthAt([[31,46],[32,46],[31,47],[32,47]])
  const c=Math.cos(.21),s=Math.sin(.21)
  const prev={...camera,view:[c,0,s,0,0,1,0,0,-s,0,c,0,0,-1,-2,1]}
  m.update({...prev,room:square(3)},origin,1000)
  m.update(camera,origin,1033)
  m.update({...camera,depth:{...depth,ageMs:66}},origin,1066)
  assert.equal(m.mask.depth,undefined)
  assert.ok(m.clearance(0,.8)>.7)
  m.update({...camera,depth:{...depth,ageMs:66}},origin,1100)
  assert.equal(m.clearance(0,.8),0)
  for(let i=1;i<=5;i++)m.update(camera,{x:.02*i,y:0,z:0},1110+10*i)
  assert.ok(m.clearance(0,.8)>.7)
})
