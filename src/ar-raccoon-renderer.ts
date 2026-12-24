import { faceShape, faceShading } from './ar-face';
import { pivotPose } from './ar-pivot';
import type { Raccoon } from './ar-raccoon-rig';
import { atlasWidth, atlasHeight } from './ar-fur';
import { loadFur, coatDetail, coatPixels } from './ar-fur-cache';
import { pawMotion } from './ar-paw-motion';
import { paws, pawStride } from './ar-paws';
import { flexion, pawShading } from './ar-paw-shading';
import { walkingSkin } from './ar-walk-skin';

// Use the original bind coordinates for both hair and skin pigment, even
// when the cheek pads move or the shoulders roll during a stride.
const caracalCoat = `
vec3 caracalPigment(vec3 p,vec3 base){
  float x=abs(p.x), y=p.y, z=p.z;
  float value=dot(base,vec3(.21,.72,.07));
  float head=smoothstep(.15,.23,z)*smoothstep(.405,.493,y);
  float face=smoothstep(.257,.316,z)*head;
  float bib=smoothstep(.176,.265,z)*(1.-smoothstep(.40,.494,y))
            *(1.-smoothstep(.016,.070,x))*smoothstep(.19,.32,y);
  float chin=smoothstep(.28,.335,z)*(1.-smoothstep(.47,.498,y))*smoothstep(.42,.455,y);
  float cheek=face*smoothstep(.023,.054,x)*(1.-smoothstep(.488,.524,y));
  float lid=face*(1.-smoothstep(.002,.011,abs(y-.517-.27*(x-.035))))
           *smoothstep(.012,.029,x)*(1.-smoothstep(.044,.065,x));
  float belly=(1.-smoothstep(.219,.286,y))*smoothstep(-.125,-.044,z)
              *(1.-smoothstep(.041,.115,z))*(1.-smoothstep(.018,.064,x));
  float cream=max(max(chin,cheek*.77),max(bib,lid*.68))*smoothstep(.027,.155,value);
  cream=max(cream,belly*.75);
  float saddle=smoothstep(.30,.436,y)*(1.-smoothstep(.066,.19,z));
  float ear=smoothstep(.553,.60,y)*smoothstep(.026,.058,x);
  vec3 copper=base*vec3(1.22,.855,.655);
  copper*=1.-.26*saddle;
  copper*=mix(.67,1.08,smoothstep(.022,.215,value));
  vec3 ivory=vec3(1.,.876,.712)*(.28+.95*value);
  vec3 coatColor=mix(copper,ivory,cream);
  // Charcoal pinna backs, with the pale ear lining left visible.
  coatColor=mix(coatColor,base*vec3(.25,.234,.215),ear*(1.-smoothstep(.045,.24,value)));
  return coatColor;
}
`;

export interface GroundView {
  matrix: Float32Array;
  eye: Float32Array;
  height: number;
  curvature?: number;
  pivoting?: boolean;
  time?: number;
  pivotX?: number;
  pivotZ?: number;
  occlusion?: {
    depth?: {w:number;h:number;mm:Uint16Array};
    triangles: Float32Array;
    viewProjection: Float32Array;
  };
}

const animalVertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv;
layout(location=3) in vec4 joints;
layout(location=4) in vec4 weights;
layout(location=5) in vec3 pigment;
layout(location=6) in vec4 comb;
uniform sampler2D coat;
uniform highp int coatLayer;
uniform vec3 eye;
out vec3 bindPoint;
out vec3 groomUV;
out vec3 paint;
uniform mat4 bones[43];
uniform mat4 view;
uniform float curvature;
uniform float footprint;
uniform float instanceStep;
uniform vec2 heading;
out vec4 hairLight;
out vec3 world;
out vec3 N;
out vec2 tex;
${faceShape}
${flexion}
${walkingSkin}
${caracalCoat}
void caracalShape(inout vec3 p,inout vec3 n,inout vec3 shaft){
  // Stretch along the neck axis between the shoulder girdle and skull.
  // The head moves as a unit, including its whiskers and ear brushes.
  vec3 axisNeck=vec3(0.,1.,.75);
  float t=clamp((dot(axisNeck,p)-.496)/.152,0.,1.);
  float neck=t*t*(3.-2.*t);
  vec3 slope=axisNeck*(6.*t*(1.-t)/.152);
  // Fill the small hollow behind the poll without lifting the whole blade.
  vec2 q=(p.yz-vec2(.473,.149))/vec2(.085,.083);
  float bridge=max(0.,1.-dot(q,q));
  vec2 grad=-4.*bridge*q/vec2(.085,.083);
  float head=smoothstep(.126,.219,p.z)*smoothstep(.397,.49,p.y);
  float cheek=smoothstep(.42,.477,p.y)*(1.-smoothstep(.485,.548,p.y));
  float chest=smoothstep(.21,.339,p.y)*(1.-smoothstep(.345,.48,p.y))*smoothstep(-.057,.144,p.z);
  // Keep the tail root and skull fixed. Add depth below the ribs and
  // taper the flank back up into the pelvis rather than scaling the rig.
  float trunk=smoothstep(-.241,-.141,p.z)*(1.-smoothstep(.17,.28,p.z))
             *smoothstep(.145,.26,p.y)*(1.-smoothstep(.419,.498,p.y));
  float rib=trunk*smoothstep(-.135,.018,p.z);
  float hip=smoothstep(-.237,-.161,p.z)*(1.-smoothstep(-.124,-.031,p.z))
           *smoothstep(.109,.246,p.y)*(1.-smoothstep(.35,.461,p.y));
  float underside=1.-smoothstep(.237,.363,p.y);
  // Thicken each leg around its own centreline, fading out at the toes.
  float fore=step(0.,p.z);
  float limb=smoothstep(.021,.083,p.y)*(1.-smoothstep(.162,.252,p.y))
            *smoothstep(-.253,-.205,p.z);
  float axis=mix(-.178+.05*smoothstep(.126,.218,p.y),.136,fore);
  vec2 muscle=vec2(p.x-sign(p.x)*mix(.056,.053,fore),p.z-axis)*limb;
  float shoulder=1.-.56*neck;
  p.x*=1.+head*(.119+.096*cheek)+(.176*chest+.15*trunk)*shoulder+.065*hip;
  p.z+=head*(p.z-.244)*.086+chest*.015+hip*(p.z+.128)*.135;
  p.y+=head*(p.y-.524)*.11+.009*trunk*(1.-neck)
      -underside*(.033*trunk+.018*rib);
  p.xz+=muscle*vec2(.26,.205);
  deform(p,n,shaft,vec3(0.,.036,.025),neck,slope);
  deform(p,n,shaft,vec3(0.,.012,0.),bridge*bridge,vec3(0.,grad));
}
void main(){
  mat4 skin=bones[int(joints.x)]*weights.x+bones[int(joints.y)]*weights.y+
            bones[int(joints.z)]*weights.z+bones[int(joints.w)]*weights.w;
  vec3 local=coatLayer==1?faceRelief(position):position;
  vec3 norm=normal;
  vec3 shaft=comb.xyz;
  if(coatLayer==1||coatLayer>=2)loadSurface(local,norm,shaft);
  if(species==3&&coatLayer!=0&&position.y<.055)lateralDigit(local,norm);
  if(coatLayer==-1)articulate(local,norm);
  if(species==2)caracalShape(local,norm,shaft);
  vec4 p=skin*vec4(local,1.0);
  N=normalize(mat3(skin)*norm);
  bindPoint=position;
  vec3 fibre=mat3(skin)*shaft;
  paint=pigment;
  groomUV=vec3(0.);
  hairLight=vec4(0.);
  if(coatLayer==-1){
    hairLight=tissue;
    groomUV.x=flex.z;
    paint=vec3(1.);
  }
  if((coatLayer==1||coatLayer==-1)&&position.y<.058)p.y=max(.00002,p.y);
  // Map distance along the spine to arc length. Grounded paws move back in
  // the clip at the rate the root advances, including on the inside turn.
  // The forepaws reach past the shoulders at touchdown. Bend their full
  // stride, fading to the rigid skull limit in bind space above the legs.
  if(abs(curvature)>.001){
    float limit=mix(.32,.18,smoothstep(.055,.175,position.y));
    float z=clamp(p.z,-.54,limit), a=z*curvature;
    float c=cos(a), s=sin(a), r=1./curvature;
    mat2 bend=mat2(c,-s,s,c);
    p.xz=vec2(r,0.)+bend*vec2(p.x-r,p.z-z);
    N.xz=bend*N.xz;
    fibre.xz=bend*fibre.xz;
  }
  if(coatLayer>=2){
    bool guard=coatLayer==3;
    if(comb.w>0.&&dot(N,normalize(eye-p.xyz))<-.42){
      gl_Position=vec4(0.,0.,2.,1.);
      return;
    }
    bool whisker=comb.w<0.;
    if(species==2&&!whisker){
      // Short, sleek back, longer guard hairs below the ears and on the bib.
      float ruff=smoothstep(.175,.245,position.z)*(1.-smoothstep(.281,.318,position.z))
                 *smoothstep(.29,.437,position.y)*(1.-smoothstep(.48,.549,position.y));
      fibre*=.81+.19*smoothstep(.17,.285,position.z)+.49*ruff;
      fibre.y-=.0038*ruff;
    }
    float t=float(gl_VertexID/2)*(whisker?.125:guard?1./3.:.5);
    float across=float(gl_VertexID%2)-.5;
    float id=float(gl_InstanceID)*(whisker?1.:instanceStep)+(guard?17.:0.);
    float tile=mod(id,16.);
    // The same root ID drives length, pigment and curvature in every pose.
    vec3 seed=fract(id*vec3(.618034,.414214,.732051));
    vec3 guide=normalize(fibre);
    vec3 lateral=cross(N,guide);
    float len=length(fibre);
    float arch=t*(1.-t);
    vec3 root=textureLod(coat,uv,.88).rgb;
    if(guard){
      // A single curved guard hair with its own colour and arc. Move in
      // the tangent frame of the follicle, before widening in view space.
      float span=.70+.53*seed.z;
      vec3 tilt=lateral*((seed.y-.5)*.25)+N*(.02+.11*seed.y);
      vec3 bow=lateral*((seed.z-.5)*.52)+N*.39;
      vec3 shaft=span*guide+tilt;
      p.xyz+=len*(shaft*t+bow*arch)-N*.00019;
      fibre=shaft+bow*(1.-2.*t);
      vec3 axis=cross(eye-p.xyz,fibre);
      vec3 width=axis*inversesqrt(max(dot(axis,axis),.000001));
      float diameter=(species==1?.000178:species==2?.000207:.000369)*(.58+.84*seed.z);
      diameter*=mix(.45,1.,smoothstep(.001,species==3?.017:.008,len));
      float px=max(.00001,dot(vec4(view[0].w,view[1].w,view[2].w,view[3].w),p)*footprint);
      float size=diameter*(1.-.94*t*t*t)/px;
      p.xyz+=width*(across*(size+1.32)*px);
      groomUV=vec3(across*2.,size,t);
      paint=root;
    }else{
      vec3 axis=cross(eye-p.xyz,guide);
      vec3 width=axis*inversesqrt(max(dot(axis,axis),.00001));
      vec3 bow=whisker?N*.24:N*.29+lateral*((seed.y-.5)*.39);
      float coverage=whisker?1.:sqrt(instanceStep);
      p.xyz+=t*fibre+width*(across*comb.w*coverage)+len*bow*arch-N*(whisker?.00065:.00021);
      groomUV=vec3((vec2(mod(tile,8.),floor(tile/8.))+vec2(across+.5,t))/vec2(8.,2.),t);
      paint=root*mix(.53,1.5,seed.x);
      if(whisker){
        p.y+=len*.37*arch;
        groomUV=vec3(-1.,across+.5,t);
        paint=mix(vec3(.026,.015,.008),vec3(.69,.57,.45),step(.51,seed.x));
      }
    }
    // Shade the shaft at its control points. The denser underfur blends
    // between two pigment values per hair, so overlapping tips stay cheap.
    if(!whisker){
      bool rac=species==1,cap=species==3;
      vec3 v=normalize(eye-p.xyz);
      float facing=dot(N,v);
      mat2 light=mat2(heading.x,heading.y,-heading.y,heading.x);
      vec3 key=vec3(-.450,.708,.542),rim=vec3(.344,.618,-.706);
      key.xz=light*key.xz;
      rim.xz=light*rim.xz;
      float diffuse=max(0.,(dot(N,key)+.36)/1.36);
      float back=max(0.,dot(N,rim));
      vec3 fill=mix(vec3(.21,.17,.148),vec3(.48,.53,.63),N.y*.5+.5)
               +vec3(.86,.77,.63)*diffuse*diffuse+vec3(.67,.57,.45)*back*back;
      float edge=1.-max(0.,facing);
      float cosine=dot(normalize(fibre),normalize(v+key));
      float sheen=pow(max(0.,1.-cosine*cosine),15.)*(.23+.77*diffuse);
      float scatter=edge*edge*(.23+.75*back);
      float z=position.z,y=position.y;
      float luma=dot(root,vec3(.213,.715,.072));
      float pale=smoothstep(.04,.44,luma);
      float muzzle=smoothstep(.283,.34,z)*(1.-smoothstep(.245,.28,y));
      float mantle=1.-smoothstep(.155,.283,z);
      float mask=(1.-mantle)*(1.-muzzle)*(1.-smoothstep(.029,.11,luma));
      float soft=rac?max(pale,muzzle):cap?.48:.50;
      vec3 base=mix(paint,vec3(luma),cap?.34:rac?.35:.10);
      vec3 tips=vec3(0.);
      if(rac){
        float collar=smoothstep(.043,.085,abs(position.x))*smoothstep(.181,.267,z);
        float ruff=collar*(1.-smoothstep(.245,.275,y));
        base*=vec3(1.02,1.08,1.105);
        base+=sqrt(base)*vec3(.24,.23,.22)*mantle;
        base+=vec3(.163,.154,.134)*ruff+vec3(.007);
        tips=vec3(.63,.59,.53)*mix(.44,.91,mantle)*(1.-.65*mask);
        // Preserve the dark tail rings and stockings.
        tips*=1.-.83*(1.-smoothstep(.02,.07,luma))*(1.-smoothstep(.094,.20,y));
      }else if(cap){
        base*=vec3(.97,1.08,1.23);
        tips=vec3(.37,.191,.081);
      }else{
        base=caracalPigment(position,base);
        tips=mix(vec3(.39,.19,.064),vec3(.54,.44,.32),smoothstep(.21,.47,base.b));
        tips*=smoothstep(.012,.125,luma);
      }
      float down=mix(.66,1.,smoothstep(.0,.072,p.y));
      float throat=rac?smoothstep(.118,.235,z)*(1.-smoothstep(.159,.212,y)):
        cap?smoothstep(.215,.38,z)*(1.-smoothstep(.37,.56,y)):
        smoothstep(.14,.28,z)*(1.-smoothstep(.372,.48,y));
      fill*=down*(1.-.32*throat);
      base=base*fill+sqrt(base)*vec3(.22,.19,.15)*scatter;
      float weight=smoothstep(-.38,-.04,facing)*(rac?1.-.25*muzzle:1.);
      vec3 glint=vec3(1.,.945,.84)*(.022*sheen+.016*scatter);
      if(guard){
        float ink=seed.x;
        float single=smoothstep(.54,.91,ink);
        float tip=smoothstep(.55+.16*seed.y,1.,t);
        float middle=smoothstep(.0,.44,t)*(1.-tip);
        base*=mix(.12+.37*soft,1.80,ink*ink)*mix(.75,1.36,t);
        base+=tips*fill*single*(.14+.86*middle)*(rac?1.:1.34);
        base*=1.-tip*(rac?.53:.23)*(1.-.78*soft);
        base+=glint*mix(.27,2.,ink);
        paint=sqrt(base/(1.+.34*base)+.004);
        hairLight=vec4(0.,0.,0.,weight);
      }else{
        base*=mix(.65+.16*soft,1.37,t);
        vec3 low=base*(.16+.26*soft)+glint*.33;
        vec3 high=base*2.15+glint*1.73+tips*fill*smoothstep(.02,.53,t);
        paint=sqrt(low/(1.+.34*low)+.003);
        vec3 bright=sqrt(high/(1.+.29*high)+.003);
        hairLight=vec4(bright-paint,weight*mix(cap?.77:.84,.94,edge));
      }
    }
    p.y=max(p.y,.0003);
  }
  world=p.xyz;
  tex=uv;
  gl_Position=view*p;
}`;

const animalFragment = `#version 300 es
precision highp float;
in vec3 world;
in vec3 N;
in vec2 tex;
in vec3 paint;
in vec3 bindPoint;
in vec3 groomUV;
in vec4 hairLight;
uniform highp int coatLayer;
uniform sampler2D strands;
uniform sampler2D coat;
uniform vec4 tint;
uniform bool textured;
uniform bool matte;
uniform float cutoff;
uniform vec3 eye;
uniform vec2 heading;
out vec4 color;
${faceShading}
${pawShading}
${caracalCoat}
// Fine directional undercoat between the longer, lifted hairs around the
// mask and bridge. Use the rest position so detail follows a moving snout.
vec3 undercoat(vec3 p,vec3 lit,float edge){
  vec3 q=vec3(abs(p.x),p.yz)*1000.;
  float pixel=max(length(dFdx(q)),length(dFdy(q)));
  float visibility=smoothstep(183.,247.,q.z)*(1.-smoothstep(335.,355.,q.z));
  visibility*=smoothstep(175.,218.,q.y)*(1.-smoothstep(.26,1.43,pixel));
  if(visibility<=.001)return lit;
  float x=q.x-.32*(q.z-290.);
  float y=q.y-255.;
  float warp=muzzleGrain(vec2(x,y)*.22);
  float side=x+.26*y;
  float bridge=smoothstep(251.5,264.,q.y)*(1.-smoothstep(8.,30.,q.x));
  float flow=y+.12*x-.008*(y-5.)*min(56.,x)+.62*warp;
  float lateral=muzzleGrain(vec2(.46*x,3.94*flow));
  float brow=muzzleGrain(vec2(.57*y,3.7*(side-.54*y+warp*.57)));
  float grain=mix(lateral,brow,max(bridge,smoothstep(7.,23.,y+.21*x)));
  return max(vec3(.002),lit*(1.+visibility*(grain*.50+warp*.14)-.27*edge*visibility)
      +vec3(.006,.005,.004)*visibility*grain);
}
void main(){
  if(coatLayer>=2){
    float t=groomUV.z;
    if(coatLayer==3){
      // Integrate the projected diameter over a pixel to retain thin tips.
      float size=groomUV.y;
      float center=abs(groomUV.x)*(size+1.32)*.5;
      float alpha=max(0.,min(min(1.,size),.50+.50*size-center));
      alpha*=hairLight.a*smoothstep(.0,.15,t)*(1.-smoothstep(.81,1.,t));
      color=vec4(paint*alpha,alpha);
    }else if(groomUV.x<-.5){
      float width=1.-abs(2.*groomUV.y-1.);
      float alpha=.32*clamp(width,0.,1.)*(1.-smoothstep(.0,1.,t));
      color=vec4(sqrt(paint)*alpha,alpha);
    }else{
      vec2 tuft=texture(strands,groomUV.xy,-.31).rg;
      float pigment=mix(tuft.g*tuft.g/max(.001,tuft.r),tuft.g,.34);
      float alpha=hairLight.a*smoothstep(.0,.12,t)*(1.-smoothstep(.81,.985,t));
      color=vec4(paint*tuft.r+hairLight.rgb*pigment,tuft.r)*alpha;
    }
    return;
  }
  vec4 albedo=vec4(paint,1.)*tint;
  if(textured) albedo*=texture(coat,tex,cutoff>=0. ? 0. : -.42);
  // Fine caracal guard hairs can be much narrower than a screen pixel.
  // Keep the coat opaque underneath and feather the strand coverage instead
  // of switching whole pixels from brown to white as the camera moves.
  bool hair=matte && cutoff>=0.;
  if(albedo.a<(hair ? .08 : cutoff)) discard;
  if(coatLayer==1)albedo.rgb=muzzleAlbedo(species,bindPoint,albedo.rgb);
  vec3 base=albedo.rgb;
  vec3 n=normalize(N);
  vec3 v=normalize(eye-world);
  vec3 key=normalize(vec3(-0.49,0.77,0.59));
  vec3 rim=normalize(vec3(0.39,0.70,-0.80));
  mat2 lightFrame=mat2(heading.x,heading.y,-heading.y,heading.x);
  key.xz=lightFrame*key.xz;
  rim.xz=lightFrame*rim.xz;
  float facing=clamp(dot(n,v),0.,1.);
  if(coatLayer==1||coatLayer==-1){
    float y=bindPoint.y;
    float z=bindPoint.z;
    vec3 h=normalize(key+v);
    float edge=pow(1.-facing,2.);
    float luma=dot(base,vec3(.2126,.7152,.0722));
    float down=mix(.66,1.,smoothstep(.0,.072,world.y));
    float warm=species==3?.41:species==1?.44:.14;
    base=mix(base,vec3(luma),warm);
    if(species==1){
      float mantle=1.-smoothstep(.138,.282,z);
      base*=vec3(1.02,1.09,1.13);
      base+=sqrt(base)*vec3(.15,.145,.14)*mantle;
      base+=vec3(.004,.004,.005);
      float ruff=smoothstep(.058,.093,abs(bindPoint.x))*smoothstep(.181,.267,z);
      base+=vec3(.071,.064,.057)*ruff*(1.-smoothstep(.245,.275,y));
    }
    if(species==2)base=caracalPigment(bindPoint,base);
    if(species==3)base*=vec3(.93,1.055,1.21);
    float diffuse=max(0.,(dot(n,key)+.36)/1.36);
    float back=max(0.,dot(n,rim));
    vec3 fill=mix(vec3(.21,.17,.148),vec3(.48,.53,.63),n.y*.5+.5)
        +vec3(.86,.77,.63)*diffuse*diffuse+vec3(.67,.57,.45)*back*back;
    float throat=species==1?smoothstep(.118,.235,z)*(1.-smoothstep(.159,.212,y)):
      species==2?smoothstep(.14,.28,z)*(1.-smoothstep(.372,.48,y)):
      smoothstep(.215,.38,z)*(1.-smoothstep(.37,.56,y));
    float occlusion=1.-.33*throat;
    float scatter=edge*(.25+.75*back);
    if(species==1)scatter*=1.-.70*smoothstep(.195,.26,z);
    if(species==3){
      // The baked coat has very narrow ridges. Reduce directional contrast
      // where opposing normals share one pixel, especially on the cheeks.
      float grain=smoothstep(.16,.76,length(fwidth(n)));
      fill=mix(fill,vec3(.65,.62,.56)+.11*n.y,.87*grain);
      scatter*=1.-.94*grain;
    }
    vec3 lit=base*fill+vec3(1.,.89,.71)*(.022*scatter);
    lit+=sqrt(base)*vec3(.30,.242,.175)*scatter;
    lit*=down*occlusion;
    if(species==1)lit=undercoat(bindPoint,lit,edge);
    lit=lit/(1.+.36*lit);
    if(species==1)lit+=vec3(.003,.004,.005)*smoothstep(.02,.102,y);
    if(coatLayer==-1||bindPoint.y<.078)lit=footLight(lit,n,v,key,rim);
    else {
      lit=muzzleDetail(species,bindPoint,albedo.rgb,lit,n,v,key);
      lit=noseDetail(species,bindPoint,albedo.rgb,lit,n,v,key);
      lit=eyeDetail(species,bindPoint,lit,v,key);
    }
    color=vec4(pow(clamp(lit,vec3(.00001),vec3(1.)),vec3(1./2.2)),1.);
    return;
  }
  // Body, guard hairs and fine untextured whiskers share the same soft
  // lighting so split tips don't flash white when facing the key light.
  if(matte){
    float k=.5+.5*dot(n,key);
    vec3 fill=vec3(.48,.49,.51)+vec3(.62,.589,.558)*k*k+.115*max(0.,n.y);
    fill+=vec3(.24,.205,.18)*pow(1.-facing,3.)*max(0.,dot(n,rim));
    float coverage=hair ? albedo.a*mix(.19,.58,pow(max(0.,1.-abs(dot(n,v))),3.)) : tint.a;
    color=vec4(pow(base*fill*mix(.8,1.,smoothstep(.0,.049,world.y)),vec3(1./2.2))*coverage,coverage);
    return;
  }
  float soft=clamp(dot(n,key)*.75+.25,0.,1.);
  vec3 light=mix(vec3(.64,.59,.56),vec3(.92,.97,.99),.50+.50*n.y)
            +vec3(.60,.54,.49)*soft+vec3(.28,.29,.31)*max(dot(n,rim),0.);
  float ground=mix(.73,1.,smoothstep(.0,.068,world.y));
  float edge=pow(1.-facing,3.)*max(dot(n,rim),0.);
  float sheen=pow(max(dot(n,normalize(v+key)),0.),textured?22.:48.);
  vec3 lit=base*light*ground+vec3(.115,.101,.085)*edge+sheen*(textured?.012:.24);
  // Preserve dark markings without crushing the texture on the lower legs.
  if(textured){
    lit+=.012*(1.-smoothstep(.015,.14,dot(base,vec3(.3,.6,.1))))*ground;
    lit+=vec3(.036,.032,.027)*pow(1.-facing,3.)*smoothstep(.03,.24,world.y);
  }
  color=vec4(pow(max(lit*1.20,vec3(0)),vec3(1./2.2)),1.);
}`;

// A compact, soft footprint per instance. Compute centres, size and
// orientation once per quad, so empty ground costs no fragment work.
const contactVertex = `#version 300 es
uniform mat4 view;
uniform vec3 anchor[11];
uniform vec3 pad[20];
uniform vec2 castSlope;
uniform bool capybara;
uniform bool caracal;
out vec2 uv;
flat out float opacity;
void main(){
  int i=gl_InstanceID;
  vec2 center=vec2(0.),axis=vec2(0.,1.),extent=vec2(0.);
  opacity=0.;
  if(i>=18){
    vec3 sole=pad[i-18];
    center=sole.xz;
    float lift=max(0.,sole.y);
    extent=(capybara?vec2(.033,.039):caracal?vec2(.016,.020):vec2(.010,.015))+.55*lift;
    opacity=.58*(1.-smoothstep(.0004,capybara?.019:.012,lift));
  }else if(i<8){
    // The digits pivot above the sole. Fade the contact core first as a
    // paw rises, retaining a wider penumbra towards the unlit side.
    vec3 paw=anchor[i%4];
    float lift=max(0.,paw.y-(capybara?.021:caracal?.020:.013));
    center=paw.xz+vec2(0.,capybara?.011:.005);
    if(i<4){
      extent=capybara ? vec2(.108,.129) : vec2(.056,.076);
      opacity=.58*(1.-smoothstep(.0,capybara?.024:.017,lift));
    }else{
      center+=castSlope*(lift+.009);
      extent=(capybara ? vec2(.167,.195) : vec2(.099,.124))+lift*.9;
      opacity=.26*(1.-smoothstep(.0,capybara?.091:.071,lift));
    }
  }else if(i<14){
    // The chest links two tapered ellipses, so the neck follows the
    // lowered head and the trunk can curl up during Rest.
    bool tail=i>=12,projected=i>=10&&!tail,front=(i%2)==1;
    vec3 a=tail ? anchor[front?7:4] : anchor[front?5:4];
    vec3 b=tail ? anchor[front?8:7] : anchor[front?6:5];
    float height=(a.y+b.y)*.5;
    float low=1.-smoothstep(.073,.29,height);
    float width=capybara ? (front?.308:.414) : (front?.167:.219);
    float softness=height*(projected?.41:.21);
    float offset=projected?.73:.055;
    opacity=(front?.081:.14)+low*.22;
    if(capybara)opacity=front?.119:.222;
    if(projected)opacity=(front?.069:.097)*(1.-.5*low);
    if(tail){
      width=.127;
      opacity=capybara ? 0. : .31*(1.-smoothstep(.035,.237,height));
      offset=.31;
    }
    vec2 start=a.xz+castSlope*a.y*offset,end=b.xz+castSlope*b.y*offset;
    float span=length(end-start);
    if(span>.0001)axis=(end-start)/span;
    center=(start+end)*.5;
    if(capybara&&!tail){
      vec3 middle=anchor[front?8:7];
      center=mix(center,middle.xz+castSlope*middle.y*offset,.45);
    }
    extent=width+softness+vec2(0.,span*.71);
  }else if(caracal||(capybara&&i<16)){
    // Ground props use y for scale. Tiny scale means hidden.
    vec3 prop=anchor[i<16?9:10];
    float scale=clamp(prop.y,0.,1.);
    bool wide=(i%2)==1;
    center=prop.xz+castSlope*(wide?.044:.003)*scale;
    extent=(capybara ? vec2(.218,.142) : vec2(i<16?.075:.157))*scale*(wide?1.59:1.);
    opacity=scale*(capybara?(wide?.095:.29):(wide?.21:.58));
  }
  uv=vec2(gl_VertexID%2,gl_VertexID/2)*2.-1.;
  vec2 plane=center+mat2(axis.y,-axis.x,axis.x,axis.y)*(uv*extent);
  gl_Position=opacity>0. ? view*vec4(plane.x,-.0006,plane.y,1.) : vec4(2.,2.,2.,1.);
}`;
const contactFragment = `#version 300 es
precision highp float;
in vec2 uv;
flat in float opacity;
uniform vec3 preview;
out vec4 color;
void main(){
  float w=max(0.,1.-dot(uv,uv));
  vec2 edge=abs(gl_FragCoord.xy*preview.xy+preview.z);
  float alpha=opacity*w*w*w*(1.-smoothstep(.82,1.,max(edge.x,edge.y)));
  color=vec4(vec3(.085,.071,.061)*alpha,alpha);
}`;

// Extremities of all three clips, including the curled tail. Keep framing stable
// during the animation. Recompute only when the viewport or bearing changes.
const hull=[
  [.062,.220,.395],[.062,.055,.395],[.105,.34,.30],[.12,0,.34],[.13,0,-.23],
  [.13,.388,-.14],[.13,.38,.16],[.105,.448,.225],[.10,.435,-.07],
  [.14,0,-.595],[.14,.155,-.595],[.14,0,-.395],[.14,.17,-.395],
].flatMap(([x,y,z])=>[[x,y,z],[-x,y,z]]).concat([
  // The tail sweeps out to the raccoon's left before curling across its nose.
  [-.205,.11,.07],[.205,.09,-.555],[.345,.08,-.45],[.405,.08,-.36],
  [.46,.08,-.16],[.435,.08,.015],[.345,.08,.15],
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
const catBounds=[
 [.13,.756,.265],[.14,.446,.445],[.12,.47,.02],[.13,.37,-.25],[.14,.15,-.48],
 [.13,.02,-.44],[.105,0,.52],[.20,.05,.41],[.12,0,-.22],[.12,.46,.39],[.11,.58,.35],
].flatMap(([x,y,z])=>[[x,y,z],[-x,y,z]]);
const capybaraPose=[
  [.106,.818,.255],[.10,.718,.488],[.109,.522,.527],[.126,.429,.378],
  [.235,.625,.00],[.233,.31,-.207],[.224,.62,-.338],[.124,.504,-.533],
  [.182,0,.285],[.19,0,-.418],[.142,.19,-.515],
].flatMap(([x,y,z])=>[[x,y,z],[-x,y,z]]);
const capybaraActions=capybaraPose.concat([
  [.157,.018,.675],[.17,.25,.65],[.24,.748,.416],[.50,.80,.31],
  // The last visible drops reach the floor away from the animal's feet.
  [.54,-.035,.365],[.54,-.035,-.215],
].flatMap(([x,y,z])=>[[x,y,z],[-x,y,z]]));
// Support points of the animated silhouette sampled across each full
// walk cycle, after skinning and applying the raccoon's path curvature.
// Project the fixed cloud on resize/rotation to avoid zooming with each step.
const walkingRaccoon=[
  [-.123,.220,.073],[.357,.135,-.427],[.026,.003,.320],[.047,.375,-.116],
  [.162,.118,-.480],[.176,.189,.308],[-.038,.002,-.246],[.264,.036,-.459],
  [-.116,.215,-.177],[-.054,.226,.308],[.024,.207,.381],[.154,.002,.219],
  [.300,.140,-.509],[-.097,.001,-.013],[-.132,.236,-.115],[.330,.130,-.497],
  [.250,.126,-.518],[.260,.023,-.407],[-.047,.002,.214],[.156,.020,-.404],
];
const walkingCaracal=[
  [-.198,.473,.331],[.093,.333,.185],[-.010,.001,.337],[.047,.700,.338],
  [-.112,.219,-.388],[.046,.256,-.372],[-.008,.001,-.303],[-.075,.471,.453],
  [.104,.311,-.115],[.065,.688,.363],[-.135,.228,-.357],[-.148,.001,.265],
  [-.183,.397,.366],[-.126,.001,-.242],[.081,.001,-.034],
];
const walkingCapybara=[
  [-.250,.560,.474],[.277,.433,-.036],[.029,.001,.438],[-.116,.804,.258],
  [-.206,.289,-.508],[.046,.001,-.582],[-.312,.339,-.303],[-.028,.542,.576],
  [-.305,.001,-.400],[.206,.366,-.409],[.229,.461,.231],[-.228,.002,.326],
  [.186,0,.044],[-.009,.135,-.593],[.132,.001,.363],[.176,0,-.271],
  [-.277,.038,-.460],
];

function framing(yaw:number,aspect:number,idle=false,radius=0,cat=false,capybara=false,follow=false) {
  const pitch=follow?(capybara?.191:cat?.162:.208):radius?(capybara?.18:cat?.185:.205):cat?.208:.19;
  const c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
  const x=[c,0,-s],y=[-sp*s,cp,-sp*c],z=[cp*s,sp,cp*c];
  const dot=(a:number[],b:number[])=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const distance=follow ? (capybara?2.33:cat?2:1.55)
    : capybara?(radius?3.12:2.33):cat?(radius?2.75:1.75):(radius?2.16:1.255);
  const focus=follow ? (capybara?[-.05,.37,-.012]:cat?[-.04,.32,.01]:[.045,.180,-.046])
    : capybara?[radius,.388,0]:cat?[radius,.31,0]:radius?[radius,.15,0]:[-.0225,.1403,-.0446];
  const eye=focus.map((v,i)=>v+z[i]*distance);
  const horizontal:number[]=[],vertical:number[]=[];
  // Frame the entire runway, not the current pose. Camera magnification
  // stays fixed as the raccoon passes close to and away from the visitor.
  const runway=radius?Array.from({length:64},(_,i)=>{
    const a=Math.PI*Math.floor(i/2)/16;
    // At a short following distance the nose and hind paws reach farther
    // from the centre of the frame than the flank on the outside turn.
    const reach=capybara?.70:cat?.45:.54;
    return [radius+reach*Math.cos(a), i%2 ? (capybara?.85:cat?.74:.445) : 0, reach*Math.sin(a)];
  }):undefined;
  const outline=follow ? (capybara?walkingCapybara:cat?walkingCaracal:walkingRaccoon)
    : capybara ? (idle ? capybaraPose : capybaraActions) : cat ? catBounds : idle ? standing : hull;
  for(const p of runway ?? outline){
    const rel=p.map((v,i)=>v-eye[i]);
    const depth=-dot(rel,z);
    horizontal.push(dot(rel,x)/depth);
    vertical.push(dot(rel,y)/depth);
  }
  const left=Math.min(...horizontal),right=Math.max(...horizontal);
  const bottom=Math.min(...vertical),top=Math.max(...vertical);
  const upright=idle&&!cat;
  const sx=Math.min((follow?1.81:upright?1.79:1.9)/(right-left),(follow?1.76:upright?1.69:1.81)/((top-bottom)*aspect));
  const sy=sx*aspect;
  const dx=-(right+left)*sx*.5;
  const dy=(follow||radius||cat||capybara)?-(top+bottom)*sy*.5:Math.min(-.50-bottom*sy,-(top+bottom)*sy*.5);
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


// Sensor rows are top-down axial depths. A single invisible pass lets the
// existing depth test cover the whole animal, including transparent fur,
// props and the separate contact-shadow program.
const depthVertex=`#version 300 es
out vec2 uv;
void main(){
  vec2 p=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
  uv=vec2(p.x,1.-p.y);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;
const depthFragment=`#version 300 es
precision highp float;
uniform highp usampler2D samplesMM;
uniform vec2 projection;
in vec2 uv;
out vec4 color;
void main(){
  ivec2 size=textureSize(samplesMM,0);
  vec2 p=clamp(uv*vec2(size)-.5,vec2(0.),vec2(size-1));
  ivec2 a=ivec2(p),b=min(a+1,size-1);
  vec2 f=fract(p);
  vec4 d=vec4(texelFetch(samplesMM,a,0).r,texelFetch(samplesMM,ivec2(b.x,a.y),0).r,
              texelFetch(samplesMM,ivec2(a.x,b.y),0).r,texelFetch(samplesMM,b,0).r)*.001;
  float mid=f.y<.5?(f.x<.5?d.x:d.y):(f.x<.5?d.z:d.w);
  if(mid<.20||mid>5.)discard;
  // Interpolate on the same surface only. Do not bridge a table edge to
  // a distant wall, or turn a missing sample into an opaque foreground.
  d=mix(d,vec4(mid),greaterThan(abs(d-mid),vec4(.055+.035*mid)));
  float metres=mix(mix(d.x,d.y,f.x),mix(d.z,d.w,f.x),f.y);
  // Sensor noise at floor level should not slice through planted toes.
  metres+=.032+.018*metres;
  gl_FragDepth=projection.x+projection.y/metres;
  color=vec4(0.);
}`;

function roomDepth(gl:WebGL2RenderingContext){
  const planes=program(gl,`#version 300 es
layout(location=0) in vec3 point;
uniform mat4 clip;
void main(){gl_Position=clip*vec4(point,1.);}`,`#version 300 es
precision mediump float;
out vec4 color;
void main(){color=vec4(0.);}`);
  const matrix=gl.getUniformLocation(planes,'clip');
  const vao=gl.createVertexArray()!,buffer=gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,3,gl.FLOAT,false,0,0);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER,null);
  let sensor:WebGLProgram|undefined,texture:WebGLTexture|undefined;
  let projection:WebGLUniformLocation|null=null;
  let last:Uint16Array|undefined,width=0,height=0;

  function write({depth,triangles,viewProjection:m}:NonNullable<GroundView['occlusion']>){
    gl.enable(gl.DEPTH_TEST);
    gl.colorMask(false,false,false,false);
    try {
      if(triangles.length>=9){
        gl.useProgram(planes);
        gl.uniformMatrix4fv(matrix,false,m);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        gl.bufferData(gl.ARRAY_BUFFER,triangles,gl.STREAM_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER,null);
        gl.drawArrays(gl.TRIANGLES,0,Math.floor(triangles.length/9)*3);
        gl.bindVertexArray(null);
      }
      if(!depth)return;
      const {w,h,mm}=depth;
      if(!(w>0&&h>0&&mm.length===w*h))return;
      // The Z and W rows of a perspective VP have parallel XYZ parts.
      // Recover clipZ = a * clipW + b after the rigid view transform.
      const n=m[3]**2+m[7]**2+m[11]**2;
      if(n<1e-6)return;
      const a=(m[2]*m[3]+m[6]*m[7]+m[10]*m[11])/n,b=m[14]-a*m[15];
      if(!sensor){
        sensor=program(gl,depthVertex,depthFragment);
        gl.useProgram(sensor);
        projection=gl.getUniformLocation(sensor,'projection');
        gl.uniform1i(gl.getUniformLocation(sensor,'samplesMM'),2);
        texture=gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      }
      gl.useProgram(sensor);
      gl.uniform2f(projection,.5*(1+a),.5*b);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D,texture!);
      if(last!==mm||width!==w||height!==h){
        // Odd-width maps have no row padding. Reuse storage between scans.
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,2);
        if(width!==w||height!==h)gl.texImage2D(gl.TEXTURE_2D,0,gl.R16UI,w,h,0,gl.RED_INTEGER,gl.UNSIGNED_SHORT,mm);
        else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,w,h,gl.RED_INTEGER,gl.UNSIGNED_SHORT,mm);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT,4);
        width=w;height=h;last=mm;
      }
      gl.bindVertexArray(null);
      // A valid measured opening takes precedence over an inferred plane.
      // Discarded sensor pixels retain the native contour written above.
      gl.depthFunc(gl.ALWAYS);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.bindTexture(gl.TEXTURE_2D,null);
    } finally {
      gl.depthFunc(gl.LESS);
      gl.activeTexture(gl.TEXTURE0);
      gl.colorMask(true,true,true,true);
    }
  }
  function release(){
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(vao);
    gl.deleteProgram(planes);
    if(sensor)gl.deleteProgram(sensor);
    if(texture)gl.deleteTexture(texture);
    last=undefined;
  }
  return {write,release};
}

// The cat and capybara already walk on a signed arc in their GLB tracks.
// Unroll each support into distance along that arc and lateral offset, then
// place it on the requested one. Apply a single rigid transform to each
// foot and the entire skull so the toes, whiskers and eyes stay attached.
function routePose(names:string[],capybara:boolean){
  const palette=new Float32Array(names.length*16),points=new Float32Array(33);
  const transforms=new Float32Array(15*4);
  // Slots 0–8 match the rig's shadow anchors. Four intermediate pivots
  // follow the knees and elbows, and two follow the cat's neck and spine.
  const groups=names.map(name=>{
    if(/^(Eye|Tip|Jaw|Ear|Head|Bite)/.test(name))return 6;
    if(name==='Pelvis')return 4;
    if(name==='Chest')return 5;
    if(name==='Neck')return capybara?8:13;
    if(name==='Spine')return capybara?7:14;
    if(name.startsWith('Tail'))return Number(name.slice(4))<=3?7:8;
    if(!/^(Fore|Hind)/.test(name))return -1;
    const front=name.startsWith('Fore'),digit=(front?0:2)+(name.endsWith('.L')?0:1);
    return name.includes('Upper')?(front?5:4):name.includes('Lower')?9+digit:digit;
  });
  function update(bones:Float32Array,anchors:Float32Array,from:number,to:number){
    points.set(anchors);
    for(let i=0;i<15;i++){
      const n=i*4;
      const a=3*(i<9?i:i<13?i-9:i===13?5:4);
      const b=i<9?a:3*(i<11?5:i<13?4:i===13?6:5);
      const x=(anchors[a]+anchors[b])*.5,z=(anchors[a+2]+anchors[b+2])*.5;
      const arc=Math.atan2(from*z,1-from*x)/from;
      const side=(1-Math.hypot(1-from*x,from*z))/from;
      const angle=arc*(to-from),c=Math.cos(angle),s=Math.sin(angle);
      const u=Math.abs(to)<.00001?side:side*Math.cos(arc*to)+(1-Math.cos(arc*to))/to;
      const v=Math.abs(to)<.00001?arc:(1/to-side)*Math.sin(arc*to);
      transforms[n]=c;transforms[n+1]=s;
      transforms[n+2]=u-c*x-s*z;
      transforms[n+3]=v+s*x-c*z;
      if(i<9){points[a]=u;points[a+2]=v;}
    }
    palette.set(bones);
    for(let i=0;i<groups.length;i++){
      const n=groups[i]*4;
      if(n<0)continue;
      const c=transforms[n],s=transforms[n+1],base=i*16;
      for(let j=base;j<base+16;j+=4){
        palette[j]=c*bones[j]+s*bones[j+2];
        palette[j+2]=-s*bones[j]+c*bones[j+2];
      }
      palette[base+12]+=transforms[n+2];
      palette[base+14]+=transforms[n+3];
    }
  }
  return {update,palette,points};
}

// Decode each used image once. This covers the plain AR preview, the
// self-contained offline file and the WebXR hit-test scene.
export async function renderer(gl:WebGL2RenderingContext,data:Raccoon,signal:AbortSignal) {
  const bitmaps=new Map<number,ImageBitmap>();
  const pendingFur=loadFur(data,signal);
  try {
    for(const material of data.model.materials){
      const texture=material.pbrMetallicRoughness.baseColorTexture;
      if(!texture)continue;
      const image=data.model.textures[texture.index].source;
      if(!bitmaps.has(image)){
        if(signal.aborted)throw new DOMException('Session ended','AbortError');
        // A 4K RGBA texture with mipmaps would occupy ~85 MiB per
        // context. The same animal may be in preview and WebXR together.
        const options:ImageBitmapOptions={premultiplyAlpha:'none'};
        if(data.capybara){
          const edge=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));
          options.resizeWidth=options.resizeHeight=edge;
          options.resizeQuality='high';
        }
        const bitmap=await createImageBitmap(data.image(image),options);
        bitmaps.set(image,bitmap);
      }
    }
    const fur=await pendingFur;
    if(signal.aborted||!fur)throw new DOMException('Session ended','AbortError');
    return uploadScene(gl,data,bitmaps,fur);
  }finally{
    for(const bitmap of bitmaps.values())bitmap.close();
  }
}

function uploadScene(gl:WebGL2RenderingContext,data:Raccoon,bitmaps:Map<number,ImageBitmap>,
                     fur:{tufts:Float32Array;pixels:Uint8Array}) {
  const model=data.model;
  const animal=program(gl,animalVertex,animalFragment);
  const shade=program(gl,contactVertex,contactFragment);
  gl.useProgram(shade);
  gl.uniform1i(gl.getUniformLocation(shade,'capybara'),data.capybara?1:0);
  gl.uniform1i(gl.getUniformLocation(shade,'caracal'),data.caracal?1:0);
  const uPreview=gl.getUniformLocation(shade,'preview');
  const uCast=gl.getUniformLocation(shade,'castSlope');
  gl.useProgram(animal);
  const species=data.capybara?3:data.caracal?2:1;
  gl.uniform1i(gl.getUniformLocation(animal,'species'),species);
  const uToes=gl.getUniformLocation(animal,'toes[0]');
  const uStride=gl.getUniformLocation(animal,'stridePose[0]');
  const uWalk=gl.getUniformLocation(animal,'strideWeight');
  const toes=new Float32Array(16);
  const uFootprint=gl.getUniformLocation(animal,'footprint');
  const uLayer=gl.getUniformLocation(animal,'coatLayer');
  const uStep=gl.getUniformLocation(animal,'instanceStep');
  gl.uniform1i(gl.getUniformLocation(animal,'strands'),1);
  const bones=gl.getUniformLocation(animal,'bones[0]');
  const uEye=gl.getUniformLocation(animal,'eye');
  const uHead=gl.getUniformLocation(animal,'headBasis');
  const uLids=gl.getUniformLocation(animal,'lidOpen');
  const basis=new Float32Array(9);
  const names=data.model.skins[0].joints.map(i=>data.model.nodes[i].name);
  let room:ReturnType<typeof roomDepth>|undefined;
  let adjusted:ReturnType<typeof routePose>|undefined;
  let pivot:ReturnType<typeof pivotPose>|undefined;
  const head=names.indexOf('Head')*16;
  const lids=data.caracal||data.capybara?'Eye.':'Blink.';
  const left=names.indexOf(lids+'L')*16,right=names.indexOf(lids+'R')*16;
  // The lid joints compress on one local axis. The determinant recovers
  // their scale independently of the skull's pose and the joint axes.
  function volume(m:Float32Array,o:number){
    return m[o]*(m[o+5]*m[o+10]-m[o+6]*m[o+9])-
      m[o+1]*(m[o+4]*m[o+10]-m[o+6]*m[o+8])+m[o+2]*(m[o+4]*m[o+9]-m[o+5]*m[o+8]);
  }
  const uHeading=gl.getUniformLocation(animal,'heading');
  const uCurvature=gl.getUniformLocation(animal,'curvature');
  const uView=gl.getUniformLocation(animal,'view');
  const uTint=gl.getUniformLocation(animal,'tint');
  const uTextured=gl.getUniformLocation(animal,'textured');
  const uMatte=gl.getUniformLocation(animal,'matte');
  const uCutoff=gl.getUniformLocation(animal,'cutoff');
  const uGround=gl.getUniformLocation(shade,'view');
  const uAnchors=gl.getUniformLocation(shade,'anchor[0]');
  const uPads=gl.getUniformLocation(shade,'pad[0]');
  const textures=new Map<number,WebGLTexture>();
  gl.activeTexture(gl.TEXTURE0);
  for(const [index,bitmap] of bitmaps) {
    const texture=gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.SRGB8_ALPHA8,gl.RGBA,gl.UNSIGNED_BYTE,bitmap);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    textures.set(index,texture);
  }
  const attributes=['POSITION','NORMAL','TEXCOORD_0','JOINTS_0','WEIGHTS_0','COLOR_0'];
  const sizes=[3,3,2,4,4,3];
  const buffers:WebGLBuffer[]=[];
  function upload(target:number,index:number) {
    const buffer=gl.createBuffer()!;
    gl.bindBuffer(target,buffer);
    gl.bufferData(target,data.access(index),gl.STATIC_DRAW);
    buffers.push(buffer);
  }
  const body=model.meshes[data.caracal||data.capybara?0:1].primitives[0];
  const feet=paws(data);
  const pads=new Float32Array(3*feet.supports.length);
  // Contact follows the actual cushions around the turn. The curls
  // only run while the paw is off the floor and this shadow fades.
  function projectPads(m:Float32Array,bend:number){
    const v=feet.vertices;
    for(let i=0;i<feet.supports.length;i++){
      const k=feet.supports[i],o=i*3;
      for(let a=0;a<3;a++){
        let sum=0;
        for(let j=0;j<2;j++){
          const b=v[k+8+j]*16+a;
          sum+=v[k+12+j]*(m[b]*v[k]+m[b+4]*v[k+1]+m[b+8]*v[k+2]+m[b+12]);
        }
        pads[o+a]=sum;
      }
      if(Math.abs(bend)>.001){
        const z=Math.max(-.54,Math.min(.32,pads[o+2]));
        const c=Math.cos(z*bend),s=Math.sin(z*bend);
        const dx=pads[o]-1/bend,dz=pads[o+2]-z;
        pads[o]=1/bend+c*dx+s*dz;
        pads[o+2]=-s*dx+c*dz;
      }
    }
    gl.uniform3fv(uPads,pads);
  }
  function meshBuffer(target:number,values:Float32Array|Uint32Array) {
    const buffer=gl.createBuffer()!;
    buffers.push(buffer);
    gl.bindBuffer(target,buffer);
    gl.bufferData(target,values,gl.STATIC_DRAW);
  }
  const parts=model.meshes.flatMap(m=>m.primitives.map(primitive=>{
    const vao=gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    attributes.forEach((name,slot)=>{
      const index=primitive.attributes[name];
      if(index===undefined){if(name==='COLOR_0')gl.vertexAttrib3f(slot,1,1,1);return;}
      if(primitive===body&&feet.heels&&slot<2)meshBuffer(gl.ARRAY_BUFFER,slot?feet.heels.normals:feet.heels.positions);
      else upload(gl.ARRAY_BUFFER,index);
      gl.enableVertexAttribArray(slot);
      const accessor=model.accessors[index];
      gl.vertexAttribPointer(slot,sizes[slot],accessor.componentType,!!accessor.normalized,0,0);
    });
    if(primitive===body)meshBuffer(gl.ELEMENT_ARRAY_BUFFER,feet.body);
    else upload(gl.ELEMENT_ARRAY_BUFFER,primitive.indices);
    gl.bindVertexArray(null);
    const {count,componentType}=model.accessors[primitive.indices];
    const material=model.materials[primitive.material];
    const {baseColorTexture,baseColorFactor,roughnessFactor}=material.pbrMetallicRoughness;
    const image=baseColorTexture && model.textures[baseColorTexture.index].source;
    const texture=image===undefined ? undefined : textures.get(image);
    const cutoff=material.alphaMode==='MASK' ? material.alphaCutoff??.5 : -1;
    const matte=data.caracal && (roughnessFactor??1)>=.90;
    // At phone resolution opaque whiskers resolve into rows of dark dots.
    // Soften just those filaments, keeping the ear tufts solid.
    const whiskers=matte && material.name==='Whiskers';
    const tint=baseColorFactor?.slice()??[1,1,1,1];
    if(whiskers)tint[3]=.36;
    return {vao,count:primitive===body?feet.body.length:count,componentType,texture,cutoff,matte,hair:matte && (cutoff>=0||whiskers),tint,layer:primitive===body?1:0};
  }));
  const pawVao=gl.createVertexArray()!;
  gl.bindVertexArray(pawVao);
  meshBuffer(gl.ARRAY_BUFFER,feet.vertices);
  for(const [slot,count,offset] of [[0,3,0],[1,3,3],[2,2,6],[3,4,8],[4,4,12],[6,4,16],[7,4,20],[8,4,24],[9,4,28]]){
    gl.enableVertexAttribArray(slot);
    gl.vertexAttribPointer(slot,count,gl.FLOAT,false,pawStride*4,offset*4);
  }
  meshBuffer(gl.ELEMENT_ARRAY_BUFFER,feet.indices);
  gl.bindVertexArray(null);
  parts.push({...parts.find(part=>part.layer===1)!,vao:pawVao,count:feet.indices.length,componentType:gl.UNSIGNED_INT,layer:-1});
  // Only the hair pass uses premultiplied alpha. Draw the body and props first.
  parts.sort((a,b)=>Number(a.hair)-Number(b.hair));
  const furTexture=parts.find(part=>part.layer===1)!.texture!;
  const {tufts,pixels}=fur;
  const instances=gl.createBuffer()!;
  buffers.push(instances);
  gl.bindBuffer(gl.ARRAY_BUFFER,instances);
  gl.bufferData(gl.ARRAY_BUFFER,tufts,gl.STATIC_DRAW);
  const instanceCount=tufts.length/20;
  let coatCount=instanceCount;
  while(coatCount&&tufts[coatCount*20-1]<0)coatCount--;
  function instanceLayout(first:number,stride=1){
    const vao=gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    for(const [slot,count,offset] of [[0,3,0],[1,3,3],[2,2,6],[3,4,8],[4,4,12],[6,4,16]]){
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot,count,gl.FLOAT,false,stride*80,first*80+4*offset);
      gl.vertexAttribDivisor(slot,1);
    }
    return vao;
  }
  // A prefix would omit the muzzle: roots are grouped by anatomical layer.
  // Stable strides sample every layer, using one buffer (max stride 240 bytes).
  const furVaos=[1,2,3].map(step=>instanceLayout(0,step));
  const guardStep=data.caracal||data.capybara?1:2;
  const detail=coatDetail();
  const bodyHeight=data.capybara?.73:data.caracal?.65:.32;
  const whiskerVao=coatCount<instanceCount?instanceLayout(coatCount):null;
  gl.bindVertexArray(null);
  const atlas=gl.createTexture()!;
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,atlas);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RG8,atlasWidth,atlasHeight,0,gl.RG,gl.UNSIGNED_BYTE,pixels);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.activeTexture(gl.TEXTURE0);
  const view=new Float32Array(16);
  const contacts=new Float32Array(33);
  const moving=new Float32Array(16);
  let poseView:Float32Array,actionView:Float32Array,eye:number[];
  let route:ReturnType<typeof framing>;
  let yaw=0,aspect=1,previous=-1,lastHeading=-1,lastBlend=-1,lastDrop=0,follow=false;
  // Aim the preview at an anatomical landmark on the moving head. Reframe
  // clip X/Y only, retaining the perspective and depth of the full view.
  const [hy,hz,span,rise]=data.caracal ? [.564,.314,.207,.223] :
    data.capybara ? [.681,.368,.405,.372] : [.261,.297,.202,.180];
  let wasClose=false,previewHeight=1,previewOffset=0,walkInset=0;
  function portrait(m:Float32Array,bend:number,t:number) {
    let x=m[head+4]*hy+m[head+8]*hz+m[head+12];
    const y=m[head+5]*hy+m[head+9]*hz+m[head+13];
    let z=m[head+6]*hy+m[head+10]*hz+m[head+14];
    if(bend>.001){
      const a=Math.min(z,.18),c=Math.cos(a*bend),s=Math.sin(a*bend),dx=x-1/bend;
      x=1/bend+c*dx+s*(z-a);
      z=-s*dx+c*(z-a);
    }
    const w=view[3]*x+view[7]*y+view[11]*z+view[15];
    const u=(view[0]*x+view[4]*y+view[8]*z+view[12])/w;
    const v=(view[1]*x+view[5]*y+view[9]*z+view[13])/w;
    const sx=Math.hypot(view[0]-u*view[3],view[4]-u*view[7],view[8]-u*view[11]);
    const scale=2*w/(sx*Math.max(span,rise*aspect));
    const gain=1+t*(scale-1);
    for(let i=0;i<16;i+=4){
      view[i]=gain*view[i]-t*scale*u*view[i+3];
      view[i+1]=gain*view[i+1]-t*scale*v*view[i+3];
    }
  }
  const feetJoints=['ForeDigits.L','ForeDigits.R','HindDigits.L','HindDigits.R'].map(name=>names.indexOf(name)*16);
  const pawEye=new Float32Array(3);
  function ease(t:number) {
    t=Math.min(1,Math.max(0,t));
    return t*t*(3-2*t);
  }
  // Follow the metacarpal joint, not the flexing tips. Keep the horizon
  // steady even while the raccoon turns its palms towards the apple.
  function pawView(m:Float32Array,points:Float32Array,bend:number,t:number) {
    const c=Math.cos(yaw),s=Math.sin(yaw),reach=data.capybara?.017:.009;
    // As the viewer orbits, cross to the visible side and then the rear
    // pair. Pull back between landmarks so the screen never follows a
    // speck of empty floor. A curled raccoon hides its hands under its chin.
    const rac=!data.caracal&&!data.capybara;
    const rear=ease((-.04-c)/.52);
    const sleep=rac?ease((.164-points[19])/.066)*(1-rear):0;
    const eating=rac?ease((points[1]+points[4]-.065)/.085)*(1-rear)*(1-sleep):0;
    const side=ease((-s-.04)/.52);
    const right=side+(.5-side)*(sleep+eating*.85);
    let x=0,y=0,z=0;
    for(let i=0;i<4;i++){
      const weight=(i%2?right:1-right)*(i<2?1-rear:rear);
      if(!weight)continue;
      const b=feetJoints[i];
      let px=points[i*3]+m[b+8]*reach,pz=points[i*3+2]+m[b+10]*reach;
      if(bend>.001){
        const a=Math.min(pz,.32),u=Math.cos(a*bend),v=Math.sin(a*bend),dx=px-1/bend;
        px=1/bend+u*dx+v*(pz-a);
        pz=-v*dx+u*(pz-a);
      }
      x+=weight*px;
      y+=weight*(points[i*3+1]+m[b+9]*reach);
      z+=weight*pz;
    }
    y+=(data.capybara?.012:.006)+.022*sleep;
    const pitch=.48-.39*sleep-.21*eating,cp=Math.cos(pitch),sp=Math.sin(pitch);
    const cross=4*side*(1-side)*(1-eating)*(1-sleep);
    const change=4*rear*(1-rear);
    const span=((data.capybara?.222:data.caracal?.111:.107)+.119*sleep+.057*eating+
      (data.capybara?.23:.117)*cross+(data.capybara?.62:.339)*change)*Math.max(1,aspect*.82);
    const d=data.capybara?.81:.61,scale=2*d/span;
    pawEye[0]=x+d*cp*s;
    pawEye[1]=y+d*sp;
    pawEye[2]=z+d*cp*c;
    for(let i=0;i<4;i++){
      const u=i===0?c:i===1?0:i===2?-s:z*s-x*c;
      const v=i===0?-sp*s:i===1?cp:i===2?-sp*c:sp*(x*s+z*c)-y*cp;
      const w=i===0?-cp*s:i===1?-sp:i===2?-cp*c:d+cp*(x*s+z*c)+y*sp;
      view[i*4]=(1-t)*view[i*4]+t*scale*u;
      view[i*4+1]=(1-t)*view[i*4+1]+t*scale*aspect*v;
      view[i*4+2]=(1-t)*view[i*4+2]+t*(i===3?w-.8:w);
      view[i*4+3]=(1-t)*view[i*4+3]+t*w;
    }
  }
  function draw(palette:Float32Array,points:Float32Array,weight:number,angle:number,amount:number,radius:number,ground?:GroundView,gait=amount,closeUp=0,pawZoom=0,stridePose?:Float32Array) {
    // The preview camera settles more slowly than the animal's stride.
    const curvature=ground?.curvature;
    const bend=data.bakedTurn ? 0 : curvature===undefined ? gait/radius : gait*curvature;
    if(data.bakedTurn&&curvature!==undefined&&gait>.0001&&Math.abs(curvature-1/data.radius)>.0001){
      adjusted??=routePose(names,data.capybara);
      adjusted.update(palette,points,gait/data.radius,gait*curvature);
      palette=adjusted.palette;
      points=adjusted.points;
    }
    if(ground?.time!==undefined){
      pivot??=pivotPose(data);
      if(pivot.update(palette,points,angle,ground)){
        palette=pivot.palette;
        points=pivot.points;
      }
    }
    // Keep the resting cat centred in the viewer. Never move an AR floor anchor.
    const drop=data.caracal && !ground && !follow ? Math.min(.089,Math.max(0,(.472-points[19])*.281)) : 0;
    if(ground||closeUp||pawZoom||wasClose||weight!==previous||lastHeading!==angle||lastBlend!==amount||lastDrop!==drop){
      if(previous===-1 || (amount<1 && (lastHeading!==angle || lastBlend===1))){
        const close=framing(yaw-angle,aspect,false,0,data.caracal,data.capybara,follow);
        actionView=close.view;
        eye=close.eye;
        poseView=follow?close.view:framing(yaw-angle,aspect,true,0,data.caracal,data.capybara).view;
        if(follow)route=close;
      }
      // Shorten the orbit in camera space only, so the shoulders and
      // feet remain legible on a phone. Keep the physical path in WebXR.
      const orbit=ground?radius:radius*(data.capybara?.22:data.caracal?.26:.50);
      if(previous===-1&&!follow)route=framing(yaw,aspect,false,orbit,data.caracal,data.capybara);
      // Tangent motion along +Z, centre of the circle (signed radius,0,0).
      // Premultiply the rigid transform into both the skin and shadow view.
      const c=Math.cos(angle),s=Math.sin(angle);
      const x=ground ? -radius*c : orbit*(1-c),z=orbit*s;
      const m=ground?.matrix ?? route.view;
      for(let j=0;j<4;j++){
        moving[j]=m[j]*c-m[8+j]*s;
        moving[j+4]=m[j+4];
        moving[j+8]=m[j]*s+m[j+8]*c;
        moving[j+12]=m[j]*x+m[j+8]*z+m[j+12];
      }
      for(let i=0;i<16;i++){
        const close=poseView[i]*weight+actionView[i]*(1-weight);
        view[i]=ground ? moving[i] : close*(1-amount)+moving[i]*amount;
      }
      view[13]+=drop*(1-amount)*view[5];
      wasClose=!ground&&(closeUp>0||pawZoom>0);
      if(!ground&&closeUp)portrait(palette,bend,closeUp/Math.max(.001,1-pawZoom));
      if(!ground&&pawZoom)pawView(palette,points,bend,pawZoom);
      // Fill the viewfinder right up to its rounded edges. Keep the subject
      // in the unobstructed area above the action bar, even while zooming.
      if(!ground&&previewHeight!==1){
        const offset=previewOffset+amount*(1-closeUp-pawZoom)*walkInset;
        for(let i=1;i<16;i+=4)view[i]=view[i]*previewHeight+offset*view[i+2];
      }
      lastDrop=drop;
      gl.useProgram(shade);
      gl.uniformMatrix4fv(uGround,false,view);
      // The WebXR framebuffer spans the camera feed. Only the inset preview fades at its edges.
      if(!ground){
        const edge=1-.35*pawZoom;
        gl.uniform3f(uPreview,2*edge/gl.drawingBufferWidth,2*edge/gl.drawingBufferHeight,-edge);
      }
      // Project away from the animal shader's key light in the same local frame.
      gl.uniform2f(uCast,(.49*c+.59*s)/.77,(.49*s-.59*c)/.77);
      gl.useProgram(animal);
      gl.uniformMatrix4fv(uView,false,view);
      // The WebXR layer has its own resolution, independent of the canvas.
      const pixels=ground?.height??gl.drawingBufferHeight;
      gl.uniform1f(uFootprint,2/Math.max(1,pixels*Math.hypot(view[1],view[5],view[9])));
      gl.uniform2f(uHeading,c,s);
      gl.uniform1f(uCurvature,bend);
      const cameraEye=ground?.eye ?? route.eye;
      const ex=cameraEye[0]-x,ez=cameraEye[2]-z;
      if(ground)gl.uniform3f(uEye,c*ex-s*ez,cameraEye[1],s*ex+c*ez);
      else {
        const px=eye[0]*(1-amount)+(c*ex-s*ez)*amount;
        const py=eye[1]*(1-amount)+route.eye[1]*amount;
        const pz=eye[2]*(1-amount)+(s*ex+c*ez)*amount;
        if(pawZoom>0)gl.uniform3f(uEye,px+(pawEye[0]-px)*pawZoom,
          py+(pawEye[1]-py)*pawZoom,pz+(pawEye[2]-pz)*pawZoom);
        else gl.uniform3f(uEye,px,py,pz);
      }
      previous=weight;
      lastHeading=angle;
      lastBlend=amount;
    }
    if(!ground)gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.bindVertexArray(null);
    const mask=ground?.occlusion;
    if(mask&&(mask.triangles.length||mask.depth)){
      room??=roomDepth(gl);
      room.write(mask);
      // The soft shadow quads test against the room, never each other.
      gl.depthMask(false);
    }else gl.disable(gl.DEPTH_TEST);
    gl.useProgram(shade);
    if(Math.abs(bend)>.001){
      // Identical local arc to the vertex shader, including tail contacts.
      for(let i=0;i<points.length;i+=3){
        const z=Math.max(-.54,Math.min(i<12 ? .32 : .18,points[i+2]));
        const c=Math.cos(z*bend),s=Math.sin(z*bend);
        const dx=points[i]-1/bend,dz=points[i+2]-z;
        contacts[i]=1/bend+c*dx+s*dz;
        contacts[i+1]=points[i+1];
        contacts[i+2]=-s*dx+c*dz;
      }
    }
    gl.uniform3fv(uAnchors,Math.abs(bend)>.001?contacts:points);
    projectPads(palette,bend);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,18+pads.length/3);
    if(mask)gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(animal);
    gl.uniformMatrix4fv(bones,false,palette);
    gl.uniform1f(uWalk,stridePose?gait:0);
    if(stridePose&&gait)gl.uniform4fv(uStride,stridePose);
    pawMotion(species,palette,points,toes);
    gl.uniform4fv(uToes,toes);
    const theta=Math.abs(bend)>.001 ? .18*bend : 0;
    const hc=Math.cos(theta),hs=Math.sin(theta);
    for(let i=0;i<3;i++){
      const k=head+i*4;
      basis[i*3]=hc*palette[k]+hs*palette[k+2];
      basis[i*3+1]=palette[k+1];
      basis[i*3+2]=hc*palette[k+2]-hs*palette[k];
    }
    const size=Math.max(.001,volume(palette,head));
    gl.uniformMatrix3fv(uHead,false,basis);
    gl.uniform2f(uLids,volume(palette,left)/size,volume(palette,right)/size);
    gl.activeTexture(gl.TEXTURE0);
    for(const part of parts){
      gl.bindVertexArray(part.vao);
      gl.uniform1i(uLayer,part.layer);
      if(part.texture)gl.bindTexture(gl.TEXTURE_2D,part.texture);
      gl.uniform1i(uTextured,part.texture?1:0);
      gl.uniform1i(uMatte,part.matte?1:0);
      gl.uniform1f(uCutoff,part.cutoff);
      gl.uniform4fv(uTint,part.tint);
      if(part.hair){
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
      }
      gl.drawElements(gl.TRIANGLES,part.count,part.componentType,0);
      if(part.hair){
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }
    const projected=coatPixels(view,ground?.height??gl.drawingBufferHeight,bodyHeight);
    const step=detail(projected,performance.now());
    gl.bindVertexArray(furVaos[step-1]);
    gl.uniform1f(uStep,step);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D,atlas);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,furTexture);
    gl.uniform1i(uLayer,2);
    gl.uniform1i(uTextured,0);
    gl.uniform1f(uCutoff,-1);
    gl.uniform4f(uTint,1,1,1,1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,6,Math.ceil(coatCount/step));
    if(step<3){
      const guards=Math.max(step,guardStep);
      gl.uniform1i(uLayer,3);
      gl.uniform1f(uStep,guards/guardStep);
      gl.bindVertexArray(furVaos[guards-1]);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,8,Math.ceil(coatCount/guards));
    }
    if(whiskerVao){
      gl.uniform1i(uLayer,2);
      gl.bindVertexArray(whiskerVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,18,instanceCount-coatCount);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }
  function frame(bearing:number,actionInset=0,followWalk=false) {
    const width=gl.drawingBufferWidth,height=gl.drawingBufferHeight;
    yaw=bearing;
    follow=followWalk;
    const top=actionInset>0?.04:0,bottom=Math.min(.40,actionInset);
    previewHeight=1-top-bottom;
    previewOffset=bottom-top;
    walkInset=Math.min(.13,Math.max(0,2*(bottom-.15)));
    aspect=width/(height*previewHeight);
    previous=-1;
    gl.viewport(0,0,width,height);
  }
  function release(){
    gl.useProgram(null);
    gl.bindVertexArray(null);
    room?.release();
    for(const {vao} of parts)gl.deleteVertexArray(vao);
    for(const vao of furVaos)gl.deleteVertexArray(vao);
    gl.deleteVertexArray(whiskerVao);
    gl.deleteTexture(atlas);
    for(const b of buffers)gl.deleteBuffer(b);
    for(const texture of textures.values())gl.deleteTexture(texture);
    gl.deleteProgram(animal);
    gl.deleteProgram(shade);
  }
  return {draw,frame,release};
}
