import { setTransport } from './park-transfer.js';

const text = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 160;
const pair = (point,x,y) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
  Math.abs(point[0]) <= x && Math.abs(point[1]) <= y;
const geo = point => pair(point,180,90);
const equals = (first,second) => first[0] === second[0] && first[1] === second[1];
const geoLine = (line,min,max) => Array.isArray(line) && line.length >= min && line.length <= max && line.every(geo);
const time = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const points = (list,id) => Array.isArray(list) && list.length === 2 && list.every((point,index) =>
  point?.zone === index + 1 && point.id === id && text(point.name) && geo(point.geo) &&
  (point.detail === undefined || text(point.detail)));

export function validTransport(data) {
  if (data?.schema !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 1 ||
      !points(data.parkings,'guest-parking') || !points(data.stops,'park-shuttle-stop')) return false;
  if (!data.stops.every(stop => stop.approach === undefined ||
      (pair(stop.approach?.join,2064,2369) && stop.approach.join.every(n => n >= 0) &&
       geoLine(stop.approach.via,0,64)))) return false;
  if (data.parkings.some(point => point.approach !== undefined)) return false;
  const [first,second] = data.parkings.map(point => point.geo);
  const road = (line,from,to) => geoLine(line,2,512) && equals(line[0],from) && equals(line.at(-1),to);
  const rows = data.departures;
  return road(data.roads?.[1],first,second) && road(data.roads?.[2],second,first) &&
    Array.isArray(rows) && rows.length <= 24 && [1,2].every(zone => rows.filter(row => row?.zone === zone).length === 1) &&
    rows.every(row => text(row?.stop) && (row.zone === undefined || [1,2].includes(row.zone)) &&
      Array.isArray(row.times) && row.times.length <= 48 && row.times.every(time));
}

export function watchTransport(onChange) {
  const url = window.parkGuideData.apiUrl('/api/v1/transport');
  if (!url) return;
  const key = 'park-guide-transport:' + url.origin;
  let revision = 0;
  let pending;
  function apply(data) {
    revision = data.revision;
    setTransport({
      ...data,
      parkings:data.parkings.map(point => ({...point,service:'Парковка'})),
      stops:data.stops.map(point => ({...point,service:'Остановка автобуса'})),
    });
  }
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (validTransport(saved)) apply(saved);
  } catch {}

  async function load() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(),3500);
    try {
      const response = await fetch(url,{cache:'no-cache',credentials:'omit',redirect:'error',signal:controller.signal});
      if (!response.ok) return;
      const data = await response.json();
      if (!validTransport(data) || data.revision <= revision) return;
      try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (validTransport(saved) && saved.revision > data.revision) {
          if (saved.revision > revision) { apply(saved); onChange(); }
          return;
        }
        localStorage.setItem(key,JSON.stringify(data));
      } catch {}
      apply(data);
      onChange();
    } finally { clearTimeout(timer); }
  }
  function refresh() {
    if (!pending && navigator.onLine && !document.hidden) {
      pending = load().catch(() => {}).finally(() => { pending = undefined; });
    }
  }
  window.addEventListener('online',refresh);
  window.addEventListener('pageshow',refresh);
  document.addEventListener('visibilitychange',refresh);
  setInterval(refresh,60000);
  refresh();
}
