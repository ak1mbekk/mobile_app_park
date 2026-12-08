(() => {
  const fields = {
    'catalogue.json':'animals',
    'map-alignment.json':'mapAlignment',
    'map-boundaries.json':'enclosures',
    'map-guest-paths.json':'visitorPaths',
    'feeding-programme.json':'feedings',
  };
  const sourceKey = 'park-guide-publication-source';
  const config = window.parkGuideConfig;
  const remote = config?.mode === 'api';
  const bundled = config?.mode === 'bundled' || location.protocol === 'file:';
  const cacheKey = remote
    ? new URL('/demo/guide-publication.json', config.origin)
    : new URL('guide-publication.json', location.href);
  const locationsUrl = bundled ? null : new URL('/api/v1/species-locations', cacheKey);
  const locationsCacheKey = locationsUrl && 'park-guide-species-locations-v1:' + locationsUrl.origin;
  const locationsLifetime = 10 * 60 * 1000;
  const changes = new EventTarget();
  const preferSaved = remote || document.currentScript?.hasAttribute('data-prefer-saved');
  let current, version, pending, separateCatalogue;
  const rememberedLocations = savedLocations();
  let locationSnapshot = rememberedLocations?.snapshot ?? null;
  let locationsStatus = rememberedLocations?.status ?? 'bundled';
  let locationsExpiry = rememberedLocations?.expiresAt ?? 0;
  let phpLocations = false, locationRequest, expiryTimer;

  function checkedLocationMap(locations, isKnownEnclosure) {
    if (!locations || typeof locations !== 'object' || Array.isArray(locations)) return null;
    const entries = Object.entries(locations);
    if (entries.length > 512) return null;
    const result = [];
    for (const [slug, targets] of entries) {
      if (!/^[a-z0-9._()-]{1,120}$/.test(slug) || !Array.isArray(targets) || targets.length > 64) return null;
      const positions = new Map();
      for (const target of targets) {
        if (![1,2].includes(target?.zone) || typeof target.id !== 'string' ||
          !/^\d{1,3}(?:\.\d{1,2})?$/.test(target.id) || !isKnownEnclosure(target.zone, target.id)) return null;
        positions.set(target.zone + '/' + target.id, {zone:target.zone,id:target.id});
      }
      result.push([slug, [...positions].sort(([a],[b]) => a.localeCompare(b)).map(([,point]) => point)]);
    }
    return Object.fromEntries(result.sort(([a],[b]) => a.localeCompare(b)));
  }

  function checkedLocations(data, isKnownEnclosure = () => true) {
    const locations = checkedLocationMap(data?.locations,isKnownEnclosure);
    const observed = checkedLocationMap(data?.observed ?? {},isKnownEnclosure);
    if (!locations || !observed) return null;
    return {locations,observed:Object.fromEntries(Object.entries(observed)
      .filter(([slug,points]) => points.length && !Object.hasOwn(locations,slug)))};
  }

  function savedLocations() {
    if (!locationsCacheKey) return null;
    try {
      const saved = JSON.parse(localStorage.getItem(locationsCacheKey) ?? sessionStorage.getItem(locationsCacheKey));
      if (saved?.status === 'expired' || saved?.status === 'bundled') return {status:saved.status};
      const snapshot = checkedLocations(saved);
      if (!snapshot || !Number.isSafeInteger(saved.expiresAt) || saved.expiresAt <= locationsLifetime) return null;
      return {snapshot,status:'last-saved',expiresAt:saved.expiresAt};
    } catch { return null; }
  }

  function persistLocations(snapshot, expiresAt = 0) {
    try {
      localStorage.setItem(locationsCacheKey, JSON.stringify(snapshot ? {...snapshot,expiresAt} : {status:'bundled'}));
      sessionStorage.removeItem(locationsCacheKey);
    } catch {}
  }

  function scheduleLocationExpiry() {
    clearTimeout(expiryTimer);
    if (locationsStatus === 'confirmed') expiryTimer = setTimeout(expireLocations,Math.max(1,locationsExpiry - Date.now()));
  }

  function expireLocations() {
    const remaining = locationsExpiry - Date.now();
    if (locationsStatus === 'confirmed' && (remaining <= 0 || remaining > locationsLifetime)) rememberLocationFallback();
  }

  function commitLocations(next, status, expiresAt = 0, notify = true) {
    const changed = JSON.stringify(locationSnapshot) !== JSON.stringify(next) || locationsStatus !== status;
    if (changed) locationSnapshot = next;
    locationsStatus = status;
    locationsExpiry = expiresAt;
    scheduleLocationExpiry();
    if (changed && notify) document.dispatchEvent(new Event('parkspecieslocationschanged'));
  }

  async function locationResponse(response) {
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return null;
    const reader = response.body?.getReader();
    if (!reader) return null;
    const decoder = new TextDecoder();
    let bytes = 0, text = '';
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) return JSON.parse(text + decoder.decode());
        bytes += value.byteLength;
        if (bytes > 128 * 1024) {
          reader.cancel().catch(() => {});
          return null;
        }
        text += decoder.decode(value, {stream:true});
      }
    } finally { reader.releaseLock(); }
  }

  async function refreshSpeciesLocations() {
    const isKnownEnclosure = window.parkGuide?.isKnownEnclosure;
    if (!locationsUrl || !phpLocations || current !== null || !isKnownEnclosure || locationRequest ||
      document.hidden || !navigator.onLine) return;
    const controller = new AbortController();
    locationRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const response = await fetch(locationsUrl, {cache:'no-store', credentials:'omit', redirect:'error', signal:controller.signal});
      const next = response.status === 304 ? locationSnapshot : checkedLocations(await locationResponse(response), isKnownEnclosure);
      if (locationRequest !== controller || controller.signal.aborted || !phpLocations || current !== null) return;
      const checkedAt = Number(response.headers.get('x-park-guide-locations-checked-at')) * 1000;
      const expiresAt = Math.min(checkedAt,Date.now()) + locationsLifetime;
      if (response.status === 404) {
        persistLocations(null);
        commitLocations(null,'bundled');
      } else if (next && Number.isSafeInteger(checkedAt) && checkedAt > 0 && expiresAt > Date.now()) {
        const saved = savedLocations();
        if (saved?.snapshot && saved.expiresAt > expiresAt) {
          commitLocations(saved.snapshot,'last-saved',saved.expiresAt);
        } else {
          persistLocations(next,expiresAt);
          commitLocations(next,'confirmed',expiresAt);
        }
      } else {
        rememberLocationFallback();
      }
    } catch {
      // Retain the last checked places during a temporary request failure.
      if (locationRequest === controller && phpLocations && current === null) rememberLocationFallback();
    } finally {
      clearTimeout(timeout);
      if (locationRequest === controller) locationRequest = null;
    }
  }

  function rememberLocationFallback() {
    if (locationSnapshot) commitLocations(locationSnapshot,'last-saved',locationsExpiry);
  }

  function syncLocationSource(next) {
    if (next.data || next.mode === 'bundled') {
      phpLocations = false;
      locationRequest?.abort();
      locationRequest = null;
      if (locationsCacheKey) persistLocations(null);
      commitLocations(null,'bundled',0,!next.data);
    } else if (next.mode === 'php') {
      phpLocations = true;
      refreshSpeciesLocations();
    }
  }

  function source() {
    try { return localStorage.getItem(sourceKey); } catch { return null; }
  }

  function rememberSource(value) {
    try { localStorage.setItem(sourceKey, value); } catch {}
  }

  async function readSnapshot(response) {
    try {
      const text = await response.text();
      const data = JSON.parse(text);
      if (!Array.isArray(data?.animals) || !data.animals.length ||
          !Array.isArray(data.places) || !data.places.length ||
          !['mapAlignment','enclosures','visitorPaths','feedings'].every(field => data[field])) return null;
      return {data, version:response.headers.get('etag') || text};
    } catch { return null; }
  }

  const publicationCache = () => globalThis.caches?.open('animal-park-map:publication-v1').catch(() => null);

  async function savedPublication(cache) {
    const saved = await cache?.match(cacheKey).catch(() => null);
    return saved ? readSnapshot(saved) : null;
  }

  async function publication() {
    const cache = await publicationCache();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    let mode;
    try {
      const response = await fetch(cacheKey, {
        cache:'no-cache', credentials:'omit', redirect:'error', signal:controller.signal,
      });
      if (response.status === 404 && response.headers.get('x-park-guide-source') === 'php-catalogue') {
        mode = 'php';
        const catalogue = await fetch(new URL('catalogue.json', cacheKey), {
          cache:'no-cache', credentials:'omit', redirect:'error', signal:controller.signal,
        });
        if (catalogue.ok) {
          const tag = catalogue.headers.get('etag');
          if (separateCatalogue && tag && tag === version) {
            return {data:null, catalogue:separateCatalogue, version:tag, mode};
          }
          const rows = await catalogue.json();
          if (Array.isArray(rows) && rows.length && rows.every(row =>
            [row?.slug, row?.name, row?.category].every(value => typeof value === 'string' && value.trim()))) {
            if (!separateCatalogue) await cache?.delete(cacheKey).catch(() => {});
            rememberSource('bundled');
            return {data:null, catalogue:rows, version:tag, mode};
          }
        }
      } else if (response.status === 404) {
        mode = 'bundled';
      }
      if (response.status === 404 && !remote && source() !== 'zookeeper' && !current) {
        rememberSource('bundled');
      } else if (response.headers.get('content-type')?.includes('application/json')) {
        if (!remote) rememberSource('zookeeper');
        if (response.ok) {
          const next = await readSnapshot(response.clone());
          if (next) {
            if (next.version !== version) await cache?.put(cacheKey, response).catch(() => {});
            return next;
          }
        }
      }
    } catch {
      // The same fallback covers a disconnected network and an interrupted response body.
    } finally {
      clearTimeout(timer);
    }
    if (current) return {data:current,version};
    return await savedPublication(cache) || {data:!remote && source() === 'zookeeper' ? false : null, mode};
  }

  function accept(next) {
    const catalogueChanged = separateCatalogue !== next.catalogue;
    if (!catalogueChanged && ((next.data && current && next.version === version) || next.data === current)) {
      syncLocationSource(next);
      return current;
    }
    const started = current !== undefined;
    const previous = current;
    current = next.data;
    version = next.version;
    separateCatalogue = next.catalogue;
    syncLocationSource(next);
    if (started) {
      if (previous !== current) changes.dispatchEvent(new CustomEvent('publication',{detail:current}));
      else if (catalogueChanged) document.dispatchEvent(new Event('parkcataloguechanged'));
    }
    return current;
  }

  function refresh() {
    if (bundled) return Promise.resolve(null);
    if (pending) return pending;
    pending = publication().then(accept).finally(() => { pending = null; });
    return pending;
  }

  async function start() {
    const saved = await savedPublication(await publicationCache());
    if (current !== undefined) return current;
    if (pending) return pending;
    // A cold start still verifies the source before showing the park's data.
    const initial = saved || (remote || source() === 'bundled' ? {data:null} : null);
    if (!initial) return refresh();
    accept(initial);
    refresh();
    return current;
  }

  if (bundled) accept({data:null});
  const ready = preferSaved && !bundled ? start() : refresh();
  async function load(file, options) {
    if (current === undefined) await ready;
    if (current === false) throw new Error('Данные парка временно недоступны');
    if (current && Object.hasOwn(fields, file)) return current[fields[file]];
    if (file === 'catalogue.json' && separateCatalogue) return separateCatalogue;
    const response = await fetch(file, options);
    if (!response.ok) throw new Error('Не удалось загрузить данные парка');
    const data = await response.json();
    // The background catalogue request can finish during a cold bundled read.
    if (file === 'catalogue.json') return current?.animals ?? separateCatalogue ?? data;
    return data;
  }
  function subscribe(listener) {
    const handle = event => listener(event.detail);
    changes.addEventListener('publication', handle);
    return () => changes.removeEventListener('publication', handle);
  }
  window.parkGuideData = {
    ready, load, refresh, subscribe,
    apiUrl(path) { return bundled ? null : new URL(path, remote ? config.origin : location.origin); },
    get current() { return current; },
    get live() { return Boolean(current); },
    get phpCatalogue() { return Boolean(separateCatalogue); },
    get speciesLocations() { return current ? null : locationSnapshot?.locations ?? null; },
    get observedSpeciesLocations() { return current ? null : locationSnapshot?.observed ?? null; },
    get speciesLocationsStatus() { return current ? 'publication' : locationsStatus; },
  };

  function refreshWhenVisible() {
    expireLocations();
    if (!bundled && !document.hidden && navigator.onLine && current !== undefined) refresh();
  }
  // Carry over a snapshot saved in this tab by a previous version of the guide.
  if (rememberedLocations?.snapshot) {
    try {
      if (localStorage.getItem(locationsCacheKey) === null) persistLocations(locationSnapshot,locationsExpiry);
    } catch {}
  }
  document.addEventListener('visibilitychange', refreshWhenVisible);
  document.addEventListener('DOMContentLoaded', refreshSpeciesLocations, {once:true});
  window.addEventListener('focus', refreshWhenVisible);
  window.addEventListener('offline', rememberLocationFallback);
  window.addEventListener('online', refreshWhenVisible);
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    if (!bundled && current === null) {
      const saved = savedLocations();
      if (saved) commitLocations(saved.snapshot ?? null,saved.status,saved.expiresAt ?? 0);
    }
    refreshWhenVisible();
  });
  if (!bundled) setInterval(refreshWhenVisible, 60000);
})();
