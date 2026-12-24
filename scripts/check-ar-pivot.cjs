'use strict';
// node --test scripts/check-ar-pivot.cjs
const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {buildSync}=require('esbuild');
const root=path.join(__dirname,'..');
const bundle=buildSync({
  stdin:{contents:`export {pivotPose} from './src/ar-pivot';
    export {skeleton,parse} from './src/ar-raccoon-rig';`,resolveDir:root},
  bundle:true,format:'esm',write:false
}).outputFiles[0].contents;
const api=import('data:text/javascript;base64,'+Buffer.from(bundle).toString('base64'));

// Measure the rendered digit joint, independently of its contact shadow.
function jointProbe(data,name) {
  const skin=data.model.skins[0],ib=data.floats(skin.inverseBindMatrices);
  const k=16*skin.joints.findIndex(j=>data.model.nodes[j].name===name);
  assert.ok(k>=0,name);
  const [x,y,z]=[k,k+4,k+8].map(i=>-ib[i]*ib[k+12]-ib[i+1]*ib[k+13]-ib[i+2]*ib[k+14]);
  return palette=>[k,k+1,k+2].map(i=>palette[i]*x+palette[i+4]*y+palette[i+8]*z+palette[i+12]);
}

for(const name of ['raccoon','caracal','capybara']){
  test(name+' alternates steps while planted digits and shadows remain in place',async()=>{
    const {parse,skeleton,pivotPose}=await api;
    const bytes=fs.readFileSync(path.join(root,'public/demo/assets/ar/'+name+'.glb'));
    const data=parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    const probe=['ForeDigits.L','ForeDigits.R','HindDigits.L','HindDigits.R'].map(n=>jointProbe(data,n));
    const threshold=data.capybara?.022:data.caracal?.020:.016;
    const rig=skeleton(data),solver=pivotPose(data);
    for(const fps of [24,30,60])for(const direction of [-1,1]){
      const dt=1/fps,base=direction*2.85,ground={time:0,pivotX:2.1,pivotZ:-1.3,pivoting:false};
      const prev=[],lifted=new Set();
      let count=0,yaw=base;
      rig.play('Idle',false);
      rig.advance(0);
      assert.equal(solver.update(rig.palette,rig.points,yaw,ground),false,'reset clock clears old pose');
      ground.pivoting=true;
      for(let i=1;i<=2*fps;i++){
        ground.time=i/fps;
        const h=base+direction*1.23*ground.time;
        yaw=Math.atan2(Math.sin(h),Math.cos(h));
        rig.advance(dt);
        assert.equal(solver.update(rig.palette,rig.points,yaw,ground),true);
        assert.ok(solver.palette.every(Number.isFinite));
        const c=Math.cos(yaw),s=Math.sin(yaw);
        let contacts=0;
        for(let leg=0;leg<4;leg++){
          const [x,y,z]=probe[leg](solver.palette);
          const p=solver.points,k=leg*3;
          assert.ok(Math.hypot(x-p[k],y-p[k+1],z-p[k+2])<.0001,'shadow misses digit');
          if(y>threshold+.012)lifted.add(leg);
          if(y>=threshold){prev[leg]=null;continue;}
          contacts++;
          const wx=c*x+s*z+ground.pivotX,wz=-s*x+c*z+ground.pivotZ;
          if(prev[leg]){
            const drift=Math.hypot(wx-prev[leg][0],wz-prev[leg][1]);
            assert.ok(drift<.0001,`planted foot moved ${1000*drift} mm at ${fps} FPS`);
            count++;
          }
          prev[leg]=[wx,wz];
        }
        assert.ok(contacts>=2,'body must stay supported');
      }
      assert.equal(lifted.size,4);
      assert.ok(count>=2*fps);
      ground.pivoting=false;
      rig.play('Walk',true);
      for(let i=1;i<=fps/2;i++){
        ground.time=2+i/fps;
        rig.advance(dt);
        ground.pivotX+=Math.sin(yaw)*rig.travel;
        ground.pivotZ+=Math.cos(yaw)*rig.travel;
        const active=solver.update(rig.palette,rig.points,yaw,ground);
        if(i===1)assert.ok(active,'finish the airborne step');
        if(i>fps*.32)assert.equal(active,false,'yield to authored walk');
        if(active)assert.ok(solver.palette.every(Number.isFinite));
      }
      ground.time=3;
      ground.pivoting=true;
      assert.ok(solver.update(rig.palette,rig.points,yaw,ground));
    }
  });
}
