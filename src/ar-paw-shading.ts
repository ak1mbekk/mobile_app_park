// The toes inherit the animated palm (and the cats' and capybaras'
// existing Toe tracks). Apply local joint rotations from tip to base,
// before skinning. The nail and the final phalanx remain rigidly linked.
export const flexion=`
layout(location=7) in vec4 fulcrum;
layout(location=8) in vec4 flex;
layout(location=9) in vec4 tissue;
uniform vec4 toes[4];
void hinge(inout vec3 p,inout vec3 n,vec2 pivot,float angle) {
  float c=cos(angle),s=sin(angle);
  mat2 r=mat2(c,s,-s,c);
  p.yz=pivot+r*(p.yz-pivot);
  n.yz=r*n.yz;
}
// The capybara's short fourth ray points across the palm.
void lateralDigit(inout vec3 p,inout vec3 n){
  float side=sign(p.x);
  if(p.z>0.&&p.z<.185&&abs(p.x)>.145){
    vec4 motion=toes[side>0.?0:1];
    float t=smoothstep(.145,.183,abs(p.x))*(1.-smoothstep(.169,.184,p.z));
    vec3 ray=vec3(p.z,p.y,p.x*side);
    vec3 axis=vec3(n.z,n.y,n.x*side);
    hinge(ray,axis,vec2(.015,.151),motion.x*.74*t);
    p=vec3(side*ray.z,ray.y,ray.x+.005*t*(1.-motion.y));
    n=vec3(axis.z*side,axis.y,axis.x);
  }
}
void articulate(inout vec3 p,inout vec3 n) {
  if(comb.x<.5)return;
  vec4 motion=toes[int(comb.x)-1];
  float t=flex.x;
  bool nail=flex.z>0.;
  float individual=fulcrum.w;
  float angle=motion.x*individual;
  float proximal=smoothstep(.00,.24,t);
  float middle=smoothstep(.205,.51,t);
  float distal=nail?1.:smoothstep(.565,.808,t);
  // Separate the rays under weight. During recovery the lateral digits
  // tuck towards the middle ones. Only open a cat claw on a grasp.
  float tuck=(1.-motion.y)*flex.y;
  p.x-=tuck*min(1.,t*1.14);
  if(nail&&species==2){
    p.z+=.0034*motion.z*flex.z;
    p.y-=.0011*motion.z*flex.z*flex.z;
  }
  float hook=species==1?.40:species==2?.27:.22;
  hinge(p,n,vec2(fulcrum.z,comb.w),angle*hook*distal);
  hinge(p,n,vec2(fulcrum.y,comb.z),angle*.38*middle);
  hinge(p,n,vec2(fulcrum.x,comb.y),angle*(.62-hook)*proximal);
  if(!nail){
    float pad=tissue.z*motion.w;
    p.y-=pad*(species==3?.00024:.000115);
  }
}
`;

// Fine grain in material coordinates. Fade relief smoothly before the
// frequency reaches the screen limit in the normal whole-animal view.
export const pawShading=`
vec3 footLight(vec3 lit,vec3 n,vec3 v,vec3 key,vec3 rim){
  bool cat=species==2,cap=species==3;
  vec3 q=bindPoint*1000.;
  bool fore=q.z>0.;
  float z=fore?(cap?188.53:cat?165.35:163.15):
    (cap?(q.x>0.?-380.35:-279.61):cat?-140.45:-125.35);
  float height=cap?55.:cat?43.:26.;
  float blend=smoothstep(z-(cap?24.:cat?17.:11.),z,q.z)*
    (1.-smoothstep(height,height+12.,q.y));
  float palm=0.;
  if(!cap){
    float x=abs(q.x)-(cat?(fore?55.5:58.6):(fore?63.:72.5));
    float dz=q.z-z;
    float outer=length(vec2(x/(cat?17.:16.),(dz+9.-.27*abs(x))/(cat?12.:10.)));
    float inner=length(vec2(x/10.,(dz+17.)/7.));
    palm=(1.-smoothstep(.88,1.06,outer))*smoothstep(.79,1.20,inner)*
      (1.-smoothstep(cat?3.9:2.2,cat?6.:4.8,q.y));
    blend=max(blend,palm);
  }
  blend=max(blend,hairLight.w);
  if(blend<.001)return lit;
  float t=hairLight.x;
  float valley=hairLight.w>0.?hairLight.y:1.;
  float cushion=max(palm,hairLight.z);
  float horn=groomUV.x;
  vec2 skin=vec2(q.x+.52*q.y,q.z+.42*q.y);
  float pixel=max(length(dFdx(q)),length(dFdy(q)));
  float fine=1.-smoothstep(.17,.95,pixel);
  float coarse=1.-smoothstep(.46,2.4,pixel);
  float patches=muzzleGrain(.59*skin)*coarse;
  float pores=muzzleGrain(3.12*skin+.44*patches)*fine;
  float tilt=q.x-.14*q.y-.067*q.z;
  float streak=muzzleGrain(vec2(tilt*4.3+.85*patches,.81*skin.y))*fine;
  float highlight=max(0.,dot(n,normalize(key+v)));
  float fresnel=pow(1.-clamp(dot(n,v),0.,1.),3.);
  float diffuse=max(0.,(dot(n,key)+.34)/1.34);
  float back=max(0.,dot(n,rim));
  float ambient=.49+.131*n.y;
  vec3 light=vec3(.95,.94,1.)*ambient+vec3(.91,.802,.682)*diffuse*diffuse+
             vec3(.54,.483,.41)*back*back;
  vec3 colour;
  float sheen;
  if(horn>0.){
    vec3 base=cat?vec3(.147,.092,.057):cap?vec3(.054,.039,.036):vec3(.053,.038,.03);
    vec3 end=cat?vec3(.72,.563,.39):cap?vec3(.185,.139,.11):vec3(.399,.296,.206);
    float wear=smoothstep(.39,.994,horn+.04*patches);
    colour=mix(base,end,wear*(cap?.79:.86));
    colour*=.87+.18*cushion+.54*streak+.18*patches+.16*pores;
    sheen=.112*pow(highlight,43.)+.037*pow(highlight,11.)+.036*fresnel;
    sheen*=1.+.45*streak;
  }else{
    float groove=skin.y+.42*patches-.46*q.y;
    float fold=cos(groove*(cap?3.13:6.16)+1.4*patches)*fine;
    float knuckle=1.-smoothstep(.027,.10,abs(t-.513));
    float bed=smoothstep(.67,.92,t);
    float toe=clamp(.65*t+.3,.0,1.);
    if(cat){
      colour=mix(vec3(.427,.158,.066),vec3(.56,.313,.165),toe+.24*patches);
      float fur=muzzleGrain(vec2(tilt*1.25,skin.y*.32));
      colour*=1.+.58*streak+.53*pores+.39*patches+.47*fur*coarse;
    }else{
      vec3 base=cap?vec3(.073,.045,.04):vec3(.013,.010,.011);
      vec3 distal=cap?vec3(.118,.079,.064):vec3(.058,.034,.028);
      colour=mix(base,distal,toe*.83);
      colour*=1.+.46*patches+.64*pores+(.065+.12*knuckle)*fold;
      colour*=1.-.19*knuckle-.25*bed;
    }
    vec3 pad=cat?vec3(.085,.044,.036):cap?vec3(.111,.071,.056):vec3(.065,.037,.032);
    colour=mix(colour,pad*(1.+.46*pores+.22*patches),smoothstep(.30,.73,cushion));
    sheen=cat?.011*pow(highlight,10.):(.022*pow(highlight,22.)+.007*pow(highlight,5.))*
          (1.+.67*pores+.44*patches);
    sheen+=fresnel*(cat?.045:.024)*(.44+.56*back);
  }
  float down=mix(.56,1.,smoothstep(.0,cap?.024:.013,world.y));
  vec3 result=(colour*light+vec3(1.,.89,.76)*sheen)*valley*down;
  return mix(lit,max(vec3(.001),result/(1.+.36*result)),blend);
}
`;

