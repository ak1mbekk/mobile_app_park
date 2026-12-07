const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { createContext, runInContext } = require('node:vm');

const source = readFileSync(join(__dirname, '../public/demo/guide-data.js'), 'utf8');
const appPage = new URL('https://localhost/demo/index.html');
const apiOrigin = 'https://guide.example';
const snapshotUrl = `${apiOrigin}/demo/guide-publication.json`;
const catalogueUrl = `${apiOrigin}/demo/catalogue.json`;
const localCatalogue = [{ slug: 'karakal', name: 'Каракал', category: 'Кошачьи', description: 'Встроенное описание' }];
const phpCatalogue = [{ ...localCatalogue[0], description: 'Описание из PHP' }];
const localMap = { revision: 1 };

function phpMarker() {
  return new Response(null, { status: 404, headers: { 'x-park-guide-source': 'php-catalogue' } });
}

function nativeClient(remoteFetch, { deleteCached } = {}) {
  const requests = [];
  const document = new EventTarget();
  const window = Object.assign(new EventTarget(), { parkGuideConfig: { mode: 'api', origin: apiOrigin } });
  const bundled = new Map([
    [new URL('catalogue.json', appPage).href, localCatalogue],
    [new URL('map-alignment.json', appPage).href, localMap],
  ]);
  const cacheEntries = new Map();
  const storage = new Map();
  const context = createContext({
    URL, Event, EventTarget, CustomEvent, AbortController, setTimeout, clearTimeout,
    setInterval() {}, document, window, location: appPage,
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    caches: {
      async open() {
        return {
          match: async input => cacheEntries.get(String(input))?.clone(),
          put: async (input, response) => cacheEntries.set(String(input), response.clone()),
          delete: deleteCached ?? (async input => cacheEntries.delete(String(input))),
        };
      },
    },
    async fetch(input, options) {
      const url = new URL(input, appPage);
      requests.push({ url: url.href, credentials: options?.credentials, redirect: options?.redirect });
      if (url.origin !== appPage.origin) return remoteFetch(url.href);
      assert.ok(bundled.has(url.href), `Unexpected bundled resource ${url.href}`);
      return Response.json(bundled.get(url.href));
    },
  });
  runInContext(source, context, { filename: 'guide-data.js' });
  const guide = window.parkGuideData;
  const changes = { catalogue: 0, publication: 0 };
  document.addEventListener('parkcataloguechanged', () => changes.catalogue++);
  guide.subscribe(() => changes.publication++);
  return { guide, requests, changes };
}

test('native startup uses bundled data until PHP discovery and refreshes the catalogue by ETag', { timeout: 5000 }, async () => {
  let answerProbe;
  let marker = new Promise(resolve => { answerProbe = resolve; });
  let rows = phpCatalogue;
  let etag = '"php-v1"';
  const { guide, requests, changes } = nativeClient(url => {
    if (url === snapshotUrl) return marker ?? phpMarker();
    assert.equal(url, catalogueUrl);
    return Response.json(rows, { headers: { etag } });
  });

  assert.equal(await guide.ready, null);
  assert.deepEqual(await guide.load('catalogue.json'), localCatalogue);
  assert.deepEqual(await guide.load('map-alignment.json'), localMap);
  assert.equal(guide.live, false);
  assert.equal(guide.phpCatalogue, false);

  const initialRefresh = guide.refresh();
  answerProbe(phpMarker());
  await initialRefresh;
  assert.deepEqual(await guide.load('catalogue.json'), phpCatalogue);
  assert.deepEqual(await guide.load('map-alignment.json'), localMap);
  assert.equal(guide.current, null);
  assert.equal(guide.live, false);
  assert.equal(guide.phpCatalogue, true);
  assert.deepEqual(changes, { catalogue: 1, publication: 0 });
  assert.deepEqual(requests.filter(request => request.url.startsWith(apiOrigin)), [
    { url: snapshotUrl, credentials: 'omit', redirect: 'error' },
    { url: catalogueUrl, credentials: 'omit', redirect: 'error' },
  ]);

  marker = null;
  await guide.refresh();
  assert.deepEqual(changes, { catalogue: 1, publication: 0 });

  // The server restores the bundled description when the published PHP record opts out.
  rows = localCatalogue;
  etag = '"bundled"';
  await guide.refresh();
  assert.deepEqual(await guide.load('catalogue.json'), localCatalogue);
  assert.deepEqual(changes, { catalogue: 2, publication: 0 });
});

test('a complete publication supersedes the PHP catalogue and survives a network failure', async () => {
  const full = {
    animals: [{ ...localCatalogue[0], description: 'Описание из полной выгрузки' }],
    places: [{ zone: 1, id: '36' }],
    mapAlignment: { revision: 2 }, enclosures: {}, visitorPaths: {}, feedings: {},
  };
  let snapshot = phpMarker;
  const { guide, requests, changes } = nativeClient(url => url === snapshotUrl
    ? snapshot()
    : Response.json(phpCatalogue, { headers: { etag: '"php"' } }));
  await guide.ready;
  await guide.refresh();
  assert.deepEqual(await guide.load('catalogue.json'), phpCatalogue);

  snapshot = () => Response.json(full, { headers: { etag: '"full"' } });
  await guide.refresh();
  assert.equal(guide.live, true);
  assert.equal(guide.phpCatalogue, false);
  assert.equal((await guide.load('catalogue.json'))[0].description, full.animals[0].description);
  assert.equal((await guide.load('map-alignment.json')).revision, full.mapAlignment.revision);
  assert.deepEqual(changes, { catalogue: 1, publication: 1 });
  assert.equal(requests.filter(request => request.url === catalogueUrl).length, 1);

  snapshot = () => { throw new Error('Offline'); };
  await guide.refresh();
  assert.equal(guide.live, true);
  assert.equal((await guide.load('catalogue.json'))[0].description, full.animals[0].description);
  assert.deepEqual(changes, { catalogue: 1, publication: 1 });
});

test('a failed PHP request falls back to the bundled catalogue', async () => {
  let offline = false;
  const { guide, changes } = nativeClient(url => {
    if (url === snapshotUrl) return phpMarker();
    if (offline) throw new Error('Offline');
    return Response.json(phpCatalogue, { headers: { etag: '"php"' } });
  });
  await guide.ready;
  await guide.refresh();
  assert.deepEqual(await guide.load('catalogue.json'), phpCatalogue);

  offline = true;
  await guide.refresh();
  assert.deepEqual(await guide.load('catalogue.json'), localCatalogue);
  assert.deepEqual(await guide.load('map-alignment.json'), localMap);
  assert.equal(guide.live, false);
  assert.equal(guide.phpCatalogue, false);
  assert.deepEqual(changes, { catalogue: 2, publication: 0 });
});

test('a cache deletion error does not discard a valid PHP catalogue', async () => {
  const deletions = [];
  const { guide, changes } = nativeClient(url => url === snapshotUrl
    ? phpMarker()
    : Response.json(phpCatalogue), {
    async deleteCached(input) {
      deletions.push(String(input));
      throw new DOMException('Cannot delete cached publication', 'InvalidStateError');
    },
  });
  await guide.ready;
  await guide.refresh();
  assert.deepEqual(deletions, [snapshotUrl]);
  assert.deepEqual(await guide.load('catalogue.json'), phpCatalogue);
  assert.equal(guide.live, false);
  assert.deepEqual(changes, { catalogue: 1, publication: 0 });
});

test('outline requests accept bounded responses for known enclosures in PHP mode', async t => {
  const { loadEnclosureOutlines } = await import('../public/demo/map-data.js');
  const { raster } = await import('../public/demo/map-boundary-geometry.js');
  const original = [[.1, .1], [.2, .1], [.1, .2]];
  const changed = [[.11, .11], [.21, .11], [.11, .21]];
  const base = { raster, enclosures: { '1/36': original, '2/36': original } };
  const source = { phpCatalogue: true, current: null, apiUrl: path => new URL(path, apiOrigin) };
  globalThis.window = { parkGuideData: source };
  t.after(() => { delete globalThis.window; });
  let response = () => Response.json({ raster, enclosures: {
    '1/36': changed, '2/36': [[0, 0], [1, 1], [1, 1]], '1/9999': changed,
  } });
  const request = t.mock.method(globalThis, 'fetch', async () => response());
  const { signal } = new AbortController();

  assert.deepEqual(await loadEnclosureOutlines(base, signal), { '1/36': changed });
  assert.deepEqual(base.enclosures['1/36'], original);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url.href, `${apiOrigin}/api/v1/enclosure-outlines`);
  assert.deepEqual(options, { cache: 'no-store', credentials: 'omit', redirect: 'error', signal });

  response = () => new Response(' '.repeat(400 * 1024), { headers: { 'content-type': 'application/json' } });
  assert.equal(await loadEnclosureOutlines(base, signal), null);
  response = () => new Response(null, { status: 404 });
  assert.equal(await loadEnclosureOutlines(base, signal), null);

  source.phpCatalogue = false;
  assert.equal(await loadEnclosureOutlines(base, signal), null);
  source.phpCatalogue = true;
  source.current = {};
  assert.equal(await loadEnclosureOutlines(base, signal), null);
  assert.equal(request.mock.callCount(), 3);
});
