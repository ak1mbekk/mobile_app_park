const metresPerMinute = 70;
const turnAngle = Math.PI * 43 / 180;
const length = ([x,y],[u,v]) => Math.hypot(u-x,v-y);

function distanceToSegment([x,y],[a,b],[c,d]) {
  const dx = c-a, dy = d-b;
  const squared = dx*dx + dy*dy;
  const t = squared ? Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/squared)) : 0;
  return Math.hypot(x-a-t*dx,y-b-t*dy);
}

export function walkingGuidance(points, scale, metres, arrived) {
  const minutes = Math.max(1,Math.ceil(metres/metresPerMinute));
  if (arrived) return {minutes:0,turns:[],cue:{id:'arrival',direction:'arrive',metres:0}};

  // Simplify bends for instructions only. The line and distances use the full route.
  const keep = new Set([0,points.length-1]);
  const pending = [[0,points.length-1]];
  while (pending.length) {
    const [start,end] = pending.pop();
    let distance = 3/scale, farthest = -1;
    for (let i=start+1;i<end;i++) {
      const gap = distanceToSegment(points[i],points[start],points[end]);
      if (gap > distance) { distance = gap; farthest = i; }
    }
    if (farthest < 0) continue;
    keep.add(farthest);
    pending.push([start,farthest],[farthest,end]);
  }
  const vertices = [...keep].sort((a,b) => a-b);
  const distances = [0];
  for (let i=1;i<points.length;i++) distances.push(distances[i-1]+length(points[i-1],points[i])*scale);
  const turns = [];
  for (let i=1;i<vertices.length-1;i++) {
    const index = vertices[i];
    const [x,y] = points[index];
    const [a,b] = points[vertices[i-1]];
    const [c,d] = points[vertices[i+1]];
    const cross = (x-a)*(d-y)-(y-b)*(c-x); // Raster Y increases downwards.
    const dot = (x-a)*(c-x)+(y-b)*(d-y);
    if (Math.abs(Math.atan2(cross,dot)) < turnAngle) continue;
    const direction = cross > 0 ? 'right' : 'left';
    const step = {id:points[index].join(',')+':'+direction,direction,metres:Math.round(distances[index])};
    if (step.metres < 4 || (turns.length && step.metres-turns.at(-1).metres < 9)) continue;
    turns.push(step);
  }
  return {minutes,turns,cue:turns[0] ?? {id:'straight',direction:'straight',metres}};
}

const directionName = {left:'налево', right:'направо'};

export function cueText(cue, atExit = false) {
  if (cue.direction === 'arrive') return atExit ? 'Вы у выхода.' : 'Вы рядом с местом.';
  if (cue.direction === 'straight') return 'Прямо ' + cue.metres + ' м.';
  const direction = directionName[cue.direction];
  return cue.metres <= 12 ? 'Поверните ' + direction + '.' : 'Через ' + cue.metres + ' м · поворот ' + direction;
}

export function turnText(turn) {
  return 'Через ' + turn.metres + ' м от старта · поворот ' + directionName[turn.direction];
}

export function voiceCue(cue) {
  const {direction,metres,id} = cue;
  if (direction === 'arrive') return {key:id,file:'arrive'};
  if (direction === 'straight') return metres >= 20
    ? {key:id,distance:metres} : {key:id,file:'straight'};
  if (metres <= 12) return {key:id+':turn',file:direction};
  const file = direction+'-ahead';
  return metres <= 28 ? {key:id+':ahead',file} : {key:id+':distance',distance:metres,file};
}
