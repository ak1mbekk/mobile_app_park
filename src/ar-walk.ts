// The walk tracks already own the footfalls, distance and turning circle.
// Redistribute support above the wrists and hocks in that same reference
// frame. All distances are metres, angles radians and phase is in strides.
type Bone = { name:string; world:Float32Array; output:Float32Array; inverse:Float32Array };
type Vec = Float64Array;
const vec=()=>new Float64Array(3);
const {PI,sin,cos,hypot,min,max,sqrt}=Math;
const tau=2*PI;
const unit=(t:number)=>t-Math.floor(t);
const length=(p:Vec)=>hypot(p[0],p[1],p[2]);
const dot=(a:Vec,b:Vec)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function delta(out:Vec,a:Vec,b:Vec){
  for(let i=0;i<3;i++)out[i]=a[i]-b[i];
}
function normalize(p:Vec){
  const n=length(p);
  if(n>1e-8)for(let i=0;i<3;i++)p[i]/=n;
  return n;
}
function pivot(out:Vec,b:Bone){
  for(let i=0;i<3;i++)out[i]=b.world[12+i];
}

// Move a segment's frame through the shortest arc between two directions.
// Keep the original twist, even for limbs whose local axes differ between rigs.
function carry(m:Float32Array,from:Vec,to:Vec,origin:Vec){
  if(normalize(from)<1e-7||normalize(to)<1e-7)return;
  const x=from[1]*to[2]-from[2]*to[1],y=from[2]*to[0]-from[0]*to[2],z=from[0]*to[1]-from[1]*to[0];
  const d=dot(from,to);
  if(d<-.999)return;
  for(let i=0;i<12;i+=4){
    const u=m[i],v=m[i+1],w=m[i+2];
    const h=(x*u+y*v+z*w)/(1+d);
    m[i]=u*d+(y*w-z*v)+x*h;
    m[i+1]=v*d+(z*u-x*w)+y*h;
    m[i+2]=w*d+(x*v-y*u)+z*h;
  }
  m.set(origin,12);
}

// Lift peaks during support on one side. Glide follows protraction and
// retraction, with a shorter return while the paw clears the ground.
function glide(t:number,stance:number) {
  const x=unit(t);
  return x<stance?cos(PI*x/stance):-cos(PI*(x-stance)/(1-stance));
}
function load(t:number,stance:number) {
  const x=unit(t);
  if(x>=stance)return 0;
  const s=sin(PI*x/stance);
  return s*s*(1+.18*cos(PI*x/stance));
}

// Observed contacts of the left limbs in the three source clips. The
// other side repeats half a stride later. Sway and rise are half-ranges.
const raccoon={
  fore:{strike:0,stance:20.5/32,sway:.014,rise:.0068,roll:.033,yaw:.051,glide:.0185},
  hind:{strike:26/32,stance:20.5/32,sway:.016,rise:.0075,roll:.063,yaw:.069,glide:.005},
  delay:.009,span:.19,
};
const caracal={
  fore:{strike:8.5/32,stance:20/32,sway:.0105,rise:.0052,roll:.029,yaw:.054,glide:.0025},
  hind:{strike:16/32,stance:20.5/32,sway:.011,rise:.0062,roll:.054,yaw:.062,glide:.002},
  delay:.003,span:.29,
};
const capybara={
  fore:{strike:10/40,stance:26.5/40,sway:.021,rise:.0084,roll:.033,yaw:.045,glide:.003},
  hind:{strike:20/40,stance:26.5/40,sway:.026,rise:.0095,roll:.049,yaw:.055,glide:.0035},
  delay:.028,span:.42,
};

export function walkingPose(species:number,bones:Bone[],named:(name:string)=>Bone,
  refresh:(bone:Bone)=>void,frames:number,readFrame:(frame:number)=>void) {
  const rac=species===1,cat=species===2;
  const profile=rac?raccoon:cat?caracal:capybara;
  const pelvis=named('Pelvis'),chest=named('Chest'),spine=named('Spine'),neck=named('Neck'),head=named('Head');
  const skull=bones.filter(b=>/^(Head$|Jaw$|Eye\.|Ear\.|Tip\.|Blink\.)/.test(b.name));
  const tail=bones.filter(b=>b.name.startsWith('Tail'));
  const legs=['Fore','Hind'].flatMap((prefix,i)=>['.L','.R'].map((side,j)=>({
    proximal:named(prefix+'Upper'+side),middle:named(prefix+'Lower'+side),
    end:named(prefix+(rac?(i?'Hock':'Foot'):'Ankle')+side),
    side:j?-1:1,front:i===0,index:(i*2+j)*4,
  })));
  // Sample the original oscillation once, relative to the centre of its
  // own curved path. Replace it instead of adding a second competing sway.
  const channels=[pelvis,chest,spine,neck,head].map(bone=>({
    bone,samples:new Float32Array(frames*5),mean:new Float64Array(5),
    shift:new Float64Array(5),axis:0,
  }));
  for(let i=0;i<frames;i++){
    readFrame(i);
    for(const channel of channels){
      const m=channel.bone.output,w=channel.bone.world;
      const yaw=Math.atan2(m[8],m[10]);
      const row=[w[12],w[13],Math.asin(max(-1,min(1,m[1]))),yaw,Math.atan2(-m[9],m[5])];
      for(let j=0;j<5;j++){
        channel.samples[i*5+j]=row[j];
        channel.mean[j]+=row[j]/frames;
      }
    }
  }
  for(const channel of channels){
    channel.axis=channel.mean[3];
    for(let i=0;i<frames*5;i++)channel.samples[i]-=channel.mean[i%5];
  }
  const [hip,rib,waist,throat,skullBase]=channels;
  type Channel=typeof hip;
  function adjust(channel:Channel,f:number,w:number,x:number,y:number,roll:number,yaw:number,pitch:number){
    const p=channel.shift,raw=channel.samples;
    p[0]=x;p[1]=y;p[2]=roll;p[3]=yaw;p[4]=pitch;
    const i=Math.floor(f),a=(i%frames)*5,b=((i+1)%frames)*5,t=f-i;
    for(let j=0;j<5;j++)p[j]=w*(p[j]-raw[a+j]-(raw[b+j]-raw[a+j])*t);
  }

  // Small rigid rotations about the curved animal's local axes. Descendants
  // of the head share one pivot, keeping eyelids, eyes and jaw aligned.
  const centre=vec();
  function rotate(m:Float32Array,i:number,j:number,angle:number){
    const c=cos(angle),s=sin(angle);
    for(let k=0;k<16;k+=4){
      const a=m[k+i],b=m[k+j];
      m[k+i]=a*c-b*s;
      m[k+j]=a*s+b*c;
    }
  }
  function transform(channel:Channel,bone:Bone,scale=1){
    const m=bone.world,a=channel.axis,p=channel.shift;
    for(let i=0;i<3;i++)m[i+12]-=centre[i];
    rotate(m,2,0,-a);
    rotate(m,0,1,p[2]*scale);
    rotate(m,1,2,p[4]*scale);
    rotate(m,2,0,a+p[3]*scale);
    m[12]+=centre[0]+p[0]*scale;
    m[13]+=centre[1]+p[1]*scale;
    m[14]+=centre[2]-p[0]*Math.tan(a)*scale;
    refresh(bone);
  }

  // Solve the original two links back to a stationary wrist or hock.
  // Limit travel at full extension by sliding the socket, never the toes.
  const a=vec(),b=vec(),c=vec(),start=vec(),elbow=vec(),u=vec(),v=vec(),axis=vec(),pole=vec();
  function place(leg:typeof legs[number],dx:number,dy:number,dz:number){
    const {proximal,middle,end}=leg;
    pivot(a,proximal);pivot(b,middle);pivot(c,end);
    delta(u,b,a);delta(v,c,b);
    const first=length(u),second=length(v);
    delta(axis,c,a);
    const original=normalize(axis);
    if(original<.002)return;
    const parallel=dot(u,axis);
    for(let i=0;i<3;i++)pole[i]=u[i]-axis[i]*parallel;
    if(normalize(pole)<1e-6)return;
    start[0]=a[0]+dx;start[1]=a[1]+dy;start[2]=a[2]+dz;
    delta(axis,c,start);
    const reach=normalize(axis);
    if(reach<.002)return;
    const reserve=min(.007,(first+second-original)*.46);
    const limit=first+second-reserve;
    const soft=min(.008,(limit-original)*.9);
    const d=soft>1e-7&&reach>limit-soft
      ?limit-soft*Math.exp((limit-soft-reach)/soft):min(reach,limit);
    if(d<=Math.abs(first-second)+1e-6)return;
    const correction=dot(pole,axis);
    for(let i=0;i<3;i++){
      start[i]=c[i]-axis[i]*d;
      pole[i]-=axis[i]*correction;
    }
    if(normalize(pole)<1e-6)return;
    const t=(first*first-second*second+d*d)/(2*d);
    const h=sqrt(max(0,first*first-t*t));
    for(let i=0;i<3;i++)elbow[i]=start[i]+axis[i]*t+pole[i]*h;
    delta(axis,elbow,start);
    carry(proximal.world,u,axis,start);
    delta(axis,c,elbow);
    carry(middle.world,v,axis,elbow);
    refresh(proximal);refresh(middle);
  }

  // Four controls per limb for the shoulder/haunch surface and root hair.
  const stridePose=new Float32Array(16);
  function apply(phase:number,weight:number) {
    if(!weight){stridePose.fill(0);return;}
    const f=unit(phase)*frames;
    const {fore,hind,delay,span}=profile;
    const front=phase-fore.strike,back=phase-hind.strike;
    // The trunk crosses the midline near double support. Let it compress
    // under the incoming foot before riding over the loaded limb.
    const fp=front-fore.stance*.5-delay+.016,bp=back-hind.stance*.5-delay+.012;
    const foreLoad=cos(tau*fp),hindLoad=cos(tau*bp);
    const fx=fore.sway*foreLoad,bx=hind.sway*hindLoad;
    const fy=fore.rise*(.92*cos(2*tau*(fp+.012))-.08*cos(4*tau*fp));
    const by=hind.rise*(.91*cos(2*tau*bp)-.09*cos(4*tau*bp));
    const slope=(by-fy)/span;
    const fr=fore.roll*cos(tau*(fp-.054)),br=hind.roll*cos(tau*(bp-.061));
    const ft=-fore.yaw*cos(tau*(front-.038)),bt=-hind.yaw*cos(tau*(back-.025));
    adjust(hip,f,weight,bx,by,br,bt,slope*.49);
    adjust(rib,f,weight,fx,fy,fr,ft,slope*.42);
    adjust(waist,f,weight,.405*(fx+bx),.40*(fy+by),.37*(fr+br),.29*(ft+bt)+.28*(fx-bx)/span,slope*.76);
    adjust(throat,f,weight,.69*fx+.09*bx,.78*fy+.12*by,.65*fr,.6*ft,slope*.25);
    // Keep the characteristic gaze and listening gestures. Dampen the
    // shoulder's vertical recoil by the time it reaches the skull.
    adjust(skullBase,f,weight,.42*fore.sway*cos(tau*(fp-.071)),.56*fore.rise*cos(2*tau*(fp-.063)),0,0,0);
    const skullShift=skullBase.shift;
    skullShift[2]*=.48;skullShift[3]*=.21;skullShift[4]*=.17;
    pivot(centre,pelvis);
    for(let i=0;i<tail.length;i++){
      // Carry the base with the sacrum, leaving the free end to trail.
      const k=i/(tail.length-1);
      transform(hip,tail[i],(1-k)*(1-k)*.9);
    }
    transform(hip,pelvis);
    pivot(centre,chest);transform(rib,chest);
    pivot(centre,spine);transform(waist,spine);
    pivot(centre,neck);transform(throat,neck);
    pivot(centre,head);
    for(const b of skull)transform(skullBase,b);

    for(const leg of legs){
      const {front:anterior,index,side}=leg;
      const channel=anterior?rib:hip;
      const {axis:yaw,shift}=channel;
      const step=anterior?fore:hind;
      const clock=(anterior?front:back)+(side<0?.5:0);
      const reach=glide(clock+.024,step.stance);
      const bearing=load(clock,step.stance);
      const suspended=load(clock-step.stance,1-step.stance);
      const lateral=shift[0]*(rac?.72:.60);
      const advance=weight*step.glide*reach;
      const height=shift[1]*(rac?.66:.43)+weight*(bearing-.40*suspended)*(anterior?.003:.002)
        +side*shift[2]*(rac?.045:cat?.047:.079);
      place(leg,lateral+sin(yaw)*advance,height,cos(yaw)*advance-Math.tan(yaw)*lateral);
      stridePose[index]=weight*reach;
      stridePose[index+1]=weight*bearing;
      stridePose[index+2]=weight*suspended;
      stridePose[index+3]=weight*glide(clock-.074,step.stance);
    }
  }
  return {apply,stridePose};
}

