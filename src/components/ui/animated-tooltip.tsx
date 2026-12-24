"use client"

import {useState, type CSSProperties, type PointerEvent} from "react"
import {AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform} from "framer-motion"
import {cn} from "@/lib/utils"

type Portrait = {
  id: string
  name: string
  designation: string
  image: string
  badge?: {name: string; image: string}
}

type Props = {
  items: Portrait[]
  selected: number
  onSelect: (index: number) => void
  className?: string
}

// Leave the selected name visible between interactions. Touch and keyboard
// users get the same information as someone hovering over a portrait.
export function AnimatedTooltip({items, selected, onSelect, className}: Props) {
  const [hover, setHover] = useState<number | null>(null)
  const [focus, setFocus] = useState<number | null>(null)
  const preview = hover ?? focus ?? selected
  const item = items[preview]
  const reduced = useReducedMotion()
  const x = useMotionValue(0)
  const spring = {stiffness: 190, damping: 16}
  const rotate = useSpring(useTransform(x, [-1, 1], [-5, 5]), spring)
  const shift = useSpring(useTransform(x, [-1, 1], [-8, 8]), spring)

  function track(event: PointerEvent<HTMLButtonElement>, i: number) {
    if (event.pointerType === "touch" || event.buttons) return
    setHover(i)
    if (reduced) return
    const box = event.currentTarget.getBoundingClientRect()
    x.set((event.clientX - box.left) * 2 / box.width - 1)
  }

  return <div className={cn("animal-portraits", className)} role="group" aria-label="Выбери животное"
    onPointerLeave={() => {setHover(null); x.set(0)}}
    onPointerDown={event => {
      setFocus(null)
      // A mouse press should keep its preview until the click selects it.
      if (event.pointerType === "touch") {setHover(null); x.set(0)}
    }}>
    <AnimatePresence initial={false}>
      <div key={item.id} className="animal-tip-slot" aria-hidden="true"
        style={{"--slot": preview - (items.length - 1) / 2} as CSSProperties}>
        <motion.div className="animal-tooltip" data-tip={item.id}
          initial={reduced ? false : {opacity:0, y:14, scale:.72}}
          animate={{opacity:1, y:0, scale:1}}
          exit={reduced ? {opacity:0} : {opacity:0, y:5, scale:.94}}
          transition={reduced ? {duration:0} : {type:"spring", stiffness:340, damping:23, opacity:{duration:.12}}}
          style={reduced ? undefined : {x:shift, rotate}}>
          <strong>{item.name}</strong>
          <span>{item.designation}</span>
        </motion.div>
      </div>
    </AnimatePresence>
    {items.map((animal, i) => <button key={animal.id} type="button" className={"photo-" + animal.id}
      data-animal={animal.id} aria-pressed={i === selected} data-preview={i === preview}
      aria-label={animal.name + (animal.badge ? ". Получен знак «" + animal.badge.name + "»" : "")}
      aria-description={animal.designation}
      onFocus={e => {
        if (e.currentTarget.matches(":focus-visible")) {setHover(null); x.set(0); setFocus(i)}
      }}
      onBlur={() => setFocus(null)}
      onPointerEnter={e => track(e, i)} onPointerMove={e => track(e, i)}
      onPointerLeave={() => {setHover(null); x.set(0)}}
      onClick={() => onSelect(i)}>
      <span className="animal-thumbnail"><img width={100} height={100} src={animal.image} alt="" draggable={false}/></span>
      {animal.badge && <img className="animal-earned" src={animal.badge.image} alt="" draggable={false}/>}
    </button>)}
  </div>
}
