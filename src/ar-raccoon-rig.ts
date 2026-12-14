// The same single-skin Blender export used by the Godot visitor preview.
// All 39 joints have complete, synchronized TRS tracks at 30 Hz. This small
// reader deliberately accepts only that layout, not arbitrary remote glTF.
export const actions = ['Idle', 'Walk', 'Eat', 'Rest'] as const;
export type Action = typeof actions[number];
interface Primitive {
  attributes: Record<string,number>;
  indices: number;
  material: number;
}
interface Model {
  accessors: {bufferView:number; byteOffset?:number; componentType:number; count:number}[];
  bufferViews: {byteLength:number; byteOffset:number; byteStride?:number}[];
  materials: {pbrMetallicRoughness: {baseColorFactor?: number[]}}[];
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
    throw new Error('Invalid raccoon.glb');
  }
  const length = view.getUint32(12,true);
  const model:Model = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,length)));
  if (view.getUint32(24+length,true)!==0x004e4942 || model.skins.length!==1 ||
      model.skins[0].joints.length!==39) throw new Error('Unexpected raccoon rig');
  function block(index:number) {
    const {byteLength,byteOffset,byteStride} = model.bufferViews[index];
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
  const image = model.images[0];
  const atlas = new Blob([block(image.bufferView)],{type:image.mimeType});
  return {model,access,floats,atlas};
}
export type Raccoon = ReturnType<typeof parse>;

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
export function skeleton(data:Raccoon) {
  const {model,floats} = data;
  const skin=model.skins[0];
  const inverse=floats(skin.inverseBindMatrices);
  const palette=new Float32Array(16*skin.joints.length);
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
  const clips=new Map(model.animations.map(clip=>{
    const time=floats(clip.samplers[0].input);
    const tracks=clip.channels.map(({target,sampler})=>{
      const sam=clip.samplers[sampler];
      const out=bones[skin.joints.indexOf(target.node)][target.path];
      const curve=floats(sam.output);
      if (sam.interpolation!=='LINEAR'||sam.input!==clip.samplers[0].input||
          curve.length!==time.length*out.length) throw new Error('Unexpected clip timing');
      return {out,curve,start:new Float32Array(out.length)};
    });
    if (tracks.length!==bones.length*3) throw new Error('Incomplete clip');
    return [clip.name,{tracks,time,duration:time[time.length-1]}] as const;
  }));
  for (const name of actions) if (name!=='Idle' && !clips.has(name)) throw new Error('Missing '+name);
  const anchors=['ForeDigits.L','ForeDigits.R','HindDigits.L','HindDigits.R','Pelvis','Chest','Head','Tail3','Tail7']
    .map(name=>bones[skin.joints.findIndex(i=>model.nodes[i].name===name)].world);
  const points=new Float32Array(anchors.length*3);
  const local=new Float32Array(16);
  let clip=clips.get('Rest')!;
  let elapsed=0,fade=0,clock=0,idle=false,startWeight=0,weight=0;
  function play(action:Action,crossfade:boolean) {
    idle=action==='Idle';
    startWeight=weight;
    clip=clips.get(action==='Idle'?'Rest':action)!;
    for (const track of clip.tracks) track.start.set(track.out);
    elapsed=0;
    fade=crossfade ? .46 : 0;
  }
  function advance(dt:number) {
    elapsed=(elapsed+dt)%clip.duration;
    clock+=dt;
    const frame=idle?0:elapsed/clip.duration*(clip.time.length-1);
    const i=Math.min(clip.time.length-2,Math.floor(frame)),t=frame-i;
    const f=fade?Math.min(1,elapsed/fade):1;
    weight=startWeight+((idle?1:0)-startWeight)*f*f*(3-2*f);
    for(const {curve,out,start} of clip.tracks){
      blend(out,curve,i*out.length,curve,(i+1)*out.length,t);
      if(f<1) blend(out,start,0,out,0,f*f*(3-2*f));
    }
    for (const bone of bones) {
      compose(local,bone.translation,bone.rotation,bone.scale);
      if (bone.parent<0) bone.world.set(local);
      else product(bone.world,bones[bone.parent].world,local);
      if(weight>0)idlePose(bone.name,bone.world,clock,weight);
      product(bone.output,bone.world,bone.inverse);
    }
    for(let n=0;n<anchors.length;n++){
      for(let c=0;c<3;c++) points[n*3+c]=anchors[n][12+c];
    }
  }
  return {play,advance,palette,points,get idleWeight(){return weight;}};
}
