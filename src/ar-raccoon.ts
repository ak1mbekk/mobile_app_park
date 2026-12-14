import { actions, parse, skeleton, type Action } from './ar-raccoon-rig';
import { renderer } from './ar-raccoon-renderer';

export {actions};
interface Options {
  action?: Action;
  src?: string;
  yaw?: number;
  onReady?: () => void;
  onError?: (error:unknown) => void;
}
async function load(src:string,signal:AbortSignal){
  // The self-contained HTML preview supplies a data URL. The APK fetches
  // a local Capacitor asset. Neither path requires a remote host.
  if(src.startsWith('data:')){
    const raw=atob(src.slice(src.indexOf(',')+1));
    const data=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++) data[i]=raw.charCodeAt(i);
    return data.buffer;
  }
  const r=await fetch(src,{signal});
  if(!r.ok) throw new Error('raccoon.glb: '+r.status);
  return r.arrayBuffer();
}

export function mount(container:HTMLElement,options:Options={}) {
  const canvas=document.createElement('canvas');
  canvas.style.cssText='position:absolute;inset:0;display:block;width:100%;height:100%;opacity:0;touch-action:pan-y';
  canvas.setAttribute('aria-hidden','true');
  container.append(canvas);
  const request=new AbortController();
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let scene:ReturnType<typeof renderer>|undefined;
  let rig:ReturnType<typeof skeleton>|undefined;
  let action=options.action??'Idle',yaw=options.yaw??.646;
  let paused=false,disposed=false,drawn=false,playing=!motion.matches,dirty=true;
  let last=0,id=0;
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
        const ratio=Math.min(2,window.devicePixelRatio||1,1100/Math.max(w,h));
        const width=Math.max(1,Math.round(w*ratio)),height=Math.max(1,Math.round(h*ratio));
        if(canvas.width!==width||canvas.height!==height){
          canvas.width=width;
          canvas.height=height;
        }
        scene.frame(yaw);
      }
      if(dirty||!last||now-last>=31){
        const dt=playing&&last?Math.min(.1,(now-last)/1000):0;
        rig.advance(dt);
        scene.draw(rig.palette,rig.points,rig.idleWeight);
        last=now;
        dirty=false;
        if(!drawn){
          drawn=true;
          canvas.style.opacity='1';
          options.onReady?.();
        }
      }
      if(playing)schedule();
    } catch(e){ fail(e); }
  }
  function invalidate(){ dirty=true; schedule(); }
  function pause(){ paused=true;cancelAnimationFrame(id);id=0;last=0; }
  function resume(){ if(disposed)return;paused=false;invalidate(); }
  function setAction(next:Action) {
    if(disposed||!actions.includes(next))return;
    if(action!==next||!playing)rig?.play(next,drawn&&playing&&!motion.matches);
    action=next;
    playing=true;
    last=0;
    invalidate();
  }
  function setYaw(angle:number) {
    if(!Number.isFinite(angle)||disposed)return;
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
  function onLost(){fail(new Error('WebGL context lost'));}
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
    canvas.remove();
  }
  function fail(error:unknown){
    if(!disposed){dispose();options.onError?.(error);}
  }
  async function prepare(){
    try{
      const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'low-power'});
      if(!gl)throw new Error('WebGL2 unavailable');
      canvas.addEventListener('webglcontextlost',onLost);
      const data=parse(await load(options.src??'assets/ar/raccoon.glb',request.signal));
      if(disposed)return false;
      const bitmap=await createImageBitmap(data.atlas);
      try {
        if(disposed)return false;
        rig=skeleton(data);
        rig.play(action,false);
        scene=renderer(gl,data,bitmap);
      } finally {bitmap.close();}
      if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw new Error('Raccoon GPU upload failed');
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
  return {ready:Promise.resolve().then(prepare),setAction,setYaw,pause,resume,dispose};
}
