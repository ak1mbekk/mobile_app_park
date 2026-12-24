// AnimalPark · mesh audit and transient test pose. No changes to the GLB.
// Node.js 20+ with sharp: node check-body.cjs Caracal-Park.glb
const fs=require('node:fs'),sharp=require('sharp'),crypto=require('node:crypto')
const b=fs.readFileSync(process.argv[2]||'Caracal-Park.glb')
const at=b.readUInt32LE(12)+20, j=JSON.parse(b.toString('utf8',20,at)),m=j.meshes[0].primitives[0]
function access(i,n=3){let a=j.accessors[i],v=j.bufferViews[a.bufferView],T={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType];if(v.byteStride)throw Error('interleaved');return new T(b.buffer,b.byteOffset+at+8+(v.byteOffset||0)+(a.byteOffset||0),n*a.count)}
const positions=access(m.attributes.POSITION), uv=access(m.attributes.TEXCOORD_0,2),normals=access(m.attributes.NORMAL),ids=access(m.indices,1),v=[],n=[],remap=[],K=new Map(),edges=new Map(),faceSet=new Set(),tri=[],adj=[],cont=[]
const sub=(a,b)=>a.map((x,i)=>x-b[i]),add=(a,b)=>a.map((x,i)=>x+b[i]),mul=(a,f)=>a.map(x=>x*f),dot=([x,y,z],[a,b,c])=>a*x+b*y+c*z,cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a],mag=a=>Math.hypot(...a),unit=a=>mul(a,1/(mag(a)||1)),clamp=x=>Math.max(0,Math.min(1,x)),sm=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)}
let seams=0,brokenNormals=0,dupes=0,flat=0
for(let r=0;r<positions.length;r+=3){
 let i=r/3,p=[...positions.slice(r,r+3)],nt=[...normals.slice(r,r+3)],k=p.join()
 if(!K.has(k)){K.set(k,v.length);v.push(p);n.push(nt);adj.push([]);cont.push(new Set())}
 let g=K.get(k);remap.push(g);if(dot(n[g],nt)<.999)brokenNormals++
 cont[g].add(uv[i*2]+','+uv[i*2+1])
}
seams=cont.filter(a=>a.size>1).length
for(let i=0;i<ids.length;i+=3){
 const f=[remap[ids[i]],remap[ids[i+1]],remap[ids[i+2]]],key=[...f].sort((a,b)=>a-b).join()
 if(faceSet.has(key))dupes++;faceSet.add(key)
 if(mag(cross(sub(v[f[0]],v[f[1]]),sub(v[f[2]],v[f[1]])))<1e-12)flat++
 for(let d=0;d<3;d++){
 let a=f[d],c=f[(d+1)%3],h=Math.min(a,c)*v.length+Math.max(a,c)
 if(!edges.has(h))edges.set(h,[])
 let ar=edges.get(h);ar.push([a,c,tri.length]);adj[a].push(c);adj[c].push(a)
 }
 tri.push(f)
}
let open=0,bad=0,orientation=0
for(const x of edges.values()){
 if(x.length===1)open++;else if(x.length!==2)bad++
 else if(x[0][0]!==x[1][1])orientation++
}
function groups(fn,lnk=adj,points=v){
 let used=new Set(),lengths=[]
 for(let i=0;i<points.length;i++){
 if(used.has(i)||!fn(points[i]))continue;let q=[i];used.add(i)
 for(let a of q)for(let b of lnk[a])if(!used.has(b)&&fn(points[b])){used.add(b);q.push(b)}
 lengths.push(q.length)
 }
 return lengths
}
let byEdge=tri.map(()=>[])
for(const ar of edges.values())if(ar.length==2){let i=ar[0][2],h=ar[1][2];byEdge[i].push(h);byEdge[h].push(i)}
let topology={inputSHA256:crypto.createHash('sha256').update(b).digest('hex'),bodySHA256:crypto.createHash('sha256').update(positions).update(ids).digest('hex'),vertices:v.length,triangles:tri.length,edges:edges.size,euler:v.length-edges.size+tri.length,edgeComponents:groups(()=>true,byEdge,tri),openEdges:open,nonmanifoldEdges:bad,flippedEdges:orientation,duplicateFaces:dupes,degenerates:flat,uvSeamPositions:seams,brokenNormals,legIslands:groups(p=>p[1]<-.48),tailIslands:groups(p=>p[2]<-.70)}
console.log(topology)
// Segment against triangle, transverse interior hits only (excludes coplanar contact).
function hit(a,b,p,q,r){
 const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2],ux=q[0]-p[0],uy=q[1]-p[1],uz=q[2]-p[2],vx=r[0]-p[0],vy=r[1]-p[1],vz=r[2]-p[2]
 const hx=dy*vz-dz*vy,hy=dz*vx-dx*vz,hz=dx*vy-dy*vx,det=hx*ux+hy*uy+hz*uz
 if(Math.abs(det)<1e-14)return false
 let x=a[0]-p[0],y=a[1]-p[1],z=a[2]-p[2],u=(x*hx+y*hy+z*hz)/det
 if(u<1e-7||u>.9999999)return false
 let bx=y*uz-z*uy,by=z*ux-x*uz,bz=x*uy-y*ux,w=(dx*bx+dy*by+dz*bz)/det
 if(w<1e-7||w+u>.9999999)return false
 let t=(vx*bx+vy*by+vz*bz)/det;return t>1e-7&&t<.9999999
}
function test(P){
 let vol=0,minArea=99
 let boxes=tri.map(([a,b,c])=>{let p=P[a],q=P[b],r=P[c];vol+=dot(p,cross(q,r))/6;minArea=Math.min(minArea,mag(cross(sub(q,p),sub(r,p)))/2);return [Math.min(p[2],q[2],r[2]),Math.max(p[2],q[2],r[2]),Math.min(p[0],q[0],r[0]),Math.max(p[0],q[0],r[0]),Math.min(p[1],q[1],r[1]),Math.max(p[1],q[1],r[1]),p,q,r]}).sort((a,b)=>a[0]-b[0])
 let pairs=0
 for(let i=0;i<boxes.length;i++){
 let a=boxes[i]
 for(let l=i+1;l<boxes.length&&boxes[l][0]<=a[1];l++){
 let b=boxes[l]
 if(a[2]>b[3]||b[2]>a[3]||a[4]>b[5]||b[4]>a[5])continue
 if(hit(a[6],a[7],b[6],b[7],b[8])||hit(a[7],a[8],b[6],b[7],b[8])||hit(a[8],a[6],b[6],b[7],b[8])||hit(b[6],b[7],a[6],a[7],a[8])||hit(b[7],b[8],a[6],a[7],a[8])||hit(b[8],b[6],a[6],a[7],a[8]))pairs++
 }
 }
 return {volume:vol,minArea,transverseTrianglePairs:pairs}
}
// Temporary forward-kinematics rig, +Y up, +Z forward. Sequential joint weights follow bind coordinates.
function pose(p,phase=1){
 let [x,y,z]=p,w=Math.abs(x),right=x<0,q=p
 function rotate(Y,Z,degrees,weight){
 let r=degrees*weight*Math.PI/180,co=Math.cos(r),sn=Math.sin(r),[X,a,b]=q
 q=[X,Y+(a-Y)*co-(b-Z)*sn,Z+(a-Y)*sn+(b-Z)*co]
 }
 if(z>0){
 let front=sm(.075,.265,z)*sm(.025,.083,w)*sm(.07,-.29,y)*sm(.64,.45,z)
 let high=phase*(right?-11:15)
 rotate(-.768,.37,high>0?-36:5,front*sm(-.67,-.835,y))
 rotate(-.37,.35,high>0?42:5,front*sm(-.29,-.51,y))
 rotate(-.025,.35,-high,front)
 rotate(.36,.58,9*phase,sm(.41,.70,z)*sm(.1,.40,y))
 rotate(.12,.34,13*phase,sm(.31,.60,z)*sm(-.07,.23,y))
 }else{
 let hind=sm(-.078,-.23,z)*sm(.03,.095,w)*sm(.12,-.29,y)*sm(-.64,-.51,z)
 let high=phase*(right?12:-9)
 rotate(-.785,-.425,high>0?14:3,hind*sm(-.69,-.845,y))
 rotate(-.531,-.485,high>0?-24:-2,hind*sm(-.45,-.66,y))
 rotate(-.276,-.327,high>0?19:-3,hind*sm(-.19,-.4,y))
 rotate(.09,-.36,-high,hind)
 let tail=sm(-.495,-.674,z)*sm(.207,.086,w)
 rotate(-.31,-.758,21*phase,tail*sm(-.692,-.847,z))
 rotate(-.20,-.644,27*phase,tail*sm(-.58,-.715,z))
 rotate(.046,-.52,12*phase,tail)
 }
 return q
}
const bent=v.map(p=>pose(p)),rest=test(v)
console.log('rest',rest)
for(let sign of [1,-1]){
 let q=sign>0?bent:v.map(p=>pose(p,-1)),s=test(q)
 console.log('flex',sign,s,'volume change %',100*(s.volume/rest.volume-1),'toe gaps',groups(p=>p[1]<-.62,adj,q))
}

// Orthographic CPU triangle rasterizer. Draw only the body, depth-test the triangulation.
const W=2240,H=1740,bg='#f7f6f0'
function render(P,w,h,ang,tilt,wire){
 let width=2*w,height=2*h,size=width*height,out=Buffer.alloc(size*4),zbuf=new Float32Array(size).fill(-10),normal=P.map(()=>[0,0,0])
 for(let [i,j,k]of tri){
 let q=cross(sub(P[j],P[i]),sub(P[k],P[i]))
 for(let m of [i,j,k])for(let t=0;t<3;t++)normal[m][t]+=q[t]
 }
 // Looking towards the animal from its left. Elevation angles below zero look up.
 let a=ang*Math.PI/180,t=tilt*Math.PI/180,C=Math.cos(a),S=Math.sin(a),s=Math.sin(t),c=Math.cos(t)
 let rot=([x,y,z])=>[z*C+x*S,y*c+(x*C-z*S)*s,(-x*C+z*S)*c+y*s]
 let proj=P.map(rot),xs=proj.map(p=>p[0]),ys=proj.map(p=>p[1]),minX=Math.min(...xs),minY=Math.min(...ys),maxX=Math.max(...xs),maxY=Math.max(...ys)
 let k=Math.min((width-20)/(maxX-minX),(height-20)/(maxY-minY)),x0=(width-k*(maxX+minX))/2,y0=(height+k*(maxY+minY))/2
 let pp=proj.map(([x,y,z],i)=>{
 let r=rot(unit(normal[i])),C=clamp(.65+.25*dot(r,[-.32,.82,.59])+.14*r[2]+.06*Math.max(0,dot(r,[.64,.3,-.6])))
 return [x0+k*x,y0-k*y,z,C]
 })
 for(let face of tri){
 let A=pp[face[0]],B=pp[face[1]],D=pp[face[2]],bx=B[0]-A[0],by=B[1]-A[1],dx=D[0]-A[0],dy=D[1]-A[1]
 let det=bx*dy-by*dx
 if(Math.abs(det)<1e-8)continue
 let aH=Math.abs(det)/Math.hypot(bx-dx,by-dy),bH=Math.abs(det)/Math.hypot(dx,dy),dH=Math.abs(det)/Math.hypot(bx,by)
 let left=Math.max(0,Math.floor(Math.min(A[0],B[0],D[0]))),right=Math.min(width-1,Math.ceil(Math.max(A[0],B[0],D[0])))
 let top=Math.max(0,Math.floor(Math.min(A[1],B[1],D[1]))),bot=Math.min(height-1,Math.ceil(Math.max(A[1],B[1],D[1])))
 for(let y=top;y<=bot;y++)for(let x=left;x<=right;x++){
 let X=x+.5-A[0],Y=y+.5-A[1],u=(X*dy-Y*dx)/det,v=(Y*bx-X*by)/det,o=1-u-v
 if(u<0||v<0||o<0)continue
 let z=A[2]*o+B[2]*u+D[2]*v,i=x+width*y
 if(z<=zbuf[i])continue
 zbuf[i]=z
 let shade=A[3]*o+B[3]*u+D[3]*v,d=Math.min(aH*o,bH*u,dH*v)
 let m=wire?(.41+.59*sm(4,16,Math.min(aH,bH,dH)))*clamp(1.05-d):0
 let q=shade*(1-m*.83)
 out[4*i]=Math.floor(10+215*q)
 out[4*i+1]=Math.floor(29+204*q)
 out[4*i+2]=Math.floor(21+191*q)
 out[4*i+3]=255
 }
 }
 return sharp(out,{raw:{width,height,channels:4}}).resize(w,h).png().toBuffer()
}
async function sheet(){
let lines=[],txt=(x,y,label,size,weight=400,color='#203831',spacing=0)=>lines.push('<text x="'+x+'" y="'+y+'" font-family="Segoe UI, Arial" fill="'+color+'" font-weight="'+weight+'" font-size="'+size+'" letter-spacing="'+spacing+'">'+label+'</text>'),path=(d)=>lines.push('<path d="'+d+'" stroke="#b9c3b4" stroke-width="2" fill="none"/>')
txt(90,83,'ANIMALPARK',31,700,'#61704b',4)
txt(89,177,'Каракал',84,700)
txt(445,176,'Сетка тела',50,400,'#566453')
txt(1570,83,'ГЕОМЕТРИЯ БЕЗ ШЕРСТИ',26,600,'#61704b',3)
txt(1570,159,(tri.length+'').replace(/(.)(?=(.{3})+$)/g,'$1 ')+' треугольников',44,600)
path('M90 224 H2150 M1120 273 V1150 M90 1190 H2150')
txt(90,300,'Исходная стойка',38,600)
txt(1184,300,'Пробная поза',38,600)
txt(1185,348,'Сгибы лап, шеи и хвоста',29,400,'#52664e')
txt(90,348,'Вид сбоку с небольшим поворотом',29,400,'#52664e')
txt(90,1305,'Вид снизу',38,600)
txt(90,1373,'Каждая лапа отделена',30,400,'#52664e')
txt(90,1417,'от соседней.',30,400,'#52664e')
txt(90,1483,'Туловище, голова, лапы',30,400,'#52664e')
txt(90,1527,'и хвост образуют единую',30,400,'#52664e')
txt(90,1571,'замкнутую поверхность.',30,400,'#52664e')
let svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'">'+lines.join('')+'</svg>')
let layers=[{input:svg,left:0,top:0}]
for(let [x,y,a,w,h,d,r,m]of [[84,380,v,980,768,24,6,true],[1166,380,bent,980,768,11,4,true],[552,1225,v,1580,452,0,-90,true]]){
 layers.push({input:await render(a,w,h,d,r,m),left:x,top:y})
}
let png=await sharp({create:{width:W,height:H,channels:3,background:bg}}).composite(layers).png().toBuffer()
fs.writeFileSync('Caracal-Mesh.png',png)
await sharp(png).resize(1120).toFile('check-review.png')
}
sheet().catch(e=>{console.error(e);process.exitCode=1})

