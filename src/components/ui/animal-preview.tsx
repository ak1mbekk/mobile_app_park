import {useEffect, useLayoutEffect, useRef, useState} from "react"
import {LoaderCircle, Pause, Play, Rotate3D, RotateCw} from "lucide-react"
import type {mount} from "../../ar-raccoon"

type Viewer = ReturnType<typeof mount>
type Animal = {id:string; name:string; image:string}

declare global {
  interface Window {
    ParkRaccoon?: {mount: typeof mount}
  }
}

/** One canvas per picker. Switching animals cancels the last load and releases
 * its textures and buffers before reusing the WebGL context. */
export function AnimalPreview({animal}: {animal: Animal}) {
  const host = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewer = useRef<Viewer>()
  const [state, setState] = useState<"loading" | "ready" | "error">("loading")
  const [retry, setRetry] = useState(0)
  const recovered = useRef(false)
  const [paused, setPaused] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches)
  const pausedRef = useRef(paused)

  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const change = () => setPaused(media.matches)
    media.addEventListener("change", change)
    return () => media.removeEventListener("change", change)
  }, [])

  useLayoutEffect(() => {
    pausedRef.current = paused
    viewer.current?.setPlaying(!paused)
  }, [paused])

  useLayoutEffect(() => {recovered.current = false}, [animal.id])

  useLayoutEffect(() => {
    const stop = () => {
      viewer.current?.dispose()
      viewer.current = undefined
    }
    const start = () => {
      stop()
      const element = host.current, surface = canvas.current
      if (!element || !surface || !window.ParkRaccoon) return setState("error")
      setState("loading")
      try {
        viewer.current = window.ParkRaccoon.mount(element, {
          canvas: surface, followWalk: true, action: "Walk", src: "assets/ar/" + animal.id + ".glb",
          onReady: () => setState("ready"),
          onError: (_, contextLost) => {
            // Replace the unusable canvas once. Repeating automatically under
            // GPU pressure can evict other contexts and cause a restart loop.
            if (contextLost && !recovered.current) {
              recovered.current = true
              setRetry(i => i + 1)
            } else setState("error")
          },
        })
        viewer.current.setPlaying(!pausedRef.current)
      } catch {
        stop()
        setState("error")
      }
    }
    start()
    // A cached document can return after the camera has used the GPU.
    const restore = (e: PageTransitionEvent) => {if (e.persisted) start()}
    window.addEventListener("pagehide", stop)
    window.addEventListener("pageshow", restore)
    return () => {
      window.removeEventListener("pagehide", stop)
      window.removeEventListener("pageshow", restore)
      stop()
    }
  }, [animal.id, retry])

  const ready = state === "ready"
  const playback = paused ? "Продолжить прогулку" : "Приостановить прогулку"
  return <div className="animal-deck" data-state={state} data-animal={animal.id}>
    <div ref={host} className="animal-stage" role="group" tabIndex={ready ? 0 : -1}
      aria-label={animal.name + " в 3D. Для поворота используй стрелки влево и вправо."}
      aria-busy={state === "loading"}
      onKeyDown={e => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
        e.preventDefault()
        e.stopPropagation()
        viewer.current?.turn(e.key === "ArrowLeft" ? Math.PI/8 : -Math.PI/8)
      }}>
      <canvas key={retry} ref={canvas} aria-hidden="true"/>
    </div>
    {ready && <>
      <div className="animal-turn" aria-hidden="true"><Rotate3D size={22}/>Проведи, чтобы повернуть</div>
      <button className="animal-pause" type="button" aria-label={playback} title={playback}
        aria-pressed={paused} onClick={() => setPaused(v => !v)}>
        {paused ? <Play size={19} fill="currentColor"/> : <Pause size={18} fill="currentColor"/>}
      </button>
    </>}
    {state === "loading" && <div className="animal-loading" role="status">
      <LoaderCircle size={29} aria-hidden="true"/>Загружаем модель…
    </div>}
    {state === "error" && <div className="animal-fallback">
      <img className={"poster-" + animal.id} src={animal.image} alt={animal.name}/>
      <div role="status">Не удалось загрузить 3D-модель</div>
      <button type="button" onClick={() => {recovered.current = false; setRetry(i => i + 1)}}>
        <RotateCw size={17}/>Повторить
      </button>
    </div>}
  </div>
}
