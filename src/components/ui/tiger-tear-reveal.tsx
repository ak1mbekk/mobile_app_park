"use client"

import * as React from "react"

interface TigerTearRevealProps {
  progress: number
  height?: string
}

const CX = 500, CY = 318, FAR = 5000
const FONT = '"IBM Plex Sans", Arial, sans-serif'

export type Pt = [number, number]

/** Seeded PRNG (mulberry32), so the tear and its fibres are the same every visit. */
export function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const clamp01 = (x: number) => (x <= 0 ? 0 : x > 1 ? 1 : x)

export function smooth(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** One scroll value drives five beats. */
export function stages(p: number) {
  return {
    crack: smooth(0.03, 0.2, p), // a crack runs out from the middle of the word
    open: smooth(0.18, 0.62, p), // the sheet tears and the halves pull apart
    rise: smooth(0.26, 0.74, p), // the caracal comes up from behind
    pop: smooth(0.58, 0.88, p), // and brings the eyes into the light
    shake: smooth(0.16, 0.22, p) * (1 - smooth(0.26, 0.36, p)), // the jolt of the rip
  }
}

/**
 * The tear, left to right across the whole sheet: a slight rising diagonal,
 * a slow wander, fine fibres and the odd big tooth. `x` always increases.
 */
export function tearLine(seed = 11, from = -800, to = 1800, step = 9, cx = 500, cy = 318, angle = -7): Pt[] {
  const r = rng(seed)
  const slope = Math.tan((angle * Math.PI) / 180)
  const out: Pt[] = []
  for (let x = from; x <= to; x += step) {
    const fibre = (r() - 0.5) * 5
    const tooth = r() < 0.09 ? (r() - 0.5) * 26 : 0
    const wander = Math.sin(x * 0.019 + seed) * 10 + Math.sin(x * 0.053 + seed * 2) * 4
    out.push([x, cy + (x - cx) * slope + wander + fibre + tooth])
  }
  return out
}

/** Where each half goes as the tear opens. Both are still at open = 0. */
export function pieceMotion(open: number) {
  return {
    top: { dx: -10 * open, dy: -142 * open, rot: -2.6 * open },
    bottom: { dx: 12 * open, dy: 140 * open, rot: 2.1 * open },
  }
}

/** Width of the white paper core exposed along a torn edge. */
export function fibreWidths(n: number, open: number, seed = 5) {
  const r = rng(seed)
  const k = Math.min(1, open * 4)
  return Array.from({ length: n }, (_, i) => k * (2.5 + 6 * (0.5 + 0.5 * Math.sin(i * 0.37 + seed)) * (0.6 + r() * 0.8)))
}

const d = (pts: Pt[], close = true) =>
  "M" + pts.map(([x, y]) => x.toFixed(1) + " " + y.toFixed(1)).join("L") + (close ? "Z" : "")

const CURLS: Record<"top" | "bottom", [number, number, number][]> = {
  top: [
    [300, 44, 30],
    [575, 30, 20],
    [790, 52, 34],
  ],
  bottom: [
    [205, 50, 32],
    [470, 34, 22],
    [690, 40, 28],
  ],
}

// Only the two sheet transforms, highlights and shadows vary per frame.
// Precompute the fibre paths once, even on a long, slow touch gesture.
const line = tearLine(11, -1650, 2650, 9, CX, CY, -3.2)
const seam = d(line, false)
function paperPaths(side: "top" | "bottom") {
  const up = side === "top"
  const shape = up
    ? [[line[0][0], -FAR] as Pt, [line[line.length - 1][0], -FAR] as Pt, ...[...line].reverse()]
    : [...line, [line[line.length - 1][0], FAR] as Pt, [line[0][0], FAR] as Pt]
  const widths = fibreWidths(line.length, 1, up ? 5 : 8)
  // the white paper core along the edge, on this half's side of it
  const core = line.concat(line.map(([x, y], i) => [x, y + (up ? -widths[i] : widths[i])] as Pt).reverse())
  const curls = CURLS[side].map(([cx, hw, depth]) => {
    const pts = line.filter(([x]) => Math.abs(x - cx) <= hw)
    const back = pts.map(([x, y]) => {
      const s = Math.cos(((x - cx) / hw) * (Math.PI / 2))
      return [x + (up ? 6 : -6) * s, y + (up ? 1 : -1) * depth * s * s] as Pt
    })
    return d(pts.concat(back.reverse()))
  })
  return { shape: d(shape), core: d(core), curls }
}
const paper = {top: paperPaths("top"), bottom: paperPaths("bottom")}

function Half({ id, side, open, children }: {
  id: string
  side: "top" | "bottom"
  open: number
  children: React.ReactNode
}) {
  const up = side === "top"
  const m = pieceMotion(open)[side]
  const { shape, core, curls } = paper[side]
  const transform =
    "translate(" + m.dx.toFixed(2) + " " + m.dy.toFixed(2) + ") rotate(" + m.rot.toFixed(3) + " " + CX + " " + CY + ")"
  const clip = id + "-" + side
  return (
    <g transform={transform}>
      {/* the half's own shadow on the portrait */}
      <path d={seam} fill="none" stroke="#000" strokeWidth={22}
        strokeOpacity={0.55 * Math.min(1, open * 3)}
        transform={`translate(0 ${up ? 10 : -10})`} filter={`url(#${id}-soft)`} />
      <clipPath id={clip}>
        <path d={shape} />
      </clipPath>
      <g clipPath={"url(#" + clip + ")"}>{children}</g>
      <g opacity={Math.min(1, open * 3)}>
        <path d={core} fill="#ffffff" />
        {curls.map((c, i) => (
          <path key={i} d={c} fill={`url(#${id}-curl-${side})`} stroke="#fff" strokeWidth={1} />
        ))}
      </g>
    </g>
  )
}

function Paws({ x, y, scale }: { x: number; y: number; scale: number }) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`} fill="var(--muted)">
    {[[26, -76, 195], [-35, 4, 201], [-9, 87, 160]].map(([dx, dy, angle], i) =>
      <use key={i} href="#i-paw" x="-26" y="-26" width="52" height="52"
        transform={`translate(${dx} ${dy}) rotate(${angle})`} opacity={.88 - i * .24} />)}
  </g>
}

/**
 * The reader supplies the same progress for a swipe in either direction.
 * The portrait is one photograph; the reveal is driven by the reader, without timers.
 */
export default function TigerTearReveal({ progress, height = "100%" }: TigerTearRevealProps) {
  const ref = React.useRef<SVGSVGElement>(null)
  const [aspect, setAspect] = React.useState(1.5)
  React.useLayoutEffect(() => {
    const svg = ref.current
    if (!svg) return
    const measure = () => {
      if (svg.clientWidth && svg.clientHeight) setAspect(svg.clientHeight / svg.clientWidth)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])

  const id = "tear" + React.useId().replace(/[^a-zA-Z0-9]/g, "")
  const width = Math.max(1000, 690 / aspect)
  const h = width * aspect
  const p = clamp01(progress)
  const { crack, open, rise, pop, shake } = stages(p)
  const phase = p < .03 ? "closed" : p < .85 ? "tear" : "eyes"
  const split = line.filter(([x]) => Math.abs(x - CX) <= crack * width * .54)
  const nudge = Math.sin(p * 79) * shake * 3.2
  // The same photo stays mounted behind the opaque sheet. In source pixels
  // the two irises are centred at (462,640) and (724,636).
  const zoom = 1.8 + (1 - pop) * .08
  const photoX = CX - 593 * zoom
  const photoY = CY - 638 * zoom + (1 - rise) * 186
  const sheet = (
    <g>
      <rect x={-FAR} y={-FAR} width={2*FAR} height={2*FAR} fill="var(--paper)" />
      <text x={CX} y={CY + 76} fontFamily={FONT} fontSize={219} fontWeight={750}
        letterSpacing="-8" textAnchor="middle" fill="var(--ink)"
        textLength="898" lengthAdjust="spacingAndGlyphs">КАРАКАЛ</text>
      {aspect >= .75 && <g opacity={1 - open}>
        <Paws x={CX} y={CY - h * .31} scale={Math.min(1.33, h / 930)} />
      </g>}
      <g transform={`translate(${CX} ${CY + h * .352})`} opacity={1 - crack}>
        <path d="M0 -46V42m-23-23L0 43l23-24" stroke="var(--ink)" strokeWidth="5"
          fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </g>
    </g>
  )
  return (
    <svg ref={ref} viewBox={`${CX-width/2} ${CY-h/2} ${width} ${h}`} role="img"
      data-phase={phase} aria-label="Каракал. При прокрутке бумага расходится, открывая золотистые глаза каракала."
      style={{ display: "block", width: "100%", height, overflow: "hidden" }}>
      <defs>
        <linearGradient id={id + "-curl-top"} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d9d4cb" />
        </linearGradient>
        <linearGradient id={id + "-curl-bottom"} x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#d9d4cb" />
        </linearGradient>
        <filter id={id + "-soft"} x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="8" />
        </filter>
        <clipPath id={id + "-band"}>
          <rect x={-FAR} y={CY-h*.46} width={2*FAR} height={h*.92} />
        </clipPath>
        <linearGradient id={id + "-shade"}>
          <stop offset="0" stopColor="#2d1b0e" />
          <stop offset=".12" stopColor="#2d1b0e" stopOpacity="0" />
          <stop offset=".88" stopColor="#2d1b0e" stopOpacity="0" />
          <stop offset="1" stopColor="#2d1b0e" />
        </linearGradient>
      </defs>
      <g clipPath={`url(#${id}-band)`} visibility={open ? "visible" : "hidden"}>
        <rect x={-FAR} y={CY-h/2} width={2*FAR} height={h} fill="#2d1b0e" />
        <g opacity={.5 + .5 * pop}>
          <image href="assets/ar/caracal-portrait.webp" x={photoX} y={photoY}
            width={1122*zoom} height={1402*zoom} />
          <rect x={photoX} y={photoY} width={1122*zoom} height={1402*zoom} fill={`url(#${id}-shade)`} />
        </g>
      </g>
      <g transform={`translate(${nudge} ${nudge * .4})`}>
        {open > 0 ? <>
          <Half id={id} side="top" open={open}>{sheet}</Half>
          <Half id={id} side="bottom" open={open}>{sheet}</Half>
        </> : sheet}
        {split.length > 1 && open < .15 &&
          <path d={d(split, false)} fill="none" stroke="#67472d" strokeWidth="3.5"
            strokeLinejoin="bevel" opacity={1 - open / .15} />}
      </g>
    </svg>
  )
}
