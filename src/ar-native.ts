import type { Action } from './ar-raccoon-rig'
import type { floorScene, cameraScene } from './ar-floor'
import type { RoomFrame } from './ar-room'

// The camera image stays native. Optional geometry and low-resolution depth
// travel with the corresponding camera pose and are discarded on exit.
type Session = { id: string }
type Pose = { tracking: false } | (RoomFrame & {tracking:true; anchor?:number[]; needsConfirmation?:boolean})
interface ParkAR {
  start(session: Session): Promise<{mode: 'tracked' | 'camera'}>
  frame(session: Session): Promise<Pose>
  reset(session: Session): Promise<void>
  stop(session: Session): Promise<void>
}
interface AppBridge { getPlatform(): string; Plugins?: {ParkAR?: ParkAR} }
export function nativeAR() {
  const cap = (window as Window & {Capacitor?: AppBridge}).Capacitor
  const platform = cap?.getPlatform?.()
  const plugin = cap?.Plugins?.ParkAR
  if ((platform === 'android' || platform === 'ios') && plugin && typeof plugin.start === 'function') {
    return {platform, plugin}
  }
}

type Phase = 'opening' | 'loading' | 'search' | 'placed' | 'lost' | 'manual' | 'confirm' | 'tight' | 'aim'
type Tracked = Awaited<ReturnType<typeof floorScene>>
type Manual = Awaited<ReturnType<typeof cameraScene>>
type Options = {
  plugin: ParkAR
  host: HTMLElement
  model: string
  graphics: {floorScene: typeof floorScene; cameraScene: typeof cameraScene}
  playVideo(video: HTMLVideoElement, signal: AbortSignal): Promise<void>
  phase(phase: Phase): void
  space(blocked:boolean): void
  fail(message: string): void
  moving(): boolean
}

const finite = (values: number[], size: number) =>
  Array.isArray(values) && values.length === size && values.every(Number.isFinite)
const point = (p: number[]) => ({x:p[0], y:p[1], z:p[2]})
const denied = (error: unknown) => {
  const reason = error as {name?: string, code?: string} | null
  return reason?.name === 'NotAllowedError' || reason?.code === 'DENIED'
}
const permissionMessage = 'Разреши доступ к камере в настройках приложения и попробуй снова.'
const retryMessage = 'Камера недоступна. Закрой другие приложения с камерой и попробуй снова.'
const graphicsMessage = 'Показ прервался. Включи камеру ещё раз.'

export function nativeEncounter(options: Options) {
  const {plugin, host, model, graphics} = options
  const session = {id: Array.from(crypto.getRandomValues(new Uint32Array(4)), n => n.toString(16).padStart(8, '0')).join('')}
  const abort = new AbortController()
  const {signal} = abort
  const canvas = document.createElement('canvas')
  canvas.className = 'floor-canvas'
  canvas.setAttribute('aria-hidden', 'true')
  host.prepend(canvas)
  const gl = canvas.getContext('webgl2', {alpha:true, antialias:true, premultipliedAlpha:true})
  const video = document.createElement('video')
  video.className = 'floor-video'
  video.autoplay = video.muted = video.playsInline = true
  video.setAttribute('aria-hidden','true')
  let pendingStop: Promise<boolean> | undefined
  let nativeStarted = false, usingVideo = false
  let tracked: Tracked | undefined, manual: Manual | undefined
  let placed = false, resetting = false, generation = 0, raf = 0, trackedRaf = 0
  let phase: Phase | undefined, blocked = false
  let watch = 0, lastReply = 0
  const projection = new Float32Array(16), view = new Float32Array(16)
  const transform = {position:point([0,0,0]), matrix:new Float32Array(16), inverse:{matrix:view}}
  const camera = {projectionMatrix:projection, transform}
  type Candidate=NonNullable<Tracked['candidate']>
  let proposed:Candidate|undefined, accepted:Candidate|undefined, hasAnchor=false, confirmed=false
  const outline=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const ring=document.createElementNS(outline.namespaceURI!,'polygon')
  outline.classList.add('floor-outline')
  outline.setAttribute('aria-hidden','true')
  outline.append(ring)
  host.prepend(outline)
  function project(c:Candidate,origin:ReturnType<typeof point>){
    const points=[]
    let visible=true
    const width=canvas.clientWidth,height=canvas.clientHeight
    const s=Math.sin(c.yaw),co=Math.cos(c.yaw)
    for(let i=0;i<32;i++){
      const angle=Math.PI*i/16
      const u=c.width*Math.cos(angle),v=(c.front+c.width)*Math.sin(angle)
      const x=origin.x+c.x+co*u+s*v, z=origin.z+c.z-s*u+co*v
      const VX=view[0]*x+view[4]*origin.y+view[8]*z+view[12]
      const VY=view[1]*x+view[5]*origin.y+view[9]*z+view[13]
      const VZ=view[2]*x+view[6]*origin.y+view[10]*z+view[14]
      if(VZ>=-.03){ring.removeAttribute('points');return false}
      const px=(1-(projection[0]*VX+projection[4]*VY+projection[8]*VZ)/VZ)*.5
      const py=(1+(projection[1]*VX+projection[5]*VY+projection[9]*VZ)/VZ)*.5
      // Keep the entire footprint clear of the viewport edges and action row.
      if(px<.035||px>.965||py<.18||py>.84)visible=false
      points.push((px*width).toFixed(1)+','+(py*height).toFixed(1))
    }
    ring.setAttribute('points',points.join(' '))
    return visible
  }
  function forget() {
    placed=hasAnchor=confirmed=false
    proposed=accepted=undefined
  }
  function confirm() {
    if(!signal.aborted&&!resetting&&phase==='confirm'&&proposed)accepted=proposed
  }
  let previousFrame=0,pressure=0,scaleFactor=1
  function adapt(now:number){
    const interval=now-previousFrame
    previousFrame=now
    if(interval<=0||interval>200)return
    pressure=Math.min(32,Math.max(-90,pressure+(interval>42?2:interval<26?-1:0)))
    if(pressure>=30&&scaleFactor>.68){scaleFactor=Math.max(.68,scaleFactor-.16);pressure=0}
    if(pressure<=-85&&scaleFactor<1){scaleFactor=Math.min(1,scaleFactor+.16);pressure=0}
  }
  function present(next: Phase) {
    if (phase === next || signal.aborted) return
    phase = next
    blocked = false
    options.phase(next)
  }
  function fail(message: string) {
    if (!signal.aborted) options.fail(message)
  }
  function clear() {
    if (!gl || gl.isContextLost()) throw Error('Lost graphics context')
    const width = canvas.clientWidth, height = canvas.clientHeight
    const scale = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(1700000 / Math.max(1,width*height))) * scaleFactor
    const w = Math.max(1,Math.round(width*scale)), h = Math.max(1,Math.round(height*scale))
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0,0,w,h)
    gl.clearColor(0,0,0,0)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    return h
  }
  function stopNative() {
    if (!nativeStarted) return Promise.resolve(true)
    return pendingStop??=new Promise<boolean>(resolve=>{
      const timer=window.setTimeout(()=>resolve(false),3000)
      function done(ok:boolean){clearTimeout(timer);resolve(ok)}
      try {plugin.stop(session).then(()=>done(true),()=>done(false))} catch {done(false)}
    })
  }
  function stop() {
    if (signal.aborted) return
    abort.abort()
    cancelAnimationFrame(raf)
    cancelAnimationFrame(trackedRaf)
    clearInterval(watch)
    video.pause()
    const stream = video.srcObject as MediaStream | null
    stream?.getTracks().forEach(track => track.stop())
    video.srcObject = null
    video.remove()
    canvas.remove()
    outline.remove()
    void stopNative()
    tracked?.release()
    manual?.release()
  }
  // Keep the animal's gait independent from the native pose polling cadence.
  // ARCore/ARKit can occasionally delay a room/depth packet while the camera
  // is still tracking; the model should continue walking on the last valid
  // pose rather than appearing frozen until the next packet arrives.
  let trackedPoseReady = false
  let trackedOrigin = point([0, 0, 0])
  let trackedHeight = 0
  let lastTrackedAt = 0
  function trackedFrame(now: number) {
    trackedRaf = 0
    if (signal.aborted || usingVideo) return
    if (tracked && trackedPoseReady && placed) {
      try {
        tracked.step(now, options.moving())
        if (blocked !== tracked.needsSpace) {
          blocked = tracked.needsSpace
          options.space(blocked)
        }
        clear()
        tracked.draw(camera, trackedOrigin, trackedHeight)
      } catch { fail(graphicsMessage) }
    }
    if (!signal.aborted && !usingVideo) trackedRaf = requestAnimationFrame(trackedFrame)
  }
  function manualFrame(time: number) {
    if (signal.aborted || !manual) return
    try {
      const running=options.moving()
      if(running)adapt(time)
      manual.step(time,running)
      if(running||manual.dirty){
        clear()
        manual.draw()
      }
      raf = requestAnimationFrame(manualFrame)
    } catch { fail(graphicsMessage) }
  }
  async function useVideo() {
    if (signal.aborted || usingVideo || !gl) return
    usingVideo = true
    ++generation
    clearInterval(watch)
    cancelAnimationFrame(raf)
    present('opening')
    forget()
    // Do not open a second capture device until the native session releases it.
    if (!await stopNative())return fail(retryMessage)
    if (signal.aborted) return
    try {
      clear()
      const stream = await navigator.mediaDevices.getUserMedia({
        audio:false, video:{facingMode:{ideal:'environment'}, width:{ideal:1280}, height:{ideal:720}},
      })
      if (signal.aborted || document.hidden) {
        stream.getTracks().forEach(track => track.stop())
        return fail(retryMessage)
      }
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => fail('Камера отключилась. Включи её ещё раз.'), {signal})
      }
      host.prepend(video)
      video.srcObject = stream
      await options.playVideo(video,signal)
      if (signal.aborted) return
    } catch (error) {
      return fail(denied(error) ? permissionMessage : retryMessage)
    }
    present('loading')
    try {
      const prepared=tracked?.prepared
      tracked=undefined
      const loaded = await graphics.cameraScene(gl,signal,model,prepared)
      if (signal.aborted) return loaded.release()
      manual = loaded
      present('manual')
      raf = requestAnimationFrame(manualFrame)
    } catch { fail(graphicsMessage) }
  }
  function renderPose(pose: Pose) {
    if (!tracked) return
    const now = performance.now()
    if (!pose.tracking || !pose.anchor) {
      // iOS can briefly return a non-tracking packet while its room/depth
      // sample is being copied. Keep the last valid camera pose for a short
      // grace period so the gait and occlusion do not flash/freeze between
      // those packets; a genuinely lost session still enters the lost state.
      if (placed && now - lastTrackedAt < 700) {
        present('placed')
        return
      }
      trackedPoseReady = false
      clear()
      // A paused pose keeps its anchor. An active camera without an anchor
      // is looking for a new floor after ARCore discarded the previous one.
      if (pose.tracking) forget()
      else accepted=proposed=undefined
      present(placed ? 'lost' : 'search')
      return
    }
    const height = clear()
    if (!finite(pose.projection,16) || !finite(pose.view,16) || !finite(pose.anchor,3) || !finite(pose.eye,3)) {
      throw Error('Invalid pose')
    }
    projection.set(pose.projection)
    view.set(pose.view)
    transform.position = point(pose.eye)
    const origin = point(pose.anchor)
    trackedOrigin = origin
    trackedHeight = height
    trackedPoseReady = true
    lastTrackedAt = now
    if (!hasAnchor) {
      hasAnchor=true
      tracked.reset(transform.position,origin,true)
    }
    tracked.observe(pose,origin,now)
    // ARKit can reclassify the support without changing the tracked anchor.
    if(!placed||(pose.needsConfirmation&&!confirmed)){
      const c=tracked.candidate
      if(!c){accepted=proposed=undefined;return present('tight')}
      if(pose.needsConfirmation||Math.hypot(c.x,c.z)>.02){
        if(!project(c,origin)){accepted=proposed=undefined;return present('aim')}
        if(!accepted||Math.hypot(accepted.x-c.x,accepted.z-c.z)>.02||Math.abs(accepted.yaw-c.yaw)>.02){
          accepted=undefined
          proposed=c
          return present('confirm')
        }
        confirmed=true
      }
      placed=true
    }
    present('placed')
    adapt(now)
  }
  // One outstanding request at most, including when a large model stalls the GPU.
  async function poll() {
    if (signal.aborted || usingVideo) return
    const epoch = generation
    if (!resetting) {
      try {
        const pose = await plugin.frame(session)
        if (signal.aborted || usingVideo) return
        lastReply = performance.now()
        if (epoch === generation) {
          try { renderPose(pose) } catch { return fail(graphicsMessage) }
        }
      } catch (error) {
        if (epoch === generation) {
          if (gl?.isContextLost()) return fail(graphicsMessage)
          if (denied(error)) return fail(permissionMessage)
          if ((error as {code?: string})?.code === 'STALE') return fail('Сеанс завершён. Включи камеру ещё раз.')
          if ((error as {code?:string})?.code === 'CAMERA_LOST') return useVideo()
          return fail(retryMessage)
        }
      }
    }
    if (!signal.aborted && !usingVideo) raf = requestAnimationFrame(poll)
  }
  async function start() {
    if (!gl) return fail(graphicsMessage)
    canvas.addEventListener('webglcontextlost', () => fail(graphicsMessage), {once:true,signal})
    // Load the model and compile shaders before starting either native
    // watchdog. The same GPU scene can be handed to the manual camera.
    present('loading')
    try {
      clear()
      const loaded = await graphics.floorScene(gl,signal,model)
      if(signal.aborted)return loaded.release()
      tracked=loaded
      loaded.prepareCore()
    } catch {return fail(graphicsMessage)}
    if(document.hidden)return fail(retryMessage)
    present('opening')
    nativeStarted = true
    try {
      const result = await plugin.start(session)
      if (signal.aborted) return
      if (document.hidden) return fail(retryMessage)
      if (result.mode !== 'tracked') return useVideo()
    } catch (error) {
      if (signal.aborted) return
      if (denied(error)) return fail(permissionMessage)
      if ((error as {code?: string})?.code === 'STALE') return fail(retryMessage)
      if ((error as {code?:string})?.code === 'CAMERA_LOST')return useVideo()
      return fail(retryMessage)
    }
    try {
      present('search')
      lastReply = performance.now()
      watch = window.setInterval(() => {
        if (performance.now() - lastReply > 5000 && !document.hidden) void useVideo()
      },1000)
      raf = requestAnimationFrame(poll)
      trackedRaf = requestAnimationFrame(trackedFrame)
    } catch { fail(graphicsMessage) }
  }
  async function reset() {
    if (manual) return manual.reset()
    if (signal.aborted || resetting || !tracked) return
    resetting = true
    ++generation
    forget()
    present('search')
    try {
      clear()
      await plugin.reset(session)
      lastReply = performance.now()
    } catch (error) {
      if ((error as {code?: string})?.code === 'STALE') fail('Сеанс завершён. Включи камеру ещё раз.')
      else if ((error as {code?:string})?.code === 'CAMERA_LOST')await useVideo()
      else fail(denied(error)?permissionMessage:retryMessage)
    }
    finally { resetting = false }
  }
  return {start, stop, reset, confirm, useVideo, play(action: Action) { (manual ?? tracked)?.play(action) }}
}

