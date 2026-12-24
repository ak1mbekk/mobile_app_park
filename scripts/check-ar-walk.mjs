// Sample the shipped rigs at 120 Hz, including the loop boundary and
// transitions. All lengths checked here are in metres, before projection.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {parse,skeleton} from '../src/ar-raccoon-rig.ts';

const range=a=>Math.max(...a)-Math.min(...a);
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
for(const name of ['raccoon','caracal','capybara']){
  const file='public/demo/assets/ar/'+name+'.glb';
  const buf=fs.readFileSync(process.env.APREPO?path.join(process.env.APREPO,file):new URL('../'+file,import.meta.url));
  const data=parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.length));
  const rig=skeleton(data),skin=data.model.skins[0],inverse=data.floats(skin.inverseBindMatrices);
  const names=skin.joints.map(i=>data.model.nodes[i].name);
  const origins=names.map((_,k)=>{
    const b=inverse.subarray(k*16,k*16+16);
    return [0,1,2].map(c=>-b[c*4]*b[12]-b[c*4+1]*b[13]-b[c*4+2]*b[14]);
  });
  const point=key=>{
    const i=names.indexOf(key),b=rig.palette.subarray(i*16);
    const [x,y,z]=origins[i];
    return [0,1,2].map(j=>x*b[j]+y*b[j+4]+z*b[j+8]+b[j+12]);
  };
  const walk=data.model.animations.find(c=>c.name==='Walk');
  const duration=data.floats(walk.samplers[0].input).at(-1);
  const frames=Math.round(duration*120);
  const dt=duration/frames;
  const samples=[];
  let travel=0;
  rig.play('Walk',false);
  for(let i=0;i<frames*2;i++){
    rig.advance(i?dt:0);
    travel+=rig.travel;
    assert(rig.palette.every(Number.isFinite)&&rig.stridePose.every(Number.isFinite));
    const label=name+' sample '+i;
    if(i>=frames){
      const prev=samples[i-frames];
      assert(prev.palette.every((v,k)=>Math.abs(rig.palette[k]-v)<1e-5),label+' pose drift');
      assert(prev.motion.every((v,k)=>Math.abs(rig.stridePose[k]-v)<1e-5),label+' tissue drift');
      continue;
    }
    const heights=[1,4,7,10].map(k=>rig.points[k]);
    const stance=data.caracal?.021:data.capybara?.022:.015;
    assert(heights.filter(y=>y<stance).length>=2,label+' insufficient support');
    samples.push({
      palette:rig.palette.slice(),motion:rig.stridePose.slice(),heights,
      front:point('Chest'),back:point('Pelvis'),head:point('Head'),
      shoulder:point('ForeUpper.L'),hip:point('HindUpper.L'),
    });
  }
  assert(Math.abs(travel-(2-1/frames)*data.stride)<1e-5);
  for(const [joint,key,foot] of [['Chest','front',0],['Pelvis','back',2]]){
    const lifted=side=>samples.filter(s=>s.heights[foot+side]>.035).map(s=>s[key][0]);
    const dx=mean(lifted(1))-mean(lifted(0));
    // Crossing the midline towards the airborne limb is a phase error.
    assert(dx>(data.capybara?.025:.014),name+' wrong weight transfer at '+joint);
    const span=range(samples.map(s=>s[key][1]));
    assert(span>.006&&span<.023,name+' vertical excursion '+joint);
    const roll=range(samples.map(s=>s.palette[16*names.indexOf(joint)+1]));
    assert(roll>.045&&roll<.155,name+' roll '+joint);
    const lead=foot===0?'shoulder':'hip';
    const z=range(samples.map(s=>s[lead][2]-s[key][2]));
    if(foot===0)assert(z>.027&&z<.14,name+' missing shoulder glide');
    assert(range(samples.map(s=>s.motion[foot*4]))>1.92);
    for(const s of samples){
      const l=s.motion[foot*4+1],r=s.motion[foot*4+5];
      assert(l>=0&&r>=0&&l+r>.04,'Missing load');
      assert(!(s.heights[foot]>.035&&l>.01),'Loaded swinging limb');
    }
    console.log(name,joint,'support shift',Math.round(dx*1000),'mm, rise',Math.round(span*1000),'mm');
  }
  assert(range(samples.map(s=>s.head[1]))<range(samples.map(s=>s.front[1])),'Head bounce');
  for(const other of ['Idle',...data.model.animations.map(a=>a.name).filter(a=>a!=='Walk')]){
    for(const fraction of [.02,.30,.71]){
      rig.play('Walk',false);rig.advance(duration*fraction);
      rig.play(other,true);
      for(let i=0;i<114;i++){
        rig.advance(dt);
        assert(rig.palette.every(Number.isFinite)&&rig.stridePose.every(Number.isFinite));
      }
      assert.equal(rig.gait,0);
      assert(rig.stridePose.every(x=>x===0),'Walk still affects '+other);
      rig.play('Walk',true);
      for(let i=0;i<256;i++){
        rig.advance(dt);
        assert(rig.palette.every(Number.isFinite)&&rig.stridePose.every(Number.isFinite));
      }
      assert.equal(rig.gait,1);
    }
  }
}
