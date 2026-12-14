"use strict";var ParkRaccoon=(()=>{var O=Object.defineProperty;var Q=Object.getOwnPropertyDescriptor;var Z=Object.getOwnPropertyNames;var $=Object.prototype.hasOwnProperty;var q=(e,r)=>{for(var t in r)O(e,t,{get:r[t],enumerable:!0})},ee=(e,r,t,n)=>{if(r&&typeof r=="object"||typeof r=="function")for(let o of Z(r))!$.call(e,o)&&o!==t&&O(e,o,{get:()=>r[o],enumerable:!(n=Q(r,o))||n.enumerable});return e};var te=e=>ee(O({},"__esModule",{value:!0}),e);var le={};q(le,{actions:()=>V,mount:()=>de});var V=["Idle","Walk","Eat","Rest"];function X(e){let r=new DataView(e);if(r.getUint32(0,!0)!==1179937895||r.getUint32(4,!0)!==2||r.getUint32(8,!0)!==e.byteLength||r.getUint32(16,!0)!==1313821514)throw new Error("Invalid raccoon.glb");let t=r.getUint32(12,!0),n=JSON.parse(new TextDecoder().decode(new Uint8Array(e,20,t)));if(r.getUint32(24+t,!0)!==5130562||n.skins.length!==1||n.skins[0].joints.length!==39)throw new Error("Unexpected raccoon rig");function o(b){let{byteLength:h,byteOffset:v,byteStride:x}=n.bufferViews[b];if(x)throw new Error("Expected non-interleaved rig data");return new Uint8Array(e,28+t+v,h)}function a(b){let h=n.accessors[b];return o(h.bufferView).subarray(h.byteOffset||0)}function i(b){let h=a(b);if(n.accessors[b].componentType!==5126)throw new Error("Expected float track");return new Float32Array(e,h.byteOffset,h.byteLength/4)}let m=n.images[0],f=new Blob([o(m.bufferView)],{type:m.mimeType});return{model:n,access:a,floats:i,atlas:f}}function H(e,r,t){for(let n=0;n<16;n+=4){let o=t[n],a=t[n+1],i=t[n+2],m=t[n+3];for(let f=0;f<4;f++)e[n+f]=r[f]*o+r[4+f]*a+r[8+f]*i+r[12+f]*m}}function ne(e,r,t,n){let o=t[0],a=t[1],i=t[2],m=t[3];e[0]=(1-2*(a*a+i*i))*n[0],e[1]=2*(o*a+m*i)*n[0],e[2]=2*(o*i-m*a)*n[0],e[4]=2*(o*a-m*i)*n[1],e[5]=(1-2*(o*o+i*i))*n[1],e[6]=2*(a*i+m*o)*n[1],e[8]=2*(o*i+m*a)*n[2],e[9]=2*(a*i-m*o)*n[2],e[10]=(1-2*(o*o+a*a))*n[2],e[12]=r[0],e[13]=r[1],e[14]=r[2],e[15]=1}function C(e,r,t,n,o,a){if(e.length===3)for(let i=0;i<3;i++)e[i]=r[t+i]*(1-a)+n[o+i]*a;else{let i=r[t]*n[o]+r[t+1]*n[o+1]+r[t+2]*n[o+2]+r[t+3]*n[o+3];for(let f=0;f<4;f++)e[f]=r[t+f]*(1-a)+n[o+f]*(i<0?-a:a);let m=Math.hypot(e[0],e[1],e[2],e[3])||1;for(let f=0;f<4;f++)e[f]/=m}}function N(e,r,t,n){let o=Math.cos(n),a=Math.sin(n);for(let i=0;i<12;i+=4){let m=e[i+r],f=e[i+t];e[i+r]=o*m-a*f,e[i+t]=a*m+o*f}}function re(e,r,t,n){let o=Math.sin(t*2.15);if(e==="Head")N(r,0,1,n*(-.118+.041*Math.sin(1.25*t))),N(r,1,2,-n*(.018+.022*o)),N(r,2,0,n*(.53+.057*Math.sin(1.6*t))),r[13]+=n*.0027*o;else if(e==="Neck")r[13]+=n*.002*o;else if(e.startsWith("Tail"))N(r,2,0,n*(e==="Tail1"?-.17:-.038+.013*Math.sin(1.65*t-Number(e[4])*.22)));else if(e.startsWith("Blink")){let a=Math.max(0,1-Math.abs(t%3.8-2.5)/.106);for(let i=4;i<7;i++)r[i]*=1-.925*n*a}else if(e.startsWith("Ear")){let a=e==="Ear.L"?1:-1,i=Math.max(0,1-Math.abs(t%5.3-3.1-a*.16)/.18);N(r,0,1,.185*a*n*i)}}function j(e){let{model:r,floats:t}=e,n=r.skins[0],o=t(n.inverseBindMatrices),a=new Float32Array(16*n.joints.length),i=n.joints.map((d,p)=>{let y=n.joints.findIndex(g=>r.nodes[g].children?.includes(d));if(y>=p)throw new Error("Expected parent-first joints");return{parent:y,name:r.nodes[d].name,world:new Float32Array(16),inverse:o.subarray(p*16,p*16+16),output:a.subarray(p*16,p*16+16),translation:new Float32Array(3),rotation:new Float32Array(4),scale:new Float32Array(3)}}),m=new Map(r.animations.map(d=>{let p=t(d.samplers[0].input),y=d.channels.map(({target:g,sampler:T})=>{let c=d.samplers[T],s=i[n.joints.indexOf(g.node)][g.path],u=t(c.output);if(c.interpolation!=="LINEAR"||c.input!==d.samplers[0].input||u.length!==p.length*s.length)throw new Error("Unexpected clip timing");return{out:s,curve:u,start:new Float32Array(s.length)}});if(y.length!==i.length*3)throw new Error("Incomplete clip");return[d.name,{tracks:y,time:p,duration:p[p.length-1]}]}));for(let d of V)if(d!=="Idle"&&!m.has(d))throw new Error("Missing "+d);let f=["ForeDigits.L","ForeDigits.R","HindDigits.L","HindDigits.R","Pelvis","Chest","Head","Tail3","Tail7"].map(d=>i[n.joints.findIndex(p=>r.nodes[p].name===d)].world),b=new Float32Array(f.length*3),h=new Float32Array(16),v=m.get("Rest"),x=0,L=0,w=0,R=!1,M=0,A=0;function F(d,p){R=d==="Idle",M=A,v=m.get(d==="Idle"?"Rest":d);for(let y of v.tracks)y.start.set(y.out);x=0,L=p?.46:0}function I(d){x=(x+d)%v.duration,w+=d;let p=R?0:x/v.duration*(v.time.length-1),y=Math.min(v.time.length-2,Math.floor(p)),g=p-y,T=L?Math.min(1,x/L):1;A=M+((R?1:0)-M)*T*T*(3-2*T);for(let{curve:c,out:s,start:u}of v.tracks)C(s,c,y*s.length,c,(y+1)*s.length,g),T<1&&C(s,u,0,s,0,T*T*(3-2*T));for(let c of i)ne(h,c.translation,c.rotation,c.scale),c.parent<0?c.world.set(h):H(c.world,i[c.parent].world,h),A>0&&re(c.name,c.world,w,A),H(c.output,c.world,c.inverse);for(let c=0;c<f.length;c++)for(let s=0;s<3;s++)b[c*3+s]=f[c][12+s]}return{play:F,advance:I,palette:a,points:b,get idleWeight(){return A}}}var oe=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 joints;
layout(location=4) in vec4 weights;
uniform mat4 bones[39];
uniform mat4 view;
out vec3 world;
out vec3 N;
out vec2 tex;
void main(){
  mat4 skin=bones[int(joints.x)]*weights.x+bones[int(joints.y)]*weights.y+
            bones[int(joints.z)]*weights.z+bones[int(joints.w)]*weights.w;
  vec4 p=skin*vec4(position,1.0);
  world=p.xyz;
  N=normalize(mat3(skin)*normal);
  tex=uv;
  gl_Position=view*p;
}`,ie=`#version 300 es
precision highp float;
in vec3 world;
in vec3 N;
in vec2 tex;
uniform sampler2D coat;
uniform vec3 tint;
uniform vec3 eye;
out vec4 color;
void main(){
  bool fur=tint.r<0.0;
  vec3 base=fur?texture(coat,tex,-.45).rgb:tint;
  vec3 n=normalize(N);
  vec3 v=normalize(eye-world);
  vec3 key=normalize(vec3(-0.49,0.77,0.59));
  vec3 rim=normalize(vec3(0.39,0.70,-0.80));
  float facing=max(dot(n,v),0.);
  float soft=clamp(dot(n,key)*.75+.25,0.,1.);
  vec3 light=mix(vec3(.64,.59,.56),vec3(.92,.97,.99),.50+.50*n.y)
            +vec3(.60,.54,.49)*soft+vec3(.28,.29,.31)*max(dot(n,rim),0.);
  float ground=mix(.56,1.,smoothstep(.0,.052,world.y));
  float edge=pow(1.-facing,3.)*max(dot(n,rim),0.);
  float sheen=pow(max(dot(n,normalize(v+key)),0.),fur?22.:48.);
  vec3 lit=base*light*ground+vec3(.115,.101,.085)*edge+sheen*(fur?.012:.24);
  color=vec4(pow(max(lit*1.29,vec3(0)),vec3(1./2.2)),1.);
}`,ae=`#version 300 es
uniform mat4 view;
out vec2 plane;
void main(){
  plane=vec2(gl_VertexID%2,gl_VertexID/2)*vec2(1.70,1.8)-vec2(.85,1.0);
  gl_Position=view*vec4(plane.x,-.0006,plane.y,1.);
}`,se=`#version 300 es
precision highp float;
in vec2 plane;
uniform vec3 anchor[9];
out vec4 color;
float shadow(vec3 joint,vec2 radius) {
  vec2 p=(plane-joint.xz)/radius;
  return exp(-dot(p,p));
}
void main() {
  float shade=0.;
  for(int i=0;i<4;i++){
    float h=smoothstep(.007,.071,anchor[i].y);
    shade+=shadow(anchor[i],vec2(.036,.054)*(1.+h*.58))*(1.-h)*.40;
  }
  for(int i=4;i<7;i++){
    float h=smoothstep(.04,.31,anchor[i].y);
    shade+=shadow(anchor[i],vec2(.09,.112)*(1.+h*.25))*(.245-.193*h);
  }
  for(int i=7;i<=8;i++){
    shade+=.14*(1.-smoothstep(.02,.19,anchor[i].y))*shadow(anchor[i],vec2(.078,.100));
  }

  float alpha=min(shade,.61);
  color=vec4(vec3(.11,.085,.055)*alpha,alpha);
}`,ce=[[.062,.22,.395],[.062,.055,.395],[.105,.34,.3],[.12,0,.34],[.13,0,-.23],[.13,.388,-.14],[.13,.38,.16],[.105,.448,.225],[.1,.435,-.07],[.14,0,-.595],[.14,.155,-.595],[.14,0,-.395],[.14,.17,-.395]].flatMap(([e,r,t])=>[[e,r,t],[-e,r,t]]).concat([[-.32,0,-.48],[-.32,.16,-.48],[-.32,0,-.18],[-.32,.16,-.18]]),ue=[[-.085,.25,.32],[.06,.24,.36],[.085,.24,.24],[-.08,.24,.26],[-.08,0,.2],[.08,0,.2],[-.1,0,-.135],[.1,0,-.135],[0,.36,-.1],[-.115,.2,-.12],[.115,.2,-.12],[0,.08,-.46],[.04,.08,-.52],[.1,.08,-.56],[.14,.085,-.52],[.1,.04,-.52]];function Y(e,r,t=!1){let o=Math.cos(e),a=Math.sin(e),i=Math.cos(.19),m=Math.sin(.19),f=[o,0,-a],b=[-m*a,i,-m*o],h=[i*a,m,i*o],v=(s,u)=>s[0]*u[0]+s[1]*u[1]+s[2]*u[2],x=1.255,w=[-.0225,.1403,-.0446].map((s,u)=>s+h[u]*x),R=[],M=[];for(let s of t?ue:ce){let u=s.map((k,U)=>k-w[U]),E=-v(u,h);R.push(v(u,f)/E),M.push(v(u,b)/E)}let A=Math.min(...R),F=Math.max(...R),I=Math.min(...M),d=Math.max(...M),p=Math.min((t?1.79:1.9)/(F-A),(t?1.69:1.81)/((d-I)*r)),y=p*r,g=-(F+A)*p*.5,T=Math.min(-.5-I*y,-(d+I)*y*.5),c=new Float32Array(16);for(let s=0;s<4;s++){let u=s===3?v(w,h):-h[s];c[s*4]=(s===3?-v(w,f):f[s])*p+g*u,c[s*4+1]=(s===3?-v(w,b):b[s])*y+T*u,c[s*4+2]=s===3?u-.8:u,c[s*4+3]=u}return{view:c,eye:w}}function J(e,r,t){let n=e.createProgram();for(let[o,a]of[[e.VERTEX_SHADER,r],[e.FRAGMENT_SHADER,t]]){let i=e.createShader(o);e.shaderSource(i,a),e.compileShader(i),e.attachShader(n,i),e.deleteShader(i)}if(e.linkProgram(n),!e.getProgramParameter(n,e.LINK_STATUS)){let o=e.getAttachedShaders(n)?.map(a=>e.getShaderInfoLog(a));throw new Error("Raccoon shader: "+o+" "+e.getProgramInfoLog(n))}return n}function K(e,r,t){let n=r.model,o=J(e,oe,ie),a=J(e,ae,se),i=e.getUniformLocation(o,"bones[0]"),m=e.getUniformLocation(o,"eye"),f=e.getUniformLocation(o,"view"),b=e.getUniformLocation(o,"tint"),h=e.getUniformLocation(a,"view"),v=e.getUniformLocation(a,"anchor[0]"),x=e.createTexture();e.bindTexture(e.TEXTURE_2D,x),e.texImage2D(e.TEXTURE_2D,0,e.SRGB8_ALPHA8,e.RGBA,e.UNSIGNED_BYTE,t),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR_MIPMAP_LINEAR),e.generateMipmap(e.TEXTURE_2D);let L=["POSITION","NORMAL","TEXCOORD_0","JOINTS_0","WEIGHTS_0"],w=[3,3,2,4,4],R=[];function M(c,s){let u=e.createBuffer();e.bindBuffer(c,u),e.bufferData(c,r.access(s),e.STATIC_DRAW),R.push(u)}let A=n.meshes.flatMap(c=>c.primitives.map(s=>{let u=e.createVertexArray();e.bindVertexArray(u),L.forEach((B,_)=>{let D=s.attributes[B];D!==void 0&&(M(e.ARRAY_BUFFER,D),e.enableVertexAttribArray(_),e.vertexAttribPointer(_,w[_],n.accessors[D].componentType,!1,0,0))}),M(e.ELEMENT_ARRAY_BUFFER,s.indices),e.bindVertexArray(null);let{count:E,componentType:k}=n.accessors[s.indices],U=n.materials[s.material].pbrMetallicRoughness.baseColorFactor;return{vao:u,count:E,componentType:k,tint:U?.slice(0,3)??[-1,0,0]}})),F=new Float32Array(16),I,d,p=-1;function y(c,s,u){if(u!==p){for(let E=0;E<16;E++)F[E]=I[E]*u+d[E]*(1-u);e.useProgram(a),e.uniformMatrix4fv(h,!1,F),e.useProgram(o),e.uniformMatrix4fv(f,!1,F),p=u}e.clear(e.COLOR_BUFFER_BIT|e.DEPTH_BUFFER_BIT),e.bindVertexArray(null),e.disable(e.DEPTH_TEST),e.useProgram(a),e.uniform3fv(v,s),e.drawArrays(e.TRIANGLE_STRIP,0,4),e.enable(e.DEPTH_TEST),e.useProgram(o),e.uniformMatrix4fv(i,!1,c);for(let E of A)e.bindVertexArray(E.vao),e.uniform3fv(b,E.tint),e.drawElements(e.TRIANGLES,E.count,E.componentType,0)}function g(c){let s=e.drawingBufferWidth,u=e.drawingBufferHeight,{view:E,eye:k}=Y(c,s/u);d=E,I=Y(c,s/u,!0).view,p=-1,e.viewport(0,0,s,u),e.useProgram(o),e.uniform3fv(m,k)}function T(){e.useProgram(null),e.bindVertexArray(null);for(let{vao:c}of A)e.deleteVertexArray(c);for(let c of R)e.deleteBuffer(c);e.deleteTexture(x),e.deleteProgram(o),e.deleteProgram(a)}return{draw:y,frame:g,release:T}}async function fe(e,r){if(e.startsWith("data:")){let n=atob(e.slice(e.indexOf(",")+1)),o=new Uint8Array(n.length);for(let a=0;a<n.length;a++)o[a]=n.charCodeAt(a);return o.buffer}let t=await fetch(e,{signal:r});if(!t.ok)throw new Error("raccoon.glb: "+t.status);return t.arrayBuffer()}function de(e,r={}){let t=document.createElement("canvas");t.style.cssText="position:absolute;inset:0;display:block;width:100%;height:100%;opacity:0;touch-action:pan-y",t.setAttribute("aria-hidden","true"),e.append(t);let n=new AbortController,o=window.matchMedia("(prefers-reduced-motion: reduce)"),a,i,m=r.action??"Idle",f=r.yaw??.646,b=!1,h=!1,v=!1,x=!o.matches,L=!0,w=0,R=0,M,A;function F(){!R&&!h&&!b&&!document.hidden&&a&&(R=requestAnimationFrame(I))}function I(l){if(R=0,!(!a||!i||h||b||document.hidden))try{if(L){let P=e.clientWidth,S=e.clientHeight;if(!P||!S)return;let z=Math.min(2,window.devicePixelRatio||1,1100/Math.max(P,S)),W=Math.max(1,Math.round(P*z)),G=Math.max(1,Math.round(S*z));(t.width!==W||t.height!==G)&&(t.width=W,t.height=G),a.frame(f)}if(L||!w||l-w>=31){let P=x&&w?Math.min(.1,(l-w)/1e3):0;i.advance(P),a.draw(i.palette,i.points,i.idleWeight),w=l,L=!1,v||(v=!0,t.style.opacity="1",r.onReady?.())}x&&F()}catch(P){_(P)}}function d(){L=!0,F()}function p(){b=!0,cancelAnimationFrame(R),R=0,w=0}function y(){h||(b=!1,d())}function g(l){h||!V.includes(l)||((m!==l||!x)&&i?.play(l,v&&x&&!o.matches),m=l,x=!0,w=0,d())}function T(l){!Number.isFinite(l)||h||(f=l,d())}function c(l){A||l.button!==0||!v||(A={x:l.clientX,yaw:f,id:l.pointerId},t.setPointerCapture(l.pointerId))}function s(l){A?.id===l.pointerId&&T(A.yaw-(l.clientX-A.x)*Math.PI*1.35/Math.max(1,t.clientWidth))}function u(l){A?.id===l.pointerId&&(A=void 0)}function E(){w=0,d()}function k(){x=!o.matches,w=0,d()}function U(){_(new Error("WebGL context lost"))}function B(){h||(h=!0,p(),n.abort(),M?.disconnect(),t.removeEventListener("webglcontextlost",U),document.removeEventListener("visibilitychange",E),o.removeEventListener("change",k),window.removeEventListener("resize",d),t.removeEventListener("pointerdown",c),t.removeEventListener("pointermove",s),t.removeEventListener("lostpointercapture",u),a?.release(),a=void 0,i=void 0,t.remove())}function _(l){h||(B(),r.onError?.(l))}async function D(){try{let l=t.getContext("webgl2",{alpha:!0,antialias:!0,powerPreference:"low-power"});if(!l)throw new Error("WebGL2 unavailable");t.addEventListener("webglcontextlost",U);let P=X(await fe(r.src??"assets/ar/raccoon.glb",n.signal));if(h)return!1;let S=await createImageBitmap(P.atlas);try{if(h)return!1;i=j(P),i.play(m,!1),a=K(l,P,S)}finally{S.close()}if(l.getError()!==l.NO_ERROR||l.isContextLost())throw new Error("Raccoon GPU upload failed");return M=new ResizeObserver(d),M.observe(e),document.addEventListener("visibilitychange",E),window.addEventListener("resize",d),o.addEventListener("change",k),t.addEventListener("pointerdown",c),t.addEventListener("pointermove",s),t.addEventListener("lostpointercapture",u),I(performance.now()),!h}catch(l){return _(l),!1}}return{ready:Promise.resolve().then(D),setAction:g,setYaw:T,pause:p,resume:y,dispose:B}}return te(le);})();
