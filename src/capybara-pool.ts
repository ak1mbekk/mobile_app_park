// Coordinates are in the fixed viewport. The optics are drawn separately from
// the actors so a low resolution water pass never softens the fur or the type.
const vertex = `
attribute vec2 a;
varying vec2 uv;
void main(){uv=vec2(0.5+0.5*a.x,0.5-0.5*a.y);gl_Position=vec4(a,0.,1.);}`

const fragment = `
precision highp float;
varying vec2 uv;
uniform float time;
uniform float aspect;
uniform float depth;
uniform vec3 crest;
uniform vec3 raft;
uniform vec3 swimmer;

vec2 seed(vec2 p){
  vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  p3+=dot(p3,p3.yzx+33.33);
  return fract((p3.xx+p3.yz)*p3.zy);
}
// A net of moving light cusps where neighbouring waves focus on the pool floor.
float focus(vec2 p, float t) {
  vec2 root=floor(p), local=fract(p);
  float near=9., next=9.;
  for(int j=-1;j<2;j++)for(int i=-1;i<2;i++){
    vec2 d=vec2(float(i),float(j));
    vec2 r=seed(root+d);
    vec2 delta=d+.5+.42*sin(t+.8*sin(t*.4+r.yx*6.28)+6.283*r)-local;
    float sq=dot(delta,delta);
    next=min(next,max(sq,near));
    near=min(near,sq);
  }
  float k=sqrt(next)-sqrt(near);
  return .72*exp(-k*24.)+.28*exp(-k*5.);
}
float wake(vec2 pt, vec3 at, vec2 shape,float offset){
  // Measure the wake in body lengths so rotating a phone does not leave
  // the small swimmer inside a disproportionately large circle.
  vec2 d=(pt-at.xy)*shape/at.z;
  float r=length(d);
  return sin(62.*r-4.1*time+offset+sin(d.x*14.+time)) * exp(-abs(r-.23)*9.);
}
void main() {
  vec2 s=vec2(1.,aspect);
  vec2 xy=uv*s;
  float t=time*.52;
  // Under the surface only the light shafts and the near-surface caustics
  // remain. Avoid evaluating the reflection and wake for every deep pixel.
  float waterline=1.14-depth*1.30 + .016*sin(uv.x*12.+t*3.)+.014*cos(uv.x*6.-t*1.4);
  vec3 deep=vec3(0.);
  if(uv.y>waterline-.028) {
    float a=atan(xy.x-.24,xy.y+.12);
    float ray=.5+.24*sin(a*22.+t)+.14*sin(a*41.-t*.56)+.11*sin(a*80.+t*.4);
    deep=mix(vec3(.12,.58,.59),vec3(.016,.205,.28),pow(uv.y,.74));
    deep+=vec3(.41,.43,.34)*ray*exp(-3.3*uv.y);
    if(uv.y>.42 && uv.y>waterline+.06) {
      gl_FragColor=vec4(deep,1.);
      return;
    }
  }
  vec2 p=vec2(uv.x-.5,xy.y*1.35)/(1.+.48*uv.y);
  float x=p.x, y=p.y;
  vec2 wave=vec2(sin(16.*y+4.*x+t)+.7*sin(22.*x-12.*y+t*1.5),
                 cos(18.*x+t*1.12)+.5*sin(25.*y+9.*x-1.6*t));
  wave+=.45*vec2(cos(29.*x-4.*y+1.4*t),cos(31.*y+5.*x+t));
  float ripple=wake(xy,raft,vec2(.46,1.02),.5)*.78+wake(xy,swimmer,vec2(.52,1.48),1.2);
  vec2 v=(xy-crest.xy)*vec2(1.,1.45);
  float front=length(v)-crest.z*.57;
  ripple+=sin(front*105.)*exp(-abs(front)*18.)*(1.-smoothstep(.0,1.35,crest.z))*2.2;
  vec2 q=p+.018*wave+.005*ripple;
  vec2 chop=vec2(sin(53.*q.y+17.*q.x-1.6*t),cos(42.*q.x-38.*q.y+.9*t));
  float f=focus(q*6.6+.134*wave+.046*chop,t*.64);
  float side=cos(3.*x-4.*y+t*.23)*.5+.5;
  float noise=wave.x*.045+wave.y*.048+.078*ripple+.065*side;
  vec3 shade=mix(vec3(.34,.75,.72),vec3(.055,.435,.49),smoothstep(.0,1.,uv.y));
  vec3 color=shade+vec3(.33,.38,.31)*noise;
  float shimmer=.36+.14*wave.y+.13*sin(y*13.+t)+.09*chop.x;
  color+=vec3(.25,.29,.19)*f*max(.04,shimmer);
  // Warm sky reflection, broken up by the short waves on the surface.
  float sun=exp(-length((uv-vec2(.26,.02))*vec2(1.5,2.1))*2.1);
  color+=vec3(.39,.20,.12)*sun;
  float glimmer=sin(115.*q.y+wave.x*2.+t)*.24+sin(54.*q.x-132.*q.y+t)*.14;
  color+=vec3(.46,.43,.34)*pow(clamp((wave.x+.65*wave.y+.8*ripple+glimmer)*.32,0.,1.),7.)*(.30+sun);
  deep+=vec3(.25,.42,.35)*f*exp(-uv.y*13.);
  waterline+=wave.y*.004;
  float under=smoothstep(waterline-.016,waterline+.014,uv.y);
  color=mix(color,deep,under);
  color+=vec3(.42,.39,.32)*exp(-abs(uv.y-waterline)*132.);
  gl_FragColor=vec4(color,1.);
}`

function makeSea(canvas: HTMLCanvasElement) {
  const gl=canvas.getContext("webgl",{antialias:false,alpha:false,depth:false,preserveDrawingBuffer:false})
  if (!gl) return null
  const program=gl.createProgram()
  if (!program) return null
  for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]] as const) {
    const shader=gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader,source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) return null
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) return null
  gl.useProgram(program)
  const a=gl.getAttribLocation(program,"a")
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW)
  gl.enableVertexAttribArray(a)
  gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0)
  const [aspect,time,crest,depth,raft,swimmer]=["aspect","time","crest","depth","raft","swimmer"].map(k=>gl.getUniformLocation(program,k))
  return (w:number,h:number,t:number,d:number,tap:Tap,cx:number,cy:number,span:number,sx:number,sy:number,size:number)=>{
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.uniform1f(aspect,h/w)
    gl.uniform1f(time,t)
    gl.uniform1f(depth,d)
    gl.uniform3f(crest,tap.x/w,tap.y/w,t-tap.time)
    gl.uniform3f(raft,cx/w,cy/w,span/w)
    gl.uniform3f(swimmer,sx/w,sy/w,size/w)
    gl.drawArrays(gl.TRIANGLES,0,3)
  }
}

interface Tap {x:number, y:number, time:number}
const tau = Math.PI * 2
const { sin, cos, min, max } = Math
const smooth=(a:number,b:number,x:number)=>{
  const t=min(1,max(0,(x-a)/(b-a)))
  return t*t*(3-2*t)
}

function surfaceShadow(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number) {
  c.save()
  c.translate(x,y)
  c.scale(w,h)
  const shadow=c.createRadialGradient(0,0,.03,0,0,1)
  shadow.addColorStop(0,"#013449bc")
  shadow.addColorStop(.71,"#034e6c63")
  shadow.addColorStop(1,"#034e6c00")
  c.fillStyle=shadow
  c.fillRect(-1,-1,2,2)
  c.restore()
}

function ring(c:CanvasRenderingContext2D,x:number,y:number,rx:number,ry:number,t:number,alpha:number) {
  c.save()
  c.lineCap="round"
  for(let n=0;n<13;n++) {
    const a=n*tau/13+.065*sin(t+n)
    c.beginPath()
    c.ellipse(x,y,rx,ry,.014*sin(t),a,a+.29+.205*sin(n*21+t*2))
    c.lineWidth=.45+.66*(1+sin(n*5.2+t))
    c.strokeStyle=n%4===0?"#bcf4e4":"#fbfff5"
    c.globalAlpha=alpha*(.54+.43*sin(t*.78+n*8))
    c.stroke()
  }
  c.restore()
}

function glints(c:CanvasRenderingContext2D,w:number,h:number,time:number) {
  c.save()
  c.fillStyle="#fffce1"
  for (let i=0;i<80;i++) {
    const flicker=max(0,cos(time*(1.9+i%3*.25)+i*73.26))**16
    if (flicker<.03) continue
    const x=w*(.5+.49*sin(i*255.25)+.01*sin(i*2+time)),y=h*(.5+.48*cos(i*317.34))+.007*w*sin(time*1.6+i)
    const size=flicker*(1.7+i%4)
    c.globalAlpha=.77*flicker
    c.beginPath()
    c.ellipse(x,y,size,size*.33,-.1,0,tau)
    c.fill()
    if(i%4===1) {
      c.beginPath()
      c.ellipse(x,y,size*.18,size*1.2,.06,0,tau)
      c.fill()
    }
  }
  c.restore()
}

// Separate eyelids and specular highlights registered to the 1536 × 1024 artwork.
function eye(c:CanvasRenderingContext2D,x:number,y:number,r:number,angle:number,open:number) {
  if(open<=.02) return
  c.save()
  c.translate(x,y)
  c.rotate(angle)
  c.scale(r,r)
  c.beginPath()
  c.moveTo(-1,0)
  c.bezierCurveTo(-.65,-.38-.63*open,.65,-.38-.63*open,1,0)
  c.bezierCurveTo(.47,.89*open,-.5,.9*open,-1,0)
  c.closePath()
  const iris=c.createRadialGradient(-.24,-.05,.08,0,0,.87)
  iris.addColorStop(0,"#20140e")
  iris.addColorStop(.58,"#30190b")
  iris.addColorStop(.84,"#8e4a20")
  iris.addColorStop(1,"#30140a")
  c.fillStyle=iris
  c.fill()
  c.strokeStyle="#381c10"
  c.lineWidth=.08
  c.stroke()
  c.clip()
  c.fillStyle="#f6fcff"
  c.beginPath()
  c.arc(-.35,-.32,.19,0,tau)
  c.arc(.34,-.15,.077,0,tau)
  c.fill()
  c.restore()
}

function bubbles(c:CanvasRenderingContext2D,w:number,h:number,t:number,depth:number) {
  c.save()
  for(let i=0;i<48;i++) {
    const r=(.7+Math.pow(.5+.5*sin(i*42.41),5)*9)*w/390
    const y=h*(1.08-((i*.618+t*(.041+r*.005)+depth*.41)%1)*1.25)
    const x=w*(.5+.45*cos(i*138.43)) + r*sin(i*5+t*1.6)
    if(y/h<1.17-depth*1.3) continue
    c.globalAlpha=.6
    c.beginPath()
    c.arc(x,y,r,0,tau)
    c.lineWidth=.8
    c.strokeStyle="#dcfeffb0"
    c.fillStyle="#8ff4ff25"
    c.fill()
    c.stroke()
    c.beginPath()
    c.arc(x,y,r*.74,3.64,4.6)
    c.lineWidth=1.3
    c.strokeStyle="white"
    c.stroke()
  }
  c.restore()
}

// When WebGL is unavailable, trace the caustic folds on a coarse moving
// lattice. Reuse the same path for a broad glow and its bright centre.
function paintedSea(c:CanvasRenderingContext2D,w:number,h:number,t:number) {
  c.save()
  const wash=c.createLinearGradient(0,0,w*.2,h)
  wash.addColorStop(0,"#74dac7")
  wash.addColorStop(.55,"#359eaa")
  wash.addColorStop(1,"#086776")
  c.fillStyle=wash
  c.fillRect(0,0,w,h)
  const sun=c.createRadialGradient(.26*w,0,0,.26*w,0,.7*w)
  sun.addColorStop(0,"#eaffcc7a")
  sun.addColorStop(1,"#eaffcc00")
  c.fillStyle=sun
  c.fillRect(0,0,w,h)
  const cell=max(28,w/9)
  const layer=new Path2D()
  const point=(x:number,y:number):[number,number]=>[
    cell*(x+.29*sin(x*1.45+y*2.7+t*.74)+.2*cos(y*1.27-t*.6)),
    cell*.78*(y+.28*cos(x*2.1-y*1.4-t*.66)+.24*sin(x*1.45+y*1.2+t*.49)),
  ]
  for(let i=-1;i<w/(1.5*cell)+2;i++) {
    for(let j=-2;j<h/(1.35*cell)+2;j++) {
      const x=i*1.5,y=(j+(i&1)/2)*Math.sqrt(3)
      layer.moveTo(...point(x+1,y))
      // Draw only the upper half of each cell, sharing vertices with its neighbours.
      for (let side=0;side<3;side++) {
        const mid=(side+.5)*tau/6,end=(side+1)*tau/6
        layer.quadraticCurveTo(...point(x+.82*cos(mid),y-.82*sin(mid)),...point(x+cos(end),y-sin(end)))
      }
    }
  }
  c.lineCap="round"
  for (const width of [11,5,1.8]) {
    c.lineWidth=width
    c.strokeStyle=width>5?"#bcffed0a":width>2?"#bcffed0e":"#ceffed1d"
    c.stroke(layer)
  }
  c.restore()
}

// A backlit swimmer viewed from below the surface. The two pairs of legs
// alternate, with the feet trailing during the recovery part of each stroke.
function makeSilhouette() {
  const body=new Path2D("M3 32 Q4 27 16 24 L40 14 Q47 11 56 12 C52 6 55 1 61 2 Q69 2 65 13 Q76 17 95 14 C124 10 177 -2 203 22 C225 44 214 71 193 76 Q181 81 163 75 C140 77 115 86 83 75 Q68 72 55 61 Q47 57 33 60 Q19 63 13 57 Q2 57 3 47 Q1 42 3 32Z")
  const hind=new Path2D("M-19 -3 C-20 14 -14 22 1 24 Q18 26 23 30 Q31 38 53 33 Q55 31 51 31 L45 30 L56 28 Q57 25 51 26 L43 25 L48 23 L29 21 Q20 19 14 9 Q17 -3 11 -10Z")
  const fore=new Path2D("M-12 -6 Q-12 10 -5 19 Q-4 30 -9 36 L-19 45 Q-22 49 -19 49 L-12 46 L-17 51 Q-14 54 -9 49 Q-9 53 -5 50 C1 45 2 41 4 36 Q13 22 15 16 L11 -5Z")
  return (c:CanvasRenderingContext2D,w:number,h:number,t:number,depth:number)=>{
    const show=smooth(.68,.96,depth)
    if(show<=0) return
    c.save()
    c.globalAlpha=show
    c.translate(w*(.48+.21*(1-show)-.066*sin(.47*t)),h*((h<350?.266:.33)+.012*sin(t*1.25)))
    c.rotate(.035+.022*sin(1.34*t))
    const size=min(w*.62,h*.58)/245
    c.scale(size,size)
    c.translate(-119,-55)
    const stroke=t*2.35
    for (const far of [true,false]){
      c.fillStyle=far?"#105560":"#0b4952"
      const step=sin(stroke+(far?Math.PI:0))
      c.save()
      c.translate(far?80:88,60)
      c.rotate(.12-.52*step)
      c.fill(fore)
      c.restore()
      c.save()
      c.translate(far?189:177,57)
      c.rotate(.21+.36*step)
      c.fill(hind)
      c.restore()
    }
    c.fill(body)
    c.restore()
  }
}

function newImage(name:string) {
  const img=new Image()
  img.src="assets/ar/capybara-"+name+".webp"
  return img
}

export function mountCapybara(host:HTMLElement) {
  const water=document.createElement("canvas")
  const layer=document.createElement("canvas")
  const swimmerAction=document.createElement("button")
  const heading=document.createElement("div")
  const start=document.createElement("button")
  const hint=document.createElement("span")
  const silhouette=makeSilhouette()
  water.className="pool-sea"
  water.setAttribute("aria-hidden","true")
  layer.className="pool-canvas"
  layer.tabIndex=0
  layer.setAttribute("role","button")
  const sleepLabel="Капибара спит на круге, рядом плывёт другая. Разбудить капибару."
  layer.setAttribute("aria-label",sleepLabel)
  // Pointer hits follow the head on the canvas. Provide an equivalent
  // keyboard and screen-reader action without intercepting drag gestures.
  swimmerAction.type="button"
  swimmerAction.className="pool-swimmer"
  swimmerAction.style.cssText="position:absolute;top:0;left:0;padding:0;border:0;border-radius:50%;background:transparent;outline-color:white;outline-offset:2px;pointer-events:none"
  heading.className="pool-name"
  const title=document.createElement("b")
  title.textContent="Что торчит из воды?"
  title.style.cssText="text-align:center;text-wrap:balance;max-width:9em"
  heading.append(title)
  start.type="button"
  start.className="pool-start"
  start.textContent="К фактам"
  start.style.cssText="position:absolute;left:50%;transform:translateX(-50%);display:flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:8px 18px;font-size:16px;font-weight:600;background:#fbf5e9;color:#193e31;border:0;border-radius:16px;box-shadow:0 3px 10px #073e4440;touch-action:manipulation;white-space:nowrap;outline-offset:3px"
  const arrow=document.createElementNS("http://www.w3.org/2000/svg","svg")
  arrow.setAttribute("aria-hidden","true")
  arrow.setAttribute("viewBox","0 0 20 20")
  arrow.style.cssText="width:19px;height:19px"
  const path=document.createElementNS(arrow.namespaceURI,"path")
  path.setAttribute("d","M10 3V17M4 11L10 17L16 11")
  path.setAttribute("fill","none")
  path.setAttribute("stroke","currentColor")
  path.setAttribute("stroke-width","1.8")
  path.setAttribute("stroke-linecap","round")
  path.setAttribute("stroke-linejoin","round")
  arrow.append(path)
  start.append(arrow)
  start.addEventListener("click",()=>host.dispatchEvent(new CustomEvent("capy-start",{bubbles:true})))
  hint.textContent="Коснись капибары на круге"
  hint.setAttribute("aria-hidden","true")
  hint.style.cssText="position:absolute;text-align:center;pointer-events:none;color:#113e38;font-size:15px;line-height:1.2;font-weight:600;text-shadow:0 1px 5px #f4fff5a8"
  const hintKey="park:capybara-wake-hint"
  let showHint=true
  try { showHint=!sessionStorage.getItem(hintKey) } catch {}
  host.replaceChildren(water,layer,swimmerAction,heading,hint,start)
  const c=layer.getContext("2d")!
  const reduce=matchMedia("(prefers-reduced-motion: reduce)")
  let staticPose=reduce.matches
  const raft=newImage("float"), swimmer=newImage("swim")
  let sea=makeSea(water)
  let W=0,H=0,ratio=1,t=0,last=0,raf=0,p=0,paintedProgress=-1,visible=false
  let cx=0,cy=0,span=0,wake=-10,resetWake=0
  let sx=0,sy=0,headSize=0,dive=0,splash=-10,resetSplash=0
  let holdUntil=-10,rock=-10,roll=0
  let awake=false
  function dismissHint(){
    if(!showHint) return
    showHint=false
    hint.hidden=true
    try {sessionStorage.setItem(hintKey,"1")} catch {}
  }
  const touch:Tap={x:0,y:0,time:-10}
  const previousTap:Tap={...touch}
  const minPeriod=1000/30-1.6
  function sizeBuffer(canvas:HTMLCanvasElement,density:number){
    const w=Math.round(W*density),h=Math.round(H*density)
    if(canvas.width!==w)canvas.width=w
    if(canvas.height!==h)canvas.height=h
  }
  function measure() {
    W=host.clientWidth
    H=host.clientHeight
    if(!W || !H) return
    const wide=W>H*1.12
    start.style.bottom=wide?"8px":"max(13px,4%)"
    hint.style.top=wide?"9%":"max(12px,6%)"
    hint.style.left=wide?"55%":"5%"
    hint.style.width=wide?"42%":"90%"
    hint.hidden=!showHint || H<169
    title.style.fontSize=min(42,W*.094,H*.112)+"px"
    title.style.maxWidth=H<350?"96%":"9em"
    ratio=min(2,window.devicePixelRatio || 1,1300/max(W,H))
    // Reassigning even an unchanged width clears the canvas on re-entry.
    sizeBuffer(layer,ratio)
    sizeBuffer(water,min(1.3,630/max(W,H)))
    headSize=min(W*.378,H*.285)
    swimmerAction.style.width=max(44,headSize*.98)+"px"
    swimmerAction.style.height=max(44,headSize*.64)+"px"
    swimmerAction.setAttribute("aria-label",reduce.matches?"Пустить круги рядом с плывущей капибарой":"Плывущая капибара. Нырнуть.")
    request()
  }
  function draw(){
    const w=W,h=H,wide=w>h*1.12
    const depth=smooth(.03,.94,p)
    const compact=1-smooth(1.25,1.64,h/w)
    span=min(w*.888,h*(wide?.8:.64))
    const homeY=h*(wide?.37:.35-.022*compact)
    // On a short screen the raft used to hit the top of the frame before
    // the waterline reached it. Keep room for the tilt and bob at the crest.
    const lift=smooth(0,.84,p)*min(.196*h,max(0,homeY-.347*span-4))
    const cycle=t*.44-.6
    // Hide the turn below the surface. The nose also briefly dips on a tap.
    const dip=t-splash
    const naturalDive=smooth(.875,.993,Math.abs(sin(cycle)))
    dive=max(naturalDive,smooth(0,.27,dip)*(1-smooth(.39,.92,dip)))
    const headX=(u:number)=>w*((wide?.73:.51)-sin(u*.44-.6)*(wide?.153:.27))
    const headY=(u:number)=>h*((wide?.54:.723-.014*compact)+.016*sin((u*.44-.6)*2.7))-.88*lift+sin(u*3)*1.8
    sx=headX(t)
    sy=headY(t)
    const base=sy+headSize*.142
    const dt=t-wake
    const reaction=smooth(0,.16,dt)*(1-smooth(holdUntil,holdUntil+.38,t))
    const bob=reduce.matches ? 0 : sin((t-rock)*9)*Math.exp(-2.8*(t-rock))
    cx=w*((wide?.32:.505)+.022*sin(t*.71))
    cy=homeY-lift+span*(.015*sin(t*1.71)+.004*sin(t*3.07)+.03*bob)
    const tilt=-.031+.065*sin(t*.52)+.014*cos(t*1.47)+roll*bob
    const bottom=cy+span*.235
    if(showHint){
      hint.style.opacity=String(1-smooth(3.9,5.25,t))
      if(p>.015 || t>=5.25)dismissHint()
    }
    if(awake!==(reaction>.02)) {
      awake=reaction>.02
      layer.setAttribute("aria-label",awake?"Капибара проснулась и открыла глаза.":sleepLabel)
    }
    const onSurface=depth<.43
    if((layer.tabIndex===0)!==onSurface){
      if(!onSurface && (document.activeElement===layer || document.activeElement===swimmerAction))
        start.focus({preventScroll:true})
      swimmerAction.hidden=!onSurface
      layer.tabIndex=onSurface?0:-1
      layer.setAttribute("aria-hidden",String(!onSurface))
      layer.style.cursor=onSurface?"pointer":"auto"
    }
    if(onSurface)swimmerAction.style.transform="translate("+sx+"px,"+(sy-.075*headSize)+"px) translate(-50%,-50%)"
    c.setTransform(ratio,0,0,ratio,0,0)
    c.clearRect(0,0,w,h)
    if(sea)sea(w,h,t,depth,touch,cx,cy+span*.118,span,sx,base,headSize)
    c.save()
    if(!sea && depth>0) {
      const g=c.createLinearGradient(0,0,0,h)
      g.addColorStop(0,"#56b2b0");g.addColorStop(1,"#074454")
      c.fillStyle=g
      c.fillRect(0,0,w,h)
    }
    if(depth>0 && depth<.93) {
      // The waterline moves up the lens. Project the same crest used in the water shader.
      c.beginPath()
      c.moveTo(0,-h)
      for(let x=0;x<w+5;x+=4) {
        const y=1.14-1.30*depth+.016*sin(x/w*12+t*1.56)+.014*cos(x/w*6-t*.728)
        c.lineTo(x,h*y)
      }
      c.lineTo(w+5,-h)
      c.closePath()
      c.clip()
    }
    if(depth<.93) {
      if(!sea)paintedSea(c,w,h,t)
      glints(c,w,h,t)
      // The caustics and the touch rings are occluded by both animals.
      for (const tap of [previousTap,touch]) {
        const age=t-tap.time
        if(age<1.5) {
          for(let i=0;i<3;i++){
            const v=age-.1*i
            if(v>0 && v<1.11) ring(c,tap.x,tap.y,min(w,h)*.49*v,min(w,h)*.29*v,t,1-v*.9)
          }
        }
      }
      surfaceShadow(c,cx+.033*span,bottom-.015*span,.55*span,.205*span)
      for(let i=0;i<3;i++) {
        const age=(i/3+t*.39)%1
        ring(c,cx,cy+span*.118,span*(.48+.134*age),span*(.215+.066*age),t+i,.55*(1-age))
      }
      if(raft.naturalWidth) {
        c.save()
        c.translate(cx,cy)
        c.rotate(tilt)
        c.scale(span/1536,span/1536)
        c.translate(-768,-512)
        c.drawImage(raft,0,0,1536,1024)
        const blink=reaction*(1-smooth(.83,.927,dt)*(1-smooth(.927,1.05,dt)))
        eye(c,526,345,49,-.101,blink)
        eye(c,278,318,16,.47,blink)
        // The soft part of each ear pivots at the root and quickly settles.
        const flick=dt>0 && dt<1.6 && !reduce.matches ? .20*sin(23*dt)*Math.exp(-2.25*dt) : 0
        if(Math.abs(flick)>.002) {
          c.save()
          c.translate(608,296)
          c.rotate(flick)
          c.translate(-608,-296)
          c.beginPath()
          c.moveTo(557,253)
          c.bezierCurveTo(585,166,676,196,658,264)
          c.quadraticCurveTo(652,295,625,306)
          c.lineTo(557,253)
          c.clip()
          c.drawImage(raft,0,0,1536,1024)
          c.restore()
        }
        c.restore()
      }
      if(swimmer.naturalWidth && base-headSize*.52<h*(1.17-1.30*depth)){
        const d=headSize
        const forward=cos(cycle)>0 ? 1 : -1
        c.save()
        c.globalAlpha=1-.93*dive
        surfaceShadow(c,sx+forward*.07*d,base,d*.56,d*.17)
        c.restore()
        // A trailing sequence of ripples is left at the swimmer's previous positions.
        for(let i=0;i<5;i++){
          const age=(i/5+t*.76)%1
          const sent=t-age/.76
          const x=headX(sent)
          const y=headY(sent)+d*.142
          ring(c,x,y,d*(.345+age*.34),d*(.09+age*.145),t*2+i,.68*(1-age))
        }
        c.save()
        c.translate(sx,base)
        c.scale(forward,1)
        const headTop=(-.519+.61*dive)*d
        const headH=d*626/860
        const level=(x:number)=>d*(.046*cos(x*4.3)+.011*sin(x*22+t*3.1)+.007*cos(x*36-t*1.6))
        // A shallow, fragmented reflection under the chin. Sample only slices
        // of the head above the water, fading out as the swimmer submerges.
        c.save()
        const band=d*.013
        for(let i=0;i<13 && dive<.96;i++){
          c.globalAlpha=(1-dive)*.34*(1-i/13)**1.6
          const x=d*(.012*sin(t*4+i*3)+.018*cos(t*2.3-i*1.32))
          const sourceY=(.04*d-headTop-i*band*1.72)/headH
          if(sourceY<0)break
          c.drawImage(swimmer,0,sourceY*swimmer.naturalHeight,swimmer.naturalWidth,band*swimmer.naturalHeight/headH,
            x-d*.5,band*(i-1),d,band+1)
        }
        c.restore()
        const crest=new Path2D()
        crest.moveTo(-.5*d,level(-.5))
        for(let i=1;i<=80;i++) {
          const x=i/80-.5
          crest.lineTo(x*d,level(x))
        }
        c.save()
        const above=new Path2D(crest)
        above.lineTo(.5*d,-d)
        above.lineTo(-.5*d,-d)
        above.closePath()
        c.clip(above)
        c.globalAlpha=1-smooth(.84,.99,dive)
        c.drawImage(swimmer,-.5*d,headTop,d,headH)
        c.restore()
        const tint=c.createLinearGradient(-.5*d,0,.5*d,0)
        tint.addColorStop(0,"#ecffef00")
        tint.addColorStop(.21,"#dfffeecc")
        tint.addColorStop(.45,"#74dac984")
        tint.addColorStop(.78,"#ecffefdc")
        tint.addColorStop(1,"#eaffee00")
        c.strokeStyle=tint
        c.globalAlpha=.36*(1-dive)
        c.lineWidth=d*.036
        c.stroke(crest)
        c.globalAlpha=.76*(1-dive)
        c.lineWidth=1.4
        c.stroke(crest)
        c.restore()
      }
    }
    c.restore()
    if(depth>.68)silhouette(c,w,h,t,depth)
    if(depth>0)bubbles(c,w,h,t,depth)
    const showQuestion=depth>.52
    if(showQuestion===heading.hasAttribute("aria-hidden")) {
      if(showQuestion) heading.removeAttribute("aria-hidden")
      else heading.setAttribute("aria-hidden","true")
    }
    heading.style.opacity=String(smooth(.52,.83,depth))
    const drift=min(34,h*.06)
    heading.style.transform="translateY("+((1-depth)*drift+h*(h<350?.035:.087))+"px)"
    host.dataset.phase=depth<.01?"surface":depth>.97?"underwater":"dive"
  }
  function request(){
    if(!raf && visible && !document.hidden && W && H) raf=requestAnimationFrame(loop)
  }
  function loop(now:number){
    raf=0
    if(!visible || document.hidden || !W || !H) return
    if(staticPose!==reduce.matches) {
      staticPose=reduce.matches
      last=0
      window.clearTimeout(resetWake)
      window.clearTimeout(resetSplash)
      // Render a fresh still with both animals visible, even when the OS
      // preference changes halfway through a dive or a blink.
      t=0
      holdUntil=wake=rock=splash=touch.time=previousTap.time=-10
      measure()
    }
    if(now-last>=minPeriod || p!==paintedProgress || staticPose){
      if(last && !staticPose)t+=min(.07,(now-last)/1000)
      last=now
      draw()
      paintedProgress=p
    }
    if(!staticPose)request()
  }
  function tap(x:number,y:number) {
    if(layer.tabIndex<0 || !span || !headSize) return
    Object.assign(previousTap,touch)
    touch.x=x;touch.y=y;touch.time=t
    if(dive<.6 && ((x-sx)/max(22,headSize*.49))**2+((y-sy+.075*headSize)/max(22,headSize*.32))**2 <= 1) {
      if(!reduce.matches) splash=t
      else {
        touch.time=t-.37
        window.clearTimeout(resetSplash)
        resetSplash=window.setTimeout(()=>{touch.time=previousTap.time=-10;request()},720)
      }
    } else if(((x-cx)/(span*.51))**2+((y-cy)/(span*.35))**2 <= 1) {
      dismissHint()
      // Extend the current look instead of snapping both eyes shut on a second tap.
      if(!awake) wake=t-(reduce.matches ? .41 : 0)
      holdUntil=t+2
      if(t-rock>.55) {
        rock=t
        roll=.14*(x-cx)/span
      }
      if(reduce.matches) {
        window.clearTimeout(resetWake)
        resetWake=window.setTimeout(()=>{holdUntil=-10;request()},2100)
      }
    }
    request()
  }
  layer.addEventListener("click",event=>{
    if(event.detail===0) return tap(cx,cy)
    const rect=layer.getBoundingClientRect()
    tap(event.clientX-rect.left,event.clientY-rect.top)
  })
  layer.addEventListener("keydown",event=>{
    if(event.key==="Enter" || event.key===" ") {
      event.preventDefault()
      tap(cx,cy)
    }
  })
  swimmerAction.addEventListener("click",()=>tap(sx,sy))
  const observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting
    last=0
    if(visible)measure()
  })
  observer.observe(host)
  new ResizeObserver(measure).observe(host)
  document.addEventListener("visibilitychange",()=>{last=0;request()})
  reduce.addEventListener("change",request)
  for(const image of [raft,swimmer])image.addEventListener("load",request)
  water.addEventListener("webglcontextlost",event=>{
    event.preventDefault()
    sea=null
    request()
  })
  water.addEventListener("webglcontextrestored",()=>{sea=makeSea(water);request()})
  measure()
  return {get:()=>p, set(value:number){
    if(value===p)return
    p=value
    request()
  }}
}

