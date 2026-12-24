// Check the actual two skinned draws together. The original GLB by itself
// cannot expose a gap at the cut, a bad toe hinge or a detached nail.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {parse,skeleton} from '../src/ar-raccoon-rig.ts';
import {paws,pawStride as S} from '../src/ar-paws.ts';
import {pawMotion} from '../src/ar-paw-motion.ts';

const feet=[0,1,2,3]; // Fore.L, Fore.R, Hind.L, Hind.R
const foot=(x,z)=>(x<0?1:0)+(z<0?2:0);
const next=i=>i%3===2?i-2:i+1;

function geometry(name,data,{body,vertices:v,indices,heels},counts){
  const a=data.model.meshes[name==='raccoon'?1:0].primitives[0].attributes;
  const p=heels?.positions??data.floats(a.POSITION),j=data.access(a.JOINTS_0),w=data.floats(a.WEIGHTS_0);
  const limit=data.model.skins[0].joints.length;
  assert.equal(S,32);
  assert.equal(v.length%S,0);
  assert(v.every(Number.isFinite));
  assert(body.length&&indices.length&&body.length%3===0&&indices.length%3===0);
  // Weld exact XYZ only, including UV splits. Rounding hides real cracks.
  const xyz=[],ids=new Map(),source=[],nail=[],seams=[0,0,0,0];
  function weld(x,y,z,tag){
    const key=x+','+y+','+z;
    let id=ids.get(key);
    if(id===undefined){
      id=ids.size;
      ids.set(key,id);
      xyz.push(x,y,z);
      nail.push(tag);
    }else assert.equal(nail[id],tag,'Nail fused to skin or another foot');
    return id;
  }
  const retained=new Map();
  for(const i of body){
    if(retained.has(i))continue;
    assert(i<p.length/3);
    const id=weld(p[3*i],p[3*i+1],p[3*i+2],0);
    retained.set(i,id);
    source[id]=i;
  }
  const patch=new Uint32Array(v.length/S);
  for(let o=0;o<v.length;o+=S){
    const f=foot(v[o],v[o+2]),tag=v[o+26]>0?f+1:0;
    const id=patch[o/S]=weld(v[o],v[o+1],v[o+2],tag);
    const length=Math.hypot(v[o+3],v[o+4],v[o+5]);
    assert(length>.5&&length<1.001); // cut normals are interpolated
    assert(v[o+16]===0||v[o+16]===f+1,'Wrong paw for articulation');
    let sum=0;
    for(let k=0;k<4;k++){
      const bone=v[o+8+k],weight=v[o+12+k];
      assert(Number.isInteger(bone)&&bone>=0&&bone<limit,'Invalid joint');
      assert(weight>=0&&weight<=1,'Invalid weight');
      sum+=weight;
    }
    assert(Math.abs(sum-1)<1e-5,'Unnormalized skin weights');
    // Equal bind positions must still coincide after every animation.
    if(source[id]!==undefined){
      seams[f]++;
      assert.equal(v[o+16],0);
      for(let k=0;k<4;k++){
        const s=source[id]*4+k;
        assert.equal(v[o+8+k],j[s],'Joint mismatch at cut');
        assert.equal(v[o+12+k],w[s],'Weight mismatch at cut');
      }
    }
  }
  assert(seams.every(x=>x>=3),'Missing connection to body');
  const corners=new Uint32Array(body.length+indices.length);
  for(let i=0;i<body.length;i++)corners[i]=retained.get(body[i]);
  for(let i=0;i<indices.length;i++){
    assert(indices[i]<patch.length,'Invalid patch vertex');
    corners[body.length+i]=patch[indices[i]];
  }
  // Opposite half-edges must pair exactly once. Following the pairs
  // around a vertex must give one ring, even on a triangulated bridge.
  const edges=new Map(),around=new Uint32Array(corners.length);
  const count=ids.size,parent=Uint32Array.from({length:count},(_,i)=>i);
  function root(i){
    while(parent[i]!==i)i=parent[i]=parent[parent[i]];
    return i;
  }
  for(let i=0;i<corners.length;i++){
    const a=corners[i],b=corners[next(i)];
    assert(a!==b&&nail[a]===nail[b],'Collapsed or mixed edge at corner '+i);
    parent[root(a)]=root(b);
    const key=Math.min(a,b)*count+Math.max(a,b),other=edges.get(key);
    if(other===undefined)edges.set(key,i);
    else{
      assert(other>=0&&corners[other]===b,'Non-manifold or reversed edge at '+i);
      around[i]=next(other);
      around[other]=next(i);
      edges.set(key,-1);
    }
  }
  for(const i of edges.values())assert(i===-1,'Open edge at corner '+i);
  const fans=new Uint8Array(count),seen=new Uint8Array(corners.length);
  for(let i=0;i<corners.length;i++)if(!seen[i]){
    assert(!fans[corners[i]],'Pinched vertex '+corners[i]);
    fans[corners[i]]=1;
    let k=i;
    do{seen[k]=1;k=around[k];}while(k!==i);
  }
  const skin=root(corners[0]),volumes=new Map();
  for(let i=0;i<corners.length;i+=3){
    const a=corners[i]*3,b=corners[i+1]*3,c=corners[i+2]*3;
    const x=xyz[b]-xyz[a],y=xyz[b+1]-xyz[a+1],z=xyz[b+2]-xyz[a+2];
    const u=xyz[c]-xyz[a],r=xyz[c+1]-xyz[a+1],s=xyz[c+2]-xyz[a+2];
    const nx=y*s-z*r,ny=z*u-x*s,nz=x*r-y*u;
    assert(nx*nx+ny*ny+nz*nz>0,'Zero area at triangle '+i/3);
    const part=root(corners[i]);
    if(!nail[part])assert.equal(part,skin,'Disconnected skin');
    else volumes.set(part,(volumes.get(part)||0)+nx*xyz[a]+ny*xyz[a+1]+nz*xyz[a+2]);
  }
  const totals=[0,0,0,0];
  for(const [part,volume] of volumes){
    assert(volume>0,'Inverted or flat nail');
    totals[nail[part]-1]++;
  }
  assert.deepEqual(totals,counts,name+' nail count by foot');
  return seams;
}

// Mirror the local hinges in ar-paw-shading.ts before skinning. Joint
// anchors alone cannot detect a claw or a bent digit crossing the floor.
function soleY(v,o,motion,palette,species) {
  let x=v[o],y=v[o+1],z=v[o+2];
  const paw=v[o+16]-1;
  if(species===3&&z>0&&z<.185&&Math.abs(x)>.145&&y<.055){
    const side=Math.sign(x),i=side>0?0:4;
    const t=smooth(.145,.183,Math.abs(x))*(1-smooth(.169,.184,z));
    const angle=motion[i]*.74*t,c=Math.cos(angle),s=Math.sin(angle);
    const dy=y-.015,dx=x*side-.151;
    x=side*(.151+s*dy+c*dx);
    y=.015+c*dy-s*dx;
    z+=.005*t*(1-motion[i+1]);
  }
  if(paw>=0){
    const t=v[o+24],nail=v[o+26],curl=motion[4*paw]*v[o+23];
    x-=(1-motion[4*paw+1])*v[o+25]*Math.min(1,t*1.14);
    if(nail&&species===2){
      z+=.0034*motion[4*paw+2]*nail;
      y-=.0011*motion[4*paw+2]*nail*nail;
    }
    const hook=species===1?.40:species===2?.27:.22;
    for(let i=2;i>=0;i--){
      const k=i===2?(nail?1:smooth(.565,.808,t)):i===1?smooth(.205,.51,t):smooth(0,.24,t);
      const angle=curl*k*(i===2?hook:i===1?.38:.62-hook);
      const c=Math.cos(angle),s=Math.sin(angle),dy=y-v[o+20+i],dz=z-v[o+17+i];
      y=v[o+20+i]+c*dy-s*dz;
      z=v[o+17+i]+s*dy+c*dz;
    }
    if(!nail)y-=v[o+30]*motion[4*paw+3]*(species===3?.00024:.000115);
  }
  let height=0;
  for(let k=0;k<4;k++){
    const j=v[o+8+k]*16;
    height+=v[o+12+k]*(palette[j+1]*x+palette[j+5]*y+palette[j+9]*z+palette[j+13]);
  }
  return height;
}
function smooth(lo,hi,t){
  const u=Math.max(0,Math.min(1,(t-lo)/(hi-lo)));
  return u*u*(3-2*u);
}

function animate(name,data,{vertices:v}){
  const rig=skeleton(data),species=data.capybara?3:data.caracal?2:1;
  const motion=new Float32Array(16);
  const grasp=species===1?'Eat':species===2?'Play':null;
  const clips=data.model.animations;
  assert(clips.some(c=>c.name==='Walk'));
  if(grasp)assert(clips.some(c=>c.name===grasp));
  let minimum=Infinity;
  for(const clip of [...clips,{name:'Idle'}]){
    const walk=clip.name==='Walk',idle=clip.name==='Idle';
    const times=idle?[0,.5,1]:data.floats(clip.samplers[0].input);
    const steps=(times.length-1)*(walk?2:1),dt=times.at(-1)/steps;
    assert(steps>0&&dt>0&&rig.supports(clip.name));
    rig.play(clip.name,false);
    const stance=[0,0,0,0],swing=[0,0,0,0],grip=[0,0,0,0],cycle=[];
    let travel=0;
    for(let i=0;i<=(walk?3:1)*steps;i++){
      const label=name+' '+clip.name+' sample '+i;
      rig.advance(i?dt:0);
      travel+=rig.travel;
      assert(rig.palette.every(Number.isFinite)&&rig.points.every(Number.isFinite),label);
      motion.fill(NaN);
      pawMotion(species,rig.palette,rig.points,motion);
      assert(motion.every(x=>x>=0&&x<=1),label+' invalid motion');
      if(walk){
        if(i<steps)cycle.push(motion.slice());
        else{
          assert(motion.every((x,k)=>Math.abs(x-cycle[i%steps][k])<1e-4),label+' drift');
          continue; // already checked the same pose on the first cycle
        }
      }
      const floor=[Infinity,Infinity,Infinity,Infinity];
      for(let o=0;o<v.length;o+=S){
        const f=foot(v[o],v[o+2]);
        floor[f]=Math.min(floor[f],soleY(v,o,motion,rig.palette,species));
      }
      minimum=Math.min(minimum,...floor);
      // The GLBs are sampled at 30 Hz. Allow half a millimetre between keys.
      assert(Math.min(...floor)>=-.0005,label+' penetrates floor '+floor);
      if(walk)assert(Math.min(...floor)<.001,label+' no support');
      for(const f of feet){
        const [curl,spread,hold,contact]=motion.subarray(4*f,4*f+4);
        const y=floor[f];
        if(contact>.95)assert(y<.005,label+' false contact '+f);
        if(contact<.05)assert(y>.005,label+' false lift '+f);
        if(contact===1)assert(curl===0&&spread===1,label+' curled stance '+f);
        if(clip.name!==grasp||f>=2)assert.equal(hold,0,label+' unexpected grip');
        grip[f]=Math.max(grip[f],hold);
        if(contact>.99&&y<.001)stance[f]++;
        if(contact<.01&&y>.012&&curl>.045&&spread<.85)swing[f]++;
      }
    }
    if(walk){
      assert(Math.abs(travel-3*data.stride)<1e-5,'Wrong distance in three strides');
      for(const f of feet){
        assert(stance[f]>steps*.3,name+' missing stance '+f);
        assert(swing[f]>steps*.05,name+' missing swing '+f);
      }
    }
    if(clip.name===grasp)assert(grip[0]>.8&&grip[1]>.8,name+' missing grip');
  }
  return (minimum*1000).toFixed(2);
}

function checkLimbMotion(data) {
  const rig=skeleton(data),skin=data.model.skins[0],inverse=data.floats(skin.inverseBindMatrices);
  const names=skin.joints.map(i=>data.model.nodes[i].name);
  const origin=names.map((_,i)=>{
    const b=inverse.subarray(i*16,i*16+16);
    return [0,1,2].map(c=>-b[4*c]*b[12]-b[4*c+1]*b[13]-b[4*c+2]*b[14]);
  });
  function point(name){
    const k=names.indexOf(name),[x,y,z]=origin[k],m=rig.palette.subarray(k*16);
    return [0,1,2].map(i=>1000*(x*m[i]+y*m[i+4]+z*m[i+8]+m[i+12]));
  }
  const delta=(a,b)=>a.map((v,i)=>v-b[i]);
  if(data.caracal){
    rig.play('Play',false);
    for(let i=0;i<180;i++){
      rig.advance(i?1/30:0);
      if(i===63||i===153){
        const o=i===63?0:3;
        assert(rig.points[o+1]>.024,'Swatting wrist landed before finishing the return');
      }
    }
    return;
  }
  if(data.capybara)return;
  for(const [clip,frames] of [['Walk',32],['Eat',195],['Rest',70]]){
    rig.play(clip,false);
    const lifted=new Set();
    for(let i=0;i<frames*2;i++){
      rig.advance(i?1/60:0);
      for(const side of ['.L','.R']){
        if(clip==='Walk'){
          const a=point('ForeUpper'+side),b=point('ForeLower'+side),c=point('ForeFoot'+side);
          const u=delta(b,a),v=delta(c,b);
          const cosine=u.reduce((s,x,k)=>s+x*v[k],0)/(Math.hypot(...u)*Math.hypot(...v));
          assert(cosine<Math.cos(22*Math.PI/180),'Elbow locked at touchdown');
        }
        if(clip==='Eat'){
          const d=delta(point('HindHock'+side),point('HindFoot'+side));
          assert(Math.abs(Math.hypot(...d)-53.42)<.1,'Collapsed hock at frame '+i/2);
        }
        if(clip==='Rest'&&point('HindDigits'+side)[1]>21)lifted.add(side);
      }
    }
    if(clip==='Rest')assert.equal(lifted.size,2,'Hind feet dragged into the curled pose');
  }
}

for(const [name,counts] of Object.entries({raccoon:[5,5,5,5],caracal:[5,5,4,4],capybara:[4,4,3,3]})){
  const asset='public/demo/assets/ar/'+name+'.glb';
  const bytes=fs.readFileSync(process.env.APREPO?path.join(process.env.APREPO,asset):new URL('../'+asset,import.meta.url));
  const data=parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
  const mesh=paws(data),seams=geometry(name,data,mesh,counts);
  checkLimbMotion(data);
  const minimum=animate(name,data,mesh);
  console.log(name,counts.join('/'),'nails,',seams.join('/'),'seam vertices, min Y',minimum,'mm');
}
