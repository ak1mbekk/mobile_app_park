import type { Raccoon } from './ar-raccoon-rig';

const {abs,min,max,hypot,sin,sqrt}=Math;
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
function smooth(a:number,b:number,x:number){
  const t=min(1,max(0,(x-a)/(b-a)));
  return t*t*(3-2*t);
}
function random(seed:number){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

// Skin-space grooming. The roots are sampled in proportion to surface area,
// not vertex density. More triangles must not make one limb darker than another.
export function groom(data:Raccoon){
  const cat=data.caracal,cap=data.capybara;
  // Interpolate irregular clumps in skin space. A local field lets adjacent
  // hairs turn together without repeating bands around the head or body.
  function knot(k:number){
    k=Math.imul(k^(k>>>16),0x7feb352d);
    k=Math.imul(k^(k>>>15),0x846ca68b);
    return (k^(k>>>16))/2147483648;
  }
  function clump(x:number,y:number,z:number){
    const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
    const a=smooth(0,1,x-i),b=smooth(0,1,y-j),c=smooth(0,1,z-k);
    const p=i+311*j+97003*k;
    return mix(mix(mix(knot(p),knot(p+1),a),mix(knot(p+311),knot(p+312),a),b),
               mix(mix(knot(p+97003),knot(p+97004),a),mix(knot(p+97314),knot(p+97315),a),b),c);
  }
  const surface=data.model.meshes[cat||cap?0:1].primitives[0];
  const a=surface.attributes,p=data.floats(a.POSITION),n=data.floats(a.NORMAL);
  const uv=data.floats(a.TEXCOORD_0),joints=data.access(a.JOINTS_0),weights=data.floats(a.WEIGHTS_0);
  const view=data.access(surface.indices);
  const Type=data.model.accessors[surface.indices].componentType===5125?Uint32Array:Uint16Array;
  const tri=new Type(view.buffer,view.byteOffset,view.byteLength/Type.BYTES_PER_ELEMENT);
  const randomUnit=random(73183),budget=cat?38200:cap?50200:64200;
  const areas=new Float32Array(tri.length/3);
  let total=0;
  for(let t=0;t<tri.length;t+=3){
    const i=tri[t]*3,j=tri[t+1]*3,k=tri[t+2]*3;
    const ax=p[j]-p[i],ay=p[j+1]-p[i+1],az=p[j+2]-p[i+2];
    const bx=p[k]-p[i],by=p[k+1]-p[i+1],bz=p[k+2]-p[i+2];
    const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx;
    const face=cat ? p[i+1]>.40&&p[i+2]>.18 : cap ? p[i+1]>.51&&p[i+2]>.16 : p[i+2]>.20;
    // Reserve extra follicles for the short facial coat, densest where
    // the cheek turns into the ruff. Keep the rest of the body stratified.
    let density=1;
    if(face){
      density=cat?2.24:cap?2.83:2.65;
      if(!cat&&!cap) density+=4.4*smooth(.040,.075,abs(p[i]))*smooth(.198,.23,p[i+2])*smooth(.315,.262,p[i+1]);
    }
    total+=areas[t/3]=sqrt(x*x+y*y+z*z)*density;
  }
  // 20 floats per tuft: root, normal, UV, skin indices + weights, comb vector and width.
  const out=new Float32Array(20*(budget+48));
  const influence=new Float32Array(data.model.skins[0].joints.length);
  const used=new Uint8Array(12);
  let cursor=0,remainder=0;
  for(let t=0;t<tri.length;t+=3){
    remainder+=areas[t/3]*budget/total;
    while(remainder>=1){
      remainder--;
      const i=tri[t],j=tri[t+1],k=tri[t+2];
      const u=sqrt(randomUnit()),A=1-u,B=u*randomUnit(),C=u-B;
      const x=p[3*i]*A+p[3*j]*B+p[3*k]*C;
      const y=p[3*i+1]*A+p[3*j+1]*B+p[3*k+1]*C;
      const z=p[3*i+2]*A+p[3*j+2]*B+p[3*k+2]*C;
      const side=x<0?-1:1,h=abs(x);
      let nx=n[3*i]*A+n[3*j]*B+n[3*k]*C;
      let ny=n[3*i+1]*A+n[3*j+1]*B+n[3*k+1]*C;
      let nz=n[3*i+2]*A+n[3*j+2]*B+n[3*k+2]*C;
      const l=hypot(nx,ny,nz)||1;
      nx/=l;ny/=l;nz/=l;
      let dx=.17*side,dy=-.32-.55*abs(nx),dz=-1;
      let length:number,lift:number,width:number,eyes:number,mask:number;
      if(cat){
        const leg=smooth(.278,.158,y)*smooth(-.272,-.203,z);
        const throat=smooth(.12,.225,z)*smooth(.485,.35,y)*smooth(.215,.32,y);
        const head=smooth(.395,.50,y)*smooth(.15,.23,z);
        const cheek=head*smooth(.018,.064,h)*smooth(.556,.485,y);
        const ear=smooth(.548,.595,y);
        const tail=smooth(-.21,-.255,z);
        dx=mix(dx,side*.44*smooth(.003,.060,h),throat);
        dx=mix(dx,side*(.04+.9*smooth(.001,.051,h)),head);
        dy=mix(dy,-1.23,max(throat,leg));
        dz=mix(dz,-.03,leg);
        dy=mix(dy,smooth(.482,.559,y)*1.45-.53,head);
        dy=mix(dy,1.3,ear);
        dy=mix(dy,.08,tail);
        length=.016+.008*throat-.009*leg-.008*head+.005*cheek+.006*tail;
        lift=.28+.09*throat+.13*cheek+.12*ear-.10*head;
        width=.0040;
        // Short dense guard hairs follow the rostrum, then fan back
        // around the whisker pads and down over the chin.
        const pad=smooth(.290,.339,z)*smooth(.523,.490,y)*smooth(.415,.452,y);
        dx=mix(dx,side*(.35+.76*smooth(.002,.027,h)),pad);
        dy=mix(dy,mix(-.83,.08,smooth(.46,.484,y)),pad);
        dz=mix(dz,-.53,pad);
        length=mix(length,.006+.003*smooth(.020,.041,h),pad);
        width=mix(width,.0024,pad);
        if(z>.336&&h<.027){
          const nose=hypot(x/.018,(y-.490)/.012,(z-.358)/.016);
          length*=mix(.07,1.,smooth(.93,1.52,nose));
        }
        eyes=hypot((h-.0354)/.019,(y-.5325-.22*(h-.0354))/.011,(z-.314)/.014);
        mask=smooth(.003,.032,y)*smooth(.677,.626,y)*max(smooth(.358,.332,z),smooth(.018,.036,h));
      }else if(cap){
        const leg=smooth(.255,.108,y),head=smooth(.19,.36,z)*smooth(.43,.58,y);
        const neck=smooth(.16,.29,z)*smooth(.82,.43,y);
        const ear=smooth(.727,.768,y)*smooth(.052,.098,h)*smooth(.33,.282,z);
        dx=mix(dx,side*(.12+.65*smooth(.008,.094,h)),head);
        dy=mix(dy,-1.,max(leg,neck));
        dy=mix(dy,.39,head*smooth(.615,.75,y));
        dy=mix(dy,.97,ear);
        dz=mix(dz,-.16,leg);
        length=mix(.032+.006*neck,.015,head);
        length=mix(length,.015,leg);
        length=mix(length,.008,ear);
        lift=.225+.05*abs(nx)-.115*head;
        width=.0061;
        const pad=smooth(.402,.477,z)*smooth(.648,.609,y)*smooth(.467,.531,y);
        dx=mix(dx,side*(.24+.74*smooth(.005,.067,h)),pad);
        dy=mix(dy,-.84,pad);
        dz=mix(dz,-.67,pad);
        length=mix(length,.012+.011*smooth(.565,.524,y),pad);
        length*=1.+1.27*pad*smooth(.471,.495,z);
        lift=mix(lift,.20+.085*smooth(.571,.536,y),pad);
        width=mix(width,.0043,pad);
        eyes=hypot((h-.092)/.017,(y-.731+.25*(z-.358))/.013,(z-.358)/.024);
        mask=smooth(.028,.12,y)*smooth(.503,.453,z);
      }else{
        const tail=smooth(-.20,-.26,z);
        const leg=smooth(.176,.070,y)*(1-tail);
        const head=smooth(.173,.259,z)*smooth(.15,.212,y);
        const bib=smooth(.122,.196,z)*smooth(.251,.171,y)*smooth(.080,.148,y);
        const cheek=smooth(.014,.059,h)*head*smooth(.305,.247,y);
        const ears=smooth(.294,.332,y)*smooth(.022,.048,h)*smooth(.177,.214,z);
        // Sweep out from the bridge, up over the brow, then back and
        // down into the neck. Keep a rearward tangent at the cheek edge.
        const brow=head*smooth(.254,.281,y)*smooth(.332,.304,y);
        dx=mix(dx,side*.49*smooth(.003,.043,h),bib);
        dx=mix(dx,side*(.025+1.02*smooth(.001,.047,h)),head);
        dy=mix(dy,-1.19,max(bib,leg));
        dz=mix(dz,.05,leg);
        dy=mix(dy,1.24*smooth(.228,.289,y)-.58,head);
        dy=mix(dy,.13-.89*smooth(.274,.20,y),cheek);
        dy+=brow*(.02+.17*smooth(.056,.013,h));
        dz=mix(dz,-.80,cheek);
        dy=mix(dy,.99,ears);
        dy=mix(dy,smooth(-.25,-.47,z)*.39-.45,tail);
        dx=mix(dx,.05*side,tail);
        length=mix(.027+.005*bib,.009,leg);
        length=mix(length,.0115+.0085*cheek,head);
        length=mix(length,.031,tail);
        length=mix(length,.009,ears);
        lift=.33+.08*bib-.09*leg+(.19+.12*abs(nx))*cheek-.04*head;
        const neck=smooth(.114,.176,z)*smooth(.25,.201,z)*smooth(.118,.199,y);
        length*=1.-.26*neck;
        lift*=1.-.20*neck;
        // Fan the cheek fringe across the silhouette into the collar.
        const fringe=cheek*smooth(.031,.077,h);
        dx=mix(dx,1.14*side,fringe);
        dz=mix(dz,-.28,fringe);
        lift+=.15*fringe;
        length+=.003*fringe;
        width=.0046+.0007*fringe;
        const bridge=smooth(.274,.325,z)*smooth(.274,.240,y);
        const pad=bridge*smooth(.054,.027,h);
        dx=mix(dx,side*(.46+.70*smooth(.002,.027,h)),pad);
        dy=mix(dy,mix(-.85,.19,smooth(.216,.242,y)),pad);
        dz=mix(dz,-.54,pad);
        length=mix(length,.006+.006*smooth(.015,.039,h),pad);
        length*=1.+1.29*pad*smooth(.332,.354,z)*smooth(.007,.017,h);
        lift=mix(lift,.30,pad);
        width=mix(width,.0028,pad);
        eyes=hypot((x-(x>0?.0233:-.0279))/.0078,(y-.265)/.0067,(z-(x>0?.318:.321))/.0075);
        mask=mix(smooth(.019,.065,y),1,tail)*smooth(.358,.334,z);
      }
      // Leave the nasal channels open and protect the cornea at full extension.
      if(cat&&z>.338&&hypot((h-.00837)/.005,(y-.48545)/.0045)<1.)continue;
      mask*=smooth(1.,1.62,eyes);
      length*=mix(.78,1.,smooth(1.05,1.9,eyes));
      if(mask<.055)continue;
      // Form a tangent before adding the clump's local turn and tip lift.
      const proj=nx*dx+ny*dy+nz*dz;
      dx-=proj*nx;dy-=proj*ny;dz-=proj*nz;
      const scale=1/max(.07,hypot(dx,dy,dz));
      dx*=scale;dy*=scale;dz*=scale;
      const freq=cap?26:cat?44:53;
      const wave=clump(x*freq,y*freq,z*freq);
      const tuft=clump((x+.4*z)*freq*2.7+13,(y-.3*x)*freq*2.7,(z+.5*y)*freq*2.7);
      const twist=.20*wave+.26*tuft+(randomUnit()-.5)*(cap?.56:cat?.59:.70);
      const tx=dx+twist*(ny*dz-nz*dy),ty=dy+twist*(nz*dx-nx*dz),tz=dz+twist*(nx*dy-ny*dx);
      const guard=randomUnit()>.87;
      lift*=.60+.67*randomUnit()+(guard?.37:0)+.14*wave;
      // Interleave shorter, raised fibres with the long, swept cheek coat.
      if(!cat&&!cap&&!guard&&x*x>.0025&&z>.212&&y<.309&&tuft<.08){
        length*=.53;
        lift*=1.24;
      }
      length*=mask*(.60+.60*randomUnit()+(guard?.26:0)+.095*tuft);
      width*=min(1.25,length/(width*3.1))*(.75+.47*randomUnit());
      if(eyes<3.6){
        const rx=cat?.018:cap?.019:.007,ry=cat?.010:cap?.0105:.0058;
        const dd=h-(cat?.0354:cap?.0936:x>0?.0236:.0275);
        const du=cap?.401*dd-.916*(z-.3588):dd;
        const slope=cat||cap ? .25 : -.05;
        const dv=y-(cat?.5325:cap?.7306:.2655)-slope*du;
        const ux=cap?.401*side*(tx+lift*nx)-.916*(tz+lift*nz):side*(tx+lift*nx);
        const uy=ty+lift*ny-slope*ux;
        const speed=hypot(ux/rx,uy/ry);
        const toward=-(du*ux/(rx*rx)+dv*uy/(ry*ry));
        if(toward>0&&speed>.1){
          const reach=hypot(du/rx,dv/ry)-1.;
          length=min(length,max(.00034,.67*reach/speed));
          width=min(width,length*.42);
        }
      }
      const size=length/max(.3,hypot(tx,ty,tz,lift));
      const o=cursor;
      out[o]=x;out[o+1]=y;out[o+2]=z;
      out[o+3]=nx;out[o+4]=ny;out[o+5]=nz;
      out[o+6]=uv[2*i]*A+uv[2*j]*B+uv[2*k]*C;
      out[o+7]=uv[2*i+1]*A+uv[2*j+1]*B+uv[2*k+1]*C;
      // Interpolate the skin at the root, retaining the strongest four
      // influences. The same seed and bind coordinates survive clip changes.
      let count=0;
      for(let corner=0;corner<3;corner++){
        const start=4*tri[t+corner],factor=corner===0?A:corner===1?B:C;
        for(let q=start;q<start+4;q++)if(weights[q]>0){
          const id=joints[q];
          if(!influence[id])used[count++]=id;
          influence[id]+=weights[q]*factor;
        }
      }
      let sum=0;
      for(let r=0;r<count;r++){
        const id=used[r],v=influence[id];
        influence[id]=0;
        let rank=0;
        while(rank<4&&v<=out[o+12+rank])rank++;
        if(rank===4)continue;
        for(let m=3;m>rank;m--){
          out[o+8+m]=out[o+7+m];out[o+12+m]=out[o+11+m];
        }
        out[o+8+rank]=id;out[o+12+rank]=v;
      }
      for(let q=12;q<16;q++)sum+=out[o+q];
      for(let q=12;q<16;q++)out[o+q]/=sum;
      out[o+16]=size*(tx+lift*nx);
      out[o+17]=size*(ty+lift*ny);
      out[o+18]=size*(tz+lift*nz);
      out[o+19]=width;
      cursor+=20;
    }
  }
  // Composite in receding-to-forward anatomical layers, so the collar
  // cannot obscure the cheek fringe. Stable bins avoid sorting per frame.
  const layers=new Float32Array(cursor);
  const bins=new Uint32Array(14);
  const band=new Uint8Array(cursor/20);
  for(let o=0;o<cursor;o+=20){
    const zz=out[o+2],yy=out[o+1];
    const front=cap?.215:cat?.16:.169;
    const step=cap?42:66;
    const b=(cat&&yy<.395||cap&&yy<.42)?0:min(13,max(0,Math.floor((zz-front)*step)));
    band[o/20]=b;
    bins[b]+=20;
  }
  for(let b=1;b<bins.length;b++)bins[b]+=bins[b-1];
  for(let o=cursor-20;o>=0;o-=20){
    const b=band[o/20];
    bins[b]-=20;
    for(let k=0;k<20;k++)layers[bins[b]+k]=out[o+k];
  }
  out.set(layers);
  // The cat already has individual whiskers. For the other two species,
  // use the actual muzzle vertices and their skin weights as follicles.
  if(!cat){
    const pad:number[]=[];
    for(let i=0;i<p.length/3;i++){
      const x=abs(p[i*3]),y=p[i*3+1],z=p[i*3+2];
      if(cap ? x>.027&&x<.066&&y>.565&&y<.625&&z>.474
             : x>.011&&x<.028&&y>.220&&y<.241&&z>.332)pad.push(i);
    }
    for(const sign of [-1,1])for(let q=0;q<14;q++){
      // Stagger the follicles and splay the longer tactile whiskers.
      const h=(q+.83*(randomUnit()-.5))/13,span=randomUnit();
      const x=sign*(cap?.032+.024*span:.013+.010*span);
      const y=cap?.572+.048*h:.222+.015*h;
      let index=-1,dist=Infinity;
      for(const i of pad){
        const d=(p[3*i]-x)**2+(p[3*i+1]-y)**2;
        if(d<dist){index=i;dist=d}
      }
      if(index<0)continue;
      const o=cursor;
      for(let k=0;k<3;k++){
        out[o+k]=p[3*index+k];out[o+3+k]=n[3*index+k];
      }
      for(let k=0;k<4;k++){
        out[o+8+k]=joints[4*index+k];out[o+12+k]=weights[4*index+k];
      }
      const len=(cap?.074:.052)*(.63+.55*randomUnit());
      out[o+16]=sign*len;
      out[o+17]=len*(-.68+h*.83+.24*(randomUnit()-.5));
      out[o+18]=len*(.40-.50*span);
      out[o+19]=(cap?-.00168:-.00096)*(.77+.40*randomUnit());
      cursor+=20;
    }
  }
  return out.subarray(0,cursor);
}

// Irregular, staggered hairs with separate colour and coverage. The atlas
// is built once on upload. Coverage-weighted pigment survives minification.
export const atlasWidth=1024,atlasHeight=512;
export function fibreAtlas(){
  const rng=random(487);
  const pixels=new Uint8Array(atlasWidth*atlasHeight*2);
  for(let tile=0;tile<16;tile++){
    for(let i=0;i<22;i++){
      const length=(i%7===0?.97:.50+.47*rng())*251;
      const base=22+(i*53%83)+(rng()-.5)*8,diverge=(rng()-.5)*29;
      const curl=(rng()-.5)*15,wave=6.28*rng();
      const ink=rng(),tip=rng(),radius=1.20+1.62*rng();
      for(let y=0;y<length;y++){
        const t=y/length;
        const center=base+diverge*t+curl*t*t+sin(wave+5*t)*2.1;
        const w=radius*(1.-t*t*.91);
        const value=mix(ink,tip,.45*smooth(.42,.93,t));
        const alpha=smooth(1,.83,t)*smooth(0,.14,t);
        for(let x=max(2,Math.floor(center-w-1));x<=min(125,center+w+1);x++){
          const a=min(1,max(0,w+.54-abs(x-center)))*alpha;
          const k=2*(x+128*(tile%8)+atlasWidth*(y+256*(tile>>3)));
          pixels[k]=Math.round(255*a+pixels[k]*(1-a));
          pixels[k+1]=Math.round(255*a*value+pixels[k+1]*(1-a));
        }
      }
    }
  }
  return pixels;
}
