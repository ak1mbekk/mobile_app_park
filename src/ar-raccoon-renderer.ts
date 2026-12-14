import type { Raccoon } from './ar-raccoon-rig';

const animalVertex = `#version 300 es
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
}`;

const animalFragment = `#version 300 es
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
}`;

// A transparent receiving surface, with individual shadows tracking bones.
// No printed ground, ambient background, or pre-rendered movement.
const contactVertex = `#version 300 es
uniform mat4 view;
out vec2 plane;
void main(){
  plane=vec2(gl_VertexID%2,gl_VertexID/2)*vec2(1.70,1.8)-vec2(.85,1.0);
  gl_Position=view*vec4(plane.x,-.0006,plane.y,1.);
}`;
const contactFragment = `#version 300 es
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
}`;

// Extremities of all three clips, including the curled tail. Keep framing stable
// during the animation. Recompute only when the viewport or bearing changes.
const hull=[
  [.062,.220,.395],[.062,.055,.395],[.105,.34,.30],[.12,0,.34],[.13,0,-.23],
  [.13,.388,-.14],[.13,.38,.16],[.105,.448,.225],[.10,.435,-.07],
  [.14,0,-.595],[.14,.155,-.595],[.14,0,-.395],[.14,.17,-.395],
].flatMap(([x,y,z])=>[[x,y,z],[-x,y,z]]).concat([
  [-.32,0,-.48],[-.32,.16,-.48],[-.32,0,-.18],[-.32,.16,-.18],
]);

// Upright watch pose has a narrower, asymmetric footprint than the full
// walk/rest range. Match the covering artwork without cropping the body when
// the user turns it, and interpolate to the action framing on a clip change.
const standing=[
  [-.085,.25,.32],[.060,.24,.36],[.085,.24,.24],[-.080,.24,.26],
  [-.08,0,.2],[.08,0,.2],[-.1,0,-.135],[.1,0,-.135],
  [0,.36,-.10],[-.115,.2,-.12],[.115,.2,-.12],
  [0,.08,-.46],[.040,.08,-.52],[.10,.08,-.56],[.14,.085,-.52],[.10,.04,-.52],
];
function framing(yaw:number,aspect:number,idle=false) {
  const pitch=.19;
  const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const x=[c,0,-s],y=[-sp*s,cp,-sp*c],z=[cp*s,sp,cp*c];
  const dot=(a:number[],b:number[])=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const distance=1.255;
  const focus=[-.0225,.1403,-.0446];
  const eye=focus.map((v,i)=>v+z[i]*distance);
  const horizontal:number[]=[],vertical:number[]=[];
  for(const p of (idle ? standing : hull)){
    const rel=p.map((v,i)=>v-eye[i]);
    const depth=-dot(rel,z);
    horizontal.push(dot(rel,x)/depth);
    vertical.push(dot(rel,y)/depth);
  }
  const left=Math.min(...horizontal),right=Math.max(...horizontal);
  const bottom=Math.min(...vertical),top=Math.max(...vertical);
  const sx=Math.min((idle?1.79:1.9)/(right-left),(idle?1.69:1.81)/((top-bottom)*aspect));
  const sy=sx*aspect;
  const dx=-(right+left)*sx*.5;
  const dy=Math.min(-.50-bottom*sy,-(top+bottom)*sy*.5);
  const view=new Float32Array(16);
  for(let i=0;i<4;i++){
    const w=i===3?dot(eye,z):-z[i];
    view[i*4]=(i===3?-dot(eye,x):x[i])*sx+dx*w;
    view[i*4+1]=(i===3?-dot(eye,y):y[i])*sy+dy*w;
    view[i*4+2]=i===3?w-.8:w;
    view[i*4+3]=w;
  }
  return {view,eye};
}

function program(gl:WebGL2RenderingContext,vs:string,fs:string) {
  const p=gl.createProgram()!;
  for(const [kind,source] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]] as const) {
    const shader=gl.createShader(kind)!;
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    gl.attachShader(p,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS)){
    const errors=gl.getAttachedShaders(p)?.map(s=>gl.getShaderInfoLog(s));
    throw new Error('Raccoon shader: '+errors+' '+gl.getProgramInfoLog(p));
  }
  return p;
}

export function renderer(gl:WebGL2RenderingContext,data:Raccoon,bitmap:ImageBitmap) {
  const model=data.model;
  const animal=program(gl,animalVertex,animalFragment);
  const shade=program(gl,contactVertex,contactFragment);
  const bones=gl.getUniformLocation(animal,'bones[0]');
  const uEye=gl.getUniformLocation(animal,'eye');
  const uView=gl.getUniformLocation(animal,'view');
  const uTint=gl.getUniformLocation(animal,'tint');
  const uGround=gl.getUniformLocation(shade,'view');
  const uAnchors=gl.getUniformLocation(shade,'anchor[0]');
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  const attributes=['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0'];
  const sizes=[3,3,2,4,4];
  const buffers:WebGLBuffer[]=[];
  function upload(target:number,index:number) {
    const buffer=gl.createBuffer()!;
    gl.bindBuffer(target,buffer);
    gl.bufferData(target,data.access(index),gl.STATIC_DRAW);
    buffers.push(buffer);
  }
  const parts=model.meshes.flatMap(m=>m.primitives.map(primitive=>{
    const vao=gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    attributes.forEach((name,slot)=>{
      const index=primitive.attributes[name];
      if(index===undefined)return;
      upload(gl.ARRAY_BUFFER,index);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,sizes[slot],model.accessors[index].componentType,false,0,0);
    });
    upload(gl.ELEMENT_ARRAY_BUFFER,primitive.indices);
    gl.bindVertexArray(null);
    const {count,componentType}=model.accessors[primitive.indices];
    const factor=model.materials[primitive.material].pbrMetallicRoughness.baseColorFactor;
    return {vao,count,componentType,tint:factor?.slice(0,3)??[-1,0,0]};
  }));
  const view=new Float32Array(16);
  let poseView:Float32Array,actionView:Float32Array,previous=-1;
  function draw(palette:Float32Array,points:Float32Array,weight:number) {
    if(weight!==previous){
      for(let i=0;i<16;i++)view[i]=poseView[i]*weight+actionView[i]*(1-weight);
      gl.useProgram(shade);
      gl.uniformMatrix4fv(uGround,false,view);
      gl.useProgram(animal);
      gl.uniformMatrix4fv(uView,false,view);
      previous=weight;
    }
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(shade);
    gl.uniform3fv(uAnchors,points);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(animal);
    gl.uniformMatrix4fv(bones,false,palette);
    for(const part of parts){
      gl.bindVertexArray(part.vao);
      gl.uniform3fv(uTint,part.tint);
      gl.drawElements(gl.TRIANGLES,part.count,part.componentType,0);
    }
  }
  function frame(yaw:number) {
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    const {view,eye}=framing(yaw,width/height);
    actionView=view;
    poseView=framing(yaw,width/height,true).view;
    previous=-1;
    gl.viewport(0,0,width,height);
    gl.useProgram(animal);
    gl.uniform3fv(uEye,eye);
  }
  function release(){
    gl.useProgram(null);
    gl.bindVertexArray(null);
    for(const {vao} of parts)gl.deleteVertexArray(vao);
    for(const b of buffers)gl.deleteBuffer(b);
    gl.deleteTexture(texture);
    gl.deleteProgram(animal);
    gl.deleteProgram(shade);
  }
  return {draw,frame,release};
}
