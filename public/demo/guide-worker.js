importScripts('audio-stops.js');

const cacheName = 'animal-park-map:zoo-guide194';
const photoCacheName = 'animal-park-map:guide-photos-v1';
const guideCachePrefix = 'animal-park-map:zoo-guide';
const base = new URL(self.registration.scope);
// The visitor build replaces these paths with the same immutable URLs used by the AR page.
const arPageAssets = ['ar-animals.css','guide-history.js','ar-facts-motion.js','ar-raccoon.js','ar-encounter.js','ar-animals.js'];
const shell = [
  'ar-animals.html',...arPageAssets,
  'assets/ar/raccoon.glb','assets/ar/raccoon-standing.webp','assets/ar/paper-deer-reference.png',
  'assets/ar/encounter-poster.png','assets/ar/encounter-hand.webp',
  'assets/ar/raccoon-thumb.webp','assets/ar/caracal-thumb.webp','assets/ar/capybara-thumb.webp',
  'assets/ar/caracal.glb','assets/ar/caracal-portrait.webp','assets/ar/caracal-1.webp','assets/ar/caracal-2.webp','assets/ar/caracal-3.webp','assets/ar/caracal-4.webp','assets/ar/caracal-patch.webp',
  'assets/ar/capybara.glb','assets/ar/capybara-float.webp','assets/ar/capybara-swim.webp','assets/ar/capybara-patch.webp',
  'assets/ar/capybara-1.webp','assets/ar/capybara-2.webp','assets/ar/capybara-3.webp','assets/ar/capybara-4.webp',
  'assets/ar/tracker-patch.webp','assets/ar/trail-woods.webp',
  'assets/ar/raccoon-hello.webp','assets/ar/raccoon-love.webp','assets/ar/raccoon-sleep.webp','assets/ar/raccoon-walk.webp',
  'assets/ar/raccoon-laugh.webp','assets/ar/raccoon-what.webp','assets/ar/raccoon-not-me.webp',
  'assets/ar/raccoon-morning.webp','assets/ar/raccoon-running.webp','assets/ar/raccoon-where.webp',
  'assets/ar/caracal-hello.webp','assets/ar/caracal-love.webp','assets/ar/caracal-sleep.webp','assets/ar/caracal-walk.webp',
  'assets/ar/caracal-slyshal.webp','assets/ar/caracal-osuzhdayu.webp','assets/ar/caracal-denyak-net.webp',
  'assets/ar/caracal-ya-vsyo.webp','assets/ar/caracal-shlyopnu.webp','assets/ar/caracal-pon.webp',
  'assets/ar/capybara-hello.webp','assets/ar/capybara-love.webp','assets/ar/capybara-sleep.webp','assets/ar/capybara-walk.webp',
  'assets/ar/capybara-mne-po-kayfu.webp','assets/ar/capybara-kapibardak.webp','assets/ar/capybara-uzhe-lechu.webp',
  'assets/ar/capybara-ya-v-resurse.webp','assets/ar/capybara-popodrobnee.webp','assets/ar/capybara-reshaem-vopros.webp',
  'assets/ar/raccoon-tracks.webp','assets/ar/raccoon-water.webp','assets/ar/raccoon-mask.webp','assets/ar/raccoon-food.webp',
  'audio-stops.js','audio-guide.js','guide-theme.js','guide-entry.js','guide-screen.js','map-tab-start.js','guide-config.js','guide-data.js','guide-audio-updates.js','guide-transport.js',
  'assets/species/alpaka.webp','assets/species/oslyi.webp','assets/species/burskaya-koza.webp',
  'assets/species/bactrian-camel.jpg','assets/species/lamancha-goat.jpg',
  'assets/species/evropeyskaya-lan.webp','assets/species/vatusi.webp','assets/lemur.webp','assets/tamarin.webp',
  'map.html','guide-ui.css','assets/caracal.webp','assets/species/filin.webp','assets/species/lama.webp','base.css','park-home.css','park-home.js','home-gallery.js','guide-history.js','guide-tab-motion.js','park-schedule.js','feeding-model.js','catalog-window.js','catalog.js','feedings.js','feedings.css',
  'feeding-programme.json','catalogue.json','species-facts.json','map-resident-species.json','vendor/park-menu/menu.css','guide-shell.css','catalog-editorial.css',
  'assets/species/kinkazhu.webp','assets/species/belyij-aist.webp','assets/species/indijskij-dikobraz.webp',
  'assets/species/nosuxa.webp','assets/species/surikatyi.webp',
  'assets/capybara.webp','assets/raccoon.webp','assets/bison.webp','assets/park-wordmark.webp','assets/park-search-raccoon.webp',
  'assets/park-map-card.webp','assets/park-visit-tickets.webp','assets/park-dock-raccoon.webp',
  'assets/park-search-raccoon-winter.webp','assets/park-dock-raccoon-winter.webp',
  'index.html','guide.webmanifest','visitor.css','map-app.css','map-layout.css','map-app-shell.js','places.js','map-projection.js',
  'park-map.js','map-data.js','guide-landscape.js','guide-offline.js','vendor/leaflet/leaflet.css',
  'vendor/leaflet/leaflet.js','vendor/maplibre/maplibre-gl.css','vendor/maplibre/maplibre-gl.js',
  'vendor/ibm-plex-sans/IBMPlexSans.ttf','assets/park-landscape.geojson',
  'assets/park-favicon.png','assets/park-touch-icon.png','map-alignment.json','map-boundaries.json',
  'map-boundary-geometry.js','map-guest-paths.json','map-guest-geometry.js','map-walk-guidance.js','map-walk-voice.js','map-heading.js','park-transfer.js','map-transfer-panel.js',
  'assets/navigation/left-ahead.mp3','assets/navigation/right-ahead.mp3','assets/navigation/left.mp3',
  'assets/navigation/right.mp3','assets/navigation/straight.mp3','assets/navigation/arrive.mp3',
  'assets/navigation/distances.json','assets/navigation/distances.mp3'
];

const isRecord = value => value && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.trim().length > 0;
const isZone = zone => zone === 1 || zone === 2;
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isTime = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
const isRevision = value => Number.isSafeInteger(value?.revision) && value.revision >= 0;
const isAnimalPhoto = path => /^assets\/(?:species\/)?[a-z0-9_-]+\.(?:webp|jpe?g|png)$/i.test(path);
const isPoint = (pair, width, height) => Array.isArray(pair) && pair.length === 2 &&
  pair.every(Number.isFinite) && pair[0] >= 0 && pair[0] <= width && pair[1] >= 0 && pair[1] <= height;
const isLine = (line, minimum, maximum, width, height) => Array.isArray(line) &&
  line.length >= minimum && line.length <= maximum && line.every(point => isPoint(point, width, height));
const isSchedule = rows => Array.isArray(rows) && new Set(rows.map(row => row?.id)).size === rows.length &&
  rows.every(row => isText(row?.id) && isZone(row.zone) && isText(row.place) && isText(row.name) &&
    isTime(row.start) && (row.end === undefined || (isTime(row.end) && row.end > row.start)) &&
    (row.status === undefined || ['published','cancelled'].includes(row.status)));
const guideData = {
  'map-resident-species.json': data => isRecord(data) && Object.values(data).every(row =>
    isRecord(row) && isText(row.name) && (row.photo === undefined || /^assets\/species\/[\w.-]+\.(?:jpg|webp|png)$/.test(row.photo))),
  'catalogue.json': data => Array.isArray(data) && data.length > 0 &&
    data.every(item => isText(item?.slug) && isText(item.name) && isText(item.category)),
  'species-facts.json': data => isRecord(data) && Object.keys(data).length > 0 &&
    Object.entries(data).every(([slug, facts]) => isText(slug) && isRecord(facts) && isText(facts.description) &&
      (facts.habitat === undefined || isText(facts.habitat)) && (facts.diet === undefined || isText(facts.diet))),
  'feeding-programme.json': data => isDate(data?.verifiedOn) && isSchedule(data.daily) &&
    isRecord(data.byDate) && Object.entries(data.byDate).every(([date, rows]) => isDate(date) && isSchedule(rows)),
  'map-alignment.json': data => data?.raster === 'enclosures-2064x2369' && isRevision(data) &&
    [data.centerX, data.centerY, data.scale, data.angle].every(Number.isFinite) && data.scale > 0 &&
    (data.animalPositions === undefined || (isRecord(data.animalPositions) &&
      Object.values(data.animalPositions).every(pair => isPoint(pair, 90, 180)))),
  'map-boundaries.json': data => data?.raster === 'enclosures-2064x2369' && isRevision(data) &&
    isRecord(data.enclosures) && Object.values(data.enclosures).every(line => isLine(line, 3, 128, 1, 1)) &&
    (data.segments === undefined || (isRecord(data.segments) &&
      Object.values(data.segments).every(line => isLine(line, 2, 128, 1, 1)))) &&
    (data.schematic === undefined || (Array.isArray(data.schematic) &&
      data.schematic.every(key => Object.hasOwn(data.enclosures, key)))),
  'map-guest-paths.json': data => isRevision(data) && Array.isArray(data.paths) && data.paths.length <= 256 &&
    new Set(data.paths.map(path => path?.id)).size === data.paths.length &&
    data.paths.every(path => isText(path?.id) && isZone(path.zone) && isText(path.name) &&
      ['plan','mapped','open','closed'].includes(path.status) && isLine(path.points, 2, 256, 2064, 2369)),
};

async function validResponse(response, validate) {
  if (!response?.ok || !validate) return response;
  try {
    if (validate(await response.clone().json())) return response;
  } catch {}
  return new Response(null, {status:503});
}

function imageResponse(response) {
  return response?.ok && response.headers.get('content-type')?.startsWith('image/') ? response : undefined;
}

async function keepDownloadedPhotos(previousCaches) {
  if (!previousCaches.length) return;
  const cache = await caches.open(cacheName);
  const catalogue = await cache.match(new URL('catalogue.json',base));
  if (!catalogue) return;
  const photos = await caches.open(photoCacheName);
  const old = await Promise.all(previousCaches.map(name => caches.open(name)));
  const paths = new Set((await catalogue.json()).map(animal => animal.thumbnail).filter(isAnimalPhoto));
  await Promise.all([...paths].map(async path => {
    if (shell.includes(path)) return;
    const url = new URL(path,base);
    if (await photos.match(url)) return;
    for (const previous of old) {
      const copy = imageResponse(await previous.match(url,{ignoreSearch:true}));
      if (copy) {
        await photos.put(url,copy);
        return;
      }
    }
  }));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    const shellRequests = [...new Set(shell)].filter(path => !Object.hasOwn(guideData, path))
      .map(path => new Request(new URL(path, base), {cache:'reload'}));
    await cache.addAll(shellRequests);
    await Promise.all(Object.entries(guideData).map(async ([path, validate]) => {
      const url = new URL(path, base);
      const response = await validResponse(await fetch(url, {cache:'no-cache'}), validate);
      if (!response.ok) throw new Error('Invalid guide data: ' + path);
      await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const {cacheName: audioCacheName, previousCacheName} = parkGuideAudio;
    let keepPrevious = false;
    if (keys.includes(previousCacheName)) {
      try {
        const previous = await caches.open(previousCacheName);
        const audioCache = await caches.open(audioCacheName);
        for (const path of parkGuideAudio.queue('1')) {
          const key = new URL(path, base);
          if (await audioCache.match(key)) continue;
          const saved = await previous.match(key, {ignoreSearch:true});
          if (saved) await audioCache.put(key, saved);
        }
      } catch {
        keepPrevious = true;
      }
    }
    const obsolete = keys.filter(key => key.startsWith(guideCachePrefix) && key !== cacheName
      && !(keepPrevious && key === previousCacheName));
    await keepDownloadedPhotos(obsolete).catch(() => {});
    await Promise.all(obsolete.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function refreshSavedCopy(request, response, name = cacheName) {
  if (!response?.ok) return;
  const copy = response.clone();
  const cache = await caches.open(name);
  await cache.put(request, copy);
}

async function audioRange(saved, range) {
  const bytes = await saved.arrayBuffer();
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  const first = match?.[1] ? Number(match[1]) : Math.max(0, bytes.byteLength - Number(match?.[2]));
  const last = match?.[1] && match[2] ? Math.min(Number(match[2]),bytes.byteLength-1) : bytes.byteLength-1;
  if (!match || !(match[1] || match[2]) || first > last) {
    return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+bytes.byteLength}});
  }
  return new Response(bytes.slice(first,last+1), {status:206,headers:{
    'Content-Type':'audio/mpeg','Accept-Ranges':'bytes','Content-Length':String(last-first+1),
    'Content-Range':'bytes '+first+'-'+last+'/'+bytes.byteLength
  }});
}

function savedCopy(request, path) {
  const key = path === '' && request.mode === 'navigate' ? new URL('index.html', base) : request;
  return caches.match(key, {cacheName, ignoreSearch:true}).catch(() => undefined);
}

async function requestOnline(request, validate, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await validResponse(await fetch(request, {signal:controller.signal}), validate);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

async function serveAudio(request, cuePath) {
  const {cacheName: audioCacheName, previousCacheName} = parkGuideAudio;
  const saved = cuePath ? await savedCopy(request,cuePath)
    : await caches.match(request, {cacheName:audioCacheName}).catch(() => undefined)
    ?? await caches.match(request, {cacheName:previousCacheName, ignoreSearch:true}).catch(() => undefined);
  if (!saved) return fetch(request);
  const range = request.headers.get('Range');
  return range ? audioRange(saved, range) : saved;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return;
  const path = url.pathname.slice(base.pathname.length);
  if (path.startsWith('assets/navigation/') && path.endsWith('.mp3') && shell.includes(path)) {
    event.respondWith(serveAudio(request,path));
    return;
  }
  if (/^assets\/audio\/[a-z0-9-]+\.mp3$/.test(path)) {
    event.respondWith(serveAudio(request));
    return;
  }
  const isPage = request.mode === 'navigate' && ['', 'index.html', 'map.html', 'ar-animals.html'].includes(path);
  const validate = Object.hasOwn(guideData, path) ? guideData[path] : undefined;
  // Links from the API manifest identify exact bytes, even after a data update.
  if (validate && url.searchParams.has('v')) return;
  const animalPhoto = isAnimalPhoto(path);
  // The download job checks and stores each response itself.
  if (animalPhoto && request.cache === 'reload') return;
  if (!isPage && !shell.includes(path) && !animalPhoto) return;

  const saved = savedCopy(request, path);
  if (validate && request.cache === 'force-cache') {
    event.respondWith(saved.then(async copy => copy ?? await requestOnline(request, validate, 8000) ?? Response.error()));
    return;
  }
  // Keep the pages and their styles from the same installed release. Park data refreshes separately.
  if (isPage || (!validate && !path.endsWith('.html') && shell.includes(path))) {
    event.respondWith(saved.then(async copy => copy ?? await requestOnline(request, undefined, 8000) ?? Response.error()));
    return;
  }
  if (animalPhoto) {
    const cachedPhoto = caches.match(request, {cacheName:photoCacheName, ignoreSearch:true})
      .catch(() => undefined).then(copy => imageResponse(copy) ?? saved.then(imageResponse));
    const network = cachedPhoto.then(copy => requestOnline(request, undefined, copy ? 1400 : 8000)).then(imageResponse);
    event.waitUntil(network.then(response => refreshSavedCopy(request, response, photoCacheName)).catch(() => {}));
    event.respondWith(cachedPhoto.then(copy => copy ?? network).then(photo => photo ?? Response.error()));
    return;
  }
  const network = saved.then(copy => requestOnline(request, validate, copy ? 1400 : 8000));
  if (validate) {
    event.waitUntil(network.then(response => refreshSavedCopy(request, response)).catch(() => {}));
  }
  event.respondWith(network.then(async response => response?.ok ? response : await saved ?? response ?? Response.error()));
});
