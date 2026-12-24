import type { Raccoon } from './ar-raccoon-rig';

const {sin,cos,PI,abs,hypot,min,max}=Math;
const mix=(x:number,y:number,t:number)=>x+(y-x)*t;
function ease(lo:number,hi:number,v:number) {
  const x=min(1,max(0,(v-lo)/(hi-lo)));
  return x*x*(3-2*x);
}

// Transverse cuts in millimetres, ordered fore L/R, hind L/R. At this
// level each pad is still a single closed contour. The capybara has an
// asymmetric stance, including in its bind pose.
const cuts=[
  [163.15,163.15,-125.35,-125.35],
  [165.35,165.35,-140.45,-140.45],
  [188.53,188.53,-380.35,-279.61],
];
export function replacedFur(species:number,x:number,y:number,z:number){
  return y<(species===3?.083:species===2?.056:.038)&&
    z*1000>cuts[species-1][(x<0?1:0)+(z<0?2:0)];
}

// Editable longitudinal sections: fraction of length, lateral radius,
// top of the knuckle, underside, pad relief. The digital cushions are
// part of the skin surface. The hard nail grows out of the distal fold.
const hand=[
  [0,1,1,.063,0],[.054,.95,.963,.078,.05],[.13,.955,.922,.098,.08],
  [.195,.936,.865,.107,.04],[.246,.915,.822,.094,.1],
  [.32,.973,.83,.063,.21],[.39,.978,.796,.045,.36],
  [.455,.941,.736,.06,.36],[.514,.889,.68,.092,.22],
  [.57,.896,.666,.085,.36],[.647,.951,.69,.038,.74],
  [.716,.977,.663,.014,.97],[.782,.953,.619,.012,1],
  [.843,.89,.553,.025,1],[.91,.735,.463,.058,.9],
  [.965,.48,.373,.122,.84],[.99,.28,.308,.166,.72],
];
const feline=[
  [0,1,1,.084,0],[.085,.992,.979,.079,.03],[.16,.981,.957,.071,.11],
  [.25,.993,.94,.055,.34],[.36,1.012,.929,.026,.81],[.47,1.01,.917,.009,1],
  [.57,.991,.891,.008,1],[.65,.967,.862,.015,1],[.74,.911,.804,.048,.96],
  [.82,.823,.732,.103,.75],[.89,.681,.644,.178,.5],
  [.944,.523,.559,.239,.21],[.982,.318,.476,.296,.14],[.996,.16,.431,.349,.07],
];
const webbed=[
  [0,1,1,.069,0],[.066,.969,.974,.066,.09],[.145,.931,.923,.063,.25],
  [.217,.91,.915,.065,.37],[.326,.899,.887,.075,.4],[.42,.854,.783,.093,.35],
  [.51,.857,.745,.058,.53],[.605,.92,.75,.023,.82],
  [.687,.929,.71,.009,1],[.76,.895,.65,.011,1],
  [.835,.812,.551,.028,.89],[.91,.681,.422,.069,.76],
  [.966,.454,.309,.114,.64],[.992,.245,.242,.159,.52],
];
// Digit dimensions: root width, bottom-to-knuckle height, distance from
// fork to pulp, lateral splay. Listed medial to lateral, mirrored by side.
function outline(rac:boolean,cat:boolean,fore:boolean){
  if(rac)return fore?
    [[8.0,15.2,17.4,-5.7],[9.6,18.3,30.5,-2.55],[10.1,19.5,34.3,.12],[9.55,18.8,31.9,2.4],[8.65,16.9,22.9,4.7]]:
    [[8.2,15.5,19.8,-4.1],[9.6,18.2,29.3,-1.7],[9.95,19,32.4,.15],[9.6,18.45,31.4,1.8],[8.6,16.5,23.5,3.8]];
  if(cat)return fore?
    [[12.2,27.8,17.7,-2.25],[14.5,33.2,24.3,-.88],[14.2,32.6,23.1,.92],[12.35,27.7,17.1,2.2]]:
    [[11.2,26.1,16.2,-1.9],[13.45,30.7,21.7,-.72],[13.32,31.1,22.6,.89],[11.68,25.9,15.4,1.85]];
  return fore?
    [[29.3,32.4,29.3,-13.8],[36.2,40.5,50.4,-3.3],[32.6,34.9,31.3,15.4]]:
    [[30.7,30.3,26.9,-15.4],[35.8,35.5,44.1,-1.9],[30,29.9,25.6,14.4]];
}

export const pawStride=32;

// On this scan both hind heels carry a spur at the outside edge, behind
// the line of the three toes. Fair just that patch, sharing the same
// neighbourhood across UV islands and pinning the cut and the ankle.
function capyFootSurface(p:Float32Array,n:Float32Array,tri:Uint32Array) {
  const positions=p.slice(),normals=n.slice();
  // Ease the outside of the third fore toe into the short lateral ray.
  for(let i=0;i<p.length;i+=3){
    if(p[i+2]<.174||p[i+2]>.207||p[i+1]>.032||abs(p[i])<.13)continue;
    const corner=ease(.174,.19,p[i+2])*(1-ease(.19,.207,p[i+2]))*
      (1-ease(.006,.032,p[i+1]))*ease(.13,.162,abs(p[i]));
    positions[i]-=Math.sign(p[i])*.0062*corner;
  }
  const nodes=new Map<string,number>(),adjacent=new Map<number,number[]>();
  const copy=new Map<number,number>(),weight=new Map<number,number>();
  function point(i:number){
    const key=p[i]+','+p[i+1]+','+p[i+2];
    let node=nodes.get(key);
    if(node===undefined){
      node=i;
      nodes.set(key,i);
      adjacent.set(i,[]);
      const x=abs(p[i])-(p[i]>0?.121:.155),z=p[i+2]+(p[i]>0?.38035:.27961);
      const gain=ease(.002,.026,x)*(1-ease(-.013,.003,z))*(1-ease(.021,.049,p[i+1]));
      if(gain>0){
        weight.set(i,gain);
        positions[i]-=Math.sign(p[i])*gain*(x-.033*Math.tanh(x/.033));
      }
    }
    copy.set(i,node);
    return node;
  }
  for(let t=0;t<tri.length;t+=3){
    const i=tri[t]*3;
    if(p[i+2]>-.235||p[i+1]>.08||abs(p[i])<.082)continue;
    const a=point(i),b=point(tri[t+1]*3),c=point(tri[t+2]*3);
    adjacent.get(a)!.push(b);
    adjacent.get(b)!.push(c);
    adjacent.get(c)!.push(a);
  }
  const next=new Map<number,number[]>();
  for(const [i] of weight)next.set(i,[0,0,0]);
  for(let step=0;step<22;step++){
    for(const [i,gain] of weight){
      const row=adjacent.get(i)!,v=next.get(i)!;
      for(let k=0;k<3;k++){
        let sum=0;
        for(const j of row)sum+=positions[j+k];
        const z=p[i+2]+(p[i]>0?.38035:.27961);
        const fixed=k===2?ease(-.024,-.013,z):0;
        v[k]=mix(positions[i+k],sum/row.length,.62*gain*(1-fixed));
      }
    }
    for(const [i,v] of next)positions.set(v,i);
  }
  for(const [i] of weight)normals.fill(0,i,i+3);
  for(let t=0;t<tri.length;t+=3){
    const a=copy.get(tri[t]*3);
    if(a===undefined)continue;
    const b=copy.get(tri[t+1]*3),c=copy.get(tri[t+2]*3);
    if(b===undefined||c===undefined)continue;
    const x=positions[b]-positions[a],y=positions[b+1]-positions[a+1],z=positions[b+2]-positions[a+2];
    const u=positions[c]-positions[a],v=positions[c+1]-positions[a+1],w=positions[c+2]-positions[a+2];
    for(const i of [a,b,c])if(weight.has(i)){
      normals[i]+=y*w-z*v;
      normals[i+1]+=z*u-x*w;
      normals[i+2]+=x*v-y*u;
    }
  }
  for(const [i,j] of copy)if(weight.has(j)){
    const l=hypot(normals[j],normals[j+1],normals[j+2])||1;
    for(let k=0;k<3;k++){
      positions[i+k]=positions[j+k];
      normals[i+k]=normals[j+k]/l;
    }
  }
  return {positions,normals};
}

// Interleaved position, normal, UV, skin indices/weights, then four vec4s
// for the joint locations, bend envelope, toe spread and material.
export function paws(data:Raccoon){
  const cat=data.caracal,cap=data.capybara,rac=!cap&&!cat;
  const species=cap?3:cat?2:1;
  const body=data.model.meshes[rac?1:0].primitives[0],a=body.attributes;
  const raw=data.floats(a.POSITION),norm=data.floats(a.NORMAL),uv=data.floats(a.TEXCOORD_0);
  const j=data.access(a.JOINTS_0),w=data.floats(a.WEIGHTS_0);
  const index=data.access(body.indices);
  const src=new Uint32Array(index.buffer,index.byteOffset,data.model.accessors[body.indices].count);
  const heels=cap?capyFootSurface(raw,norm,src):undefined;
  const p=heels?.positions??raw,n=heels?.normals??norm;
  const names=data.model.skins[0].joints.map(i=>data.model.nodes[i].name);
  const retained=new Uint32Array(src.length);
  const verts:number[]=[],faces:number[]=[],rim=[new Map<number,number>(),new Map<number,number>(),new Map<number,number>(),new Map<number,number>()];
  const stride=pawStride;
  let kept=0;
  // Clip in bind space. Preserve original vertices and weights exactly at
  // the back edge so the two draws cannot open up during skinning.
  const source=new Map<number,number>(),crossing=new Map<string,number>();
  function original(i:number) {
    const found=source.get(i);
    if(found!==undefined)return found;
    const id=verts.length/stride;
    verts.push(p[i*3],p[i*3+1],p[i*3+2],n[i*3],n[i*3+1],n[i*3+2],uv[2*i],uv[2*i+1]);
    for(let k=i*4;k<i*4+4;k++)verts.push(j[k]);
    for(let k=i*4;k<i*4+4;k++)verts.push(w[k]);
    for(let k=16;k<stride;k++)verts.push(0);
    source.set(i,id);
    return id;
  }
  function intersection(a:number,b:number,z:number) {
    if(p[3*a+2]>z)[a,b]=[b,a];
    const t=(z-p[a*3+2])/(p[b*3+2]-p[a*3+2]);
    const x=mix(p[a*3],p[b*3],t),y=mix(p[a*3+1],p[b*3+1],t);
    // UV islands may reference a different index at exactly the same point.
    const key=[Math.round(x*1e9),Math.round(y*1e9),z].join('/');
    const existing=crossing.get(key);
    if(existing!==undefined)return existing;
    const id=verts.length/stride;
    verts.push(x,y,z);
    for(let k=0;k<3;k++)verts.push(mix(n[a*3+k],n[b*3+k],t));
    for(let k=0;k<2;k++)verts.push(mix(uv[a*2+k],uv[b*2+k],t));
    const influence=new Map<number,number>();
    for(const i of [a,b])for(let k=i*4;k<i*4+4;k++){
      influence.set(j[k],(influence.get(j[k])??0)+w[k]*(i===a?1-t:t));
    }
    const pairs=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4);
    const sum=pairs.reduce((s,pair)=>s+pair[1],0);
    for(let k=0;k<4;k++)verts.push(pairs[k]?.[0]??0);
    for(let k=0;k<4;k++)verts.push((pairs[k]?.[1]??0)/sum);
    for(let k=16;k<stride;k++)verts.push(0);
    crossing.set(key,id);
    return id;
  }
  const leg=names.map(name=>/^(Fore|Hind)/.test(name));
  for(let t=0;t<src.length;t+=3){
    const i=src[t],k=src[t+1],l=src[t+2];
    const paw=(p[i*3]<0?1:0)+(p[i*3+2]<0?2:0);
    const z=cuts[species-1][paw]*.001;
    if(p[3*i+1]<(cap?.083:cat?.056:.038)&&leg[j[i*4]]&&
       max(p[3*i+2],p[3*k+2],p[3*l+2])>z){
      if(min(p[3*i+2],p[3*k+2],p[3*l+2])<=z){
        const poly:number[]=[];
        let start=-1,end=-1;
        for(let r=0;r<3;r++){
          const a=src[t+r],b=src[t+(r+1)%3];
          const inside=p[a*3+2]<=z;
          if(inside)poly.push(original(a));
          if(inside!==(p[b*3+2]<=z)){
            const id=intersection(a,b,z);
            if(inside)end=id;else start=id;
            poly.push(id);
          }
        }
        rim[paw].set(start,end);
        for(let k=2;k<poly.length;k++)faces.push(poly[0],poly[k-1],poly[k]);
      }
    }else{
      retained[kept++]=i;retained[kept++]=k;retained[kept++]=l;
    }
  }
  const boundary=verts.length/stride;
  for(let i=0;i<boundary;i++)verts[i*stride+29]=1;
  const supports:number[]=[];
  const first=faces.length;
  const coord=(i:number,axis:number)=>verts[i*stride+axis]*1000;
  const join=(a:number[],b:number[])=>{
    for(let i=0;i<a.length;i++){
      const k=(i+1)%a.length;
      faces.push(a[i],a[k],b[i],b[i],a[k],b[k]);
    }
  };
  // Match rings of unequal density with a minimum-cost triangulation.
  // The deep toe clefts lengthen the upper edge relative to the sole,
  // so equal perimeter fractions would twist the outer knuckles.
  function bridge(back:number[],front:number[]){
    const dist=(i:number,j:number)=>(coord(i,0)-coord(j,0))**2+(coord(i,1)-coord(j,1))**2;
    let closest=0;
    for(let i=1;i<back.length;i++)if(dist(back[i],front[0])<dist(back[closest],front[0]))closest=i;
    back=back.slice(closest).concat(back.slice(0,closest));
    const rows=back.length,cols=front.length,step=cols+1;
    back.push(back[0]);
    front.push(front[0]);
    const cost=new Float32Array((rows+1)*step);
    for(let i=0;i<=rows;i++)for(let k=0;k<=cols;k++){
      const cell=i*step+k;
      if(!cell)continue;
      cost[cell]=dist(back[i],front[k])+min(i?cost[cell-step]:Infinity,k?cost[cell-1]:Infinity);
    }
    for(let i=rows,k=cols;i||k;){
      const cell=i*step+k;
      if(!k||(i&&cost[cell-step]<cost[cell-1])){
        faces.push(back[i-1],back[i],front[k]);
        i--;
      }else{
        faces.push(back[i],front[k],front[k-1]);
        k--;
      }
    }
  }
  for(let paw=0;paw<4;paw++){
    const fore=paw<2,sign=paw%2?-1:1;
    const id=names.indexOf((fore?'Fore':'Hind')+'Digits.'+(sign>0?'L':'R'));
    const shape=outline(rac,cat,fore);
    if(sign<0){
      shape.reverse();
      for(const digit of shape)digit[3]*=-1;
    }
    const cut=cuts[species-1][paw];
    const back=[rim[paw].keys().next().value!];
    while(back.length<rim[paw].size){
      const next=rim[paw].get(back[back.length-1]);
      if(next===undefined||next===back[0])throw Error('Disconnected foot contour '+paw);
      back.push(next);
    }
    if(!back.length||rim[paw].get(back[back.length-1])!==back[0])throw Error('Open foot contour '+paw);
    const floor=cat&&!fore?(sign>0?1.38:1.29):0;
    const lo=min(...back.map(k=>coord(k,0))),hi=max(...back.map(k=>coord(k,0)));
    const from=(lo+hi)/2,high=max(...back.map(k=>coord(k,1)))-floor;
    const fork=cut+(rac?6.85:cat?(fore?9.8:9.1):(fore?13.5:12.1));
    const centre=from+(cap?(fore?3.8:2.1)*sign:0);
    const width=shape.reduce((x,v)=>x+v[0],0);
    const zToe=rac?0:cat?(fore?191.3:-122):[230,230,-342,-244][paw];
    const zDigit=rac?fork:cat?(fore?163.3:-145.8):[183,183,-385,-283][paw];
    const top:number[]=[],bottom:number[]=[],seams:number[][]=[];
    function vertex(x:number,y:number,z:number,motion:number[],material:number[]){
      const i=verts.length/stride;
      const toe=rac?0:ease(zDigit,zToe,z);
      const hand=rac?1-ease(cut-3,fork+6,z):0;
      verts.push(x*.001,(y+floor)*.001,z*.001,0,0,0,0,0,
        id,rac?id-1:id+1,0,0,1-toe-hand,toe+hand,0,0,...motion,...material);
      return i;
    }
    const bare=[0,0,0,0,0,0,0,0,0,0,0,0];
    const contour=rac?hand:cat?feline:webbed;
    const h=10,segments=2*(h+2);
    let left=centre-width*.5;
    for(let finger=0;finger<shape.length;finger++){
      const [size,height,length,splay]=shape[finger];
      const half=size/2,x0=left+half;
      const first=finger===0,last=finger===shape.length-1;
      const offset=2*finger/(shape.length-1)-1;
      const z0=fork-(cap?4:cat?1.9:1.8)*offset*offset;
      const end=z0+length;
      const inner=sign*offset;
      const variance=1+.09*inner+.105*abs(inner)+.045*sin(finger*2+sign);
      const fan=(x0-centre)*(rac?.078:cat?.022:.046)+splay*(rac?.53:cat?.34:.32);
      const path=(t:number)=>x0+splay*t*(1+.14*(1-t))+.027*size*sin(t*PI)*sign;
      function envelope(t:number,nail=0){
        return [paw+1,z0*.001,(z0+.35*length)*.001,(z0+.684*length)*.001,
          (floor+height*.48)*.001,(floor+height*.422)*.001,(floor+height*.33)*.001,variance,
          t,fan*.001,nail,inner];
      }
      const root:number[]=[];
      let prev:number[]=[];
      for(const [t,radius,dorsal,sole,pad] of contour){
        const loop:number[]=[];
        for(let k=0;k<segments;k++){
          const phi=PI+k*2*PI/segments;
          const sx=cos(phi),sy=sin(phi),edge=abs(sx);
          const joint=k<=1||k===segments-1?finger:k>=h+1&&k<=h+3?finger+1:-1;
          let v:number;
          if(t===0&&joint>=0){
            // A shared vertical edge at each interdigital cleft. At the
            // outer borders the same three points round off the palm.
            const across=joint===0||joint===shape.length;
            const key=abs(sy)<.01?1:sy>0?2:0;
            const row=seams[joint]??=[];
            if(row[key]===undefined){
              const jHeight=across?height:min(shape[joint-1][1],shape[joint][1]);
              const level=across?[.228,.45,.676]:cap?[.23,.365,.50]:cat?[.166,.429,.716]:[.185,.402,.633];
              row[key]=vertex(left+(sx>0?size:0)-(across?(1-edge)*half*Math.sign(sx):0),
                jHeight*level[key],fork+(across?(cap?-5:-2.75):cap?3.7:cat?-.1:-.45),bare,
                [0,across?.9:cap?.46:.31,0,1]);
            }
            v=row[key];
          }else{
            const f=ease(0,.29,t);
            const broad=mix(Math.sign(sx)*Math.pow(edge,.79),sx,f);
            const axis=path(t);
            const side=(first&&sx<0)||(last&&sx>0);
            const fullness=cat?(side?.125:.012):cap?.073:.014;
            const x=axis+half*radius*broad*(1+fullness*ease(0,.27,t));
            const web=cap?1-ease(0,.38,t):0;
            const rolled=sy<0?-Math.pow(-sy,.68):Math.pow(sy,.82);
            const yy=mix(sole,dorsal,.5+.5*rolled);
            const y=height*(yy-(side?.035:.105)*web*edge**3);
            const z=mix(fork+(side?-1:cap?3:0)*edge*edge,z0,ease(0,.37,t))+length*t;
            const ao=mix(1,side?.89:.34,(1-ease(.1,.76,t))*edge**4);
            v=vertex(x,y,z,envelope(t),[t,ao,pad*ease(cat?.41:-.02,.95,-sy),1]);
          }
          loop.push(v);
          if(t===0){
            if(k>=1&&k<=h+1&&(first||k>1))bottom.push(v);
            if(k>=h+3&&(last||k!==h+3))root.push(v);
            if(k===0&&first)bottom.unshift(v);
            if(k===h+2&&last)bottom.push(v);
          }
        }
        if(t===(cat?.57:cap?.687:.716))supports.push(loop[segments/4]*stride);
        if(prev.length)join(prev,loop);
        prev=loop;
      }
      top.unshift(...root);
      const tip=vertex(path(1),height*(rac?.235:cat?.39:.195),end,envelope(1),[1,1,.47,1]);
      for(let k=0;k<segments;k++)faces.push(prev[k],prev[(k+1)%segments],tip);
      // Curved horn, with a buried base, convex ridge, narrow ventral
      // edge and worn tip. Cats expose more of the claw on a swat.
      const reach=rac?(fore?4.7:4.15)*(1-.18*abs(inner)):cat?1.78:6.25;
      const start=end-length*(rac?.207:cat?.114:.287);
      const topY=height*(rac?.407:cat?.341:.397);
      const widthNail=half*(rac?.411:cat?.362:.817);
      const depth=height*(rac?.147:cat?.091:.174);
      const steps=16;
      const base=vertex(path(.8),topY,start,envelope(.8,.001),[0,.25,0,1]);
      prev=[];
      for(const t of [0,.084,.173,.264,.38,.51,.63,.74,.836,.916,.968,.992]){
        const loop:number[]=[];
        const taper=cap?Math.pow(1-t*t*t,.33):Math.pow(1-t,cat?.72:.69);
        const swell=(.87+.28*ease(0,.26,t))*taper;
        const x=path(mix(.80,1,t))+splay*t*.067;
        const z=mix(start,end+reach,t);
        const y=mix(topY,cap?4.45:cat?3.68:1.29,t*(.29+.71*t));
        for(let k=0;k<steps;k++){
          const a=k*(2*PI/steps),u=sin(a),v=cos(a);
          const w=widthNail*swell*(cap?1-.081*u:.88+.21*u);
          loop.push(vertex(x+w*v,y+depth*swell*u,z,
            envelope(mix(.8,1,t),max(.001,t)),[t,.31+.69*ease(.08,.51,t),u,1]));
        }
        if(prev.length)join(prev,loop);
        else for(let k=0;k<steps;k++)faces.push(base,loop[(k+1)%steps],loop[k]);
        prev=loop;
      }
      const point=vertex(path(1)+splay*.067,cap?4.45:cat?3.68:1.29,end+reach,envelope(1,1),[1,1,0,1]);
      for(let k=0;k<steps;k++)faces.push(prev[k],prev[(k+1)%steps],point);
      left+=size;
    }
    const perimeter=bottom.concat(top);
    // Round the metacarpal pad into the first knuckles. Sample the old
    // coat along the same side of the foot and fade into hairless skin.
    const before:number[]=[];
    for(const v of perimeter){
      const x=coord(v,0),y=coord(v,1)-floor;
      const sx=(x-centre)*2/width;
      const sy=(y/high-.47)*2;
      const q=hypot(sx,sy)||1;
      const a=from+.5*(hi-lo)*sx/q,b=high*(.502+.486*sy/q);
      let nearest=back[0],dist=Infinity;
      for(const k of back){
        const delta=(coord(k,0)-a)**2+(coord(k,1)-floor-b)**2;
        if(delta<dist){dist=delta;nearest=k;}
      }
      const u=vertex(mix(a,x,.54),mix(b,y,.50),mix(cut,coord(v,2),.49),bare,[0,1,0,.68]);
      for(let ax=6;ax<8;ax++){
        verts[v*stride+ax]=verts[u*stride+ax]=verts[nearest*stride+ax];
      }
      before.push(u);
    }
    join(before,perimeter);
    bridge(back,before);
    if(fore&&!rac){
      // The short fourth digit on the capybara points laterally, behind
      // the front cut. The cat's dewclaw sits on the medial wrist, well
      // above the walking surface. Follow the local skin of each stump.
      function lateral(t:number,angle:number,r:number){
        const side=cos(angle)*r,ridge=sin(angle)*r;
        const x=cap?176+18*t:36-8.9*t+2.6*t*t;
        const y=cap?10.6-5.8*t*t:58.3-7.1*t-3.1*t*t;
        const z=cap?158+3.7*t:145.2+6.6*t;
        const v=vertex(sign*(x+(cap?.95*side:-1.84*side)),
          y+(cap?5*ridge:1.4*side),z+sign*(cap?-8.1*side:-2.28*ridge),bare,
          [t,.28+.72*ease(.08,.58,t),ridge,1]);
        const o=v*stride;
        verts[o+26]=max(t,.001);
        if(cat){
          verts[o+8]=id-1;verts[o+9]=id-2;verts[o+10]=id;
          verts[o+12]=.76;verts[o+13]=.15;verts[o+14]=.09;
        }
        return v;
      }
      const base=lateral(0,0,0);
      let prev:number[]=[];
      for(const t of [0,.08,.2,.34,.5,.65,.79,.88,.95,.986]){
        const loop=[];
        for(let k=0;k<16;k++){
          loop.push(lateral(t,k*PI/8,cap?Math.pow(1-t**3,.4):Math.pow(1-t,.56)));
        }
        if(prev.length)join(prev,loop);
        else for(let k=0;k<16;k++)faces.push(base,loop[(k+1)%16],loop[k]);
        prev=loop;
      }
      const tip=lateral(1,0,0);
      for(let k=0;k<16;k++)faces.push(prev[k],prev[(k+1)%16],tip);
    }
  }
  // Soften the knuckle-to-palm transition, pinning the skin border, the
  // bottoms of the cushions and all rigid keratin.
  const near=new Map<number,number[]>();
  for(let t=first;t<faces.length;t+=3){
    for(let k=0;k<3;k++){
      const i=faces[t+k]*stride;
      if(i<boundary*stride||verts[i+26]>0||verts[i+24]>.21||verts[i+1]<.002)continue;
      if(!near.has(i))near.set(i,[]);
      near.get(i)!.push(faces[t+(k+1)%3]*stride);
    }
  }
  for(let step=0;step<4;step++){
    for(const [i,row] of near){
      for(let k=0;k<3;k++){
        let sum=0;
        for(const j of row)sum+=verts[j+k];
        verts[i+3+k]=mix(verts[i+k],sum/row.length,.43*(1-ease(.02,.23,verts[i+24])));
      }
    }
    for(const [i] of near)for(let k=0;k<3;k++){
      verts[i+k]=verts[i+k+3];
      verts[i+k+3]=0;
    }
  }
  for(let t=first;t<faces.length;t+=3){
    const a=faces[t]*stride,b=faces[t+1]*stride,c=faces[t+2]*stride;
    const x=verts[b]-verts[a],y=verts[b+1]-verts[a+1],z=verts[b+2]-verts[a+2];
    const u=verts[c]-verts[a],v=verts[c+1]-verts[a+1],w=verts[c+2]-verts[a+2];
    for(let k=t;k<t+3;k++){
      const i=faces[k];
      if(i<boundary)continue;
      const m=i*stride+3;
      verts[m]+=y*w-z*v;
      verts[m+1]+=z*u-x*w;
      verts[m+2]+=x*v-y*u;
    }
  }
  for(let i=boundary*stride+3;i<verts.length;i+=stride){
    const l=hypot(verts[i],verts[i+1],verts[i+2])||1;
    for(let k=0;k<3;k++)verts[i+k]/=l;
  }
  return {body:retained.subarray(0,kept),vertices:new Float32Array(verts),indices:new Uint32Array(faces),supports,heels};
}

