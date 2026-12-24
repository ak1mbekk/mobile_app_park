// Shared by the 3D viewer and the floor-anchored AR scene.
const landmarks = `
// Millimetres in the rest pose. Both passes use the same landmarks and
// eyelid scale. The positive tangent points to the outer corner.
uniform highp int species;
uniform vec2 lidOpen;
vec3 socketCenter(bool cat,bool cap,float side){
  return cat?vec3(35.4,532.5,314.2):cap?vec3(93.6,730.6,358.8):
    (side>0.?vec3(23.6,265.6,318.3):vec3(27.5,265.5,321.));
}
vec2 socketAxis(bool cat,bool cap){
  return cat?vec2(.285,.959):cap?vec2(.916,.401):vec2(.166,.986);
}
float eyelid(bool cat,bool cap,float side){
  return smoothstep(cat?.455:cap?.28:.07,.995,side>0.?lidOpen.x:lidOpen.y);
}
vec2 nasalOpening(bool cat,float s,float y,float z,float side){
  return cat?vec2((s-8.37)/3.06,(y-485.45)/2.14):
    vec2((.87*(s-5.8)-.43*(z-362.8))/2.34,(y-236.9+.17*side)/2.05);
}
`;

export const faceShape = `${landmarks}
// Shape the existing vertices before skinning. The source position still
// parameterizes the colour, so UV seams and blink weights remain intact.
vec3 faceRelief(vec3 p){
  bool cat=species==2,cap=species==3;
  if(p.z<(cap?.32:.275))return p;
  float side=sign(p.x);
  vec3 q=vec3(abs(p.x),p.yz)*1000.;
  vec3 d=q-socketCenter(cat,cap,side);
  float limit=cat?21.:cap?23.:8.2;
  if(dot(d,d)<limit*limit){
    vec2 axis=socketAxis(cat,cap);
    float x=dot(d.xz,vec2(axis.y,-axis.x));
    float z=dot(d.xz,axis);
    float h=d.y-(cat?.254:cap?.246:-.048)*x;
    vec2 uv=vec2(x,h)/(cat?vec2(14.8,9.3):cap?vec2(17.,10.5):vec2(5.8,5.));
    float t=length(uv);
    float dome=1.-smoothstep(.0,1.05,t);
    float lip=1.-smoothstep(.0,.28,abs(t-1.10));
    float lift=(dome*eyelid(cat,cap,side)+lip*.15)*(cat?.00176:cap?.00158:.00058);
    lift*=1.-smoothstep(.48,.78,abs(z)/limit);
    p.xz+=vec2(side*axis.x,axis.y)*lift;
  }else if(!cap&&q.z>(cat?338.:349.)){
    // The capybara mesh already contains an open nasal passage. Deepen
    // just the shallow nostril impressions on the two smaller muzzles.
    float s=abs(p.x*1000.-(cat?0.:.23));
    vec2 uv=nasalOpening(cat,s,q.y,q.z,side);
    uv.y+=(cat?.27:.14)*uv.x;
    float t=length(uv);
    float depth=1.-smoothstep(.15,1.12,t);
    float wing=1.-smoothstep(.0,.53,abs(t-1.26));
    float mask=cat?smoothstep(338.,347.,q.z):smoothstep(349.,356.,q.z);
    p.xz-=vec2(side*.42,.907)*mask*(depth-.23*wing)*(cat?.00110:.00134);
  }
  return p;
}
`;

export const faceShading = `${landmarks}
uniform mat3 headBasis;
uniform float footprint;

float irisNoise(vec2 p){
  vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
  v+=dot(v,v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
float irisGrain(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(irisNoise(i),irisNoise(i+vec2(1,0)),f.x),
             mix(irisNoise(i+vec2(0,1)),irisNoise(i+1.),f.x),f.y);
}

// Project a unit ray onto the outward, up and forward axes of one eye.
// If the pose basis is unavailable, the rest pose still has a valid iris.
vec3 socketRay(vec3 ray,float side,vec2 axis){
  vec3 local=vec3(dot(ray,headBasis[0]),dot(ray,headBasis[1]),dot(ray,headBasis[2]));
  float size2=dot(local,local);
  if(size2>.001&&size2<1000.)local*=inversesqrt(size2);
  else local=ray;
  local.x*=side;
  return vec3(dot(local.xz,vec2(axis.y,-axis.x)),local.y,dot(local.xz,axis));
}

vec3 eyeDetail(int kind,vec3 p,vec3 lit,vec3 v,vec3 key){
  bool cat=kind==2,cap=kind==3;
  float side=p.x>0.?1.:-1.;
  vec3 q=vec3(abs(p.x),p.yz)*1000.;
  // Millimetres per pixel from the projection, independent of adjacent fragments.
  float pixel=1000.*footprint/max(gl_FragCoord.w,.0001);
  vec3 d=q-socketCenter(cat,cap,side);
  float radius=cat?12.4:cap?13.5:5.25;
  if(dot(d,d)>6.25*radius*radius)return lit;
  vec2 axis=socketAxis(cat,cap);
  float x=dot(d.xz,vec2(axis.y,-axis.x));
  float z=dot(d.xz,axis);
  if(abs(z)>radius*1.14)return lit;
  float slope=cat?.254:cap?.246:-.048;
  vec2 halfSize=cat?vec2(17.15,9.45):cap?vec2(17.9,8.65):vec2(5.72,4.58);
  vec2 offset=cat?vec2(1.75,-.10):cap?vec2(-.45,.38):vec2(0.,-.18);
  vec2 uv=(vec2(x,d.y-slope*x)-offset)/halfSize;
  float a=clamp(pixel/halfSize.y,.008,.38);
  float w=abs(uv.x);
  float height=pow(max(0.,1.-w*w),cat?.77:cap?.71:.59);
  float upper=height*(cat?.80-.27*uv.x:1.04-.10*uv.x);
  float lower=-height*(cat?.99-.05*uv.x:.88-.12*uv.x);
  float outer=length(vec2(uv.x,uv.y*(1.+(cat?.20:.08)*uv.x)))-1.;
  if(outer>.81)return lit;
  float opened=eyelid(cat,cap,side);
  float seam=mix(lower,upper,.35);
  float top=mix(seam,upper,opened);
  float bottom=mix(seam,lower,opened);
  float edge=max((w-1.)*1.52,max(uv.y-top,bottom-uv.y));
  float aperture=(1.-smoothstep(-.044-.51*a,.022+.51*a,edge))*smoothstep(.0,.13,opened);
  float pad=(1.-smoothstep(.035,cat?.32:.44,outer))*(1.-smoothstep(.77,1.12,abs(z)/radius));
  // Rim shadow, lower lid and a fine wet meniscus at the junction with the eye.
  float upperSide=smoothstep(-.3,.32,uv.y);
  float fold=exp(-15.*abs(outer-.31-.021*sin(9.*uv.x)))*upperSide;
  float ridge=exp(-12.*abs(outer-.114))*(1.-.55*upperSide);
  float moist=exp(-abs(uv.y-bottom+.075)*22.)*(1.-smoothstep(.53,1.,w));
  float grain=irisGrain(vec2(uv.x*38.,uv.y*8.+sin(uv.x*9.)))-.5;
  vec3 skin=lit*(1.-.46*fold)+vec3(.031,.020,.014)*ridge;
  vec3 light=socketRay(key,side,axis);
  float shade=.77+.34*max(0.,light.z+.09*light.y);
  vec3 rim=vec3(.008,.004,.003)*shade+vec3(.047,.031,.023)*ridge;
  rim+=vec3(.040,.012,.008)*smoothstep(.65,1.,-uv.x)*(1.-upperSide);
  rim+=vec3(.076,.083,.086)*moist*(.55+.45*cos(10.*uv.x+side))*opened;
  rim+=vec3(.061,.035,.021)*smoothstep(.05,.46,abs(uv.y-seam))*(1.-opened);
  rim*=1.+grain*.52*(1.-smoothstep(.05,.25,a));
  skin=mix(skin,rim,pad);
  if(aperture<.001)return skin;

  // Keep the pupil in the skull's frame. Fade fine pigment before it drops
  // below one sample and leave a band of iris visible in the small preview.
  vec3 view=socketRay(v,side,axis);
  vec2 eyeUV=vec2(x,d.y)/radius;
  vec2 st=eyeUV-(cat?vec2(.0,.012):cap?vec2(.03,.055):vec2(.0,.0))+.083*view.xy;
  float r=length(st);
  float small=smoothstep(.07,.28,a);
  vec2 radial=st/max(.10,r);
  float seed=side*12.7+float(kind)*3.11;
  float bands=irisGrain(radial*8.+seed+r*2.7);
  float fine=irisGrain(radial*29.+.85*bands+r*4.+seed);
  float speck=irisGrain(st*26.+seed);
  float fibers=((bands-.5)*.8+(fine-.5)*1.12+(speck-.5)*.53)*(1.-small);
  vec2 pupil=cat?vec2(.35,.52):cap?vec2(.562,.57):vec2(.567,.612);
  pupil*=1.-(cat?.04:.13)*small;
  float pupilEdge=(length(st/pupil)-1.)*pupil.x+.013*fibers;
  float blur=.014+.46*min(.32,pixel/radius);
  float collar=exp(-21.*abs(pupilEdge-.13+.066*fibers));
  vec3 core=cat?vec3(.53,.262,.044):cap?vec3(.132,.053,.022):vec3(.128,.057,.020);
  vec3 border=cat?vec3(.29,.32,.137):cap?vec3(.071,.030,.013):vec3(.068,.032,.011);
  vec3 iris=mix(core,border,smoothstep(.35,1.,r+.13*fibers))*(1.+.66*fibers+.23*collar);
  iris*=.78+.55*smoothstep(-.15,.84,-st.y);
  iris*=shade*(1.-.91*smoothstep(.76,1.055,r+.045*fibers));
  vec3 sclera=vec3(.018,.011,.008)*(.53+.47*max(0.,-st.y))*shade;
  iris=mix(iris,sclera,smoothstep(1.01,1.13,r));
  vec3 globe=mix(vec3(.002,.0017,.0021),iris,smoothstep(-blur,blur,pupilEdge));
  float occlusion=(.39+.61*smoothstep(.0,.80,top-uv.y))*(.58+.42*smoothstep(.0,.31,-edge));
  globe*=occlusion;
  // Convex cornea. Work in socket coordinates, so the sky and the key
  // reflection follow the view without normalizing a transformed zero vector.
  vec2 curve=eyeUV*(cap?.70:cat?.768:.76);
  curve+=cat?vec2(-.176,.230):cap?vec2(-.06,.147):vec2(-.084,.118);
  vec3 normal=vec3(curve,sqrt(max(.095,1.-dot(curve,curve))));
  normal*=inversesqrt(max(.095,dot(normal,normal)));
  vec3 reflected=reflect(-view,normal);
  float horizon=irisGrain(reflected.xz*6.+reflected.yy*3.)-.5;
  float sky=smoothstep(-.046,.48,reflected.y+.34*horizon);
  float fresnel=1.-clamp(dot(normal,view),0.,1.);
  vec3 mirror=mix(vec3(.002,.0016,.0012),vec3(.027,.043,.060),sky*(.93+.8*horizon));
  mirror+=vec3(.011,.013,.014)*exp(-13.*abs(reflected.y+.19*horizon-.12));
  mirror*=.77+1.40*fresnel*fresnel*fresnel;
  // Integrate a small soft light over the projected pixel. At a distance
  // the catchlight still covers a sample even between adjacent pixels.
  vec2 center=vec2(-side*.147,.115)+vec2(.33,.21)*view.xy+vec2(.095,.12)*light.xy;
  vec2 delta=(eyeUV-center)*vec2(.92,1.18);
  float width=min(.34,pixel/radius);
  float variance=(cat?.015:.009)+.56*width*width;
  float sparkle=exp(-dot(delta,delta)/variance)*(.34+.99*.009/variance);
  mirror+=vec3(.93,.98,1.)*(sparkle+.11*exp(-dot(delta,delta)*12.));
  mirror*=smoothstep(.0,.205,-edge)*smoothstep(.0,.33,opened)*(1.-smoothstep(.84,1.25,r)*.7);
  globe+=mirror*(.65+.35*occlusion);
  return mix(skin,globe,aperture);
}

// Local measurements in millimetres, relative to the r47 bind pose.
// Evaluate in a uniform branch on the opaque textured body only.
// The shared headBasis rotates bind-space slopes into the posed frame.
vec2 noseJitter(vec2 cell){
  vec3 h=fract(cell.xyx*vec3(.1031,.1030,.0973));
  h+=dot(h,h.yzx+33.33);
  return fract((h.xx+h.yz)*h.zy)-.5;
}
// Low relief of the glabrous skin, attenuated before it becomes subpixel.
// The nearest of four irregularly spaced domes gives its slope and tone.
vec3 noseGrain(vec2 uv){
  uv=mat2(.91,.42,-.22,.96)*uv;
  vec2 i=floor(uv), f=fract(uv);
  vec2 near=f-.79*noseJitter(i);
  float d=dot(near,near), next=2.;
  for(int j=1;j<4;j++){
    vec2 k=vec2(j&1,j>>1);
    vec2 off=f-k-.79*noseJitter(i+k);
    float rr=dot(off,off);
    next=min(next,max(d,rr));
    near=mix(near,off,step(rr,d));
    d=min(d,rr);
  }
  float ridge=smoothstep(.0,.19,next-d);
  return vec3(near*ridge, (.27-d)*.21+.088*(ridge-.9));
}
vec3 noseDetail(int species,vec3 p,vec3 base,vec3 lit,vec3 n,vec3 v,vec3 key){
  vec3 m=p*1000.;
  vec3 footprint=fwidth(m);
  bool rac=species==1, cat=species==2, cap=species==3;
  if(m.z < (rac?349.:cat?338.:462.)) return lit;
  float px=.65*length(footprint);
  float lum=dot(base,vec3(.2126,.7152,.0722));
  float x=m.x-(rac?.23:0.);
  float s=abs(x), side=sign(x);
  vec2 aperture;
  float mask, midline, midwidth, nares, cell;
  float throat=0.;
  vec2 uv;
  if(rac){
    vec2 dome=vec2(s/12.35,(m.y-237.6)/10.45);
    mask=(1.-smoothstep(.76,1.18,dot(dome,dome)))*smoothstep(349.,354.,m.z);
    mask*=1.-smoothstep(.09,.24,lum);
    aperture=nasalOpening(false,s,m.y,m.z,side);
    nares=2.05; cell=.49;
    midline=1.-smoothstep(236.,242.,m.y); midwidth=.34;
    uv=vec2(x*(1.+.026*(366.-m.z)),(m.y-237.)*(1.+.022*(366.-m.z)));
  }else if(cat){
    float y=m.y-490.;
    float edge=max(y-10.2+.013*s*s,-y-14.8+.74*s);
    mask=(1.-smoothstep(-2.,1.4,edge))*(1.-smoothstep(15.,18.,s));
    mask*=smoothstep(338.,345.,m.z)*(1.-smoothstep(.085,.20,lum));
    aperture=nasalOpening(true,s,m.y,m.z,side);
    nares=2.14; cell=.55;
    midline=1.-smoothstep(484.,496.,m.y); midwidth=.45;
    uv=vec2(x*(1.+.024*(364.-m.z)),y*(1.+.018*(364.-m.z)));
  }else{
    vec2 dome=vec2(s/63.,(m.y-660.)/34.);
    mask=(1.-smoothstep(.56,1.15,dot(dome,dome)))*smoothstep(462.,484.,m.z);
    // The rear wall folds back to x=27 mm. Project it into the
    // vestibule, not onto the bright outer skin in oblique views.
    throat=(1.-smoothstep(501.,513.,m.z))*(1.-smoothstep(35.,46.,s));
    aperture=vec2((s-38.6+7.*throat)/9.3,(m.y-655.)/8.2);
    nares=8.2; cell=1.16;
    midline=1.-smoothstep(635.,663.,m.y); midwidth=1.8;
    uv=vec2(x*(1.+.008*(525.-m.z)),m.y-655.-.26*(m.z-524.));
  }
  if(mask<=.001) return lit;
  // A rounded inner opening blends into the narrowing lateral alar groove.
  float u=aperture.x;
  float y=aperture.y+(cat?.27:rac?.14:.06)*u;
  float a=length(vec2(u+(cap?.075:.16)*y, y+(cap?.05:.19)*u*u)) - 1.;
  float t=clamp(u,0.,cat?2.65:rac?2.64:1.04);
  float b=length(vec2(u-t,y+.38*t-.12*t*t)) - max(.04,.42-.135*t);
  float joiner=max(0.,1.-abs(a-b)*1.8);
  float dist=min(a,b)-.14*joiner*joiner;
  float edge=min(.86,.43*px/nares);
  float cavity=1.-smoothstep(-.20-edge,.06+edge,dist);
  cavity=max(cavity,throat*(1.-smoothstep(1.,1.62,abs(aperture.y))));
  float rim=1.-smoothstep(.04,.50+edge,abs(dist-.23));
  float shade=1.-smoothstep(-.2,.56+edge,dist);
  float groove=(1.-smoothstep(.0,midwidth+px*.45,s))*midline*midwidth/(midwidth+.35*px);
  vec2 slope=vec2(side*clamp(u,-1.,.8),clamp(y,-1.,1.));
  float resolved=1.-smoothstep(.22,.86,px/cell);
  float mottled=1.-smoothstep(.44,1.37,px/cell);
  vec3 detail=vec3(0.);
  if(resolved>0.) detail=noseGrain(uv/cell)*resolved;
  if(mottled>0.) detail+=noseGrain(uv/(cell*2.48)+4.52)*mottled*.63;
  vec2 tilt=slope*rim*clamp((dist-.27)*2.1,-.53,.44);
  tilt.x-=side*.18*groove;
  tilt+=detail.xy*(rac?.395:cat?.32:.32);
  vec3 normal=normalize(n+headBasis*vec3(tilt,0.));
  vec3 h=(key+v)*inversesqrt(max(dot(key+v,key+v),.0001));
  float nh=clamp(dot(normal,h),0.,1.);
  float facing=clamp(dot(normal,v),0.,1.);
  float sun=clamp(dot(normal,key),0.,1.);
  vec3 pigment=rac?vec3(.013,.0135,.015):cat?vec3(.074,.033,.031):vec3(.055,.041,.038);
  if(cat)pigment*=mix(.45,1.4,smoothstep(482.,497.,m.y))*(1.-.54*smoothstep(5.,16.,s));
  vec3 material=pigment*(.48+.24*normal.y+.74*sun);
  float opacity=rac?.92:cat?.63:.26;
  material=mix(min(lit,pigment*2.6),material,opacity);
  material*=1.+1.86*detail.z;
  material*=1.-.35*groove;
  material*=1.-.65*shade+.20*rim;
  float film=.043*pow(nh,13.)+.061*pow(nh,94.)+.19*resolved*pow(nh,380.);
  float sky=smoothstep(.18,.95,2.*facing*normal.y-v.y);
  float sheen=(film*(.52+.48*sun)+.023*sky)*(rac?1.22:cat?.84:.88);
  sheen+=(cap?.036:.024)*rim*(.21+.79*sun);
  material+=vec3(.89,.94,1.)*sheen*(1.-.86*groove)*(1.-.83*shade);
  float inner=(.23+.77*smoothstep(-.74,-.08,dist))*(.21+.79*smoothstep(-.15,.84,-y));
  material=mix(material,vec3(.00052,.00038,.00039)+vec3(.0036,.0023,.0021)*inner*(1.-throat),cavity);
  return mix(lit,material,mask);
}

// Skin-space variation stays registered to the lips as the jaw opens.
float muzzleGrain(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  vec4 x=fract((i.x+vec4(0.,1.,0.,1.))*.1031);
  vec4 y=fract((i.y+vec4(0.,0.,1.,1.))*.11369);
  vec4 a=(x+17.71)*(y+42.33)+x*x*57.17+y*y*67.33;
  a=fract(a*fract(a*.1701));
  return mix(mix(a.x,a.y,f.x),mix(a.z,a.w,f.x),f.y)-.5;
}
vec3 muzzleAlbedo(int species,vec3 p,vec3 base){
  vec3 q=vec3(abs(p.x),p.yz)*1000.;
  float pixel=length(fwidth(p))*1000.;
  if(species==1&&q.z>220.){
    vec3 glass=(q-vec3(25.,265.,320.))/vec3(12.,9.,12.);
    vec3 nose=(q-vec3(.3,237.,363.))/vec3(14.,11.,14.);
    float face=smoothstep(220.,270.,q.z)*smoothstep(165.,201.,q.y);
    face*=smoothstep(.76,1.65,min(dot(glass,glass),dot(nose,nose)));
    // Suppress isolated dark texels embedded in the white brow and muzzle.
    vec3 filtered=textureLod(coat,tex,3.05).rgb;
    float contrast=abs(dot(filtered-base,vec3(.28,.6,.12)));
    float heal=mix(.26,.97,smoothstep(.04,.18,contrast));
    base=mix(base,filtered,heal*face*(1.-smoothstep(.74,2.4,pixel)));
    // Soften the angular boundary of the dark mask at each brow.
    float brow=length((q-vec3(p.x>0.?24.:28.,264.,318.))/vec3(16.,10.,14.));
    float taper=1.-smoothstep(.76,1.42,brow);
    base=mix(base,min(base,vec3(.018,.014,.013)),taper*.95);
  }else if(species==3&&q.z>455.&&q.y<627.){
    // Several cheek triangles in this atlas sample only a single texel.
    // Carry the adjacent warm undercoat over them in continuous bind space.
    float pad=smoothstep(455.,485.,q.z)*smoothstep(552.,572.,q.y)*(1.-smoothstep(608.,622.,q.y));
    pad*=smoothstep(12.,38.,q.x)*(1.-smoothstep(57.,74.,q.x));
    vec3 warm=mix(vec3(.48,.225,.133),vec3(.225,.088,.041),smoothstep(573.,620.,q.y));
    base=mix(base,warm,pad*.81);
  }
  return base;
}
vec3 muzzleDetail(int species,vec3 p,vec3 base,vec3 lit,vec3 n,vec3 v,vec3 key){
  vec3 q=vec3(abs(p.x),p.yz)*1000.;
  float pixel=length(fwidth(p))*1000.;
  float luma=dot(base,vec3(.26,.65,.09));
  float pad,grain,energy;
  vec2 uv;
  if(species==1){
    if(q.z<225.||q.y<160.)return lit;
    vec3 eye=(q-vec3(25.,265.,320.))/vec3(12.,9.,12.);
    vec3 nose=(q-vec3(.3,237.,363.))/vec3(14.,11.,14.);
    float face=smoothstep(225.,280.,q.z)*smoothstep(160.,202.,q.y);
    face*=smoothstep(.78,1.55,min(dot(eye,eye),dot(nose,nose)));
    pad=smoothstep(314.,340.,q.z)*(1.-smoothstep(243.,256.,q.y));
    float flow=q.x-.41*(q.z-347.);
    float brow=smoothstep(253.,296.,q.y);
    float spread=(q.y-231.)*(1.-.009*min(flow,41.));
    uv=vec2(flow,spread-.066*flow);
    uv=mix(uv,vec2(q.y-251.+.11*flow,-flow*.82+.28*(q.y-277.)),brow);
    grain=face*(1.-smoothstep(.44,1.96,pixel));
    energy=.32+pad*.31;
    float seam=abs(q.y-222.15-.085*q.x);
    lit*=1.-.41*(1.-smoothstep(.19,1.12,seam))*pad*(1.-smoothstep(12.,21.,q.x));
    lit*=1.+.17*face*smoothstep(.05,.46,luma);
  }else if(species==2){
    if(q.z<285.||q.y>533.)return lit;
    pad=smoothstep(292.,334.,q.z)*smoothstep(420.,456.,q.y)*(1.-smoothstep(491.,526.,q.y));
    vec3 nose=(q-vec3(0.,490.,358.))/vec3(20.,13.,17.);
    vec3 eye=(q-vec3(35.,532.,314.))/vec3(20.,13.,16.);
    pad*=smoothstep(.97,1.56,min(dot(nose,nose),dot(eye,eye)));
    pad*=smoothstep(5.,18.,q.x)*(1.-smoothstep(31.,59.,q.x));
    uv=vec2(q.x-.41*(q.z-344.),q.y-.08*q.x);
    grain=pad*(1.-smoothstep(.34,1.81,pixel));
    energy=.36;
    lit*=1.+pad*.29*smoothstep(.09,.42,luma);
  }else{
    if(q.z<410.||q.y>631.)return lit;
    pad=smoothstep(410.,481.,q.z)*smoothstep(491.,551.,q.y)*(1.-smoothstep(606.,622.,q.y));
    pad*=1.-smoothstep(65.,94.,q.x);
    float slope=.16+.25*smoothstep(6.,49.,q.x);
    uv=vec2(q.y*.69,(q.x+slope*(q.y-590.)-.17*(q.z-490.))*.67);
    grain=pad*(1.-smoothstep(.68,3.74,pixel));
    energy=.77;
    float jaw=1.-smoothstep(552.,576.,q.y);
    lit*=1.+.21*pad*(1.-jaw)*smoothstep(.05,.19,luma);
  }
  if(grain<.005)return lit;
  float coarse=muzzleGrain(uv*vec2(.29,1.14)+vec2(13.81,31.54));
  float fine=muzzleGrain(uv*vec2(.54,2.08)+vec2(.0,coarse*.78));
  return lit*(1.+grain*energy*(fine*.7+coarse*.58));
}
`;
