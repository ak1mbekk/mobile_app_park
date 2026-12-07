const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, readFile, rm, rmdir, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const binary = process.argv[2];
const demo = resolve(process.argv[3] || resolve(__dirname, '../public/demo'));
const key = 'fixture-read-key';
const origin = 'https://localhost';
const privateMarker = 'PRIVATE_FIXTURE_ONLY';
const caracalText = 'У каракала подвижные уши. Проверьте, как он прислушивается.';
const raccoonText = 'Енот рассматривает корм и берёт его передними лапами.';

function animal(id, publicTitle, websiteMetaDescription, override) {
  return {
    id, publicTitle, websiteMetaDescription, showOnWebsite: 1, deceasedAt: null,
    veterinaryNotes: privateMarker, privateLocation: privateMarker, ...override,
  };
}

async function fixture() {
  const state = { items: [], enclosures: null, requests: [], errors: [] };
  const server = createServer((request, response) => {
    try {
      assert.equal(request.method, 'GET');
      assert.equal(request.headers['x-api-key'], key);
      const { pathname, searchParams } = new URL(request.url, 'http://127.0.0.1');
      assert.equal(pathname, '/reader.php');
      if (state.unavailable) {
        response.writeHead(503).end();
        return;
      }
      if (state.enclosures && searchParams.get('action') === 'enclosures') {
        assert.deepEqual([...searchParams.keys()], ['action']);
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ ok: true, data: state.enclosures }));
        return;
      }
      assert.deepEqual([...searchParams.keys()].sort(), ['action', 'aliveOnly', 'excludePhoto', 'limit', 'offset']);
      assert.equal(searchParams.get('action'), 'animals');
      assert.equal(searchParams.get('aliveOnly'), '1');
      assert.equal(searchParams.get('excludePhoto'), '1');
      assert.equal(searchParams.get('limit'), '200');
      const offset = Number(searchParams.get('offset'));
      assert.ok(offset === 0 || offset === 200);
      state.requests.push({ count: state.items.length, offset });
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ ok: true, data: { items: state.items.slice(offset, offset + 200), total: state.items.length } }));
    } catch (error) {
      state.errors.push(error);
      response.writeHead(400).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { state, server, url: `http://127.0.0.1:${server.address().port}/reader.php` };
}

function envForFixture(upstream) {
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    ['path', 'systemroot', 'windir', 'tmp', 'temp', 'tmpdir'].includes(name.toLowerCase())));
  return {
    ...inherited,
    PARK_GUIDE_ADDR: '127.0.0.1:0',
    PARK_GUIDE_DEMO_DIR: demo,
    PARK_GUIDE_WEBVIEW_ORIGINS: origin,
    PARK_GUIDE_ZOOKEEPER_PHP_URL: upstream,
    PARK_GUIDE_ZOOKEEPER_READ_KEY: key,
  };
}

async function waitForAddress(child) {
  let log = '';
  const stop = AbortSignal.timeout(12000);
  const describeExit = () => `The fixture guide server exited (${child.exitCode ?? child.signalCode ?? 'unknown'})`;
  return new Promise((resolve, reject) => {
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      log = (log + chunk).slice(-4096);
      const match = log.match(/listening on (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) resolve(match[1]);
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error(describeExit())));
    stop.addEventListener('abort', () => reject(new Error('The fixture guide server did not start')), { once: true });
  });
}

async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'close', { signal: AbortSignal.timeout(5000) });
  child.kill();
  await exited;
}

async function checkGuide(upstream, check, config = {}) {
  const child = spawn(resolve(binary), [], { env: { ...envForFixture(upstream), ...config }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stderr.resume();
  try {
    return await check(await waitForAddress(child));
  } finally {
    await stopChild(child);
  }
}

function endpoint(base, route, headers) {
  const url = new URL(route, base);
  assert.equal(url.origin, base, 'The fixture never follows resources outside its guide server');
  return fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(3000) });
}

async function healthy(base, count) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const response = await endpoint(base, '/api/health');
    assert.equal(response.status, 200);
    const health = await response.json();
    assert.equal(health.source, 'park-files');
    const source = health.zookeeperAnimals;
    if (source?.state === 'fresh' && source.publishedCount === count) {
      assert.equal(health.status, 'ok');
      return;
    }
    await delay(100);
  }
  throw new Error(`The PHP refresh did not publish ${count} descriptions`);
}

async function snapshot(base) {
  const manifestResponse = await endpoint(base, '/api/v1/guide', { Origin: origin });
  assert.equal(manifestResponse.status, 200);
  assert.equal(manifestResponse.headers.get('access-control-allow-origin'), origin);
  const manifest = await manifestResponse.json();
  const entry = manifest.resources.find(resource => resource.id === 'animals');
  assert.ok(entry);
  const response = await endpoint(base, entry.href, { Origin: origin });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), origin);
  const bytes = Buffer.from(await response.arrayBuffer());
  const etag = response.headers.get('etag');
  assert.equal(entry.version, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(entry.bytes, bytes.length);
  assert.equal(etag, `"${entry.version}"`);
  const unchanged = await endpoint(base, '/demo/catalogue.json', { 'If-None-Match': etag });
  assert.equal(unchanged.status, 304);
  const manifestUnchanged = await endpoint(base, '/api/v1/guide', { 'If-None-Match': manifestResponse.headers.get('etag') });
  assert.equal(manifestUnchanged.status, 304);
  return { manifest, entry, bytes, animals: JSON.parse(bytes) };
}

async function checkBundledMap(base) {
  const browser = await chromium.launch({ executablePath: process.env.BROWSER_EXE || undefined, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
    await page.goto(base + '/demo/index.html#species/karakal');
    await page.waitForFunction(text => {
      const description = document.getElementById('species-description');
      return description.textContent === text && !description.hidden;
    }, caracalText);
    await page.locator('#species-place').click();
    await page.waitForURL('**/map.html#map/1/40.2/animal/karakal');
    await page.locator('#map .map-result').getByRole('heading', { name: 'Каракал', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

async function checkSpeciesMove(upstream, state) {
  const slug = 'evropeyskaya-lan';
  const settingsDir = await mkdtemp(resolve(tmpdir(), 'park-guide-species-test-'));
  const configPath = resolve(settingsDir, 'locations.json');
  // These two rings and all internal IDs are synthetic. They never reach the live ZooKeeper.
  const pens = [
    {visitorPlace:'2/3',zookeeperId:901,expectedLabel:'3',reference:[[.41,.93],[.44,.93],[.44,.96],[.41,.96]]},
    {visitorPlace:'2/10',zookeeperId:910,expectedLabel:'10',reference:[[.52,.93],[.55,.93],[.55,.96],[.52,.96]]},
  ];
  const rule = {slug,publishSpeciesLocations:true,allowPartial:true,taxonomySpecies:'Dama dama',kind:'Лань',memberIds:[101,102]};
  const config = {PARK_GUIDE_ZOOKEEPER_SPECIES_LOCATIONS:configPath};
  const makeDeer = (id,lng) => animal(id,'',privateMarker,{
    kind:rule.kind,taxonomySpecies:rule.taxonomySpecies,showOnWebsite:0,coords:{lng,lat:.945},
  });
  let browser;
  const errors = [];
  try {
    await writeFile(configPath, JSON.stringify({raster:'enclosures-2064x2369',species:[rule],enclosures:pens}));
    state.enclosures = pens.map(pen=>({id:pen.zookeeperId,label:pen.expectedLabel,points:pen.reference.map(([x,y])=>({x,y}))}));
    state.items = [makeDeer(101,.425),makeDeer(102,.535)];
    browser = await chromium.launch({executablePath:process.env.BROWSER_EXE || undefined,headless:true});
    const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',
      permissions:['geolocation'],geolocation:{latitude:53.08844,longitude:26.01960,accuracy:5}});
    const card = await context.newPage();
    const map = await context.newPage();
    for (const page of [card,map]) page.on('pageerror',error=>errors.push(error.message));

    async function readLocations(base, ids, partial = false) {
      const deadline = Date.now()+12000;
      while (Date.now()<deadline) {
        const response = await endpoint(base,'/api/v1/species-locations',{Origin:origin});
        if (response.status===200) {
          assert.equal(response.headers.get('access-control-allow-origin'),origin);
          const expected = ids.map(id=>({zone:2,id}));
          const payload = await response.json();
          const listed = partial ? payload.observed : payload.locations;
          assert.deepEqual(Object.keys(payload).sort(),partial ? ['locations','observed'] : ['locations']);
          assert.deepEqual(Object.keys(listed),[slug]);
          assert.deepEqual(listed[slug].sort((a,b)=>Number(a.id)-Number(b.id)),expected);
          if (partial) assert.deepEqual(payload.locations,{});
          const health = await (await endpoint(base,'/api/health')).json();
          assert.equal(health.status,'ok');
          const status = health.zookeeperSpeciesLocations;
          assert.equal(status.state,'fresh');
          assert.equal(status.coverage,partial ? 'partial' : 'complete');
          assert.equal(status.configuredSpeciesCount,1);
          assert.equal(status.lastSuccessfulSyncAtUnixSeconds,Number(response.headers.get('x-park-guide-locations-checked-at')));
          assert.equal(status.lastError,null);
          const unchanged = await endpoint(base,'/api/v1/species-locations',{'If-None-Match':response.headers.get('etag')});
          assert.equal(unchanged.status,304);
          return;
        }
        await delay(100);
      }
      throw new Error('Species-location fixture did not publish');
    }

    // Keep the mobile pages open across two Rust startups on the same origin. Each
    // startup performs its real GET refresh without shortening the production poll.
    const url = await checkGuide(upstream, async base=>{
      await readLocations(base,['3','10']);
      await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
      await card.bringToFront();
      await card.goto(base+'/demo/index.html#species/'+slug);
      await card.waitForFunction(()=>document.querySelectorAll('#other-enclosures button').length===2 &&
        window.parkGuideData.speciesLocations?.['evropeyskaya-lan']?.length===2);
      await map.bringToFront();
      await map.goto(base+'/demo/map.html#map/2/3/animal/'+slug);
      await map.locator('.place-info h1,.place-info h2,.place-info h3').first().waitFor();
      await map.getByText('Место показано на схеме. В этой зоне пока нет подтверждённых гостевых дорожек.',{exact:true}).waitFor();
      assert.equal(await map.getByRole('button',{name:'Проложить маршрут',exact:true}).count(),0);
      return base;
    },config);
    state.items[0] = makeDeer(101,.535);
    await checkGuide(upstream,async base=>{
      assert.equal(base,url);
      await readLocations(base,['10']);
      await map.evaluate(()=>window.parkGuideData.refresh());
      await map.waitForURL('**/map.html#map/2/10/animal/'+slug);
      assert.equal(await map.locator('.guest-route-line').count(),0);
      await card.bringToFront();
      await card.evaluate(()=>window.parkGuideData.refresh());
      await card.locator('#species-place:visible').waitFor();
      assert.equal(await card.locator('#species-place').getAttribute('data-go'),'map/2/10/animal/'+slug);
      assert.equal(await card.locator('#other-enclosures button').count(),0);
    },{...config,PARK_GUIDE_ADDR:new URL(url).host});
    // One animal still has a confirmed place. The other one's missing position
    // must not remove the other printed location from the visitor's card.
    state.items[0].coords = null;
    await checkGuide(upstream,async base=>{
      await readLocations(base,['10'],true);
      await card.bringToFront();
      await card.evaluate(()=>window.parkGuideData.refresh());
      await card.waitForFunction(()=>document.querySelectorAll('#other-enclosures button').length===2);
      const routes = await card.locator('#other-enclosures button').evaluateAll(elements=>elements.map(el=>el.dataset.go));
      assert.deepEqual(routes,['map/2/3/animal/'+slug,'map/2/10/animal/'+slug]);
    },{...config,PARK_GUIDE_ADDR:new URL(url).host});
    assert.deepEqual(errors,[]);
    console.log('Verified two fallow deer via Rust and read-only PHP: both pens, transfer to 2/10, and plan fallback for the animal with missing coordinates.');
  } finally {
    await browser?.close();
    await rm(configPath,{force:true});
    await rmdir(settingsDir);
    state.enclosures = null;
  }
}

async function run() {
  assert.ok(binary, 'Usage: node scripts/check-guide-php-catalogue.cjs <park-guide-server binary> [demo directory]');
  const baseline = await readFile(resolve(demo, 'catalogue.json'));
  const originalAnimals = JSON.parse(baseline);
  const { state, server, url } = await fixture();
  try {
    // Rust tests cover refreshes in one process. A fresh process per fixture keeps this check independent of the production poll interval.
    const initial = await checkGuide(url, async base => {
      await healthy(base, 0);
      const blank = await snapshot(base);
      assert.deepEqual(blank.bytes, baseline);
      return blank;
    });

    const published = animal(1, '  КАРАКАЛ  ', caracalText);
    const raccoon = animal(201, 'Енот-Полоскун', raccoonText);
    const ignored = [
      animal(2, 'Лама', privateMarker, { showOnWebsite: 0 }),
      animal(3, 'Капибара', privateMarker, { deceasedAt: '2025-01-01' }),
      animal(4, 'Неизвестный вид из теста', privateMarker),
      animal(5, 'Филин', `<b>${privateMarker}</b>`),
      ...Array.from({ length: 195 }, (_, i) => animal(i + 6, 'Непубличное животное', privateMarker, { showOnWebsite: 0 })),
    ];
    state.items = [published, ...ignored, raccoon];
    const expanded = await checkGuide(url, async base => {
      await healthy(base, 3);
      const enriched = await snapshot(base);
      const expected = structuredClone(originalAnimals);
      expected.find(animal => animal.slug === 'karakal').description = caracalText;
      expected.find(animal => animal.slug === 'enot-poloskun').description = raccoonText;
      assert.deepEqual(enriched.animals, expected);
      assert.ok(!enriched.bytes.includes(privateMarker));
      assert.deepEqual(state.requests.filter(item => item.count === 201).slice(0, 2).map(item => item.offset), [0, 200]);
      assert.notEqual(enriched.entry.version, initial.entry.version);
      const unchangedResources = manifest => manifest.resources.filter(resource => resource.id !== 'animals');
      assert.deepEqual(unchangedResources(enriched.manifest), unchangedResources(initial.manifest));
      assert.equal((await endpoint(base, initial.entry.href)).status, 409);

      const discovery = await endpoint(base, '/demo/guide-publication.json', { Origin: origin });
      assert.equal(discovery.status, 404);
      assert.equal(discovery.headers.get('x-park-guide-source'), 'php-catalogue');
      assert.equal(discovery.headers.get('access-control-allow-origin'), origin);
      await checkBundledMap(base);
      return enriched;
    });

    state.items = [{ ...published, showOnWebsite: 0 }, ...ignored];
    await checkGuide(url, async base => {
      await healthy(base, 1);
      assert.deepEqual((await snapshot(base)).bytes, baseline);
      assert.equal((await endpoint(base, expanded.entry.href)).status, 409);
    });

    state.items = [];
    await checkGuide(url, async base => {
      await healthy(base, 0);
      assert.deepEqual((await snapshot(base)).bytes, baseline);
    });
    await checkSpeciesMove(url, state);
    state.unavailable = true;
    await checkGuide(url, async base => {
      const deadline = Date.now()+12000;
      while (Date.now()<deadline) {
        const response = await endpoint(base,'/api/health');
        assert.equal(response.status,200);
        const health = await response.json();
        if (health.zookeeperAnimals.lastError === 'http-status') {
          assert.equal(health.status,'degraded');
          assert.equal(health.zookeeperAnimals.state,'unavailable');
          assert.deepEqual((await snapshot(base)).bytes,baseline);
          return;
        }
        await delay(100);
      }
      throw new Error('PHP outage did not reach health');
    });
    assert.deepEqual(state.errors, []);
    console.log('PHP pagination, field allowlist, unpublish and removal, empty data, versioned responses and bundled map passed.');
  } finally {
    const closed = once(server, 'close');
    server.close();
    await closed;
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
