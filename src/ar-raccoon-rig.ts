import { raccoonLimbIK } from './ar-limb-ik.ts';
import { walkingPose } from './ar-walk.ts';
// The same single-skin assets used by the Godot visitor preview.
// All joints have complete, synchronized TRS tracks at 30 Hz. This small
// reader deliberately accepts only that layout, not arbitrary remote glTF.
export const actions = ['Idle', 'Walk', 'Eat', 'Rest', 'Play', 'Shake'] as const;
export type Action = typeof actions[number];
interface Primitive {
  attributes: Record<string,number>;
  indices: number;
  material: number;
}
interface Model {
  asset:{extras?:{species?:string;stride?:number;bakedTurn?:boolean;turnRadius?:number}};
  accessors: {bufferView:number; byteOffset?:number; componentType:number; count:number; normalized?:boolean}[];
  bufferViews: {byteLength:number; byteOffset:number; byteStride?:number}[];
  materials: {
    name?:string;
    pbrMetallicRoughness: {baseColorFactor?: number[]; baseColorTexture?:{index:number}; roughnessFactor?:number};
    alphaMode?:'OPAQUE'|'MASK';
    alphaCutoff?:number;
  }[];
  textures: {source:number}[];
  meshes: {primitives:Primitive[]}[];
  images: {bufferView:number; mimeType:string}[];
  skins: {joints:number[]; inverseBindMatrices:number}[];
  nodes: {name:string; children?:number[]}[];
  animations: {
    name: Exclude<Action,'Idle'>;
    samplers: {input:number; output:number; interpolation:string}[];
    channels: {sampler:number; target:{node:number; path:'translation'|'rotation'|'scale'}}[];
  }[];
}

export function parse(bytes:ArrayBuffer) {
  const view = new DataView(bytes);
  if (view.getUint32(0,true) !== 0x46546c67 || view.getUint32(4,true) !== 2 ||
      view.getUint32(8,true) !== bytes.byteLength || view.getUint32(16,true)!==0x4e4f534a) {
    throw new Error('Invalid animal GLB');
  }
  const length = view.getUint32(12,true);
  const model:Model = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length)));
  const caracal=model.asset.extras?.species==='caracal';
  const capybara=model.asset.extras?.species==='capybara';
  if (view.getUint32(24+length,true)!==0x004e4942 || model.skins.length!==1 ||
      model.skins[0].joints.length!==(caracal||capybara?43:39)) throw new Error('Unexpected animal rig');
  function block(index:number) {
    const {byteLength,byteOffset=0,byteStride} = model.bufferViews[index];
    if (byteStride) throw new Error('Expected non-interleaved rig data');
    return new Uint8Array(bytes,28+length+byteOffset,byteLength);
  }
  function access(index:number) {
    const value = model.accessors[index];
    return block(value.bufferView).subarray(value.byteOffset || 0);
  }
  function floats(index:number) {
    const data = access(index);
    if (model.accessors[index].componentType!==5126) throw new Error('Expected float track');
    return new Float32Array(bytes,data.byteOffset,data.byteLength/4);
  }
  function image(index:number) {
    const source=model.images[index];
    return new Blob([block(source.bufferView)],{type:source.mimeType});
  }
  const stride=capybara ? model.asset.extras?.stride ?? .46 : caracal ? model.asset.extras?.stride ?? .40 : .30;
  // The Godot walk is tangent to the circle with its centre at local -X.
  // A signed radius keeps forward speed positive and angular speed negative.
  const bakedTurn=(caracal||capybara) && model.asset.extras?.bakedTurn===true;
  const radius=bakedTurn ? -(model.asset.extras?.turnRadius??(capybara?1.05:.61)) : caracal ? .61 : .48;
  if(capybara&&(!bakedTurn||!(stride>0&&radius<0)))throw new Error('Missing capybara walk path');
  return {model,access,floats,image,caracal,capybara,stride,radius,bakedTurn};
}
export type Raccoon = ReturnType<typeof parse>;

// Embedded previews provide a data URL. Both WebXR and the regular
// viewer must also work when network fetches are disabled.
export async function loadRig(src:string,signal:AbortSignal){
  if(src.startsWith('data:')){
    const raw=atob(src.slice(src.indexOf(',')+1));
    const data=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) data[i]=raw.charCodeAt(i);
    return parse(data.buffer);
  }
  const r=await fetch(src,{signal});
  if(!r.ok) throw new Error('Animal GLB: '+r.status);
  return parse(await r.arrayBuffer());
}

// Column-major 4x4 matrices. Matrix storage doesn't change during playback.
function product(out:Float32Array,a:Float32Array,b:Float32Array) {
  for (let i=0;i<16;i+=4) {
    const x=b[i],y=b[i+1],z=b[i+2],w=b[i+3];
    for (let r=0;r<4;r++) out[i+r]=a[r]*x+a[4+r]*y+a[8+r]*z+a[12+r]*w;
  }
}
function compose(out:Float32Array,t:Float32Array,q:Float32Array,s:Float32Array) {
  const x=q[0],y=q[1],z=q[2],w=q[3];
  out[0]=(1-2*(y*y+z*z))*s[0]; out[1]=2*(x*y+w*z)*s[0]; out[2]=2*(x*z-w*y)*s[0];
  out[4]=2*(x*y-w*z)*s[1]; out[5]=(1-2*(x*x+z*z))*s[1]; out[6]=2*(y*z+w*x)*s[1];
  out[8]=2*(x*z+w*y)*s[2]; out[9]=2*(y*z-w*x)*s[2]; out[10]=(1-2*(x*x+y*y))*s[2];
  out[12]=t[0]; out[13]=t[1]; out[14]=t[2]; out[15]=1;
}
function blend(out:Float32Array,a:Float32Array,i:number,b:Float32Array,j:number,t:number) {
  if (out.length===3) {
    for(let k=0;k<3;k++) out[k]=a[i+k]*(1-t)+b[j+k]*t;
  } else {
    // Use the nearest quaternion hemisphere, even at clip boundaries.
    const dot=a[i]*b[j]+a[i+1]*b[j+1]+a[i+2]*b[j+2]+a[i+3]*b[j+3];
    for(let k=0;k<4;k++) out[k]=a[i+k]*(1-t)+b[j+k]*(dot<0?-t:t);
    const length=Math.hypot(out[0],out[1],out[2],out[3])||1;
    for(let k=0;k<4;k++) out[k]/=length;
  }
}

// The watchful stance starts at Rest's upright pose. Aim the head and fan out
// the tail in world coordinates around each joint's own pivot, then let the
// children inherit its rotation. The four support chains stay on the ground.
function turn(m:Float32Array,a:number,b:number,angle:number) {
  const c=Math.cos(angle),s=Math.sin(angle);
  for (let i=0;i<12;i+=4) {
    const x=m[i+a],y=m[i+b];
    m[i+a]=c*x-s*y;
    m[i+b]=s*x+c*y;
  }
}
function idlePose(name:string,m:Float32Array,t:number,weight:number) {
  const breath=Math.sin(t*2.15);
  if(name==='Head'){
    turn(m,0,1,weight*(-.118+.041*Math.sin(1.25*t)));
    turn(m,1,2,-weight*(.018+.022*breath));
    turn(m,2,0,weight*(.53+.057*Math.sin(1.6*t)));
    m[13]+=weight*.0027*breath;
  } else if(name==='Neck'){
    m[13]+=weight*.002*breath;
  } else if(name.startsWith('Tail')){
    turn(m,2,0,weight*(name==='Tail1'?-.17:-.038+.013*Math.sin(1.65*t-Number(name[4])*.22)));
  } else if(name.startsWith('Blink')){
    const blink=Math.max(0,1-Math.abs(t%3.8-2.5)/.106);
    for(let i=4;i<7;i++)m[i]*=1-.925*weight*blink;
  } else if(name.startsWith('Ear')){
    const side=name==='Ear.L'?1:-1;
    const flick=Math.max(0,1-Math.abs(t%5.3-3.1-side*.16)/.18);
    turn(m,0,1,.185*side*weight*flick);
  }
}
// Eat starts in the cat's natural stance, but freezing its first sample
// also freezes the eyes and ears. The tufts follow the pinnae with a lag.
function listeningCat(name:string,m:Float32Array,t:number,weight:number) {
  if(name==='Head'){
    turn(m,2,0,weight*(.062*Math.sin(.84*t)+.024*Math.sin(1.7*t)));
    turn(m,1,2,weight*.022*Math.sin(1.85*t));
  } else if(name.startsWith('Eye.')){
    const blink=Math.max(0,1-Math.abs(t%4.7-2.85)/.115);
    for(let i=4;i<7;i++)m[i]*=1-.56*weight*blink;
  } else if(name.startsWith('Ear.')||name.startsWith('Tip.')){
    const side=name.endsWith('.L')?1:-1;
    const tip=name.startsWith('Tip.');
    const phase=(t+side*1.35-(tip ? .075 : 0)+6.2)%6.2;
    const twitch=Math.max(0,1-Math.abs(phase-3.1)/.32);
    const impulse=weight*twitch*twitch*(3-2*twitch);
    turn(m,0,1,side*(tip ? .065 : .125)*impulse);
    if(!tip)turn(m,2,0,.19*side*impulse);
  }
}

// Interpolating two valid joint rotations can put the paw below the
// receiving surface. Measure the actual weighted sole vertices rather
// than guessing a constant toe height. Only needed during crossfades.
function soleClearance(data:Raccoon,palette:Float32Array) {
  const {POSITION,JOINTS_0,WEIGHTS_0}=data.model.meshes[data.caracal||data.capybara?0:1].primitives[0].attributes;
  const p=data.floats(POSITION),j=data.access(JOINTS_0),w=data.floats(WEIGHTS_0);
  const feet=data.model.skins[0].joints.map(i=>/^(Fore|Hind)/.test(data.model.nodes[i].name));
  const vertices:number[]=[];
  for(let i=0;i<p.length/3;i++)if(p[i*3+1]<.058&&feet[j[4*i]])vertices.push(i);
  return ()=>{
    let low=Infinity;
    for(const i of vertices){
      const x=p[3*i],y=p[3*i+1],z=p[3*i+2];
      let h=0;
      for(let k=i*4;k<i*4+4;k++){
        if(!w[k])continue;
        const b=16*j[k];
        h+=w[k]*(x*palette[b+1]+y*palette[b+5]+z*palette[b+9]+palette[b+13]);
      }
      low=Math.min(low,h);
    }
    // The animals always have at least one support leg, even when reaching
    // for food or batting the yarn. Allow sub-millimetre sole relief.
    return Math.max(-.005,Math.min(0,.0007-low))-Math.min(0,low);
  };
}
// Play has two mirrored swats, 90 frames apart. The original paw lands
// while still retracting. Carry it on the moving scapula through the return,
// keeping all segment lengths, joint angles and the strike itself intact.
// Additional lift in mm at 30 Hz, tapering to zero at frames 53 and 70.
const returnLift=[.12,.58,1.52,2.91,4.58,6.25,7.62,8.33,8.06,6.77,5.49,4.37,3.31,2.24,1.21,.37];

// Outward displacement of the left and right wrists in Eat, in mm at
// 30 Hz from frame 18. Fitted to the animated apple skin and flexed
// digits, including the narrowing grip as each bite makes it smaller.
const appleGrip=[
  [
    0.0,0.0,0.1,0.9,1.3,1.4,1.4,1.5,1.6,1.6,1.6,1.7,1.8,1.8,1.9,2.1,
    2.8,2.4,1.9,1.4,2.7,4.7,5.6,6.7,7.3,5.9,1.0,2.1,4.9,5.2,4.9,4.3,
    3.9,3.8,3.8,4.0,4.2,4.6,4.9,5.2,5.4,5.6,5.7,5.8,5.9,5.9,6.0,6.0,
    5.9,5.8,5.8,5.8,5.8,5.8,5.8,5.8,5.9,5.9,5.9,5.9,6.0,6.0,5.8,5.5,
    5.5,5.6,5.8,6.1,6.4,6.6,6.7,6.8,6.8,6.7,6.4,6.2,6.2,6.4,6.7,7.0,
    7.2,7.4,7.5,7.5,6.9,6.4,6.0,5.8,5.9,6.2,6.6,7.1,7.5,7.6,7.5,7.1,
    6.5,6.0,5.7,5.5,5.7,6.0,6.5,6.9,7.2,7.5,7.7,5.8,0.7,0.0,0.0,0.0,
  ],
  [
    0.0,0.0,0.0,0.1,0.4,0.5,0.5,0.6,0.7,0.8,1.1,1.3,1.7,1.9,2.2,2.4,
    2.6,2.2,1.9,1.9,3.2,4.5,5.3,6.9,7.9,7.1,1.4,2.3,4.9,5.8,5.1,4.4,
    3.9,3.8,4.0,4.5,5.1,5.7,6.0,6.2,6.5,6.6,6.4,6.1,5.8,5.6,5.4,5.2,
    5.0,4.8,4.8,4.8,4.8,4.8,4.9,5.4,5.9,6.3,6.5,6.7,6.7,6.5,6.2,5.9,
    5.8,5.9,6.2,6.6,6.9,7.2,7.2,7.2,7.1,6.8,6.3,6.1,6.0,6.3,6.7,7.1,
    7.3,7.5,7.3,7.0,6.4,5.9,5.6,5.4,5.4,5.7,6.1,6.5,6.8,7.0,6.8,6.4,
    5.9,5.5,5.1,5.0,5.1,5.5,5.9,6.3,6.6,6.8,7.1,5.1,0.3,0.0,0.0,0.0,
  ],
];

export function skeleton(data:Raccoon) {
  const {model,floats} = data;
  const skin=model.skins[0];
  const inverse=floats(skin.inverseBindMatrices);
  const palette=new Float32Array(16*skin.joints.length);
  const clearance=soleClearance(data,palette);
  const bones=skin.joints.map((node,i)=>{
    const parent=skin.joints.findIndex(id=>model.nodes[id].children?.includes(node));
    if (parent>=i) throw new Error('Expected parent-first joints');
    return {
      parent,name:model.nodes[node].name,
      world:new Float32Array(16),
      inverse:inverse.subarray(i*16,i*16+16),
      output:palette.subarray(i*16,i*16+16),
      translation:new Float32Array(3),rotation:new Float32Array(4),scale:new Float32Array(3),
    };
  });
  const wristShift=data.caracal||data.capybara?null:new Float32Array(3);
  const settle=new Float32Array(3);
  const clips=new Map(model.animations.map(clip=>{
    const time=floats(clip.samplers[0].input);
    const tracks=clip.channels.map(({target,sampler})=>{
      const sam=clip.samplers[sampler];
      const bone=bones[skin.joints.indexOf(target.node)];
      const out=bone[target.path];
      let curve=floats(sam.output);
      if (sam.interpolation!=='LINEAR'||sam.input!==clip.samplers[0].input||
          curve.length!==time.length*out.length) throw new Error('Unexpected clip timing');
      if(data.caracal&&clip.name==='Play'&&time.length===181&&target.path==='translation'&&
         (bone.name==='ForeUpper.L'||bone.name==='ForeUpper.R')){
        const first=bone.name==='ForeUpper.L'?54:144;
        curve=curve.slice();
        for(let i=0;i<returnLift.length;i++)curve[(first+i)*3+1]+=returnLift[i]*.001;
      }
      return {out,curve,start:new Float32Array(out.length)};
    });
    if (tracks.length!==bones.length*3) throw new Error('Incomplete clip');
    // Blend the extra translation exactly like the skeletal tracks, even
    // on a mid-grasp interruption. All other actions use zero displacement.
    if(wristShift){
      const curve=new Float32Array(3*time.length);
      if(clip.name==='Eat'&&time.length===196){
        for(let i=0;i<appleGrip[0].length;i++){
          curve[(i+18)*3]=appleGrip[0][i]*.001;
          curve[(i+18)*3+1]=-appleGrip[1][i]*.001;
        }
      }
      tracks.push({out:wristShift,curve,start:new Float32Array(3)});
      // Follow both the forward curl and the reverse wake-up. Interpolate
      // time and clip weight together on a mid-step action change.
      const phase=new Float32Array(time.length*3);
      if(clip.name==='Rest'&&time.length===211)for(let k=0;k<time.length;k++){
        phase[k*3]=k;
        phase[k*3+1]=1;
      }
      tracks.push({out:settle,curve:phase,start:new Float32Array(3)});
    }
    return [clip.name,{tracks,time,duration:time[time.length-1]}] as const;
  }));
  const third=data.capybara?'Shake':data.caracal?'Play':'Rest';
  for (const name of ['Walk','Eat',third] as const) if (!clips.has(name)) throw new Error('Missing '+name);
  const walk=clips.get('Walk')!;
  const rest=clips.get('Rest');
  const body=bones.filter(b=>!['Meal','Yarn','Berry','Grass','Bite'].includes(b.name)&&!b.name.startsWith('Drop'));
  function named(name:string){
    const bone=bones.find(b=>b.name===name);
    if(!bone)throw new Error('Missing joint '+name);
    return bone;
  }
  const limbIK = data.caracal||data.capybara ? null :
    raccoonLimbIK(named,bone=>product(bone.output,bone.world,bone.inverse));
  let feeding=0,startFeeding=0;
  // Slots 7–8 follow the capybara's trunk, while the other two species
  // need those slots to follow their long tails.
  const ends=data.capybara ? ['Spine','Neck'] : ['Tail3','Tail7'];
  const anchors=['ForeDigits.L','ForeDigits.R','HindDigits.L','HindDigits.R','Pelvis','Chest','Head',...ends]
    .map(name=>named(name).world);
  const props=(data.capybara ? ['Grass'] : data.caracal ? ['Yarn','Meal'] : []).map(named);
  const leftWrist=wristShift&&named('ForeFoot.L');
  const rightWrist=wristShift&&named('ForeFoot.R');
  const points=new Float32Array(33);
  points[28]=points[31]=-1;
  const local=new Float32Array(16);
  const stride=walkingPose(data.capybara?3:data.caracal?2:1,bones,named,
    bone=>product(bone.output,bone.world,bone.inverse),walk.time.length-1,frame=>{
      for(const {out,curve} of walk.tracks){
        const k=frame*out.length;
        for(let i=0;i<out.length;i++)out[i]=curve[k+i];
      }
      for(const bone of bones){
        compose(local,bone.translation,bone.rotation,bone.scale);
        if(bone.parent<0)bone.world.set(local);
        else product(bone.world,bones[bone.parent].world,local);
        product(bone.output,bone.world,bone.inverse);
      }
    });
  for(const {out} of walk.tracks)out.fill(0);
  palette.fill(0);
  let clip=clips.get(third)!;
  let elapsed=0,fade=0,clock=0,idle=false,startWeight=0,weight=0;
  let sleeping=false;
  let wakeTime=0, wakeStart=0, wakeDuration=0;
  // Enter the 32- or 40-frame walk cycle from the support phase
  // closest to the standing pose, with the opposite diagonal about to swing.
  const firstStep=(data.capybara?23:data.caracal?19:3)/(walk.time.length-1);
  let gait=0,initialGait=0,walkPhase=0,travel=0;
  function supports(action:Action){return action==='Idle'||clips.has(action);}
  function play(action:Action,crossfade:boolean) {
    // Uncurl through the authored rest poses before a new action. Jumping
    // straight to walking swings the sleeping animal's head through its legs.
    if(rest&&crossfade&&sleeping&&!fade&&elapsed>.3){
      wakeStart=Math.min(elapsed,rest.duration/3);
      wakeTime=wakeDuration=wakeStart*.64;
      for(const track of rest.tracks)track.start.set(track.out);
    }else if(!crossfade||action==='Rest')wakeTime=0;
    initialGait=gait;
    startFeeding=feeding;
    if(action==='Walk'&&(!crossfade||gait===0))walkPhase=crossfade?firstStep:0;
    idle=action==='Idle';
    sleeping=action==='Rest' && !!rest;
    startWeight=weight;
    // The first feeding frame is a planted, upright stance for both
    // the cat and capybara. The raccoon instead starts in Rest.
    clip=clips.get(action==='Idle' ? (rest?'Rest':'Eat') : action)!;
    if(!crossfade)gait=clip===walk?1:0;
    for (const track of clip.tracks) track.start.set(track.out);
    elapsed=0;
    // Allow a little over half a stride to brake, or time to raise the
    // head from the dish when setting off.
    const rise=data.capybara ? Math.min(1,Math.max(0,(.58-points[19])/.36))
      : data.caracal ? Math.min(1,Math.max(0,(.42-points[19])/.22)) : 0;
    fade=crossfade ? Math.max(.46+.26*rise,(data.capybara?.74:.60)*initialGait) : 0;
  }
  let look=0;
  function advance(dt:number,aim?:number) {
    // Let the head lead the shoulders into the next opening. The time
    // constant keeps a fluctuating depth boundary from twitching the ears.
    look=aim===undefined?0:look+(aim-look)*(1-Math.exp(-dt*5.2));
    clock+=dt;
    travel=0;
    if(wakeTime>0&&rest){
      const used=Math.min(dt,wakeTime);
      dt-=used;
      wakeTime-=used;
      const t=wakeTime/wakeDuration;
      const frame=wakeStart*t*t*(3-2*t)/rest.duration*(rest.time.length-1);
      const i=Math.floor(frame);
      const f=Math.min(1,(wakeDuration-wakeTime)/.18);
      for(const {curve,out,start} of rest.tracks){
        blend(out,curve,i*out.length,curve,(i+1)*out.length,frame-i);
        if(f<1)blend(out,start,0,out,0,f*f*(3-2*f));
      }
      if(wakeTime>0){pose(true);return;}
      for(const track of clip.tracks)track.start.set(track.out);
    }
    // Rest first folds the body, then loops two breaths in the curled pose.
    // Other clips play from their first sample on every cycle.
    elapsed+=dt;
    if(elapsed>=clip.duration) {
      const start=sleeping ? clip.duration/3 : 0;
      elapsed=start+(elapsed-start)%(clip.duration-start);
    }
    const f=fade?Math.min(1,elapsed/fade):1;
    if(f===1)fade=0;
    const mix=f*f*(3-2*f);
    weight=startWeight+((idle?1:0)-startWeight)*mix;
    feeding=startFeeding+((clip===clips.get('Eat')&&!idle?1:0)-startFeeding)*mix;
    const nextGait=initialGait+((clip===walk?1:0)-initialGait)*mix;
    travel=(gait+nextGait)*.5*dt*data.stride/walk.duration;
    gait=nextGait;
    // At takeoff the first stride starts from rest. On braking let the
    // outgoing foot finish its step, as the blend already attenuates it.
    if(clip===walk||initialGait===1&&f<1){
      walkPhase=(walkPhase+(clip===walk ? travel/data.stride : dt/walk.duration))%1;
    }
    const phase=clip===walk ? walkPhase : elapsed/clip.duration;
    const frame=idle?0:phase*(clip.time.length-1);
    const i=Math.min(clip.time.length-2,Math.floor(frame)),t=frame-i;
    if(f<1&&initialGait===1&&clip!==walk){
      // Continue the outgoing foot cycle as forward velocity falls.
      const frame=walkPhase*(walk.time.length-1);
      const q=Math.floor(frame);
      for(const {curve,out} of walk.tracks)blend(out,curve,q*out.length,curve,(q+1)*out.length,frame-q);
      for(const track of clip.tracks)track.start.set(track.out);
    }
    for(const {curve,out,start} of clip.tracks){
      blend(out,curve,i*out.length,curve,(i+1)*out.length,t);
      if(f<1) blend(out,start,0,out,0,mix);
    }
    // Capybara props already scale to zero in Eat[0]. Let the grass
    // disappear with the crossfade rather than cutting it on the first frame.
    if (idle&&!data.capybara) for (const prop of props) prop.scale.fill(.0001);
    pose(f<1);
  }
  function pose(transition:boolean) {
    for (const bone of bones) {
      compose(local,bone.translation,bone.rotation,bone.scale);
      if (bone.parent<0) bone.world.set(local);
      else product(bone.world,bones[bone.parent].world,local);
      // Move the IK target before its digits inherit the wrist transform.
      if(bone===leftWrist)bone.world[12]+=wristShift![0];
      if(bone===rightWrist)bone.world[12]+=wristShift![1];
      if(weight>0&&!data.caracal&&!data.capybara)idlePose(bone.name,bone.world,clock,weight);
      if(weight>0&&data.caracal)listeningCat(bone.name,bone.world,clock,weight);
      if(look && bone.name==='Neck')turn(bone.world,2,0,look*(data.capybara?.042:.06));
      if(look && bone.name==='Head')turn(bone.world,2,0,look*(data.capybara?.14:data.caracal?.22:.18));
      product(bone.output,bone.world,bone.inverse);
    }
    limbIK?.(gait,feeding,settle);
    stride.apply(walkPhase,gait);
    if(transition){
      const lift=clearance();
      if(lift)for(const bone of body){
        bone.world[13]+=lift;
        bone.output[13]+=lift;
      }
    }
    for(let n=0;n<anchors.length;n++){
      for(let c=0;c<3;c++) points[n*3+c]=anchors[n][12+c];
    }
    for(let i=0;i<props.length;i++){
      const {world,scale}=props[i];
      points[27+3*i]=world[12];
      points[28+3*i]=scale[0];
      points[29+3*i]=world[14];
    }
  }
  return {play,advance,palette,points,stridePose:stride.stridePose,supports,get idleWeight(){return weight;},
    get travel(){return travel;},get gait(){return gait;},get waking(){return wakeTime>0;}};
}
