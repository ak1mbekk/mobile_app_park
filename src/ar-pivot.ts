import type { Raccoon } from './ar-raccoon-rig'

type Pivot = { pivoting?:boolean; time?:number; pivotX?:number; pivotZ?:number }
type Vec = Float64Array
const vec = () => new Float64Array(3)
const {min,max,sin,cos,hypot,PI} = Math
const wrap = (a:number) => Math.atan2(sin(a),cos(a))
const ease = (f:number) => {
  const x = min(1,max(0,f))
  return x*x*(3-2*x)
}

function joint(out:Vec,m:Float32Array,k:number,bind:Float64Array) {
  const x=bind[k],y=bind[k+1],z=bind[k+2]
  for(let i=0;i<3;i++)out[i]=m[k+i]*x+m[k+4+i]*y+m[k+8+i]*z+m[k+12+i]
}

// Rotate the whole skin matrix about its joint. The shortest rotation from
// old segment to new preserves roll and works with all three local bone axes.
function aim(m:Float32Array,k:number,a:Vec,b:Vec,u:Vec,v:Vec) {
  let x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
  let X=v[0]-u[0],Y=v[1]-u[1],Z=v[2]-u[2]
  const l=hypot(x,y,z),r=hypot(X,Y,Z)
  if(min(l,r)<1e-6)return
  x/=l;y/=l;z/=l;X/=r;Y/=r;Z/=r
  const p=y*Z-z*Y,q=z*X-x*Z,s=x*Y-y*X
  const inv=1/max(.001,1+x*X+y*Y+z*Z)
  for(let j=k;j<k+16;j+=4){
    const t=j===k+12
    const i=m[j]-(t?a[0]:0),b1=m[j+1]-(t?a[1]:0),h=m[j+2]-(t?a[2]:0)
    const dx=q*h-s*b1,dy=s*i-p*h,dz=p*b1-q*i
    m[j]=i+dx+(q*dz-s*dy)*inv+(t?u[0]:0)
    m[j+1]=b1+dy+(s*dx-p*dz)*inv+(t?u[1]:0)
    m[j+2]=h+dz+(p*dy-q*dx)*inv+(t?u[2]:0)
  }
}

// A pivot uses a standing rig. Move successive diagonal pairs to fresh
// world-space contacts, instead of rotating a forward walk on the spot.
export function pivotPose(data:Raccoon) {
  const skin=data.model.skins[0], names=skin.joints.map(i=>data.model.nodes[i].name)
  const inverse=data.floats(skin.inverseBindMatrices)
  const bind=new Float64Array(inverse.length)
  for(let k=0;k<inverse.length;k+=16){
    for(let i=0;i<3;i++) {
      const n=k+i*4
      bind[k+i]=-inverse[n]*inverse[k+12]-inverse[n+1]*inverse[k+13]-inverse[n+2]*inverse[k+14]
    }
  }
  const palette=new Float32Array(inverse.length),points=new Float32Array(33)
  const a=vec(),b=vec(),c=vec(),u=vec(),v=vec(),w=vec()
  const legs=Array.from({length:4},(_,i)=>{
    const front=i<2, side=i%2?'.R':'.L'
    const prefix=front?'Fore':'Hind'
    const bone=(part:string)=>16*names.indexOf(prefix+part+side)
    const foot=['Hock','Ankle','Foot','Digits','Toe'].map(bone).filter(k=>k>=0)
    return {front,offset:i*3,pair:i===0||i===3?0:1,upper:bone('Upper'),lower:bone('Lower'),
      foot,rest:vec(),yaw:0,from:0,to:0,lift:0,step:-1,release:0}
  })
  // Each leg has two long links down to a wrist or hock. Rebuild the hinge
  // in its original bend plane. The whole paw below it stays rigid.
  function solve(leg:typeof legs[number],bones:Float32Array) {
    joint(a,bones,leg.upper,bind)
    joint(b,bones,leg.lower,bind)
    joint(c,bones,leg.foot[0],bind)
    joint(w,palette,leg.foot[0],bind)
    const l=hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2])
    const r=hypot(c[0]-b[0],c[1]-b[1],c[2]-b[2])
    const dx=w[0]-a[0],dy=w[1]-a[1],dz=w[2]-a[2]
    const len=hypot(dx,dy,dz)
    if(len<.001)return
    const x=dx/len,y=dy/len,z=dz/len
    const proj=x*(b[0]-a[0])+y*(b[1]-a[1])+z*(b[2]-a[2])
    const px=b[0]-a[0]-x*proj,py=b[1]-a[1]-y*proj,pz=b[2]-a[2]-z*proj
    const norm=hypot(px,py,pz)
    if(norm<1e-6)return
    // A small shoulder glide keeps the elbow away from full extension.
    const d=min(len,(l+r)*.995),slide=len-d
    u[0]=a[0]+x*slide;u[1]=a[1]+y*slide;u[2]=a[2]+z*slide
    const along=(l*l-r*r+d*d)/(2*d),height=Math.sqrt(max(0,l*l-along*along))/norm
    v[0]=u[0]+x*along+px*height
    v[1]=u[1]+y*along+py*height
    v[2]=u[2]+z*along+pz*height
    aim(palette,leg.upper,a,b,u,v)
    aim(palette,leg.lower,b,c,v,w)
  }

  let previous=-Infinity,lastYaw=0,start=0,exit=0,px=0,pz=0,first=0
  let turning=false,settling=false
  const period=data.capybara?.225:.196, lift=data.capybara?.047:data.caracal?.036:.029
  function update(bones:Float32Array,anchors:Float32Array,yaw:number,ground:Pivot) {
    const now=ground.time??0,x=ground.pivotX??0,z=ground.pivotZ??0
    const dt=now-previous
    if(dt<0||dt>.26||hypot(x-px,z-pz)>.3){
      turning=settling=false
      lastYaw=yaw
    }
    const change=wrap(yaw-lastYaw),prior=lastYaw
    previous=now;lastYaw=yaw
    if(ground.pivoting&&!turning){
      turning=true;settling=false;start=now;px=x;pz=z
      first=change>=0?0:1
      for(const leg of legs){
        leg.yaw=prior;leg.step=-1;leg.lift=0
        for(let j=0;j<3;j++)leg.rest[j]=anchors[leg.offset+j]
      }
    } else if(!ground.pivoting&&turning){
      turning=false;settling=true;exit=now
      // Complete the airborne pair first. The opposite pair supports the
      // body while the authored walking clip fades in.
      first=legs[0].lift+legs[3].lift>=legs[1].lift+legs[2].lift?0:1
      for(const leg of legs)leg.release=leg.lift
    }
    if(settling&&now-exit>=.25)settling=false
    if(!turning&&!settling)return false
    palette.set(bones);points.set(anchors)
    const speed=dt>0&&dt<.26?min(1.6,max(-1.6,change/dt)):0
    const centerX=cos(yaw)*(px-x)-sin(yaw)*(pz-z)
    const centerZ=sin(yaw)*(px-x)+cos(yaw)*(pz-z)
    for(const leg of legs){
      let blend=1
      if(turning){
        const t=(now-start)/period
        const n=Math.floor(t),phase=t-n
        if(leg.step>=0&&leg.step!==n){leg.yaw=leg.to;leg.lift=0}
        if((n+first)%2===leg.pair){
          if(leg.step!==n){
            leg.step=n;leg.from=leg.yaw
            // Land slightly ahead to let the weight pass over a planted paw.
            leg.to=yaw+speed*period*1.35
          }
          const f=min(1,max(0,(phase-(leg.front?0:.08))/.92))
          leg.yaw=leg.from+wrap(leg.to-leg.from)*ease((f-.13)/.74)
          leg.lift=lift*sin(PI*f)**2
        }
      } else {
        const f=min(1,max(0,((now-exit)-(leg.pair===first?0:.12))/.13))
        blend=1-ease((f-.12)/.76)
        leg.lift=leg.release*(1-ease(f))+.46*lift*sin(PI*f)**2
        if(f>=1)continue
      }
      const k=leg.offset,angle=wrap(leg.yaw-yaw)
      const sx=anchors[k],sy=anchors[k+1],sz=anchors[k+2]
      const tx=cos(angle)*leg.rest[0]+sin(angle)*leg.rest[2]+centerX
      const tz=-sin(angle)*leg.rest[0]+cos(angle)*leg.rest[2]+centerZ
      const X=points[k]=sx+blend*(tx-sx)
      const Y=points[k+1]=sy+blend*(leg.rest[1]-sy)+leg.lift
      const Z=points[k+2]=sz+blend*(tz-sz)
      const co=cos(angle*blend),si=sin(angle*blend)
      for(const base of leg.foot){
        for(let j=base;j<base+16;j+=4){
          palette[j]=co*bones[j]+si*bones[j+2]
          palette[j+2]=-si*bones[j]+co*bones[j+2]
        }
        palette[base+12]+=X-co*sx-si*sz
        palette[base+13]+=Y-sy
        palette[base+14]+=Z+si*sx-co*sz
      }
      solve(leg,bones)
    }
    return true
  }
  return {update,palette,points}
}
