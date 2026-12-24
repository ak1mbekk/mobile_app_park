import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ScanEye, ZoomIn, X } from 'lucide-react'

// Match the full 760 × 504 photograph, including its margins in a short reader.
function WaterMarks() {
  return <svg className="cp-guide" viewBox="0 0 760 504" aria-hidden="true">
    <g className="cp-surface">
      <path d="M-50 353 Q0 347 50 353 T150 353 T250 353 T350 353 T450 353 T550 353 T650 353 T750 353 T850 353 V520 H-50Z" fill="#157285" fillOpacity=".42"/>
      <path d="M-50 353 Q0 347 50 353 T150 353 T250 353 T350 353 T450 353 T550 353 T650 353 T750 353 T850 353" stroke="#ccfcf6" strokeWidth="3" fill="none"/>
    </g>
    {[
      {title:"Уши", x:218,y:199,tx:112,ty:118,w:106},
      {title:"Глаза", x:288,y:259,tx:341,ty:117,w:134},
      {title:"Ноздри", x:431,y:321,tx:569,ty:183,w:158},
    ].map(({title,x,y,tx,ty,w},i)=><g key={title} className="cp-pin" style={{animationDelay:i*120+"ms"}}>
      <path d={`M${tx} ${ty} L${x} ${y-22}`} fill="none" stroke="#fffcf1" strokeWidth="3"/>
      <circle cx={x} cy={y} r={22} stroke="#fff9dc" strokeWidth="4" fill="none"/>
      <rect x={tx-w/2} y={ty-27} rx="12" width={w} height="54" fill="#163a31"/>
      <text x={tx} y={ty+10} textAnchor="middle" fill="#fffbed" fontSize="32" fontWeight="600">{title}</text>
    </g>)}
  </svg>
}

function Pups() {
  return <svg className="cp-guide" viewBox="0 0 760 504" aria-hidden="true">
    {[[143,270],[462,350]].map(([x,y],i)=><g key={i} className="cp-pin" style={{animationDelay:i*300+'ms'}}>
      <circle cx={x} cy={y} r="42" stroke="#fff5ce" strokeWidth="2" fill="none"/>
      <circle cx={x} cy={y} r="32" fill="#fff4cc"/>
      <text x={x} y={y+13} textAnchor="middle" fill="#234533" fontSize="38" fontWeight="700">{i+1}</text>
    </g>)}
  </svg>
}

// Diagram of a hind foot seen from above. Colour marks the two partial webs.
function Hindfoot() {
  const tone=useId()
  return <div className="cp-plate">
    <svg viewBox="0 0 184 203" aria-hidden="true">
      <defs>
        <linearGradient id={tone} x1="0%" y1="0%" x2="95%" y2="40%">
          <stop stopColor="#95633b"/><stop offset=".46" stopColor="#deaf78"/><stop offset="1" stopColor="#9b6946"/>
        </linearGradient>
      </defs>
      <g fill="none" stroke="#448e87" strokeWidth="1.7" strokeLinecap="round" strokeDasharray="9 7" className="cp-flow">
        <path d="M13 18 Q2 76 27 106 T22 202"/><path d="M172 23 Q188 76 159 111 T166 204"/>
        <path d="M25 14 Q13 79 38 107 T36 204"/><path d="M158 22 Q174 76 148 105 T151 200"/>
      </g>
      <g strokeLinejoin="round" strokeLinecap="round" stroke="#674b35" strokeWidth="1.8">
        <path fill={`url(#${tone})`} d="M52 204Q61 164 51 140L36 97Q34 86 28 68C20 45 29 38 42 46Q53 51 60 71L76 100 74 47Q73 20 85 15Q98 10 104 28L109 97 120 78Q132 42 148 44C167 46 151 85 145 100L131 144Q121 165 132 204"/>
        {Array.from({ length:82 },(_,i)=>{
          const x=61+(i*19.73)%60,y=119+(i*29.31)%80
          const dx=(x-91)*.19
          return <path key={i} d={`M${x} ${y}q${dx*.7} -9 ${dx} ${-10-(i%10)}`} fill="none" opacity=".39" stroke={i%3 ? "#805032" : "#f7d29d"} strokeWidth=".92"/>
        })}
        <path className="cp-web" fill="#eaba4d" d="M58 67Q71 77 75 55L80 108Q65 88 58 67ZM107 55Q114 81 129 61L107 108Z"/>
        <path fill="#4a392e" d="M45 51Q41 35 26 33Q20 41 30 59ZM80 28Q77 12 86 7Q99 7 100 26ZM138 52Q145 36 158 35Q164 41 154 61Z"/>
        <path fill="none" stroke="#f8d4a0" opacity=".72" strokeWidth="1.5" d="M29 40L33 50M86 13L85 21M150 43L146 49"/>
        <path fill="none" strokeWidth="1.2" d="M81 55Q91 48 101 54M82 61Q91 55 100 60M39 82L50 74M136 77L146 84"/>
      </g>
    </svg>
    <div><strong>Задняя лапа</strong><span>Между тремя пальцами видны две перепонки.</span></div>
  </div>
}

function Incisors() {
  const tone=useId()
  return <div className="cp-plate cp-bite">
    <svg viewBox="0 0 184 203" aria-hidden="true">
      <defs>
        <linearGradient id={tone}>
          <stop stopColor="#c68e4d"/><stop offset=".25" stopColor="#fae1ab"/><stop offset=".69" stopColor="#f8d786"/><stop offset="1" stopColor="#e9b564"/>
        </linearGradient>
      </defs>
      <path d="M16 154Q88 124 169 152L161 192Q95 204 21 191Z" fill="#cb8a6e" stroke="#93573c" strokeWidth="2"/>
      <g className="cp-teeth" stroke="#775534" strokeWidth="2.2" strokeLinejoin="round">
        {[0,1].map(n=><g key={n} transform={n ? "translate(183 0) scale(-1 1)" : ""}>
          <path d="M44 174C34 126 36 83 46 49L86 42Q92 107 88 171Z" fill={`url(#${tone})`}/>
          <path d="M46 49L86 42 86 55 44 61Z" fill="#fff9d9"/>
          <path d="M47 64Q41 110 50 150M55 67Q51 99 53 114" fill="none" stroke="#d19a4d"/>
        </g>)}
      </g>
      <path d="M14 147Q33 135 54 144Q78 153 91 141Q109 154 132 143Q155 136 170 150L166 193Q95 204 20 192Z" fill="#dfa789" stroke="#93573c" strokeWidth="2"/>
      <g stroke="#48743d" strokeWidth="2" strokeLinecap="round" fill="none" className="cp-grass">
        <path d="M8 3Q35 21 76 31L22 7Z" fill="#7fa24a"/>
        <path d="M39 5Q75 16 145 23Q87 26 39 5Z" fill="#adbd58"/>
        <path d="M162 4Q142 17 106 29L174 9Z" fill="#799842"/>
      </g>
      <path className="cp-lift" stroke="#365942" fill="none" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round" d="M160 132V72M151 82L160 72 169 82"/>
    </svg>
    <div><strong>Резцы</strong><span>Края стираются о траву, а зубы продолжают расти.</span></div>
  </div>
}

const observations = {
  'fact-surface': ['Показать детали','Глаза, уши и ноздри видны над водой.',WaterMarks],
  'fact-webbing': ['Рассмотреть лапу','Схема задней лапы. Между тремя пальцами две небольшие перепонки.',Hindfoot],
  'fact-incisors': ['Как растут зубы','Схема резцов. Края стираются, но зубы продолжают расти.',Incisors],
  'fact-family': ['Сосчитать малышей','У взрослой капибары спят два малыша.',Pups],
} as const

export function Observation({ topic }: { topic:string }) {
  const [active,setActive]=useState(false)
  const id=useId()
  const toggle=useRef<HTMLButtonElement>(null)
  useLayoutEffect(()=>{
    if (!active) return
    const photo=toggle.current?.closest('.habitat')
    const reader=photo?.closest('#reading')
    if (!photo || !reader) return
    // A tap near the lower edge can leave the close control above the viewport.
    const frame=photo.getBoundingClientRect(), view=reader.getBoundingClientRect()
    if (frame.top<view.top-1 || frame.bottom>view.bottom-8) {
      reader.scrollBy({top:frame.top-view.top,behavior:'instant'})
    }
  },[active])
  if (!Object.prototype.hasOwnProperty.call(observations,topic)) return null
  const [action,description,Diagram]=observations[topic as keyof typeof observations]
  const Icon=active ? X : topic === 'fact-webbing' ? ZoomIn : ScanEye
  return <div className="cp-observe" data-active={active || undefined}
    onKeyDown={e=>{if(active && e.key==='Escape'){setActive(false);toggle.current?.focus({preventScroll:true})}}}>
    <div id={id} role="img" aria-label={description} hidden={!active}>
      {active && <Diagram/>}
    </div>
    <button type="button" className="cp-inspect" ref={toggle} aria-expanded={active} aria-controls={id}
      aria-label={active ? 'Закрыть подсказку' : action}
      onClick={()=>setActive(!active)}>
      <Icon aria-hidden="true" size={19} strokeWidth={2}/>{!active && action}
    </button>
    <span className="cp-announcement" role="status">{active ? description : ''}</span>
  </div>
}
