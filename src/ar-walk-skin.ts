// The imported rigs stop at the ball of the shoulder. Continue the
// glide up the flank to the blade under the coat. Work in bind space
// for the skin, the short coat and the guard hairs together.
export const walkingSkin=`
uniform vec4 stridePose[4];
uniform float strideWeight;
// Inverse transpose of the local displacement gradient for lighting.
// Tilt the rooted fibres with the underlying surface as it changes.
void deform(inout vec3 p,inout vec3 n,inout vec3 fibre,vec3 motion,float amount,vec3 grad){
  n-=grad*(dot(n,motion)/max(.4,1.+dot(grad,motion)));
  fibre+=motion*dot(grad,fibre);
  p+=motion*amount;
}
void loadSurface(inout vec3 p,inout vec3 n,inout vec3 fibre){
  if(strideWeight<=0.||p.y<.103)return;
  bool fore=p.z>0.,rac=species==1,cat=species==2;
  float side=sign(p.x);
  float span=rac?.092:cat?.09:.214;
  if(abs(p.x)<.12*span)return;
  vec4 phase=stridePose[(fore?0:2)+(side<0.?1:0)];
  float reach=phase.x,bearing=phase.y,swing=phase.z,lag=phase.w;
  vec2 pivot=fore?(rac?vec2(.253,.119):cat?vec2(.368,.135):vec2(.456,.150)):
                  (rac?vec2(.253,-.122):cat?vec2(.346,-.145):vec2(.432,-.291));
  vec2 radius=fore?(rac?vec2(.133,.105):cat?vec2(.165,.121):vec2(.277,.136)):
                   (rac?vec2(.149,.119):cat?vec2(.155,.132):vec2(.31,.208));
  // The scapular spine slopes backwards from the shoulder joint. Its
  // upper end lags the forward reach; the outer thigh rolls oppositely.
  float tilt=fore?(rac?.30:cat?.29:.20):-.13;
  float y=(p.y-pivot.x)/radius.x;
  float z=(p.z-pivot.y+tilt*(p.y-pivot.x))/radius.y;
  float x=(abs(p.x)/span-.12)/.64;
  float u=max(0.,1.-y*y-z*z);
  if(u==0.)return;
  float t=min(x,1.);
  float sideMask=t*t*(3.-2.*t);
  float envelope=u*u*sideMask;
  vec3 gradient=vec3(u*u*6.*t*(1.-t)*side/(.64*span),
    -4.*u*sideMask*(y/radius.x+tilt*z/radius.y),-4.*u*sideMask*z/radius.y);
  float advance=fore?(rac?.016:cat?.019:.025):(rac?.009:cat?.013:.018);
  float rise=fore?(rac?.009:cat?.012:.011):(rac?.005:cat?.006:.008);
  float volume=fore?(rac?.0075:cat?.008:.009):(rac?.006:cat?.005:.010);
  vec3 motion=vec3(side*volume*(bearing-.37*swing+.16*lag),
    rise*(bearing+.28*swing-.26*reach),advance*(.74*reach+.26*lag));
  deform(p,n,fibre,motion,envelope,gradient);
  // The dorsal border of the loaded scapula rolls up under the fur.
  // Let the ridge travel with the blade and flatten as the paw unloads.
  if(fore&&y>-.5){
    float width=rac?.065:cat?.086:.109;
    float sweep=(z*radius.y-.011*lag)/width;
    float k=max(0.,1.-sweep*sweep);
    float height=smoothstep(-.5,.40,y);
    float t2=clamp((y+.5)/.90,0.,1.);
    float dh=6.*t2*(1.-t2)/(.90*radius.x);
    float dk=-4.*sweep*k/width;
    vec3 incline=gradient*height*k*k+
      envelope*vec3(0.,k*k*dh+tilt*height*dk,height*dk);
    float strength=.83*bearing+.31*swing+.15*reach-.17*lag;
    vec3 ridge=vec3(.65*side,1.,-.12)*strength*(rac?.011:cat?.006:.014);
    deform(p,n,fibre,ridge,envelope*height*k*k,incline);
  }
}
`;

