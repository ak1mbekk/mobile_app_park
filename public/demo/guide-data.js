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
  const changes = new EventTarget();
  const preferSaved = remote || document.currentScript?.hasAttribute('data-prefer-saved');
  let current, version, pending;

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
    try {
      const response = await fetch(cacheKey, {
        cache:'no-cache', credentials:'omit', redirect:'error', signal:controller.signal,
      });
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
    return await savedPublication(cache) || {data:!remote && source() === 'zookeeper' ? false : null};
  }

  function accept(next) {
    if ((next.data && current && next.version === version) || next.data === current) return current;
    const started = current !== undefined;
    current = next.data;
    version = next.version;
    if (started) changes.dispatchEvent(new CustomEvent('publication',{detail:current}));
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
    const response = await fetch(file, options);
    if (!response.ok) throw new Error('Не удалось загрузить данные парка');
    return response.json();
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
  };

  function refreshWhenVisible() {
    if (!bundled && !document.hidden && navigator.onLine && current !== undefined) refresh();
  }
  document.addEventListener('visibilitychange', refreshWhenVisible);
  window.addEventListener('online', refreshWhenVisible);
  window.addEventListener('pageshow', event => { if (event.persisted) refreshWhenVisible(); });
  if (!bundled) setInterval(refreshWhenVisible, 60000);
})();
