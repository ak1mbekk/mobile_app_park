import { loadRig, skeleton, type Action } from './ar-raccoon-rig';
import { renderer, type GroundView } from './ar-raccoon-renderer';
import { prepareCore } from './ar-core';
import { roam } from './ar-roam';
import type { RoomFrame } from './ar-room';

type XYZ = {x:number; y:number; z:number};
interface Transform {position:XYZ;matrix:Float32Array}
interface CameraView {projectionMatrix:Float32Array; transform:Transform & {inverse:{matrix:Float32Array}}}

// Hit-test local +Y is the normal. Use only a level patch close to y=0
// in the device's local-floor reference space, below a downward-looking viewer.
export function floorSample(hit:Transform, viewer:Transform) {
  const p=hit.position, q=viewer.position;
  if (!(hit.matrix[5]>.975 && viewer.matrix[9]>.22 && Math.abs(p.y)<.12 && q.y-p.y>.45))return null;
  const distance=Math.hypot(q.x-p.x,q.z-p.z);
  if (!(distance>.88 && distance<3.6))return null;
  return {x:p.x,y:p.y,z:p.z};
}

function multiply(out:Float32Array,a:Float32Array,b:Float32Array){
  for(let col=0;col<16;col+=4)for(let row=0;row<4;row++){
    out[col+row]=a[row]*b[col]+a[row+4]*b[col+1]+a[row+8]*b[col+2]+a[row+12]*b[col+3];
  }
}

export async function floorScene(gl:WebGL2RenderingContext,signal:AbortSignal,src='assets/ar/raccoon.glb'){
  const data=await loadRig(src,signal);
  const rig=skeleton(data);
  const scene=await renderer(gl,data,signal);
  if(signal.aborted){scene.release(); throw new DOMException('Session ended','AbortError');}
  const ground={matrix:new Float32Array(16),eye:new Float32Array(3),height:gl.drawingBufferHeight};
  const nativeGround:GroundView=ground;
  let time=0;
  const radius=data.radius;
  const species=data.capybara?'capybara':data.caracal?'caracal':'raccoon';
  let walk:ReturnType<typeof roam>|undefined;
  let heading=0, previous=0, offsetX=0, offsetZ=0, still=false;
  let action:Action='Walk';
  function reset(viewer:XYZ,origin:XYZ,inRoom=false){
    // Pin the first stance, not the centre of the walking circle, to the
    // detected point. Keep the route fixed when the visitor moves the phone.
    const bearing=Math.atan2(viewer.x-origin.x,viewer.z-origin.z);
    heading=bearing+Math.sign(radius)*(data.capybara?.48:.68);
    offsetX=radius*Math.cos(heading);
    offsetZ=-radius*Math.sin(heading);
    time=0;
    nativeGround.time=0;
    nativeGround.pivoting=false;
    nativeGround.pivotX=nativeGround.pivotZ=0;
    walk=inRoom?roam(species,origin,heading):undefined;
    nativeGround.occlusion=walk?.mask;
    nativeGround.curvature=undefined;
    still=inRoom;
    action='Walk';
    previous=0;
    rig.play(inRoom?'Idle':action,false);
    if(inRoom)rig.advance(0);
  }
  function observe(frame:RoomFrame,origin:XYZ,now:number) {
    walk?.observe(frame,origin,now);
  }
  function play(next:Action){
    if(action===next||!rig.supports(next))return;
    action=next;
    if(!still)rig.play(action,true);
  }
  function step(now:number,running:boolean){
    const dt=previous&&running?Math.min(.08,Math.max(0,now-previous)/1000):0;
    previous=now;
    if(walk){
      const step=walk.prepare(dt,running&&action==='Walk');
      const resting=!running||step.idle||walk.turning;
      if(still!==resting){
        still=resting;
        rig.play(still?'Idle':action,running);
      }
      rig.advance(dt*step.tempo,running&&action==='Walk'?walk.look:0);
      walk.advance(rig.travel);
      heading=walk.pose.yaw;
      // Cancel the legacy circular path offset. The rig faces local +Z.
      // Keep the eye, ground shadow, paws and props in the same frame.
      offsetX=walk.pose.x+radius*Math.cos(heading);
      offsetZ=walk.pose.z-radius*Math.sin(heading);
      nativeGround.curvature=walk.curve;
      nativeGround.time=time+=dt;
      nativeGround.pivoting=walk.turning;
      nativeGround.pivotX=walk.pose.x;
      nativeGround.pivotZ=walk.pose.z;
      return;
    }
    const showStill=data.capybara&&!running;
    if(still!==showStill){
      still=showStill;
      rig.play(still?'Idle':action,!still);
    }
    rig.advance(dt);
    heading=(heading+rig.travel/radius)%(2*Math.PI);
  }
  function draw(view:CameraView,origin:XYZ,height=gl.drawingBufferHeight){
    ground.height=height;
    const m=ground.matrix;
    multiply(m,view.projectionMatrix,view.transform.inverse.matrix);
    walk?.mask.viewProjection.set(m);
    const x=origin.x+offsetX,z=origin.z+offsetZ;
    for(let i=0;i<4;i++) m[12+i]+=m[i]*x+m[i+4]*origin.y+m[i+8]*z;
    const eye=view.transform.position;
    ground.eye[0]=eye.x-x; ground.eye[1]=eye.y-origin.y; ground.eye[2]=eye.z-z;
    scene.draw(rig.palette,rig.points,rig.idleWeight,heading,rig.gait,radius,ground,rig.gait,0,0,rig.stridePose);
  }
  return {reset,observe,play,step,draw,release:scene.release,
    prepareCore, prepared:{data,scene},
    get candidate(){return walk?.ready?{x:walk.pose.x,z:walk.pose.z,yaw:walk.pose.yaw,width:walk.width,front:walk.front}:undefined;},
    get needsSpace(){return walk?.needsSpace??false;}
  };
}

// In the manual camera view there is no tracked plane. Keep the centre of
// the stride where the visitor put it and let the rig animate around it.
// X extents, height and depth cover the walking silhouette and floor props.
// Fitting a fixed envelope prevents the camera from zooming with each step.
function cameraEnvelope(caracal:boolean,capybara:boolean){
  const sections=capybara ? [
    [-.18,.18,.81,.31],[-.25,.25,.58,.47],[-.18,.18,.18,.67],
    [-.21,.21,0,.44],[-.23,.23,0,-.52],[-.30,.30,.34,-.43],
    [-.16,.16,.19,-.60],[-.26,.26,.64,-.18],
    [-.52,.52,.52,.27],[-.49,.49,.19,-.21],
  ] : caracal ? [
    [-.13,.13,.71,.29],[-.17,.17,.46,.43],[-.19,.13,0,.48],
    [-.15,.16,0,-.30],[-.14,.13,.13,-.46],[-.20,.12,.44,-.21],
  ] : [
    [-.10,.14,.41,.19],[-.09,.18,.24,.37],[-.15,.17,0,.32],
    [-.14,.14,.37,-.14],[-.12,.13,0,-.23],[-.12,.32,.10,-.54],
    [.28,.41,.16,-.37],[.32,.46,.07,-.12],[.36,.45,.09,.08],
  ];
  return sections.flatMap(([l,r,y,z])=>[[l,y,z],[r,y,z]]);
}

export async function cameraScene(gl:WebGL2RenderingContext,signal:AbortSignal,src='assets/ar/raccoon.glb',
  prepared?:Awaited<ReturnType<typeof floorScene>>['prepared']){
  if(!(gl.canvas instanceof HTMLCanvasElement))throw new Error('Manual placement requires an interactive canvas');
  const canvas=gl.canvas;
  const data=prepared?.data??await loadRig(src,signal);
  const rig=skeleton(data);
  const scene=prepared?.scene??await renderer(gl,data,signal);
  if(signal.aborted){scene.release();throw new DOMException('Session ended','AbortError');}
  if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR){scene.release();throw new Error('Animal GPU upload failed');}

  const ground={matrix:new Float32Array(16),eye:new Float32Array(3),height:gl.drawingBufferHeight};
  const outline=cameraEnvelope(data.caracal,data.capybara);
  const fill=data.capybara?.85:data.caracal?.89:.82;
  const bearing=data.capybara?1.02:data.caracal?1.18:-.51;
  const distance=data.capybara?2.36:data.caracal?2.05:1.55;
  const focus=data.capybara?.37:data.caracal?.32:.18;
  const cp=Math.cos(.27),sp=Math.sin(.27);
  const clamp=(v:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,v));
  const controls=canvas.ownerDocument.getElementById('floor-controls');
  const toolbar=controls?.querySelector('.floor-toolbar');
  const actions=controls?.querySelector('#floor-actions');
  let action:Action='Walk',clip:Action='Idle',previous:number|undefined;
  let disposed=false,dirty=true;
  let width=0,height=0,space=0,top=0,x=.5,y=.5,zoom=1,angle=0;
  let heading=0,maxZoom=1;

  function bounds(yaw:number){
    const c=Math.cos(yaw),s=Math.sin(yaw);
    let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity;
    for(const [u,v,w] of outline){
      const z=w*c-u*s;
      const depth=distance-sp*(v-focus)-cp*z;
      const px=(u*c+w*s)/depth,py=(cp*(v-focus)-sp*z)/depth;
      l=Math.min(l,px);r=Math.max(r,px);b=Math.min(b,py);t=Math.max(t,py);
    }
    return {l,r,b,t};
  }
  const initial=bounds(bearing);

  // Fractions of the usable rectangle survive changes to the phone's aspect
  // ratio, safe areas and drawing-buffer resolution.
  function project(){
    const rect=canvas.getBoundingClientRect();
    const bar=toolbar?.getBoundingClientRect(),row=actions?.getBoundingClientRect();
    width=gl.drawingBufferWidth;
    height=ground.height=gl.drawingBufferHeight;
    if(!rect.width||!rect.height||!width||!height){dirty=true;return;}
    top=bar?.height?clamp(bar.bottom-rect.top,0,rect.height*.4):0;
    const bottom=row?.height?clamp(row.top-rect.top,rect.height*.6,rect.height):rect.height;
    space=bottom-top;
    heading=angle+bearing;
    const c=Math.cos(heading),s=Math.sin(heading);
    const {l,r,b,t}=bounds(heading);
    // Keep focal length stable during a turn. Only back out when a larger
    // silhouette would otherwise push the paws or the tail out of view.
    const base=fill*Math.min(rect.width/(initial.r-initial.l),space/(initial.t-initial.b));
    maxZoom=.97*Math.min(rect.width/(r-l),space/(t-b))/base;
    const scale=Math.min(maxZoom,zoom)*base;
    const halfW=(r-l)*scale/(2*rect.width),halfH=(t-b)*scale/(2*space);
    x=clamp(x,.015+halfW,.985-halfW);
    y=clamp(y,.015+halfH,.985-halfH);
    const fx=2*scale/rect.width,fy=2*scale/rect.height;
    const dx=2*x-1-fx*(l+r)/2;
    const dy=1-2*(top+y*space)/rect.height-fy*(t+b)/2;

    // GroundView expects the centre of the model's circular route. Cancel
    // its translation while retaining the signed curvature, contact shadows
    // and light direction of the tracked scene.
    const rx=data.radius*c,rz=-data.radius*s;
    const w=distance+sp*focus-cp*rz;
    ground.matrix.set([
      fx,0,0,0,
      -sp*dx,cp*fy-sp*dy,-sp,-sp,
      -cp*dx,-sp*fy-cp*dy,-cp,-cp,
      fx*rx+dx*w,fy*(-cp*focus-sp*rz)+dy*w,w-.8,w,
    ]);
    ground.eye.set([-rx,focus+distance*sp,distance*cp-rz]);
    dirty=false;
  }

  type Point={x:number;y:number};
  const pointers=new Map<number,Point>();
  let tap:Point|undefined;
  function down(e:PointerEvent){
    if(e.button!==0||pointers.size>=2)return;
    const p={x:e.clientX,y:e.clientY};
    pointers.set(e.pointerId,p);
    tap=pointers.size===1&&!e.shiftKey?p:undefined;
    canvas.setPointerCapture(e.pointerId);
  }
  function move(e:PointerEvent){
    const from=pointers.get(e.pointerId);
    if(!from||!space)return;
    const dx=e.clientX-from.x,dy=e.clientY-from.y;
    if(tap&&Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<5)return;
    tap=undefined;
    const width=Math.max(1,canvas.clientWidth);
    if(pointers.size===2){
      const [a,b]=pointers.values();
      const p=from===a?b:a;
      const ox=from.x-p.x,oy=from.y-p.y,nx=e.clientX-p.x,ny=e.clientY-p.y;
      const before=Math.hypot(ox,oy),after=Math.hypot(nx,ny);
      if(Math.min(before,after)>10){
        zoom=clamp(zoom*after/before,.32,maxZoom);
        angle+=Math.atan2(ox*ny-oy*nx,ox*nx+oy*ny);
      }
      x+=dx/(2*width);y+=dy/(2*space);
    }else if(e.shiftKey)angle+=dx*Math.PI*2/width;
    else {x+=dx/width;y+=dy/space;}
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
    dirty=true;
  }
  function up(e:PointerEvent){
    if(!pointers.delete(e.pointerId))return;
    if(tap&&e.type==='pointerup'&&space){
      const rect=canvas.getBoundingClientRect();
      x=(e.clientX-rect.left)/rect.width;
      y=(e.clientY-rect.top-top)/space;
      dirty=true;
    }
    tap=undefined;
  }
  function wheel(e:WheelEvent){
    e.preventDefault();
    zoom=clamp(zoom*Math.exp(-e.deltaY*.002),.32,maxZoom);
    dirty=true;
  }
  function clearPointers(){
    for(const id of pointers.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
    pointers.clear();
    tap=undefined;
  }

  function reset(){
    if(disposed)return;
    clearPointers();
    x=y=.5;zoom=1;angle=0;dirty=true;
    previous=undefined;
    action='Walk';
    clip='Idle';
    rig.play(clip,false);
    rig.advance(0);
  }
  function play(next:Action){if(!disposed&&rig.supports(next))action=next;}
  function step(now:number,running:boolean){
    if(disposed)return;
    // Reduced motion starts on a planted pose. A pause later freezes the
    // current clip and never accumulates a large delta for the next step.
    if(!running){previous=undefined;return;}
    if(action!==clip){rig.play(action,clip!=='Idle');clip=action;}
    const dt=previous===undefined?0:clamp((now-previous)/1000,0,.08);
    previous=now;
    rig.advance(dt);
  }
  function draw(){
    if(disposed)return;
    if(dirty||width!==gl.drawingBufferWidth||height!==gl.drawingBufferHeight)project();
    if(!dirty)scene.draw(rig.palette,rig.points,rig.idleWeight,heading,rig.gait,data.radius,ground,rig.gait,0,0,rig.stridePose);
  }
  const resize=new ResizeObserver(()=>{dirty=true;});
  const oldTouch=canvas.style.touchAction;
  function release(){
    if(disposed)return;
    disposed=true;
    signal.removeEventListener('abort',release);
    resize.disconnect();
    clearPointers();
    canvas.style.touchAction=oldTouch;
    canvas.removeEventListener('pointerdown',down);
    canvas.removeEventListener('pointermove',move);
    canvas.removeEventListener('pointerup',up);
    canvas.removeEventListener('pointercancel',up);
    canvas.removeEventListener('lostpointercapture',up);
    canvas.removeEventListener('wheel',wheel);
    scene.release();
  }
  reset();
  resize.observe(canvas);
  if(toolbar)resize.observe(toolbar);
  if(actions)resize.observe(actions);
  canvas.style.touchAction='none';
  canvas.addEventListener('pointerdown',down);
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointerup',up);
  canvas.addEventListener('pointercancel',up);
  canvas.addEventListener('lostpointercapture',up);
  canvas.addEventListener('wheel',wheel,{passive:false});
  signal.addEventListener('abort',release,{once:true});
  return {play,step,draw,reset,release,get dirty(){return dirty;}};
}

