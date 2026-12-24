// Ordered like the four Digits anchors: fore L/R, then hind L/R.
// Each palette maps bind positions directly to the current pose. In these
// assets +Z points along the toes, and rotation about +X curls them down.
const digitJoints = [
  [14,18,23,28], [31,19,36,24], [12,24,17,29],
];
// Vertical distance from Digits to the planted sole, in metres. The cat's
// hind pads are slightly above y=0 in bind space. Use the actual *posed*
// pad height of each side, not the height of the bind-space joint.
const padHeight = [
  [.0135,.0135,.0124,.0124], [.01937,.01937,.01982,.01991], [.021,.021,.021,.021],
];

function pawEase(lo:number,hi:number,v:number) {
  const x=Math.max(0,Math.min(1,(v-lo)/(hi-lo)));
  return x*x*(3-2*x);
}

// Four vec4s: additional curl in radians, spread, object grip, floor contact.
// Stateless, including clip blends, reverse playback and the resting pose.
export function pawMotion(species:number,palette:Float32Array,points:Float32Array,out:Float32Array) {
  const rac=species===1,cat=species===2;
  const joints=digitJoints[species-1],pads=padHeight[species-1];
  for(let i=0;i<4;i++){
    const front=i<2,b=joints[i]*16,t=b+(rac?0:16),a=i*3,o=i*4;
    const reach=rac?.037:cat?(front?.053:.049):(front?.079:.071);
    const heel=rac?(front?.026:.034):cat?.020:.039;
    const halfWidth=rac?.026:cat?.025:.063;
    const y=points[a+1];
    // Project the whole support patch onto Y. Account for the rear edge
    // when the toe rises, and the outer edge when a hand rolls inwards.
    const up=Math.abs(palette[t+5]),side=Math.abs(palette[t+1]),forward=palette[t+9];
    // The raccoon's round lateral palm sits above the square corner of
    // this envelope. During grasp it rolls onto the side rather than
    // balancing on that corner. Keep a conservative limit for bending.
    const hand=rac&&front;
    const floor=y-pads[i]*up-halfWidth*side+Math.min(reach*forward,-heel*up*forward);
    const clearance=hand?floor+side*up*(.007+heel*Math.max(0,forward)):floor;
    // The raccoon's heel is partly driven by HindFoot, and the pad of
    // a resting animal can still carry weight after Digits starts to rise.
    const planted=rac?.00195:.00085;
    const contact=1-pawEase(planted,.008,clearance);
    const lift=pawEase(planted,.027,clearance);
    // The wrist or hock rotates back on take-off and forward as the pad
    // reaches for the ground. It disambiguates similar heights on each arc.
    const release=pawEase(rac?-.33:-.14,rac?.33:.20,palette[b-16+9]);
    const swing=lift*(1-.66*release);
    let curl=(rac?.29:cat?.202:.137)*swing;
    let spread=1-(rac?.79:cat?.70:.58)*lift*(1-.32*release);
    let grip=0;
    if(front&&(rac||cat)&&clearance>planted){
      // Berry is authored at (0,0,.2) and Yarn at the origin. Both are
      // scaled almost to zero when hidden. The roll gate distinguishes a
      // turning hand from an ordinary high step past the same location.
      const k=(rac?38:41)*16,z=rac?.2:0;
      const size=Math.hypot(palette[k],palette[k+1],palette[k+2]);
      if(size>.001){
        const dx=palette[k+12]+z*palette[k+8]-points[a];
        const dy=palette[k+13]+z*palette[k+9]-y;
        const dz=palette[k+14]+z*palette[k+10]-points[a+2];
        let near:number;
        if(rac){
          near=1-pawEase(.049,.064,Math.hypot(dx,dy,dz));
        }else{
          // Yarn brushes the inside border of the front pad. The centre
          // of the paw remains several centimetres away even at impact.
          const x=i===0?-.0255:.0255;
          const px=dx-x*palette[b]+.007*palette[b+4]-.022*palette[b+8];
          const py=dy-x*palette[b+1]+.007*palette[b+5]-.022*palette[b+9];
          const pz=dz-x*palette[b+2]+.007*palette[b+6]-.022*palette[b+10];
          near=1-pawEase(.0535,.074,Math.hypot(px,py,pz));
        }
        grip=near*(1-contact)*pawEase(.001,.56,size)*(rac?pawEase(.24,.65,side):1);
      }
    }
    if(hand){
      const turn=pawEase(.26,.65,side)*(1-contact);
      // Keep the fingers rounded while releasing the shrinking apple.
      curl+=(.129-curl)*turn;
      curl+=(.192-.084*pawEase(.044,.12,y)-curl)*grip;
      spread+=(.49-spread)*turn;
      spread-=(.15-.08*pawEase(.044,.12,y))*grip;
    }else if(cat){
      curl+=(.161-curl)*grip;
      spread+=(.61-spread)*grip;
    }
    // Even rotating the entire reach, rather than only the distal portion,
    // must not spend more than the available distance to the floor.
    out[o]=Math.min(curl,Math.max(0,floor-planted)/(reach+.003));
    out[o+1]=spread;
    out[o+2]=grip;
    out[o+3]=contact;
  }
}

