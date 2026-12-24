// Reusable fur groom for the approved AnimalPark Caracal-Park mesh in its original model coordinates.
// Usage: node fur.cjs [Caracal-Park.glb] [Caracal-Fur.glb] [density multiplier]
// All variation has a fixed seed. No network access or GPU is necessary for baking.
const fs=require('node:fs'),sharp=require('sharp'),path=require('node:path');
const input=process.argv[2]||'Caracal-Park.glb',output=process.argv[3]||'Caracal-Fur.glb';
const density=Number(process.argv[4]??1);
if(path.resolve(output)===path.resolve(input)||!(density>=0&&density<=3))throw Error('Choose a different output file and density between 0 and 3')
const src=fs.readFileSync(input),offset=28+src.readUInt32LE(12),doc=JSON.parse(src.toString('utf8',20,offset-8));
const bytes=doc.bufferViews.map(b=>src.subarray(offset+b.byteOffset,offset+b.byteOffset+b.byteLength));
const skin=doc.meshes[0].primitives[0],image=doc.images[0].bufferView;
function read(i){const a=doc.accessors[i],b=bytes[a.bufferView],T=({5126:Float32Array,5125:Uint32Array,5123:Uint16Array})[a.componentType];return new T(b.buffer,b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT)}
const positions=read(skin.attributes.POSITION),normals=read(skin.attributes.NORMAL),uv=read(skin.attributes.TEXCOORD_0),idx=read(skin.indices);
if(idx.length!==224928||positions.length!==42690*3)throw Error('Wrong source geometry')
const {sqrt,abs,hypot,sin,cos,min,max,pow,round,floor,exp}=Math;
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]],add=(a,b,k)=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]],
cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],
dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2],len=a=>sqrt(dot(a,a)),unit=a=>{let l=len(a)||1;return [a[0]/l,a[1]/l,a[2]/l]},
mix=(a,b,t)=>add(a,sub(b,a),t),sat=t=>min(1,max(0,t)),sm=(a,b,t)=>{const u=sat((t-a)/(b-a));return u*u*(3-2*u)},
pick=(a,i)=>[a[3*i],a[3*i+1],a[3*i+2]],rgb=(a,i)=>[a[i],a[i+1],a[i+2]],byte=x=>min(255,max(0,round(x)));
function rng(seed){return ()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)}
const rf=rng(43936),rg=rng(39182),rt=rng(21091);
function flow([x,y,z],n){
 const k=abs(x),s=x<0?-1:1;
 const head=sm(.28,.42,y)*sm(.465,.625,z),face=sm(.50,.73,z)*sm(.29,.418,y),ear=sm(.624,.690,y);
 const scuff=sm(.02,.14,k)*sm(.30,.39,y)*sm(.56,.449,y)*sm(.54,.77,z);
 const hip=sm(-.13,-.39,z)*sm(.18,-.43,y)*sm(-.81,-.55,z),leg=sm(-.17,-.41,y)*sm(-.80,-.57,z);
 const throat=sm(.25,.55,z)*sm(.49,.29,y)*sm(-.20,.12,y),belly=sm(.0,-.18,y)*(1-leg);
 const tail=sm(-.575,-.69,z)*sm(.12,-.08,y);
 const eye=sm(1.59,1.00,hypot((k-.094)/.045,(y-.509-.26*(k-.094))/.025))*sm(.70,.768,z);
 const nose=sm(.905,.955,z)*sm(.065,.037,k)*sm(.075,.038,abs(y-.397));
 const mouth=sm(.87,.914,z)*sm(.035,0,abs(y-.34))*sm(.09,.04,k)
 const mask=(1-eye)*(1-nose)*(1-mouth)*sm(-.896,-.814,y)*(1-sm(.763,.852,y));
 const insideEar=ear*sm(-.05,.68,n[2])*sm(.535,.633,z);
 const lip=sm(.193,.228,k)*ear;
 let tangent=[.11*s,-.22-.39*abs(n[0]),-1];
 tangent=mix(tangent,[.1*s,-1.15,-.34],max(throat,hip,leg));
 tangent=mix(tangent,[.09*s,-1,.05],leg);
 tangent=mix(tangent,[s*.04,.025,-1],tail);
 tangent=mix(tangent,[.76*s,-.20,-.94],head);
 tangent=mix(tangent,[s*(.23+sm(.02,.09,k)),.93*sm(.402,.57,y)-.42,-.57],face)
 tangent=mix(tangent,[s*.18,.93,-.33],sm(.128,.047,k)*sm(.46,.555,y)*head)
 tangent=mix(tangent,[1.22*s,-.56,-.68],scuff);
 tangent=mix(tangent,[s*.42,.96,-.13],ear);
 tangent=mix(tangent,[s*(.55-.97*lip),1.0,-.038],insideEar*.91);
 let comb=add(tangent,n,-dot(tangent,n));
 if(len(comb)<.08)comb=cross(n,abs(n[0])<.9?[1,0,0]:[0,1,0]);
 comb=unit(comb);
 const side=unit(cross(n,comb));
 let angle=.095*sin(136*x+67*z+16*y)+.084*cos(y*137+x*46-z*71)+.11*sin(z*56+x*90+y*38)
 let dir=unit(add(comb,side,angle))
 const chest=max(throat,belly*.72);
 let span=.046+.021*chest-.019*leg+.004*tail;
 span+=head*(.026-span);span+=scuff*.024;span+=ear*(.019-span)+.019*insideEar*(1-.82*lip);span*=1-.25*sm(.57,.43,y)*sm(.63,.82,z)*sm(.04,.101,k);
 const lift=(.21+.064*chest+.086*scuff+.045*ear+.09*insideEar-.076*face-.075*leg)
 const weight=(1-.39*leg+.3*chest+head*.5+scuff*.64+ear*.46+1.9*insideEar+.25*tail)*mask;
 return {head,face,ear,scuff,chest,insideEar,mask,eye,nose,dir,span,lift,weight,leg,tail}
}
// A procedural alpha-test atlas. Each patch carries a bundle of short individual hairs, with a solid base and split tips.
// Colour the atlas directly. Some Godot glTF import paths skip COLOR_0 on later surfaces.
function palette(hairs,uv){
 const dist=(a,b)=>(a[0]-b[0])**2+1.35*(a[1]-b[1])**2+(a[2]-b[2])**2;
 const colors=[hairs[0].color];
 let nearest=hairs.map(h=>1e9);
 for(let i=1;i<96;i++){
  let worst=0;
  for(let j=0;j<hairs.length;j++){
    nearest[j]=min(nearest[j],dist(colors[i-1],hairs[j].color));
    if(nearest[j]>nearest[worst])worst=j;
  }
  colors.push(hairs[worst].color);
 }
 for(let step=0;step<6;step++){
  let sum=colors.map(c=>[0,0,0,0]);
  for(let h of hairs){
    let best=1e15,ix=0;
    for(let i=0;i<colors.length;i++){let d=dist(h.color,colors[i]);if(d<best){best=d;ix=i}}
    h.ix=ix;
    for(let c=0;c<3;c++)sum[ix][c]+=h.color[c];sum[ix][3]++;
  }
  sum.forEach((s,i)=>{if(s[3])colors[i]=s.slice(0,3).map(v=>v/s[3])})
 }
 for(let h of hairs)for(let i=h.first;i<h.end;i+=2){
  uv[i]=(h.ix%12+uv[i])/12;uv[i+1]=(floor(h.ix/12)+uv[i+1])/8
 }
 return colors;
}
async function tufts(tones){
 const w=64,h=128,W=w*12,H=h*8,data=Buffer.alloc(W*H*4)
 for(let t=0;t<96;t++){
  const ox=t%12*w,oy=floor(t/12)*h,num=21+(t%3)*3;
  const wind=(rt()-.5)*.11;
  for(let i=0;i<num;i++){
   let x0=(.5+(rt()-.5)*.84),h0=.60+.375*rt()-.36*abs(x0-.5);
   let push=(rt()-.5)*.20,curve=(rt()-.5)*.085,col=.90+rt()*.19;
   for(let j=1;j<h*h0;j++){
    const u=j/(h*h0),r=(1.05+(t%2)*.18)*(1-pow(u,2.1))+.22;
    const px=w*(x0+push*u+curve*sin(3.14*u)+wind*u*u);
    for(let i0=max(1,floor(px-r));i0<=min(w-2,px+r);i0++){
     let a=sat(r-abs(i0+.5-px)+.50)
     if(a<=0)continue;
     let id=((j+oy)*W+i0+ox)*4
     if(a>=data[id+3]/255){
     let shade=col*(.92+.094*sm(0,.66,u))*(1+.035*sin(11*u));
     for(let j=0;j<3;j++)data[id+j]=byte(tones[t][j]*shade);
     data[id+3]=byte(a*255)
     }
    }
   }
  }
 }
 for(let i=0;i<W*H;i++)if(!data[4*i+3]){
   let t=floor(i%W/w)+floor(i/W/h)*12
   for(let j=0;j<3;j++)data[4*i+j]=byte(tones[t][j])
 }
 return sharp(data,{raw:{width:W,height:H,channels:4}}).png({compressionLevel:9}).toBuffer()
}
function bin32(x){const b=Buffer.alloc(4);b.writeUInt32LE(x);return b}
function pad(buf,c=0){return Buffer.concat([buf,Buffer.alloc((4-buf.length%4)%4,c)])}
function addView(b,target){bytes.push(b);return doc.bufferViews.push({buffer:0,byteLength:b.length,target})-1}
function acc(ar,n,componentType,normalized=false,isPos=false){
 const T=({5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[componentType]
 const data=new T(ar),a={bufferView:addView(Buffer.from(data.buffer),n===1?34963:34962),componentType,type:['','SCALAR','VEC2','VEC3','VEC4'][n],count:data.length/n}
 if(!Number.isInteger(a.count)||!data.every(Number.isFinite))throw Error('Bad vertex array')
 if(normalized)a.normalized=true
 if(isPos){
 a.min=[1e6,1e6,1e6];a.max=[-1e6,-1e6,-1e6]
 for(let j=0;j<data.length;j++){let i=j%n;a.min[i]=min(a.min[i],data[j]);a.max[i]=max(a.max[i],data[j])}
 }
 return doc.accessors.push(a)-1
}
function exportGltf(){
 // Every surface has its own vertex pool. Store 16-bit triangle indices where lossless.
 for(const primitive of doc.meshes[0].primitives){
   const record=doc.accessors[primitive.indices],values=read(primitive.indices)
   if(record.componentType===5125&&values.every(x=>x<65535)){
      bytes[record.bufferView]=Buffer.from(Uint16Array.from(values).buffer);record.componentType=5123
   }
 }
 let m=0;const chunks=bytes.map((b,i)=>{const c=pad(b);doc.bufferViews[i].byteLength=b.length;doc.bufferViews[i].byteOffset=m;m+=c.length;return c})
 doc.buffers[0].byteLength=m
 doc.asset.generator='AnimalPark | Caracal • directional coat'
 doc.asset.extras={...doc.asset.extras,groom:{seed:39182,density,reference:'Caracal-Park.glb',restPose:true}}
 const json=pad(Buffer.from(JSON.stringify(doc)),32)
 fs.writeFileSync(output,Buffer.concat([Buffer.from('glTF'),bin32(2),bin32(28+json.length+m),bin32(json.length),Buffer.from('JSON'),json,bin32(m),Buffer.from('BIN\0'),...chunks]));
}

// The same guide vector is used by the baked undercoat and the silhouette layer.
async function groom(){
 let {data:albedo,info:{width:W,height:H}}=await sharp(bytes[image]).removeAlpha().raw().toBuffer({resolveWithObject:true})
 let pixels=Buffer.from(albedo),mark=new Uint8Array(W*H),stroke=new Float32Array(W*H),cover=new Float32Array(W*H);
 let P=[],N=[],UV=[],C=[],I=[],roots=[],surface=0;
 function texel(x,y){return max(0,min(W-1,x|0))+max(0,min(H-1,y|0))*W}
 function paint(k,f){
 if(mark[k])return;
 mark[k]=1;
 const i=k*3;
 let shade=rgb(albedo,i)
 const dark=(shade[0]+shade[1]+shade[2])/3
 let amt=f.mask*sm(14,48,dark);
 let satTone=[shade[0]*1.055+1,shade[1]*.997+1,shade[2]*.94];
 shade=mix(shade,satTone,amt);
 shade=mix(shade,[shade[0]*.80+20,shade[1]*.65+9,shade[2]*.50+7],f.insideEar*.92);
 for(let c=0;c<3;c++)pixels[i+c]=byte(shade[c]);
 }
 function tuft(p,n,f,u,w,triangle,r1,r2){
 const orig=rgb(albedo,texel(u,w)*3)
 if(f.mask<.62||orig[0]<27||f.eye>.055||f.nose>.055)return;
 let v=unit(add(f.dir,cross(n,f.dir),(rg()-.5)*.49)),side=unit(cross(n,v));
 const amt=.73+.52*rg(),span=f.span*amt*(.625-.16*f.face+.056*f.insideEar),spread=span*(.29+.22*rg()),lift=span*f.lift*(.6+.58*rg())
 let tilt=(rg()-.5)*.72;
 side=unit(add(side,n,tilt));
 let c=mix(orig,[orig[0]*1.052,orig[1],orig[2]*.95],.90)
 const lumen=(c[0]+c[1]+c[2])/3;
 let highlight=rg(),gain=1.01+.044*rg()+.024*sm(.74,1,highlight)
 c=mix(c,[min(248,191+highlight*40),164+highlight*43,129+highlight*53],f.insideEar*.58*sm(57,134,lumen))
 let color=c.map(val=>byte(val*gain)),first=UV.length
 
 const root=add(p,n,-.00065),tip=add(add(p,v,span),n,lift);
 const count=P.length/3,ix=f.insideEar>.48||f.scuff>.56?2:1;
 let half=rg()>.5?1:-1
 for(let row=0;row<=ix;row++){
  let b=row/ix,mid=mix(root,tip,b)
  if(ix===2&&row===1)mid=add(mid,n,span*.077);
  let udir=unit(add(n,v,-.033+.103*b))
  for(let col=0;col<2;col++){
   let cpt=add(mid,side,(col-.5)*spread*(.91+.14*b))
   P.push(...cpt);N.push(...udir);
   UV.push(.5+(col-.5)*half*.985,.008+.98*b)
  }
  if(row>0){
   const b0=count+(row-1)*2
   I.push(b0,b0+2,b0+1,b0+1,b0+2,b0+3)
  }
 }
 C.push({first,end:UV.length,color});roots.push([triangle,r1,r2,first/2,UV.length/2-first/2])
 }
 for(let tr=0;tr<idx.length;tr+=3){
 let i=idx[tr],j=idx[tr+1],k=idx[tr+2],x=uv[2*i]*W,y=uv[2*i+1]*H,bx=uv[2*j]*W-x,by=uv[2*j+1]*H-y,cx=uv[2*k]*W-x,cy=uv[2*k+1]*H-y;
 let a=pick(positions,i),b=pick(positions,j),c=pick(positions,k),na=pick(normals,i),nb=pick(normals,j),nc=pick(normals,k);
 let d=sub(b,a),e=sub(c,a),n=unit(add(add(na,nb,1),nc,1)),p=add(add(a,d,1/3),e,1/3)
 let faceN=cross(d,e),area=len(faceN)*.5;
 surface+=area
 if(area<1e-12) continue
 let f=flow(p,n),number=area*density*4030*f.weight;
 for(let h=floor(number+rg());h>0;h--){
 let z=sqrt(rg()),s=z*rg(),r=z-s,q=add(add(a,d,r),e,s);
 let nq=unit(add(add(na,sub(nb,na),r),sub(nc,na),s))
 tuft(q,nq,flow(q,nq),x+bx*r+cx*s,y+by*r+cy*s,tr/3,r,s)
 }
 let fd=dot(f.dir,d),fe=dot(f.dir,e),dd=dot(d,d),de=dot(d,e),ee=dot(e,e),det=dd*ee-de*de;
 let ur=(fd*ee-fe*de)/det,us=(fe*dd-fd*de)/det,fx=bx*ur+cx*us,fy=by*ur+cy*us;
 let amp=hypot(fx,fy)||1;
 fx/=amp;fy/=amp;
 // Rasterise the fur flow into the existing, seam-split texture charts.
 let x0=max(0,floor(min(x,x+bx,x+cx))),x1=min(W-1,floor(max(x,x+bx,x+cx))),y0=max(0,floor(min(y,y+by,y+cy))),y1=min(H-1,floor(max(y,y+by,y+cy))),zdet=bx*cy-cx*by;
 if(abs(zdet)<1e-7)continue;
 for(let v=y0;v<=y1;v++)for(let u=x0;u<=x1;u++){
  let dx=u+.5-x,dy=v+.5-y,h=(dx*cy-dy*cx)/zdet,g=(bx*dy-by*dx)/zdet;
  if(g<-.00001||h<-.00001||h+g>1.00001)continue
  let k=u+v*W;paint(k,f);
  if(f.mask<.06||rf()>.38)continue
  let dist=min(26,max(3,f.span*amp*(.20+rf()*.46))),twist=(rf()-.5)*.31,xx=fx-fy*twist,yy=fy+fx*twist;
  let value=(rf()+rf()-.95)*(.27+.043*f.chest+.066*f.insideEar)*f.mask;
  for(let j=0;j<dist;j++){
    let q=j/dist,t=1-q*.73,r=u+j*xx,s=v+j*yy;
    if(r<0||r>=W-1||s<0||s>=H-1)continue;
    let m=floor(r)+floor(s)*W,l=r-floor(r),o=s-floor(s);
    let z=t*(1-l)*(1-o);stroke[m]+=value*z;cover[m]+=z;
    z=t*l*(1-o);stroke[m+1]+=value*z;cover[m+1]+=z;
    z=t*(1-l)*o;stroke[m+W]+=value*z;cover[m+W]+=z;
    z=t*l*o;stroke[m+W+1]+=value*z;cover[m+W+1]+=z;
  }
 }
 }
 for(let m=0;m<mark.length;m++)if(mark[m]){
  let s=max(.64,min(1.43,1+stroke[m]/max(1.1,sqrt(cover[m])*.82)));
  for(let j=3*m;j<3*m+3;j++)pixels[j]=byte(pixels[j]*s)
 }
 for(let n=1;n<7;n++)for(let i=0;i<mark.length;i++){
 if(mark[i])continue;
 for(let k of [i-1,i+1,i+W,i-W])if(mark[k]>0&&mark[k]<=n){
 let u=i*3,v=k*3;
 pixels[u]=pixels[v];pixels[u+1]=pixels[v+1];pixels[u+2]=pixels[v+2];mark[i]=n+1;break
 }
 }
 bytes[image]=await sharp(pixels,{raw:{width:W,height:H,channels:3}}).jpeg({quality:93,chromaSubsampling:'4:4:4',mozjpeg:false}).toBuffer()
 if(I.length){
 let tones=palette(C,UV);let tex=doc.textures.push({source:doc.images.push({name:'Tuft atlas',mimeType:'image/png',bufferView:addView(await tufts(tones))})-1})-1
 let material=doc.materials.push({name:'Caracal guard hairs',doubleSided:true,alphaMode:'MASK',alphaCutoff:.43,pbrMetallicRoughness:{baseColorTexture:{index:tex},metallicFactor:0,roughnessFactor:1}})-1;
 let attributes={POSITION:acc(P,3,5126,false,true),NORMAL:acc(N,3,5126),TEXCOORD_0:acc(UV,2,5126)}
 // The fourth surface stores one binding per tuft in the embedded binary.
 // A future rig can interpolate weights from the corresponding triangle in surface 0.
 const bindings=Buffer.alloc(roots.length*16)
 for(let j=0;j<roots.length;j++){
    const [tri,u,v,first,count]=roots[j],o=j*16;
    bindings.writeUInt32LE(tri,o);
    bindings.writeUInt32LE(first,o+4);
    bindings.writeUInt16LE(count,o+8);
    const U=round(u*65535);bindings.writeUInt16LE(U,o+10);
    bindings.writeUInt16LE(min(round(v*65535),65535-U),o+12)
 }
 const extras={animalParkFur:{version:1,bodyPrimitive:0,bufferView:addView(bindings),count:roots.length,recordBytes:16,
  layout:'LE uint32 triangle, uint32 firstVertex, uint16 vertexCount, unorm16 baryB, unorm16 baryC, uint16 reserved'}}
 doc.meshes[0].primitives.push({attributes,indices:acc(I,1,P.length/3<65535?5123:5125),material,mode:4,extras})
 }
 exportGltf()
 console.log({surface,tuftCount:roots.length,triangles:I.length/3+80800,hairVertices:P.length/3,size:fs.statSync(output).size})
}
groom().catch(err=>{console.error(err);process.exitCode=1})

