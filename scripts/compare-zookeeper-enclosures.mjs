import {readFile, writeFile} from 'node:fs/promises';
import {dirname, relative, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {contains, validRing} from '../public/demo/map-boundary-geometry.js';

// Reads a GET enclosures response on stdin. The report stays outside the visitor bundle.
const {values} = parseArgs({options:{report:{type:'string'}}});
const demo = new URL('../public/demo/', import.meta.url);
const map = JSON.parse(await readFile(new URL('map-boundaries.json', demo), 'utf8'));
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const response = JSON.parse(Buffer.concat(chunks).toString('utf8').trim());
const source = response.data?.items ?? response.data;
if (response.ok !== true || !Array.isArray(source)) throw new Error('Expected ZooKeeper enclosure list');

function normalizedRing(points) {
  let parsed = points;
  if (typeof points === 'string') {
    try { parsed = JSON.parse(points); } catch { return []; }
  }
  if (!Array.isArray(parsed)) return [];
  const ring = parsed.map(point => [point?.x ?? point?.lng, point?.y ?? point?.lat]);
  // The ZooKeeper map editor can repeat the initial vertex to close the polygon.
  if (ring.length > 1 && ring.at(-1).every((n, axis) => n === ring[0][axis])) ring.pop();
  return validRing(ring) ? ring : [];
}

function bounds(ring) {
  const xs = ring.map(point => point[0]);
  const ys = ring.map(point => point[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function area(ring) {
  return Math.abs(ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    return sum + x * ny - nx * y;
  }, 0)) / 2;
}

// Diagnostic IoU on the common normalized canvas, sampled over the intersection box.
// The score does not establish that the plans or the objects share an identity.
function overlap(a, b) {
  const aa = bounds(a), bb = bounds(b);
  const x = Math.max(aa[0], bb[0]), y = Math.max(aa[1], bb[1]);
  const width = Math.min(aa[2], bb[2]) - x, height = Math.min(aa[3], bb[3]) - y;
  if (width <= 0 || height <= 0) return 0;
  const samples = 100;
  let hits = 0;
  for (let iy = 0; iy < samples; iy++) {
    for (let ix = 0; ix < samples; ix++) {
      const p = [x + width * (ix + .5) / samples, y + height * (iy + .5) / samples];
      if (contains(a, p) && contains(b, p)) hits++;
    }
  }
  const intersection = width * height * hits / (samples * samples);
  return Math.min(1, intersection / (area(a) + area(b) - intersection));
}

const rows = source.map(item => {
  const label = String(item.label ?? '').trim().slice(0, 100);
  const ring = normalizedRing(item.points);
  const number = label.match(/^(?:вольер\s*)?№?\s*(\d{1,3}(?:[.,]\d{1,2})?)$/iu)?.[1]?.replace(',', '.');
  const candidates = Object.entries(map.enclosures).map(([key, outline]) => ({
    key, score:ring.length ? overlap(ring, outline) : 0,
    sameNumber:Boolean(number && key.split('/')[1] === number),
  })).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
  return {id:String(item.id), label, ring, candidates:candidates.filter(candidate => candidate.sameNumber || candidate.score > 0)};
});

for (const row of rows) {
  const top = row.candidates[0];
  const same = row.candidates.filter(candidate => candidate.sameNumber);
  console.log(JSON.stringify({
    id:row.id, vertices:row.ring.length, sameNumber:same.map(item => item.key),
    best:top?.score ? top.key : null, overlapPercent:Math.round((top?.score || 0) * 100),
    numberAndPositionAgree:Boolean(top?.score && top.sameNumber),
  }));
}
if (values.report) {
  const {renderEnclosureReview} = await import('./render-enclosure-review.mjs');
  const image = fileURLToPath(new URL('assets/park-survey.webp', demo));
  const imageHref = relative(dirname(resolve(values.report)), image).split(sep).join('/');
  await writeFile(values.report, renderEnclosureReview({rows, map, imageHref}));
}
