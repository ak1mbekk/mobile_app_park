"use client"

import {useEffect, useRef, useState, type PointerEvent} from "react"
import {nativeAR} from "../../ar-native"
import {AnimalPreview} from "./animal-preview"
import {Box, Scan} from "lucide-react"
import {AnimatedTooltip} from "./animated-tooltip"

const animals = [
  {
    id: "raccoon", name: "Енот-полоскун", about: "Узнаёт мир на ощупь",
    image: "assets/raccoon.webp", href: "ar-animals.html?animal=raccoon#camera",
    award: {key: "park-ar-raccoon-prototype-v4", name: "Следопыт", image: "assets/ar/tracker-patch.webp"},
  },
  {
    id: "caracal", name: "Каракал", about: "Ловит птиц на лету",
    image: "assets/ar/caracal-portrait.webp",
    href: "ar-animals.html?animal=caracal#camera",
    award: {key: "park-ar-caracal-v1", name: "Знаток каракала", image: "assets/ar/caracal-patch.webp"},
  },
  {
    id: "capybara", name: "Капибара", about: "Самый крупный грызун в мире",
    image: "assets/capybara.webp", href: "ar-animals.html?animal=capybara#camera",
    award: {key: "park-ar-capybara-v1", name: "Знаток капибары", image: "assets/ar/capybara-patch.webp"},
  },
]

const storage = "park:last-animal"
const count = animals.length
const modulo = (n: number) => ((n % count) + count) % count

function lastSelection() {
  const requested = new URLSearchParams(location.search).get("selected")
  const index = animals.findIndex(a => a.id === requested)
  if (index >= 0) return index
  try {
    const saved = sessionStorage.getItem(storage)
    return Math.max(0, animals.findIndex(a => a.id === saved))
  } catch { return 0 }
}

function earnedBadges() {
  return animals.map(({id, award}) => {
    if (!award) return false
    try {
      if (JSON.parse(localStorage.getItem(award.key) ?? "null")?.awardEarned === true) return true
      // The result may be the only durable copy after an interrupted save.
      return JSON.parse(localStorage.getItem("park-guide:quiz:" + id + ":result") ?? "null")?.awardEarned === true
    }
    catch { return false }
  })
}

// Capability checks never request permission or start the camera. Keep the picker
// and direct links on the same path even when a WebView leaves a probe pending.
export async function supportsAnimalAR(): Promise<boolean> {
  if (nativeAR()) return true
  const xr = (navigator as Navigator & {xr?: {isSessionSupported(mode: string): Promise<boolean>}}).xr
  if (typeof (window as Window & {XRWebGLLayer?: unknown}).XRWebGLLayer !== "function" || !xr || typeof navigator.mediaDevices?.getUserMedia !== "function") return false
  let timer: number | undefined
  try {
    return await Promise.race([
      xr.isSessionSupported("immersive-ar"),
      new Promise<false>(resolve => { timer = window.setTimeout(() => resolve(false), 2000) }),
    ])
  } catch { return false }
  finally { window.clearTimeout(timer) }
}

type Drag = {id: number, x: number, y: number, width: number}

/** Only gestures on the portraits change the selection. The stage owns rotation. */
export function StaggerTestimonials() {
  const [selected, setSelected] = useState(lastSelection)
  const [earned, setEarned] = useState(earnedBadges)
  const touch = useRef<Drag | null>(null)
  const swiped = useRef(false)
  const animal = animals[selected]
  const [canPlace, setCanPlace] = useState<boolean | null>(null)
  // A 3D choice must never open the camera, even if a later capability probe succeeds.
  const href = canPlace === false ? animal.href.replace("#camera", "&mode=3d#camera") : animal.href
  const platform = nativeAR()?.platform
  const action = canPlace === null ? "Проверяем режим…" : platform ? "Открыть камеру" : canPlace ? "Встретить в AR" : "Посмотреть в 3D"

  useEffect(() => {
    let disposed = false
    const refresh = () => { void supportsAnimalAR().then(value => { if (!disposed) setCanPlace(value) }) }
    refresh()
    const restore = (event: PageTransitionEvent) => { if (event.persisted) refresh() }
    window.addEventListener("pageshow", restore)
    return () => { disposed = true; window.removeEventListener("pageshow", restore) }
  }, [])

  useEffect(() => {
    try { sessionStorage.setItem(storage, animal.id) } catch { /* Optional convenience. */ }
    // A card can preselect a portrait. Keep a later manual choice on Back, too.
    const url = new URL(location.href)
    if (url.searchParams.has("selected") && url.searchParams.get("selected") !== animal.id) {
      url.searchParams.set("selected", animal.id)
      history.replaceState(history.state, "", url)
    }
  }, [animal])
  useEffect(() => {
    const refresh = () => setEarned(earnedBadges())
    window.addEventListener("pageshow", refresh)
    window.addEventListener("storage", refresh)
    return () => {
      window.removeEventListener("pageshow", refresh)
      window.removeEventListener("storage", refresh)
    }
  }, [])

  function startDrag(e: PointerEvent<HTMLElement>) {
    if (!e.isPrimary || e.button !== 0 || touch.current) return
    swiped.current = false
    touch.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY, width: e.currentTarget.clientWidth,
    }
    const surface = (e.target as Element).closest("button") ?? e.currentTarget
    surface.setPointerCapture(e.pointerId)
  }

  function dragStrip(e: PointerEvent<HTMLElement>) {
    const drag = touch.current
    if (!drag || drag.id !== e.pointerId) return
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    // An out-and-back drag must not select the portrait under the finger.
    if (Math.hypot(dx, dy) > 8) swiped.current = true
  }

  function endDrag(e: PointerEvent<HTMLElement>) {
    const drag = touch.current
    if (!drag || drag.id !== e.pointerId) return
    touch.current = null
    if (e.type !== "pointerup") {
      swiped.current = true
      return
    }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y
    if (Math.hypot(dx, dy) > 8) swiped.current = true
    const horizontal = Math.abs(dx) > Math.max(25, drag.width*.09, Math.abs(dy)*1.25)
    if (horizontal) setSelected(i => modulo(i + (dx < 0 ? 1 : -1)))
  }

  const gestures = {
    onPointerDown: startDrag, onPointerMove: dragStrip, onPointerUp: endDrag,
    onPointerCancel: endDrag, onLostPointerCapture: endDrag,
    onClickCapture(e: React.MouseEvent) {
      if (swiped.current && e.detail) {
        e.preventDefault()
        e.stopPropagation()
        swiped.current = false
      }
    },
  }

  return <section className="animal-picker" aria-label="Выбор животного" aria-roledescription="Карусель"
    onKeyDown={e => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      e.preventDefault()
      const next = modulo(selected + (e.key === "ArrowLeft" ? -1 : 1))
      setSelected(next)
      if ((e.target as Element).closest(".animal-switch button")) {
        e.currentTarget.querySelectorAll<HTMLButtonElement>(".animal-switch button")[next]?.focus({preventScroll: true})
      }
    }}>
    <AnimalPreview animal={animal}/>
    <div className="animal-switch" {...gestures}>
      <AnimatedTooltip selected={selected} onSelect={setSelected}
        items={animals.map((a, i) => ({
          id:a.id, name:a.name, designation:a.about, image:`assets/ar/${a.id}-thumb.webp`,
          badge:earned[i] ? a.award : undefined,
        }))}/>
    </div>
    <span className="animal-sr" aria-live="polite" aria-atomic="true">{animal.name}. {animal.about}. {action}.</span>
    <div className={platform === "android" ? "animal-camera-link with-notice" : "animal-camera-link"}>
      <a className="animal-open" href={canPlace === null ? undefined : href} aria-disabled={canPlace === null || undefined}>
        {canPlace ? <span className="animal-scan" aria-hidden="true"><Scan size={24}/></span> : <Box aria-hidden="true" size={23}/>}
        {action}
      </a>
      {platform === "android" && <p>Здесь работают Сервисы Google Play для AR (ARCore). Действует{" "}
        <a href="https://policies.google.com/privacy?hl=ru" target="_self" rel="noreferrer">политика конфиденциальности Google</a>.
      </p>}
    </div>
  </section>
}

