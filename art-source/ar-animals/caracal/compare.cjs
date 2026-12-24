const fs=require('node:fs');
const [input,other,out]=process.argv.slice(2);
if(!out)throw Error('node compare.cjs Caracal-Fur.glb Caracal-Park.glb Caracal-Compare.html')
function name(path){return require('path').basename(path).replace(/[&"'<>]/g,c=>'&#'+c.charCodeAt(0)+';')}
const b=fs.readFileSync(input),json=JSON.parse(b.toString("utf8",20,20+b.readUInt32LE(12)));
const triangles=json.meshes.reduce((n,m)=>n+m.primitives.reduce((t,p)=>t+json.accessors[p.indices??p.attributes.POSITION].count/3,0),0);
function start(){
  const $=s=>document.querySelector(s),c=$('canvas'),g=c.getContext('webgl2',{alpha:false,antialias:true,preserveDrawingBuffer:false,premultipliedAlpha:false});
  async function init(){
    if(!g)throw Error('WebGL 2');
    const samples=g.getParameter(g.SAMPLES);
    g.clearColor(250/255,248/255,240/255,1);
    const prog=g.createProgram();
    function shader(type,src){
      const o=g.createShader(type);
      g.shaderSource(o,src);g.compileShader(o);
      if(!g.getShaderParameter(o,g.COMPILE_STATUS))throw Error(g.getShaderInfoLog(o));
      g.attachShader(prog,o)
    }
    shader(g.VERTEX_SHADER,`#version 300 es
    precision highp float;
    layout(location=0) in vec3 pos;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec2 uv;
    layout(location=3) in vec4 color;
    uniform mat3 view;
    uniform vec3 aim;
    uniform vec2 scale;
    out vec3 n;
    out vec2 tex;
    out vec4 col;
    out vec3 world;
    void main(){
      vec3 p=view*(pos-aim);
      gl_Position=vec4(p.xy*scale,-p.z*.2,1.);
      n=view*normal;tex=uv;col=color;world=pos;
    }`);
    shader(g.FRAGMENT_SHADER,`#version 300 es
    precision highp float;
    in vec3 n;in vec2 tex;in vec3 world;in vec4 col;
    uniform sampler2D albedo;
    uniform bool withTex;
    uniform bool floorMode;
    uniform vec4 tint;
    uniform float cutoff;
    uniform bool multisample;
    out vec4 frag;
    float shadow(vec2 p,vec2 size){vec2 d=p/size;return exp(-dot(d,d));}
    void main(){
      if(floorMode){
        vec2 p=world.xz; p.x=abs(p.x);
        vec2 a=p-vec2(.153,.45), b=p-vec2(.157,-.354);
        float s=.17*shadow(p,vec2(.39,.73))+.17*(shadow(a,vec2(.137,.155))+shadow(b,vec2(.137,.155)))+.34*(shadow(a,vec2(.072,.095))+shadow(b,vec2(.072,.095)));
        frag=vec4(.225,.151,.078,s);
        return;
      }
      vec4 v=col*tint;
      if(withTex){
        vec4 samp=texture(albedo,tex);
        v*=vec4(pow(samp.rgb,vec3(2.2)),samp.a);
      }
      float coverage=1.;
      if(cutoff>=0.){
        if(multisample){
          float width=clamp(.65*fwidth(v.a),.025,.28);
          coverage=smoothstep(cutoff-width,cutoff+width,v.a);
          if(coverage<=.001) discard;
        }else if(v.a<cutoff) discard;
      }
      vec3 N=normalize(n);
      vec3 k=normalize(vec3(-.6,.81,.56));
      float key=.5+.5*dot(N,k);
      float rim=pow(1.-clamp(abs(N.z),0.,1.),3.)*max(0.,dot(N,normalize(vec3(.79,.65,0.))));
      vec3 illum=vec3(.48,.49,.51)+vec3(.62,.589,.558)*key*key+vec3(.115)*max(0.,N.y)+vec3(.24,.205,.18)*rim;
      float occ=.8+.2*smoothstep(-.89,-.77,world.y);
      vec3 rgb=pow(v.rgb*illum*occ,vec3(1./2.2));
      frag=vec4(rgb,coverage);
    }`);
    g.linkProgram(prog);if(!g.getProgramParameter(prog,g.LINK_STATUS))throw Error(g.getProgramInfoLog(prog));
    g.useProgram(prog);const cache=new Map();const loc=n=>{if(!cache.has(n))cache.set(n,g.getUniformLocation(prog,n));return cache.get(n)};
    g.uniform1i(loc('multisample'),samples>1?1:0);
    function unpack(text){if(Uint8Array.fromBase64)return Uint8Array.fromBase64(text);const raw=atob(text),bytes=new Uint8Array(raw.length);for(let n=0;n<raw.length;n++)bytes[n]=raw.charCodeAt(n);return bytes}
    const put=(target,a)=>{const buf=g.createBuffer();g.bindBuffer(target,buf);g.bufferData(target,a,g.STATIC_DRAW)};
    async function readModel(id){
    const data=unpack($(id).textContent),length=new DataView(data.buffer).getUint32(12,true),j=JSON.parse(new TextDecoder().decode(data.subarray(20,20+length))),bin=data.subarray(28+length);
    const blob=URL.createObjectURL(new Blob([data],{type:"model/gltf-binary"}));
    const buf=i=>{const v=j.bufferViews[i],p=v.byteOffset||0;return bin.subarray(p,p+v.byteLength)};
    const textures=await Promise.all((j.textures||[]).map(async (t,i)=>{
      if(!j.materials.some(m=>m.pbrMetallicRoughness?.baseColorTexture?.index===i))return null;
      const src=j.images[t.source];
      const img=await createImageBitmap(new Blob([buf(src.bufferView)],{type:src.mimeType}),{colorSpaceConversion:"none",premultiplyAlpha:"none"});
      const h=g.createTexture();g.bindTexture(g.TEXTURE_2D,h);
      g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,img);g.generateMipmap(g.TEXTURE_2D);
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,g.LINEAR_MIPMAP_LINEAR);
      const sm=j.samplers?.[t.sampler];
      g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,sm?.wrapS||g.REPEAT);g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,sm?.wrapT||g.REPEAT);
      const an=g.getExtension('EXT_texture_filter_anisotropic');
      if(an)g.texParameterf(g.TEXTURE_2D,an.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(4,g.getParameter(an.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
      img.close();return h;
    }));
    const objects=j.meshes.flatMap(m=>m.primitives).map(p=>{
      let vao=g.createVertexArray();g.bindVertexArray(vao);
      for(const [l,key] of ['POSITION','NORMAL','TEXCOORD_0','COLOR_0'].entries()){
        let a=j.accessors[p.attributes[key]];
        if(!a)continue;
        put(g.ARRAY_BUFFER,buf(a.bufferView));
        g.enableVertexAttribArray(l);g.vertexAttribPointer(l,Number(a.type.slice(-1)),a.componentType,!!a.normalized,j.bufferViews[a.bufferView].byteStride||0,a.byteOffset||0);
      }
      const idx=j.accessors[p.indices];
      if(idx)put(g.ELEMENT_ARRAY_BUFFER,buf(idx.bufferView));
      const mat=j.materials?.[p.material]||{},pbr=mat.pbrMetallicRoughness||{};
      return {vao,idx,count:j.accessors[p.attributes.POSITION].count,texture:textures[pbr.baseColorTexture?.index],tint:pbr.baseColorFactor||[1,1,1,1],double:mat.doubleSided,cutoff:mat.alphaMode==='MASK'?(mat.alphaCutoff??.5):-1}
    });
    return {objects:objects.sort((a,b)=>a.cutoff-b.cutoff),blob,count:objects.reduce((n,m)=>n+(m.idx?.count??m.count)/3,0),name:$(id).dataset.filename}
    }
    const floor=g.createVertexArray();g.bindVertexArray(floor);
    put(g.ARRAY_BUFFER,new Float32Array([-2,-.89,-2,2,-.89,-2,-2,-.89,2,2,-.89,2]));
    g.vertexAttribPointer(0,3,g.FLOAT,false,0,0);g.enableVertexAttribArray(0);

    const models=[await readModel('#mesh'),await readModel('#prior')];let current=0
    function swap(index){
      current=index;
      document.querySelectorAll('.mode button').forEach((el,i)=>el.setAttribute('aria-pressed',String(index===i)))
      $('#dl').href=models[current].blob; $('#dl').download=models[current].name
      $('#dl').title='Скачать '+models[current].name
      $('#dl').setAttribute('aria-label',$('#dl').title)
      const n=models[current].count,ending={one:'',few:'а',many:'ов'}[new Intl.PluralRules('ru').select(n)]||'';
      $('footer span').textContent=n.toLocaleString('ru-RU')+' треугольник'+ending
      draw()
    }
    document.querySelectorAll('.mode button').forEach((el,i)=>el.onclick=()=>swap(i))
    g.vertexAttrib4f(3,1,1,1,1);g.vertexAttrib3f(1,0,1,0);
    let at=[.737,.121,1.008,0,-.013,.064],goal=at.slice(),raf,active=0;
    const views=[at.slice(),[0,.045,1,0,0,0],[Math.PI/2,.045,1,0,0,0],[.125,.003,2.095,0,.574,.723]];
    function draw(){
      const [a,e,zoom,x,y,z]=at,sy=Math.sin(a),cy=Math.cos(a),sp=Math.sin(e),cp=Math.cos(e);
      const w=c.width,h=c.height,s=Math.min(w/1.018,h/1.054)*zoom;
      g.viewport(0,0,w,h);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
      g.uniformMatrix3fv(loc('view'),false,[cy,-sy*sp,sy*cp,0,cp,sp,-sy,-cy*sp,cy*cp]);
      g.uniform3f(loc('aim'),x,y,z);g.uniform2f(loc('scale'),s/w,s/h);
      g.disable(g.CULL_FACE);g.disable(g.DEPTH_TEST);g.uniform1i(loc('floorMode'),1);
      g.bindVertexArray(floor);if(e>0){
        g.enable(g.BLEND);g.blendFunc(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA);
        g.drawArrays(g.TRIANGLE_STRIP,0,4);g.disable(g.BLEND);
      }
      g.enable(g.DEPTH_TEST);g.uniform1i(loc('floorMode'),0);
      for(const item of models[current].objects){
        g.bindVertexArray(item.vao);
        g.uniform1f(loc('cutoff'),item.cutoff);
        if(samples>1&&item.cutoff>=0)g.enable(g.SAMPLE_ALPHA_TO_COVERAGE);else g.disable(g.SAMPLE_ALPHA_TO_COVERAGE);
        g.uniform4fv(loc('tint'),item.tint);g.uniform1i(loc('withTex'),item.texture?1:0);
        if(item.texture)g.bindTexture(g.TEXTURE_2D,item.texture);
        if(item.double)g.disable(g.CULL_FACE);else g.enable(g.CULL_FACE);
        const id=item.idx;
        if(id)g.drawElements(g.TRIANGLES,id.count,id.componentType,id.byteOffset||0);else g.drawArrays(g.TRIANGLES,0,item.count);
      }
      g.disable(g.SAMPLE_ALPHA_TO_COVERAGE);
    }
    const resize=()=>{let d=Math.min(Math.max(1.5,devicePixelRatio||1),3,2200/Math.max(1,c.clientWidth,c.clientHeight)); c.width=Math.max(1,Math.floor(c.clientWidth*d));c.height=Math.max(1,Math.floor(c.clientHeight*d));draw()};
    new ResizeObserver(resize).observe(c);resize();swap(0);
    const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
    const mark=n=>{active=n;document.querySelectorAll('nav button').forEach((el,i)=>el.setAttribute('aria-pressed',String(i===n)))};
    function select(i){
      cancelAnimationFrame(raf);mark(i);goal=views[i].slice();
      const f=at.slice(),t0=performance.now();goal[0]+=2*Math.PI*Math.round((f[0]-goal[0])/(2*Math.PI));
      const tick=t=>{let q=matchMedia('(prefers-reduced-motion: reduce)').matches?1:clamp((t-t0)/420,0,1);
        at=goal.map((v,k)=>f[k]+(v-f[k])*q*q*(3-2*q));draw();if(q<1)raf=requestAnimationFrame(tick)};
      raf=requestAnimationFrame(tick);
    }
    document.querySelectorAll('nav button').forEach((el,i)=>el.onclick=()=>select(i));
    const zoom=f=>{cancelAnimationFrame(raf);at[2]=clamp(at[2]*f,.6,4.2);draw()};
    $('#plus').onclick=()=>zoom(1.2);$('#minus').onclick=()=>zoom(1/1.2);$('#home').onclick=()=>select(0);
    function orbit(dx,dy){cancelAnimationFrame(raf);at[0]-=dx;at[1]=clamp(at[1]+dy,-1.47,1.47);mark(-1);draw()}
    const ptr=new Map(),dist=()=>{let [a,b]=ptr.values();return Math.max(5,Math.hypot(a.x-b.x,a.y-b.y))};
    c.onpointerdown=e=>{c.focus({preventScroll:true});c.setPointerCapture(e.pointerId);ptr.set(e.pointerId,e);c.classList.add('spin')};
    c.onpointermove=e=>{let p=ptr.get(e.pointerId);if(!p)return;
      const last=ptr.size===2?dist():0;ptr.set(e.pointerId,e);
      if(last)zoom(dist()/last);else orbit((e.x-p.x)*4.3/Math.min(c.clientWidth,c.clientHeight),(e.y-p.y)*2.5/Math.min(c.clientWidth,c.clientHeight))};
    c.onpointercancel=c.onlostpointercapture=c.onpointerup=e=>{ptr.delete(e.pointerId);if(!ptr.size)c.classList.remove('spin')};
    c.onwheel=e=>{e.preventDefault();zoom(Math.exp(-clamp(e.deltaY,-150,150)*.0015))};
    c.ondblclick=()=>select(at[2]>1.4?0:3);
    c.onkeydown=e=>{let fn={ArrowLeft:()=>orbit(-.18,0),ArrowRight:()=>orbit(.18,0),ArrowUp:()=>orbit(0,.12),ArrowDown:()=>orbit(0,-.12),Home:()=>select(0),'+':()=>zoom(1.2),'-':()=>zoom(1/1.2)}[e.key];if(fn){e.preventDefault();fn()}};
    $('#msg').hidden=true;c.dataset.ready='true';
  }
  init().catch(err=>{console.error(err);$('#msg').textContent='Для просмотра откройте файл в браузере с WebGL 2.'});
}

fs.writeFileSync(out,`<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Каракал · AnimalPark 3D</title>
<style>
*{box-sizing:border-box}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#243628;margin:0;height:100vh;height:100dvh;background:#faf8f0;display:flex;flex-direction:column;justify-content:space-between;padding:max(15px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) max(13px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left))}
header,footer{width:min(100%,1080px);align-self:center;display:flex;align-items:center;justify-content:space-between}
header{margin-top:clamp(0px,1.4vh,24px)}
h1{font-size:clamp(27px,4.2vw,40px);margin:0;letter-spacing:-.04em;line-height:1.04}
small,footer,aside{color:#626b5b;font-weight:450;font-size:13px}
small{display:block;font-style:italic;margin-top:3px}
svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
button,a{color:inherit;cursor:pointer;touch-action:manipulation}
button,#dl{border:0;background:#ffffffa8;padding:0;min-height:44px;font:inherit;font-weight:600;display:flex;align-items:center;justify-content:center;gap:6px;border-radius:26px;min-width:44px}
button:hover,#dl:hover{background:#e2e8d2}
button:active{transform:scale(.97)}
#dl{font-size:14px;text-decoration:none;padding:0 15px;border:1px solid #d5d9c9}
main{flex:1;position:relative;min-height:0}
canvas{width:100%;height:100%;cursor:grab;outline-offset:-3px;touch-action:none;display:block}
canvas.spin{cursor:grabbing}
#msg{position:absolute;inset:40% 0 auto;text-align:center;pointer-events:none}
aside{display:flex;justify-content:center;align-items:center;gap:8px;align-self:center;position:relative;width:min(100%,720px);margin:5px 0 16px}
aside span{display:flex;align-items:center;gap:7px;flex:1}
aside button{border:1px solid #dedfd4}
nav{display:flex;gap:3px;align-self:center;padding:5px;background:#fffdf9ad;border:1px solid #d9dbcc;border-radius:32px;font-size:clamp(13px,3.8vw,15px);width:min(100%,540px)}
nav button{background:transparent;flex:1}
button[aria-pressed=true]{color:white;background:#2c4835}
footer{padding-top:16px;font-size:12px}#dl:focus-visible,button:focus-visible,canvas:focus-visible{outline:2px solid #517a4f;outline-offset:1px}canvas:focus-visible{outline-offset:-3px}
a{text-underline-offset:3px}
@media(min-width:650px){body{padding:21px 31px}aside span{justify-content:center;flex:none;margin-right:22px}aside{margin-top:10px}}
@media(max-height:500px) and (orientation:landscape){body{padding:12px}nav,aside{position:absolute;flex-direction:column;width:88px;top:50%;transform:translateY(-50%);margin:0}nav{left:10px;font-size:13px}nav button{width:100%}aside{right:4px}aside span,footer,small{display:none}header{position:absolute;top:6px;left:16px;width:calc(100% - 32px);z-index:2}h1{font-size:20px}main{margin:0 85px}}
@media(max-width:365px){aside{gap:4px}aside span{font-size:12px}aside span svg{display:none}nav{font-size:12px}}
.mode{display:flex;align-items:center;margin:15px auto 0;gap:4px;padding:3px;background:#e9e9de;border-radius:28px;align-self:center}
.mode button{font-size:13px;font-weight:550;padding:0 15px;min-height:44px;height:44px;border-radius:28px;white-space:nowrap;line-height:1;background:transparent;color:#4d5848}
.mode button[aria-pressed=true]{color:#193622;background:#fffef9;box-shadow:0 1px 3px #272a171a}
@media(min-width:700px){.mode{position:absolute;top:25px;z-index:3;left:50%;transform:translateX(-50%);margin:0}}
@media(max-height:500px) and (orientation:landscape){.mode{position:absolute;left:50%;transform:translateX(-50%);top:4px;margin:0;z-index:4}.mode button{padding:0 8px;min-height:37px;height:37px;font-size:12px}main{margin-top:37px}header{margin-top:0}}
@media(max-height:620px) and (orientation:portrait){.mode{margin-top:7px}.mode button{min-height:40px;height:40px}footer{padding-top:8px}aside{margin-bottom:6px}}
</style></head>
<body><header><div><h1>Каракал</h1><small>Caracal caracal</small></div>
<a id="dl" download="${require('path').basename(input).replace(/[^a-z0-9._-]/ig,'')}"><svg viewBox="0 0 24 24"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>GLB</a></header>
<div class="mode" role="group" aria-label="Сравнить модели"><button aria-pressed="true">Густая шерсть</button><button aria-pressed="false">Исходная</button></div>
<main><canvas tabindex="0" aria-label="3D-модель каракала. Стрелки вращают, плюс и минус меняют масштаб."></canvas><div id="msg">Загрузка модели…</div></main>
<aside><span><svg viewBox="0 0 24 24"><path d="M5 8C-1 10-1 16 11 16m-3-3 3 3-3 3M19 16c6-2 6-8-6-8m3-3-3 3 3 3"/></svg>Потяни, чтобы повернуть</span>
<button id="minus" aria-label="Отдалить"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></button>
<button id="plus" aria-label="Приблизить"><svg viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></svg></button>
<button id="home" aria-label="Сбросить ракурс и масштаб"><svg viewBox="0 0 24 24"><path d="M3 11a9 9 0 1 1 2.2 7M3 5v6h6"/></svg></button></aside>
<nav aria-label="Ракурс"><button aria-pressed="true">Общий</button><button>Спереди</button><button>Сбоку</button><button>Морда</button></nav>
<footer><span aria-live="polite">${triangles.toLocaleString('ru-RU')} треугольник${triangles%100>=11&&triangles%100<=14?'ов':triangles%10===1?'':triangles%10>1&&triangles%10<5?'а':'ов'}</span><a href="https://mint.gg/free-3d-models/caracal-wild-cat" target="_blank" rel="noopener noreferrer">Основа · Mint CC0</a></footer>
<script id="prior" data-filename="${name(other)}" type="application/octet-stream">${fs.readFileSync(other).toString("base64")}</script><script id="mesh" data-filename="${name(input)}" type="application/octet-stream">${b.toString("base64")}</script><script>(${start.toString()})()</script></body></html>`);





