// The raccoon animation keys both the joint rotations and their offsets.
// Restore link lengths in world space after sampling, leaving the planted
// feet, grasping paws, digits and prop on their authored tracks.
type Bone = { world:Float32Array; inverse:Float32Array; output:Float32Array };
type Vec = Float64Array;
const vec=()=>new Float64Array(3);
const size=(v:Vec)=>Math.hypot(v[0],v[1],v[2]);
function smooth(x:number) {
  const t=Math.max(0,Math.min(1,x));
  return t*t*(3-2*t);
}
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function position(out:Vec,b:Bone) {
  for(let i=0;i<3;i++)out[i]=b.world[12+i];
}
function scaled(out:Vec,a:Vec,b:Vec,t:number) {
  for(let i=0;i<3;i++)out[i]=a[i]+b[i]*t;
}
function blend(out:Vec,b:Vec,t:number) {
  for(let i=0;i<3;i++)out[i]+=(b[i]-out[i])*t;
}
function normalize(v:Vec) {
  const d=size(v);
  if(d>1e-8)for(let i=0;i<3;i++)v[i]/=d;
  return d;
}
function bindPoint(b:Bone) {
  const m=b.inverse,p=vec();
  for(let i=0;i<3;i++)p[i]=-(m[4*i]*m[12]+m[4*i+1]*m[13]+m[4*i+2]*m[14]);
  return p;
}
function bindLength(a:Bone,b:Bone) {
  const d=vec();
  scaled(d,bindPoint(a),bindPoint(b),-1);
  return size(d);
}

// Local +Y follows the limb. Keep the existing roll, except at the hock
// where the source frame can pivot through the foot and twist on itself.
function aim(b:Bone,p:Vec,q:Vec,untwist=0) {
  const m=b.world;
  const dy=q[1]-p[1],dx=q[0]-p[0],dz=q[2]-p[2];
  const d=Math.hypot(dx,dy,dz);
  if(d<1e-8)return;
  const x=dx/d,y=dy/d,z=dz/d;
  const u=m[0]+(1-m[0])*untwist,v=m[1]*(1-untwist),w=m[2]*(1-untwist);
  const a=v*z-w*y,c=w*x-u*z,e=u*y-v*x;
  const r=Math.hypot(a,c,e);
  if(r<1e-8)return;
  m[4]=x;m[5]=y;m[6]=z;
  m[8]=a/r;m[9]=c/r;m[10]=e/r;
  m[0]=y*m[10]-z*m[9];m[1]=z*m[8]-x*m[10];m[2]=x*m[9]-y*m[8];
  m[12]=p[0];m[13]=p[1];m[14]=p[2];
}

export function raccoonLimbIK(named:(name:string)=>Bone,refresh:(bone:Bone)=>void) {
  const legs=['.L','.R'].map(side=>{
    const shoulder=named('ForeUpper'+side),elbow=named('ForeLower'+side),wrist=named('ForeFoot'+side);
    const hip=named('HindUpper'+side),knee=named('HindLower'+side),hock=named('HindHock'+side),foot=named('HindFoot'+side);
    const digits=named('HindDigits'+side);
    const anchor=bindPoint(digits);
    anchor[1]-=.0123;
    anchor[2]+=.017;
    // Swing windows during the entry to Rest, frame and plantar target
    // (mm) at 30 Hz. At the end the captured curled pose takes over.
    const steps=side==='.L'?
      [[14,33,46,-14,17],[46,61,4.3,39.9,11]]:
      [[5,14,-72,-84,6],[33,46,-31,-85,11],[61,69,-3.3,-105,6]];
    return {shoulder,elbow,wrist,hip,knee,hock,foot,digits,anchor,steps,
      arm:bindLength(shoulder,elbow),forearm:bindLength(elbow,wrist),
      neutral:bindPoint(foot)[1],thigh:bindLength(hip,knee),shin:bindLength(knee,hock),heel:bindLength(hock,foot)};
  });
  const a=vec(),b=vec(),c=vec(),end=vec(),axis=vec(),pole=vec(),target=vec();
  function hinge(out:Vec,start:Vec,d:number,first:number,second:number) {
    const t=(first*first-second*second+d*d)/(2*d);
    const h=Math.sqrt(Math.max(0,first*first-t*t));
    scaled(out,start,axis,t);
    scaled(out,out,pole,h);
  }
  // Carry the foot and hock together. Re-aim the two longer segments
  // around the original knee plane, keeping their current lengths.
  function tuck(leg:typeof legs[number],frame:number,mix:number){
    const {hip,knee,hock,foot,digits,steps,anchor}=leg;
    const m=digits.output;
    let x=anchor[0],z=anchor[2],lift=0;
    for(const [from,to,tx,tz,height] of steps){
      const f=smooth((frame-from)/(to-from));
      x+=(tx*.001-x)*f;
      z+=(tz*.001-z)*f;
      lift+=.004*height*f*(1-f);
    }
    const dx=mix*(x-m[0]*anchor[0]-m[4]*anchor[1]-m[8]*anchor[2]-m[12]);
    const dz=mix*(z-m[2]*anchor[0]-m[6]*anchor[1]-m[10]*anchor[2]-m[14]);
    const dy=mix*lift;
    position(a,hip);position(b,knee);position(c,hock);
    scaled(pole,b,a,-1);
    const first=size(pole);
    scaled(axis,c,b,-1);
    const second=size(axis);
    c[0]+=dx;c[1]+=dy;c[2]+=dz;
    scaled(axis,c,a,-1);
    const d=normalize(axis);
    scaled(pole,pole,axis,-dot(pole,axis));
    if(d>.001&&normalize(pole)>1e-6){
      hinge(b,a,d,first,second);
      aim(hip,a,b);aim(knee,b,c);
      refresh(hip);refresh(knee);
    }
    for(const joint of [hock,foot,digits]){
      joint.world[12]+=dx;
      joint.world[13]+=dy;
      joint.world[14]+=dz;
      refresh(joint);
    }
  }
  return (gait:number,feeding:number,rest:Float32Array)=>{
    const frame=rest[0]/Math.max(.0001,rest[1]);
    const settle=smooth((rest[1]-.65)/.35)*smooth(frame/4)*smooth((70-frame)/3);
    if(settle>0)for(const leg of legs)tuck(leg,frame,settle);
    const front=Math.min(1,gait+feeding);
    if(front<=0)return;
    for(const leg of legs){
      const {shoulder,elbow,wrist,arm,forearm}=leg;
      position(a,shoulder);position(b,elbow);position(end,wrist);
      scaled(axis,end,a,-1);
      const distance=normalize(axis);
      if(distance>Math.abs(arm-forearm)+.001){
        // A small scapular glide takes up the last part of the reach. The
        // exponential joins with unit slope before the elbow can lock out.
        const span=arm+forearm,start=span*.91,soft=span*.075;
        const reach=distance<=start?distance:start+soft*(1-Math.exp((start-distance)/soft));
        scaled(pole,b,a,-1);
        scaled(pole,pole,axis,-dot(pole,axis));
        if(normalize(pole)>1e-6){
          scaled(target,a,axis,distance-reach);
          hinge(c,target,reach,arm,forearm);
          blend(a,target,front);blend(b,c,front);
          aim(shoulder,a,b);aim(elbow,b,end);
          refresh(shoulder);refresh(elbow);
        }
      }
      if(feeding<=0)continue;
      // The hind paw steps back before the pelvis rises. Follow the
      // authored thigh direction, then solve knee-to-foot with the hock
      // behind the shin instead of extrapolating its collapsed rotation.
      const {hip,knee,hock,foot,thigh,shin,heel}=leg;
      position(a,hip);position(b,knee);position(c,hock);position(end,foot);
      scaled(axis,b,a,-1);
      if(normalize(axis)<1e-6)continue;
      scaled(target,a,axis,thigh);
      scaled(axis,end,target,-1);
      const d=normalize(axis);
      if(d<1e-6)continue;
      pole[0]=0;pole[1]=-axis[2];pole[2]=axis[1];
      if(normalize(pole)<1e-6)continue;
      hinge(a,target,d,shin,heel);
      // A folded stifle opens outwards while the hind foot comes beneath it.
      let cosine=0;
      for(let i=0;i<3;i++)cosine+=(target[i]-hip.world[12+i])*(a[i]-target[i]);
      const open=smooth((-cosine/(thigh*shin)-.84)/.15);
      if(open>0){
        const side=Math.sign(hip.world[12]);
        pole[0]=side*.80*open;
        scaled(pole,pole,axis,-dot(pole,axis));
        normalize(pole);
        hinge(a,target,d,shin,heel);
      }
      blend(b,target,feeding);blend(c,a,feeding);
      // The planted heel pad shares skin weights with the hock. Restore
      // its small vertical compression without moving the foot or toes.
      const rise=end[1]-leg.neutral;
      const under=end[1]-hock.world[13]-hock.world[5]*heel;
      const load=smooth(under/.014)*smooth((.007-rise)/.005);
      aim(knee,b,c);aim(hock,c,end,feeding);
      hock.world[5]-=feeding*load*Math.min(.25,Math.max(0,8*rise/heel));
      refresh(knee);refresh(hock);
    }
  };
}
