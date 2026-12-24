import { actions, loadRig, skeleton, type Action } from './ar-raccoon-rig';
import { renderer } from './ar-raccoon-renderer';

export {actions};
export { cameraScene, floorScene, floorSample } from './ar-floor';
interface Options {
  action?: Action;
  src?: string;
  yaw?: number;
  actionInset?: number;
  /** The selector owns one canvas across animal changes. */
  canvas?: HTMLCanvasElement;
  followWalk?: boolean;
  onReady?: () => void;
  onError?: (error:unknown, contextLost:boolean) => void;
}

export function mount(container:HTMLElement,options:Options={}) {
  const canvas=options.canvas??document.createElement('canvas');
  canvas.style.cssText='position:absolute;inset:0;display:block;width:100%;height:100%;opacity:0;touch-action:pan-y';
  canvas.setAttribute('aria-hidden','true');
  if(!options.canvas)container.append(canvas);
  const request=new AbortController();
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let scene:Awaited<ReturnType<typeof renderer>>|undefined;
  let rig:ReturnType<typeof skeleton>|undefined;
  let action=options.action??'Idle',yaw=options.yaw??.646;
  // Use the parsed rig for both filename and embedded data URL sources.
  let radius=.48, heading=0, walkBlend=action==='Walk'?1:0,capybara=false;
  let settle:{from:number;elapsed:number;duration:number}|undefined;
  let paused=false,disposed=false,drawn=false,playing=!motion.matches,dirty=true;
  let last=0,id=0;
  let zoom=0,zoomTarget=0,pawZoom=0,pawTarget=0;
  let observer:ResizeObserver|undefined;
  let drag:{x:number;yaw:number;id:number}|undefined;
  function schedule(){
    if(!id&&!disposed&&!paused&&!document.hidden&&scene)id=requestAnimationFrame(tick);
  }
  function tick(now:number){
    id=0;
    if(!scene||!rig||disposed||paused||document.hidden)return;
    try {
      if(dirty) {
        const w=container.clientWidth,h=container.clientHeight;
        if(!w||!h)return;
        // Supersample fine hair on one-pixel displays, keeping the previous
        // upper bound on the mobile framebuffer.
        const ratio=Math.min(2,Math.max(1.65,window.devicePixelRatio||1),1100/Math.max(w,h));
        const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
        if(canvas.width!==width||canvas.height!==height){
          canvas.width=width;
          canvas.height=height;
        }
        scene.frame(yaw,(options.actionInset??0)/h,options.followWalk);
      }
      if(dirty||!last||now-last>=31){
        // The first RAF timestamp can precede the synchronous first draw.
        // A resize can force that frame through even with a negative delta.
        const dt=playing&&last?Math.max(0,Math.min(.1,(now-last)/1000)):0;
        rig.advance(dt);
        const walking=action==='Walk'&&!rig.waking;
        walkBlend=Math.max(0,Math.min(1,walkBlend+(walking?dt:-dt)/.78));
        const amount=walkBlend*walkBlend*(3-2*walkBlend);
        // The rig integrates the stride during both take-off and braking.
        // While inspecting the face, track the animal around the circle.
        // Ease the relative bearing back to the front by the shorter arc.
        const step=motion.matches||!playing ? 1 : dt/.38;
        const remaining=1-zoom-pawZoom;
        zoom+=Math.max(-step,Math.min(step,zoomTarget-zoom));
        pawZoom+=Math.max(-step,Math.min(step,pawTarget-pawZoom));
        const portrait=zoom*zoom*(3-2*zoom);
        const paws=pawZoom*pawZoom*(3-2*pawZoom);
        if(options.followWalk){
          // Track the centre of the stride. Only the visitor changes the
          // angle here, even while the limbs are following the curved walk.
          heading=0;
        }else if((zoomTarget||pawTarget)&&walking){
          const turn=Math.atan2(Math.sin(heading),Math.cos(heading));
          heading=remaining>.0001 ? turn*((1-zoom-pawZoom)/remaining)**2 : 0;
        }else heading=(heading+rig.travel/radius)%(2*Math.PI);
        if(settle){
          // Once the camera is back in close, return by the shortest arc
          // to the visitor's chosen angle. Dragging takes priority.
          if(rig.gait>0)settle.from=Math.atan2(Math.sin(heading),Math.cos(heading));
          // Don't accumulate camera rotation during the last braking frames.
          settle.elapsed=rig.gait>0 ? Math.min(0,settle.elapsed+dt) : settle.elapsed+dt;
          if(settle.elapsed>0&&rig.gait===0){
            const t=Math.min(1,settle.elapsed/settle.duration);
            heading=settle.from*(1-t*t*(3-2*t));
            if(t===1)settle=undefined;
          }
        }
        scene.draw(rig.palette,rig.points,rig.idleWeight,heading,options.followWalk?0:amount,radius,undefined,rig.gait,portrait,paws,rig.stridePose);
        last=now;
        dirty=false;
        if(!drawn){
          drawn=true;
          canvas.style.opacity='1';
          options.onReady?.();
        }
      }
      // Capybara Idle is a still pose. Redraw it on drag or resize but
      // stop spending GPU time once the model and camera have settled.
      if(zoom!==zoomTarget||pawZoom!==pawTarget||playing&&!(capybara&&action==='Idle'&&rig.idleWeight===1&&!walkBlend&&!settle))schedule();
    } catch(e){ fail(e); }
  }
  function invalidate(){ dirty=true; schedule(); }
  function pause(){ paused=true;cancelAnimationFrame(id);id=0;last=0; }
  function resume(){ if(disposed)return;paused=false;invalidate(); }
  // Freeze the animation clock without disabling redraws while turning.
  function setPlaying(enabled:boolean){
    if(disposed||playing===enabled)return;
    playing=enabled;
    last=0;
    invalidate();
  }
  function setCloseUp(active:boolean) {
    if(disposed)return;
    zoomTarget=active ? 1 : 0;
    if(active)pawTarget=0;
    if(paused&&!active)zoom=0;
    invalidate();
  }
  function setPaws(active:boolean) {
    if(disposed)return;
    pawTarget=active ? 1 : 0;
    if(active)zoomTarget=0;
    if(paused&&!active)pawZoom=0;
    invalidate();
  }
  function setAction(next:Action) {
    if(disposed||!actions.includes(next)||(rig&&!rig.supports(next)))return;
    // Returning with reduced motion must also clear the old clip and its camera
    // path. Render a single still frame, until the visitor chooses an action.
    if(next==='Idle' && motion.matches){
      action='Idle';
      playing=false;
      settle=undefined;
      heading=walkBlend=last=0;
      rig?.play('Idle',false);
      invalidate();
      return;
    }
    if(next===action && playing)return;
    if(action!==next||!playing)rig?.play(next,drawn&&playing&&!motion.matches);
    if(next==='Walk')settle=undefined;
    else if(action==='Walk'){
      const from=Math.atan2(Math.sin(heading),Math.cos(heading));
      settle={from,elapsed:-.52*walkBlend,duration:.64+Math.abs(from)*.43};
    }
    action=next;
    playing=true;
    last=0;
    invalidate();
  }
  function setYaw(angle:number) {
    if(!Number.isFinite(angle)||disposed)return;
    settle=undefined;
    yaw=angle;
    invalidate();
  }
  function dragStart(event:PointerEvent){
    if(drag||event.button!==0||!drawn)return;
    drag={x:event.clientX,yaw,id:event.pointerId};
    canvas.setPointerCapture(event.pointerId);
  }
  function dragMove(event:PointerEvent){
    if(drag?.id===event.pointerId)setYaw(drag.yaw-(event.clientX-drag.x)*Math.PI*1.35/Math.max(1,canvas.clientWidth));
  }
  function dragEnd(event:PointerEvent){ if(drag?.id===event.pointerId)drag=undefined; }
  function visibility(){ last=0;invalidate(); }
  function changeMotion(){playing=!motion.matches;last=0;invalidate();}
  function onLost(){fail(new Error('WebGL context lost'),true);}
  function dispose() {
    if(disposed)return;
    disposed=true;
    pause();
    request.abort();
    observer?.disconnect();
    canvas.removeEventListener('webglcontextlost',onLost);
    document.removeEventListener('visibilitychange',visibility);
    motion.removeEventListener('change',changeMotion);
    window.removeEventListener('resize',invalidate);
    canvas.removeEventListener('pointerdown',dragStart);
    canvas.removeEventListener('pointermove',dragMove);
    canvas.removeEventListener('lostpointercapture',dragEnd);
    scene?.release();
    scene=undefined;
    rig=undefined;
    if(!options.canvas)canvas.remove();
  }
  function fail(error:unknown, contextLost=false){
    if(!disposed){dispose();options.onError?.(error,contextLost);}
  }
  async function prepare(){
    if(disposed)return false;
    try{
      const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
      if(!gl)throw new Error('WebGL2 unavailable');
      // The picker can switch animals before the loss event reaches the old viewer.
      if(gl.isContextLost()){onLost();return false;}
      canvas.addEventListener('webglcontextlost',onLost);
      const data=await loadRig(options.src??'assets/ar/raccoon.glb',request.signal);
      if(disposed)return false;
      rig=skeleton(data);
      capybara=data.capybara;
      if(!rig.supports(action)||(capybara&&!playing&&!options.followWalk)){
        action='Idle';
        walkBlend=0;
      }
      if(options.followWalk&&options.yaw===undefined){
        const wide=container.clientWidth>container.clientHeight*1.24;
        yaw=data.caracal?(wide?-1.13:-.66):capybara?(wide?-1.1:-.55):(wide?.62:.14);
      }
      else if(capybara&&options.yaw===undefined)yaw=.78;
      radius=data.radius;
      const loaded=await renderer(gl,data,request.signal);
      if(disposed){loaded.release();return false;}
      // Start on the near flank and pass through profile during the
      // first stride. This is a preview bearing, not a WebXR transform.
      const startAngle=options.yaw===undefined
        ? yaw+(data.bakedTurn?(capybara?-1.03:-.91):.93)
        : data.bakedTurn ? yaw-.68 : data.caracal ? .72 : 1.18;
      heading=action==='Walk' ? startAngle : 0;
      rig.play(action,false);
      scene=loaded;
      if(gl.isContextLost()){onLost();return false;}
      if(gl.getError()!==gl.NO_ERROR)throw new Error('Animal GPU upload failed');
      observer=new ResizeObserver(invalidate);
      observer.observe(container);
      document.addEventListener('visibilitychange',visibility);
      window.addEventListener('resize',invalidate);
      motion.addEventListener('change',changeMotion);
      canvas.addEventListener('pointerdown',dragStart);
      canvas.addEventListener('pointermove',dragMove);
      canvas.addEventListener('lostpointercapture',dragEnd);
      tick(performance.now());
      return !disposed;
    } catch(e){
      fail(e);
      return false;
    }
  }
  return {ready:Promise.resolve().then(prepare),setAction,setYaw,turn:(delta:number)=>setYaw(yaw+delta),
    setPlaying,setCloseUp,setPaws,pause,resume,dispose};
}
