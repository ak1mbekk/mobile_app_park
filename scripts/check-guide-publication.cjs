const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { mkdir, mkdtemp, readFile, rm, unlink, writeFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const demo = resolve(__dirname, '../public/demo');
const guideBinary = process.argv[2];
const testKey = 'fixture-read-key';
const privateText = 'private-test-vet-record';
const location = [26.0121, 53.0956];
const meal = {id:'caracal-feeding',zone:1,place:'40.2',name:'Кормление каракала',start:'16:00',species:'karakal'};

function resource(name) {
  return require(resolve(demo, name + '.json'));
}

async function listen(server) {
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  return server.address().port;
}

async function waitForHealth(base, child, state, status = 200, persistence, lastError) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline && child.exitCode === null && child.signalCode === null) {
    const response = await fetch(base + '/api/health', {signal:AbortSignal.timeout(1000)}).catch(() => null);
    const health = await response?.json().catch(() => null);
    if (response?.status === status && health?.source === 'zookeeper' && health.publication?.state === state &&
        (!persistence || health.publication.persistence === persistence) &&
        (lastError === undefined || health.publication.lastError === lastError)) return health;
    await delay(100);
  }
  const outcome = lastError === undefined ? '' : ' and lastError ' + lastError;
  throw new Error('The guide server did not report publication state ' + state + outcome);
}

function assertNoPublicationHealthHeaders(response) {
  assert.equal(response.headers.get('x-park-publication-state'),null);
  assert.equal(response.headers.get('x-park-publication-age-seconds'),null);
}

async function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child,'exit',{signal:AbortSignal.timeout(5000)});
  child.kill();
  await exited;
}

async function checkContentUpdates(browser, base, directory) {
  const publish = (...args) => execFileSync(process.execPath,[join(__dirname,'publish-guide-content.mjs'),directory,...args]);
  const transportUrl = base + '/api/v1/transport';
  const audioUrl = base + '/api/v1/audio';
  const asset = file => join(demo,'assets','audio',file + '.mp3');
  for (const page of ['index.html','map.html']) {
    const response = await fetch(base + '/demo/' + page);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self';/);
    assert.match(response.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  }
  assert.equal((await fetch(base + '/demo/family.js')).status, 404);
  publish('transport');
  publish('audio','caracal',asset('caracal'));
  const oldAudio = (await (await fetch(audioUrl)).json()).tracks[0];
  const origin = {Origin:'https://localhost'};
  for (const url of [transportUrl,audioUrl,audioUrl+'/'+oldAudio.sha256+'.mp3']) {
    const response = await fetch(url,{headers:origin});
    assert.equal(response.status,200);
    assert.equal(response.headers.get('access-control-allow-origin'),origin.Origin);
  }
  assert.equal((await fetch(audioUrl+'/private.mp3')).status,404);
  const recordingUrl = audioUrl + '/' + oldAudio.sha256 + '.mp3';
  const partial = await fetch(recordingUrl, {headers:{Range:'bytes=0-63'}});
  assert.equal(partial.status, 206);
  assert.equal(partial.headers.get('content-range'), `bytes 0-63/${oldAudio.bytes}`);
  assert.equal((await partial.arrayBuffer()).byteLength, 64);
  assert.match(partial.headers.get('cache-control'), /immutable/);

  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    const map = await context.newPage();
    await map.goto(base+'/demo/map.html#map/1/directions');
    await map.getByText('Расписание автобуса',{exact:true}).click();
    await map.locator('#shuttle-schedule time[datetime="16:45"]').waitFor();
    await map.waitForFunction(origin => Boolean(localStorage.getItem('park-guide-transport:' + origin)),base);
    const edited = await (await fetch(transportUrl)).json();
    edited.departures.find(row => row.zone === 2).times = ['17:10'];
    edited.stops[1].name = 'Остановка у лесной парковки';
    edited.stops[1].geo = [26.021133,53.092960];
    const draft = join(directory,'edited.json');
    await writeFile(draft,JSON.stringify(edited));
    publish('transport',draft);
    await map.evaluate(() => window.dispatchEvent(new Event('online')));
    await map.locator('#shuttle-schedule time[datetime="17:10"]').waitFor();
    assert.equal(await map.locator('#shuttle-schedule time[datetime="16:45"]').count(),0);
    await map.locator('.map-route-marker[data-marker="bus"]').getByText(edited.stops[1].name).click();
    await map.getByRole('heading',{name:edited.stops[1].name,exact:true}).waitFor();

    const page = await context.newPage();
    await page.goto(base+'/demo/index.html#species/karakal');
    const story = page.locator('#species-listen .guide-listen');
    const player = page.locator('.guide-player');
    const recordingReady = bytes => page.waitForFunction(size =>
      window.parkGuideAudioUpdates?.recording('caracal')?.size === size, bytes);
    await recordingReady(oldAudio.bytes);
    await story.click();
    await page.waitForFunction(() => document.querySelector('.guide-player audio').currentTime > .1);
    const active = await player.locator('audio').evaluate(audio => audio.currentSrc);
    assert(active.startsWith('blob:'));

    publish('audio','caracal',asset('alpaca'));
    const nextAudio = (await (await fetch(audioUrl)).json()).tracks[0];
    assert.notEqual(nextAudio.sha256,oldAudio.sha256);
    const replacement = '**/api/v1/audio/' + nextAudio.sha256 + '.mp3';
    await context.route(replacement,route => route.abort('failed'));
    await assert.rejects(page.evaluate(() => window.parkGuideAudioUpdates.refresh('1',new AbortController().signal,() => {})));
    await recordingReady(oldAudio.bytes);
    await context.unroute(replacement);
    await context.route(replacement,route => route.fulfill({contentType:'audio/mpeg',body:Buffer.alloc(nextAudio.bytes)}));
    assert.equal(await page.evaluate(() => window.parkGuideAudioUpdates.refresh('1',new AbortController().signal,() => {})),true);
    await recordingReady(oldAudio.bytes);
    await context.unroute(replacement);

    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await recordingReady(nextAudio.bytes);
    assert.equal(await player.locator('audio').evaluate(audio => audio.currentSrc),active);
    await player.getByRole('button',{name:'Закрыть плеер'}).click();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);
    await page.reload();
    await recordingReady(nextAudio.bytes);
    await story.click();
    await page.waitForFunction(() => document.querySelector('.guide-player audio').currentTime > .1);
    await map.bringToFront();
    await map.goto(base+'/demo/map.html#map/1/directions');
    await map.reload();
    const timetable = map.locator('#shuttle-schedule');
    await timetable.locator('summary').waitFor();
    if (await timetable.getAttribute('open') === null) await timetable.locator('summary').click();
    await map.locator('#shuttle-schedule time[datetime="17:10"]').waitFor();
    console.log('Live transport and versioned audio passed, including CORS, interrupted and corrupt MP3, active playback and offline reload.');
  } finally { await context.close(); }
}

async function checkNavigationRefresh(browser, base, publication) {
  const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.locationCalls = {start:0,stop:0};
      navigator.geolocation.watchPosition = update => {
        window.moveVisitor = ([longitude,latitude]) => update({coords:{longitude,latitude,accuracy:5}});
        return ++window.locationCalls.start;
      };
      navigator.geolocation.clearWatch = () => window.locationCalls.stop++;
    });
    let snapshot = structuredClone(publication);
    await page.route('**/guide-publication.json', route => route.fulfill({json:snapshot}));
    await page.route('**/guide-landscape.js', route => route.fulfill({contentType:'application/javascript',body:''}));
    await page.goto(base + '/demo/map.html#map/1/40.2');
    const heading = name => page.locator('.place-info').getByRole('heading',{name,exact:true});
    await heading(snapshot.places[0].name).waitFor();

    const start = [250,1350], finish = [400,1350], moved = [400,1400], bend = [250,1400];
    const [startGeo,finishGeo,movedGeo,bendGeo,forestGeo] = await page.evaluate(points => {
      const alignment = window.parkGuideData.current.mapAlignment;
      return points.map(pixel => {
        const {lng,lat} = parkProjection.crs.pointToLatLng(parkProjection.toWorld(alignment,...pixel),16);
        return [lng,lat];
      });
    }, [start,finish,moved,bend,[1056,2178]]);
    const refresh = async (name, edit) => {
      snapshot = structuredClone(snapshot);
      snapshot.places[0].name = name;
      edit(snapshot);
      await page.evaluate(() => window.parkGuideData.refresh());
      await heading(name).waitFor();
    };
    await refresh('Вольер у гостевой дорожки', data => {
      data.places[0].geo = finishGeo;
      data.places.push({zone:1,id:'start-place',name:'Начало прогулки',geo:startGeo,service:'Вход'});
      data.mapAlignment.animalPositions = {};
      data.mapAlignment.approaches = {};
      data.visitorPaths.paths = [
        {zone:1,id:'shortcut',status:'open',name:'Прямая дорожка',points:[start,finish]},
        {zone:1,id:'detour',status:'open',name:'Обход',points:[start,bend,moved,finish]},
      ];
    });
    const routeLine = page.locator('.leaflet-visitor-navigation-pane path[stroke="#215fce"]');
    const dot = page.locator('.leaflet-visitor-navigation-pane path[fill="#2871e2"]');
    const status = page.locator('.map-walk-status');
    const distance = async () => {
      const message = await status.innerText();
      assert.match(message,/^Пешком \d+ м$/);
      return Number(message.match(/\d+/)[0]);
    };
    const finishAction = page.getByRole('button',{name:'Завершить маршрут'});
    await page.getByRole('button',{name:'Проложить маршрут'}).click();
    await page.evaluate(geo => window.moveVisitor(geo),startGeo);
    await finishAction.waitFor();
    const firstDistance = await distance();
    const firstLine = await routeLine.getAttribute('d');
    const firstDot = await dot.getAttribute('d');

    await refresh('Вольер с обновлённым описанием', data => {
      data.animals[0].description = 'Новое описание.';
      data.feedings.daily[0].start = '16:10';
      data.visitorPaths.revision++;
      data.visitorPaths.paths[0].name = 'Обновлённое название дорожки';
    });
    await finishAction.waitFor();
    assert.equal(await distance(),firstDistance);
    assert.equal(await routeLine.getAttribute('d'),firstLine);
    assert.equal(await dot.getAttribute('d'),firstDot);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:1,stop:0});

    await refresh('Вольер после закрытия дорожки', data => { data.visitorPaths.paths[0].status = 'closed'; });
    const detourDistance = await distance();
    assert(detourDistance > firstDistance);
    assert.notEqual(await routeLine.getAttribute('d'),firstLine);
    await refresh('Вольер после переноса', data => { data.places[0].geo = movedGeo; });
    const movedDistance = await distance();
    assert(movedDistance < detourDistance);
    await page.evaluate(geo => window.moveVisitor(geo),bendGeo);
    assert.notEqual(await dot.getAttribute('d'),firstDot);
    assert(await distance() < movedDistance);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:1,stop:0});

    await finishAction.click();
    await page.getByRole('button',{name:/Откуда Моё местоположение/}).click();
    const picker = page.locator('#map-search');
    await picker.getByRole('searchbox').fill('Начало прогулки');
    await picker.getByRole('button',{name:'Начало прогулки',exact:true}).click();
    await finishAction.waitFor();
    assert.equal(await distance(),movedDistance);
    await refresh('Вольер у схематичной дорожки', data => { data.visitorPaths.paths[1].status = 'mapped'; });
    await page.getByRole('status').filter({
      hasText:'Маршрут остановлен. К месту назначения нет подтверждённой гостевой дорожки.',
    }).waitFor();
    assert(!await page.locator('.map-walk-note').isVisible());
    assert.equal(await routeLine.count(),0);
    await refresh('Вольер у подтверждённой дорожки', data => { data.visitorPaths.paths[1].status = 'open'; });
    await finishAction.waitFor();
    assert.equal(await distance(),movedDistance);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:1,stop:1});

    snapshot = structuredClone(snapshot);
    snapshot.places[0].species = [];
    snapshot.places.push(
      {zone:1,id:'unmapped-candidate',name:'Вольер без отметки',species:['karakal']},
      {zone:1,id:'new-enclosure',name:'Вольер № 601',geo:finishGeo,species:['karakal']}
    );
    await page.evaluate(() => window.parkGuideData.refresh());
    await page.waitForURL('**/map.html#map/1/new-enclosure/animal/karakal');
    await heading(snapshot.animals[0].name).waitFor();
    await page.locator('.map-walk-moved:visible').waitFor();
    assert(await distance() > movedDistance);
    assert.equal(await page.locator('.map-walk-origin strong').textContent(),'Начало прогулки');
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:1,stop:1});

    await page.getByRole('button',{name:/Откуда Начало прогулки/}).click();
    await picker.getByRole('button',{name:'Моё местоположение',exact:true}).click();
    await page.evaluate(geo => window.moveVisitor(geo),startGeo);
    await finishAction.waitFor();
    const newDistance = await distance();
    const newLine = await routeLine.getAttribute('d');

    snapshot = structuredClone(snapshot);
    snapshot.places.find(place=>place.id === 'new-enclosure').species = [];
    snapshot.places.find(place=>place.id === 'unmapped-candidate').species = [];
    snapshot.places[0].species = ['karakal'];
    await page.evaluate(() => window.parkGuideData.refresh());
    await page.waitForURL('**/map.html#map/1/40.2/animal/karakal');
    await page.locator('.map-walk-moved:visible').waitFor();
    assert(await distance() < newDistance);
    assert.notEqual(await routeLine.getAttribute('d'),newLine);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:2,stop:1});

    snapshot = structuredClone(snapshot);
    snapshot.places[0].species = [];
    snapshot.places.push(
      {zone:1,id:'exit',name:'Выход из парка',geo:bendGeo,service:'Выход'},
      {zone:2,id:'forest-enclosure',name:'Вольер в лесной зоне',geo:forestGeo,species:['karakal']}
    );
    snapshot.visitorPaths.paths.push({zone:2,id:'forest-walk',status:'open',name:'Тропа в лесной зоне',points:[[1050,2150],[1056,2178]]});
    await page.evaluate(() => window.parkGuideData.refresh());
    await page.waitForURL('**/map.html#map/1/exit');
    await page.getByText(/^До выхода · \d+ м$/).waitFor();
    await page.locator('.map-walk-moved:visible').waitFor();
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:2,stop:1});
    await page.evaluate(geo => window.moveVisitor(geo),bendGeo);
    await page.getByText('Вы у выхода.',{exact:true}).waitFor();
    assert.equal(await page.locator('.map-walk-onward').getAttribute('href'),'#map/1/directions/to/forest-enclosure/animal/karakal');

    snapshot = structuredClone(snapshot);
    snapshot.places.find(place=>place.id === 'forest-enclosure').species = [];
    await page.evaluate(() => window.parkGuideData.refresh());
    await page.getByText('Местоположение животного уточняется.',{exact:true}).waitFor();
    assert.equal(await routeLine.count(),0);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:2,stop:2});

    snapshot = structuredClone(snapshot);
    snapshot.animals.push({slug:'serval',name:'Сервал',category:'Млекопитающие'});
    snapshot.places[0].species = ['karakal','serval'];
    await page.evaluate(() => window.parkGuideData.refresh());
    await heading(snapshot.animals[0].name).waitFor();
    assert.equal(await routeLine.count(),0);
    await page.goto(base + '/demo/map.html#map/1/40.2');
    await heading(snapshot.places[0].name).waitFor();
    await page.getByRole('button',{name:'Проложить маршрут'}).click();
    const choices = page.getByRole('group',{name:'Выберите животное'});
    await choices.getByRole('button',{name:snapshot.animals[0].name,exact:true}).click();
    await page.waitForURL('**/map.html#map/1/40.2/animal/karakal');
    await heading(snapshot.animals[0].name).waitFor();
    const chooseOrigin = page.getByRole('button',{name:/Откуда Моё местоположение/});
    await chooseOrigin.waitFor();
    assert.equal(await routeLine.count(),0);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:2,stop:2});

    await chooseOrigin.click();
    await picker.getByRole('searchbox').fill('Начало прогулки');
    await picker.getByRole('button',{name:'Начало прогулки',exact:true}).click();
    await finishAction.waitFor();
    assert.equal(await routeLine.count(),1);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:2,stop:2});

    await page.getByRole('button',{name:/Откуда Начало прогулки/}).click();
    await picker.getByRole('button',{name:'Моё местоположение',exact:true}).click();
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:3,stop:2});
    await page.evaluate(geo => window.moveVisitor(geo),startGeo);
    await finishAction.waitFor();
    assert.equal(await routeLine.count(),1);

    snapshot = structuredClone(snapshot);
    snapshot.places[0].species = ['serval'];
    snapshot.places.push({zone:1,id:'enclosure-without-position',name:'Вольер № 602',species:['karakal']});
    await page.evaluate(() => window.parkGuideData.refresh());
    await page.waitForURL('**/map.html#map/1/enclosure-without-position/animal/karakal');
    await heading(snapshot.animals[0].name).waitFor();
    await page.getByText('Известна зона. Точное место пока не подтверждено.',{exact:true}).waitFor();
    assert.equal(await routeLine.count(),0);
    assert.equal(await finishAction.count(),0);
    assert.deepEqual(await page.evaluate(() => window.locationCalls),{start:3,stop:3});
    assert.deepEqual(errors,[]);
    console.log('Animal routes recalculate on publication changes, stop when the location is unknown, and support manual starts without GPS.');
  } finally {
    await context.close();
  }
}

(async () => {
  assert(guideBinary, 'Pass the Rust guide executable as the first argument');
  const snapshot = {
    animals:[{slug:'karakal', name:'Каракал из выгрузки', category:'Млекопитающие',
      description:'Описание из ZooKeeper.', thumbnail:'assets/caracal.webp', diagnosis:privateText}],
    places:[{zone:1,id:'40.2',legacyId:'caracal',name:'Вольер из выгрузки',geo:location,
      species:['karakal'],vetNotes:privateText}],
    mapAlignment:{...resource('map-alignment'), animalPositions:{'1/40.2':[53.07,25.98]}},
    enclosures:{raster:'enclosures-2064x2369',revision:1,enclosures:{}},
    visitorPaths:resource('map-guest-paths'),
    feedings:{verifiedOn:'2026-11-26', daily:[meal], byDate:{
      '2090-06-01':[{...meal,species:['unknown','karakal']}],
      '2090-06-02':[{...meal,species:['unknown']}],
    }},
    vetVisits:[{diagnosis:privateText}],
  };
  let reads = 0;
  let status = 200;
  let responseBody = snapshot;
  let responseGate;
  const upstream = createServer(async (request,response) => {
    if (request.method !== 'GET' || request.url !== '/visitor-publication' || request.headers['x-api-key'] !== testKey) {
      response.writeHead(403).end();
      return;
    }
    reads++;
    if (responseGate) await responseGate;
    response.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(responseBody));
  });
  const upstreamUrl = 'http://127.0.0.1:' + await listen(upstream);
  const reservation = createServer();
  const port = await listen(reservation);
  await new Promise(resolve => reservation.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const stateDir = await mkdtemp(join(tmpdir(),'park-guide-publication-'));
  const content = join(stateDir,'content');
  await mkdir(content);
  const savedPath = join(stateDir,'publication.json');
  const start = (directory = stateDir) => spawn(guideBinary,[],{windowsHide:true,stdio:['ignore','ignore','inherit'],env:{
    ...process.env, PARK_GUIDE_ADDR:'127.0.0.1:' + port, PARK_GUIDE_DEMO_DIR:demo,
    PARK_GUIDE_STATE_DIR:directory,
    PARK_GUIDE_CONTENT_DIR:content,
    PARK_GUIDE_ZOOKEEPER_EXPORT_URL:upstreamUrl + '/visitor-publication',
    PARK_GUIDE_ZOOKEEPER_READ_KEY:testKey,
    PARK_GUIDE_WEBVIEW_ORIGINS:'https://localhost,capacitor://localhost',
  }});
  let child = start();
  let browser;
  let testFailed = false;
  try {
    const healthy = await waitForHealth(base,child,'fresh',200,'ok',null);
    assert(Number.isInteger(healthy.publication.lastAttemptAtUnixSeconds));
    assert.equal(reads,1);
    const manifest = await (await fetch(base + '/api/v1/guide')).json();
    assert.deepEqual(manifest.resources.map(resource => resource.id),['publication']);
    for (const origin of ['https://localhost', 'capacitor://localhost', 'https://other.example']) {
      const snapshot = await fetch(base + manifest.resources[0].href, {headers:{origin}});
      assert.equal(snapshot.status,200);
      assert.equal(snapshot.headers.get('access-control-allow-origin'),origin.endsWith('://localhost') ? origin : null);
      if (origin.endsWith('://localhost')) assert.match(snapshot.headers.get('access-control-expose-headers'),/^etag$/i);
      await snapshot.body.cancel();
    }
    const publishedResponse = await fetch(base + manifest.resources[0].href);
    const etag = publishedResponse.headers.get('etag');
    assertNoPublicationHealthHeaders(publishedResponse);
    const published = await publishedResponse.text();
    assert(!published.includes(testKey) && !published.includes(privateText));
    const first = JSON.parse(published);
    const stored = await readFile(savedPath,'utf8');
    assert(!stored.includes(testKey) && !stored.includes(privateText) && !stored.includes(upstreamUrl));
    assert.deepEqual(JSON.parse(stored).publication,first);
    assert.equal(first.mapAlignment.animalPositions,undefined);
    assert.equal(first.feedings.daily[0].species,'karakal');
    assert.equal(first.feedings.byDate['2090-06-01'][0].species,'karakal');
    assert.equal(first.feedings.byDate['2090-06-02'][0].species,undefined);
    const catalogue = await (await fetch(base + '/demo/catalogue.json')).json();
    assert.equal(catalogue[0].description,'Описание из ZooKeeper.');
    const write = await fetch(base + '/__park/animal-marker',{method:'POST',body:'{}'});
    assert([404,405].includes(write.status));

    browser = await chromium.launch({executablePath:process.env.BROWSER_EXE});
    const context = await browser.newContext({viewport:{width:390,height:760}});
    const page = await context.newPage();
    const upstreamRequests = [];
    const requestsWithApiKey = [];
    function recordRequest(request) {
      if (request.url().startsWith(upstreamUrl)) upstreamRequests.push(request.url());
      if (Object.hasOwn(request.headers(), 'x-api-key')) requestsWithApiKey.push(request.url());
    }
    page.on('request', recordRequest);
    await page.goto(base + '/demo/index.html#species/karakal');
    await page.getByRole('heading',{name:'Каракал из выгрузки',exact:true}).waitFor();
    await page.getByText('Описание из ZooKeeper.',{exact:true}).waitFor();
    await page.getByRole('button',{name:'На карте',exact:true}).click();
    await page.waitForURL('**/map.html#map/1/40.2/animal/karakal');
    await page.locator('.place-info').getByRole('heading',{name:'Каракал из выгрузки',exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(() => window.parkGuide.places[0].geo),location);
    await page.goto(base + '/demo/map.html?edit=1#map/1/40.2');
    await page.locator('.place-info').getByRole('heading',{name:'Вольер из выгрузки',exact:true}).waitFor();
    assert.equal(await page.getByText(/Переместить метку|Изменить границу/).count(),0);
    assert.equal((await fetch(base + '/demo/align.html')).status, 404);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));

    const feeding = await context.newPage();
    feeding.on('request',recordRequest);
    await feeding.goto(base+'/demo/index.html#feed/caracal-feeding');
    await feeding.getByRole('heading',{name:meal.name,exact:true}).waitFor();
    await feeding.locator('.feeding-cover-photo img[src="assets/caracal.webp"]').waitFor();
    const times = await Promise.all([page,feeding].map(tab => tab.evaluate(() => performance.timeOrigin)));
    const second = structuredClone(first);
    second.animals[0].name = 'Каракал из обновления';
    second.places[0].name = 'Вольер из обновления';
    second.feedings.daily[0].name = 'Кормление из обновления';

    const reopened = await context.newPage();
    let finishRequest;
    const pausedResponse = new Promise(resolve => { finishRequest = resolve; });
    await reopened.route('**/guide-publication.json', async route => {
      await pausedResponse;
      await route.fulfill({json:second});
    });
    try {
      await reopened.goto(base + '/demo/map.html#map/1/40.2');
      await reopened.locator('.place-info').getByRole('heading',{name:'Вольер из выгрузки',exact:true}).waitFor({timeout:2500});
      finishRequest();
      await reopened.locator('.place-info').getByRole('heading',{name:'Вольер из обновления',exact:true}).waitFor();
    } finally {
      finishRequest();
      await reopened.close();
    }

    let refreshes = 0;
    let errorStatus;
    await context.route('**/guide-publication.json', route => {
      refreshes++;
      return errorStatus ? route.fulfill({status:errorStatus,json:{error:'unavailable'}}) : route.fulfill({json:second});
    });
    await feeding.evaluate(() => Promise.all([window.parkSchedule.load(),window.parkSchedule.load()]));
    assert.equal(refreshes,1);
    await feeding.getByRole('heading',{name:'Кормление из обновления',exact:true}).waitFor();
    await feeding.locator('.feeding-cover-photo img[src="assets/caracal.webp"]').waitFor();
    await page.bringToFront();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.locator('.place-info').getByRole('heading',{name:'Вольер из обновления',exact:true}).waitFor();
    assert.deepEqual(await Promise.all([page,feeding].map(tab => tab.evaluate(() => performance.timeOrigin))),times);
    for (const status of [503, 404]) {
      errorStatus = status;
      await feeding.evaluate(() => window.parkSchedule.load());
      await feeding.getByRole('heading',{name:'Кормление из обновления',exact:true}).waitFor();
      assert.equal(await feeding.evaluate(() => window.parkGuideData.live),true);
    }
    await context.unroute('**/guide-publication.json');
    let sentPartialBody = false;
    const hangingBody = createServer((request, response) => {
      response.writeHead(200, {'Content-Type':'application/json', 'Access-Control-Allow-Origin':base});
      response.write('{"animals":[');
      sentPartialBody = true;
    });
    const hangingPort = await listen(hangingBody);
    const publicationRoute = '**/guide-publication.json';
    await feeding.route(publicationRoute, route => route.continue({url:`http://127.0.0.1:${hangingPort}/hanging`}));
    try {
      const start = Date.now();
      const read = feeding.evaluate(async () => Boolean(await window.parkGuideData.refresh()));
      const timeout = AbortSignal.timeout(9000);
      const aborted = once(timeout,'abort').then(() => { throw Error('Publication request did not time out during the response body'); });
      assert.equal(await Promise.race([read, aborted]),true);
      assert(sentPartialBody && Date.now() - start >= 3000, 'The browser must reach the server and wait for the body deadline');
    } finally {
      await feeding.unroute(publicationRoute);
      hangingBody.closeAllConnections();
      await new Promise(resolve => hangingBody.close(resolve));
    }
    await context.setOffline(true);
    await feeding.reload();
    await feeding.getByRole('heading',{name:'Кормление из обновления',exact:true}).waitFor();
    await feeding.locator('.feeding-cover-photo img[src="assets/caracal.webp"]').waitFor();
    await page.goto(base + '/demo/index.html#species/karakal');
    await page.getByRole('heading',{name:'Каракал из обновления',exact:true}).waitFor();
    await page.getByRole('button',{name:'На карте',exact:true}).click();
    await page.locator('.place-info').getByRole('heading',{name:'Каракал из обновления',exact:true}).waitFor();
    assert.deepEqual(upstreamRequests,[]);
    assert.deepEqual(requestsWithApiKey,[]);
    console.log('ZooKeeper contract, WebView CORS, live refresh, HTTP failure, stalled response body and offline snapshot passed.');
    await checkNavigationRefresh(browser,base,second);
    await checkContentUpdates(browser,base,content);

    for (const [failedStatus, expectedError] of [[503, 'http-status'], [200, 'invalid-snapshot']]) {
      await stop(child);
      status = failedStatus;
      responseBody = {...snapshot, animals:[]};
      let releaseResponse;
      responseGate = new Promise(resolve => { releaseResponse = resolve; });
      const refresh = once(upstream, 'request', {signal:AbortSignal.timeout(6000)});
      child = start();
      try {
        await refresh;
        const restoredAtStartup = await waitForHealth(base,child,'stale',200,'ok',null);
        assert.equal(restoredAtStartup.publication.lastAttemptAtUnixSeconds,null);
      } finally {
        responseGate = undefined;
        releaseResponse();
      }
      const health = await waitForHealth(base,child,'stale',200,'ok',expectedError);
      assert.equal(health.status,'degraded');
      assert(Number.isInteger(health.publication.lastAttemptAtUnixSeconds));
      assert.equal(health.publication.lastSuccessfulSyncAtUnixSeconds,healthy.publication.lastSuccessfulSyncAtUnixSeconds);
      assert(health.publication.ageSeconds >= healthy.publication.ageSeconds);
      assert.equal(health.publication.version,healthy.publication.version);
      const restored = await fetch(base + manifest.resources[0].href);
      assert.equal(restored.status,200);
      assert.equal(restored.headers.get('etag'),etag);
      assertNoPublicationHealthHeaders(restored);
      assert.equal(await restored.text(),published);
      const unchanged = await fetch(base + manifest.resources[0].href,{headers:{'if-none-match':etag}});
      assert.equal(unchanged.status,304);
      assertNoPublicationHealthHeaders(unchanged);
      assert.equal(await readFile(savedPath,'utf8'),stored);
    }
    console.log('HTTP 503 and invalid HTTP 200 passed after Rust recorded the completed failed polls.');

    await stop(child);
    responseBody = {...snapshot, animals:[{...snapshot.animals[0], name:'Каракал из нового снимка'}]};
    child = start();
    const updated = await waitForHealth(base,child,'fresh',200,'ok',null);
    assert.notEqual(updated.publication.version,healthy.publication.version);
    assert.equal(JSON.parse(await readFile(savedPath,'utf8')).publication.animals[0].name,responseBody.animals[0].name);

    await stop(child);
    const blockedDirectory = join(stateDir,'unavailable');
    await writeFile(blockedDirectory,'fixture blocking state directory');
    try {
      child = start(blockedDirectory);
      const degraded = await waitForHealth(base,child,'fresh',200,'failing');
      assert.equal(degraded.status,'degraded');
      const live = await fetch(base + '/demo/guide-publication.json');
      assert.equal(live.status,200);
      assertNoPublicationHealthHeaders(live);
      assert.equal((await live.json()).animals[0].name,responseBody.animals[0].name);
    } finally {
      await stop(child);
      await unlink(blockedDirectory);
    }

    status = 503;
    const older = structuredClone(first);
    older.animals[0].diagnosis = privateText;
    older.feedings.daily[0].species = ['unknown','karakal'];
    const olderBody = JSON.stringify(older,null,2);
    const olderHash = createHash('sha256').update(olderBody).digest('hex');
    const olderHeader = JSON.stringify({
      storageVersion:1, lastSuccessfulSyncAtUnixSeconds:healthy.publication.lastSuccessfulSyncAtUnixSeconds,
      version:olderHash,
    });
    const olderFile = olderHeader.slice(0,-1) + ',"publication":' + olderBody + '}';
    await writeFile(savedPath,olderFile);
    child = start();
    const migrated = await waitForHealth(base,child,'stale',200,'ok');
    assert.equal(migrated.publication.lastSuccessfulSyncAtUnixSeconds,healthy.publication.lastSuccessfulSyncAtUnixSeconds);
    assert.notEqual(migrated.publication.version,olderHash);
    const restored = await fetch(base + '/demo/guide-publication.json');
    assert.equal(restored.status,200);
    const restoredBody = await restored.text();
    const restoredHash = createHash('sha256').update(restoredBody).digest('hex');
    assert.equal(migrated.publication.version,restoredHash);
    assert.equal(restored.headers.get('etag'),'"' + restoredHash + '"');
    assert.deepEqual(JSON.parse(restoredBody),first);

    for (const damaged of [olderFile.replace(first.animals[0].name,'Изменённая запись без новой суммы'), '{"publication":']) {
      await stop(child);
      await writeFile(savedPath,damaged);
      child = start();
      await waitForHealth(base,child,'unavailable',503,'failing','http-status');
      assert.equal((await fetch(base + '/demo/guide-publication.json')).status,503);
    }
    await stop(child);
    child = start(demo);
    const [exitCode] = await once(child, 'exit', {signal:AbortSignal.timeout(5000)});
    assert.notEqual(exitCode,0,'The state directory must be outside visitor assets');
    console.log('Older public snapshot restored with current filtering; altered and malformed snapshots were rejected.');
    console.log('Rust restart, live publication with failing storage, stable ETag and atomic snapshot replacement passed.');
  } catch (error) {
    testFailed = true;
    throw error;
  } finally {
    try {
      await browser?.close();
      await stop(child);
      upstream.closeAllConnections();
      await new Promise((resolve, reject) => upstream.close(error => error ? reject(error) : resolve()));
      // stateDir is a private, test-owned directory created by mkdtemp.
      await rm(stateDir,{recursive:true,force:true});
    } catch (error) {
      if (!testFailed) throw error;
      console.error('Publication test cleanup also failed:', error);
    }
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
