const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const url = process.env.PARK_MAP_URL || 'http://127.0.0.1:8170/demo/map.html';
const guestPaths = JSON.parse(readFileSync(require.resolve('../public/demo/map-guest-paths.json'),'utf8'));
const {paths} = guestPaths;
const schemeOnly = 'Место показано на схеме. В этой зоне пока нет подтверждённых гостевых дорожек.';

function confirmForestForTest(page) {
  const confirmed = paths.map(path => path.zone === 2 && path.status === 'mapped' ? {...path,status:'open'} : path);
  return page.route('**/map-guest-paths.json', route => route.fulfill({json:{...guestPaths,paths:confirmed}}));
}

async function graphChecks() {
  const {guestPathsForZone,guestNetwork,nearestGuestPoint,shortestGuestWalk,guestApproach,guestDirections} =
    await import('../public/demo/map-guest-geometry.js');
  const north = guestNetwork(guestPaths,1);
  const entrance = nearestGuestPoint(north,north[0].a.xy);
  for (const edge of north) assert(shortestGuestWalk(entrance,nearestGuestPoint(north,edge.b.xy)));
  assert(guestPathsForZone(guestPaths,2).some(path => path.status === 'mapped'));
  assert.deepEqual(guestNetwork(guestPaths,2),[]);
  const edges = guestNetwork({paths:[
    {zone:1,status:'open',points:[[0,0],[10,0],[10,10]]},
    {zone:1,status:'open',points:[[10,10],[20,10]]},
    {zone:1,status:'mapped',points:[[20,10],[40,0]]},
    {zone:1,status:'closed',points:[[0,0],[20,10]]},
    {zone:1,status:'plan',points:[[10,0],[40,0]]},
    {zone:1,status:'open',points:[[40,0],[50,0]]},
    {zone:2,status:'open',points:[[20,10],[40,0]]}
  ]},1);
  const near = point => nearestGuestPoint(edges,point);
  assert(Math.abs(shortestGuestWalk(near([2,1]),near([8,-1])).length - 6) < 1e-6);
  assert(Math.abs(shortestGuestWalk(near([2,1]),near([17,11])).length - 25) < 1e-6);
  assert.equal(shortestGuestWalk(near([2,1]),near([45,1])),null);
  const finish = guestApproach(edges,{point:[17,11],saved:true},1);
  assert.equal(guestApproach(edges,{point:[17,35],saved:true},1),null);
  assert.deepEqual(guestDirections(edges,[17,12],finish,1),{status:'nearby',points:[[17,10]],metres:0});
  assert.equal(guestDirections(edges,[2,1],finish,1).metres,25);
  assert.equal(guestDirections(edges,[140,140],finish,1).status,'outside-network');
  assert.equal(guestDirections(edges,[45,1],finish,1).status,'disconnected');
  const {walkingGuidance,voiceCue} = await import('../public/demo/map-walk-guidance.js');
  const right = walkingGuidance([[0,40],[0,20],[30,20]],1,50,false);
  assert.equal(right.minutes,1);
  assert.deepEqual(right.turns,[{id:'0,20:right',direction:'right',metres:20}]);
  assert.equal(voiceCue(right.cue).file,'right-ahead');
  assert.deepEqual(voiceCue({...right.cue,metres:79}),{
    key:'0,20:right:distance',distance:79,file:'right-ahead',
  });
  const left = walkingGuidance([[0,40],[0,32],[-80,32]],1,88,false);
  assert.equal(left.minutes,2);
  assert.equal(voiceCue(left.cue).file,'left');
  const straight = walkingGuidance([[0,0],[1,1],[0,60]],1,60,false);
  assert.deepEqual(voiceCue(straight.cue),{key:'straight',distance:60});
  assert.equal(voiceCue(walkingGuidance([[0,0]],1,0,true).cue).file,'arrive');
  const {parkTransfer} = await import('../public/demo/park-transfer.js');
  const outbound = parkTransfer('car',1);
  const inbound = parkTransfer('car',2);
  const shuttle = parkTransfer('bus',1);
  assert.deepEqual(inbound.points,[...outbound.points].reverse());
  assert.deepEqual(inbound.line.slice(1,3),[[26.022352,53.094303],[26.0221272,53.0944858]]);
  for (const trip of [outbound,inbound]) {
    assert.deepEqual(trip.points,trip.places.map(place => place.geo));
    assert(trip.places.every(place => place.service === 'Парковка'));
    assert(trip.points.every(point => shuttle.points.every(stop => stop.join() !== point.join())));
  }
}

async function coordinates(page, pixel) {
  const {lat,lng} = await page.evaluate(async point => {
    const config = await fetch('map-alignment.json').then(response => response.json());
    return parkProjection.crs.pointToLatLng(parkProjection.toWorld(config,...point),16);
  },pixel);
  return {latitude:lat,longitude:lng,accuracy:6};
}

async function checkZoneFraming(browser, flat) {
  const context = await browser.newContext({viewport:{width:390,height:760},hasTouch:true,serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    if (flat) {
      await page.route('**/guide-landscape.js', route => route.fulfill({contentType:'application/javascript',body:''}));
    }
    const cameraScript = flat ? 'park-map.js' : 'guide-landscape.js';
    const marker = flat ? "map.createPane('visitor-paths')" : 'map.addControl(new gl.AttributionControl';
    await page.route('**/' + cameraScript, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replace(marker, 'window.navigationTestMap = map; ' + marker);
      return route.fulfill({response,body});
    });
    const center = () => page.evaluate(() => {
      const {lat,lng} = window.navigationTestMap.getCenter();
      return {lat,lng};
    });
    await page.goto(url + (flat ? '?view=2d' : '') + '#map/1');
    const renderer = flat ? 'leaflet-container' : 'maplibregl-map';
    await page.locator('.park-surface.' + renderer + ':not([aria-busy])').waitFor();
    await page.waitForFunction(() => window.navigationTestMap && !document.querySelector('.park-surface[aria-busy="true"]'));
    const zoom = () => page.evaluate(() => window.navigationTestMap.getZoom());
    const overviewZoom = await zoom();
    const forest = page.getByRole('button',{name:'Лясныя таямніцы',exact:true});
    const north = page.getByRole('button',{name:'Казачны мір',exact:true});
    await north.tap();
    await page.waitForFunction(() => !(window.navigationTestMap.isMoving?.() ?? false));
    assert(overviewZoom <= 17 && await zoom() <= 17);
    const zoneOne = await center();
    await forest.tap();
    await page.waitForFunction(({lat,lng}) => {
      const map = window.navigationTestMap;
      const point = map.getCenter();
      return !(map.isMoving?.() ?? false) && Math.hypot(point.lat-lat,point.lng-lng)>0.002;
    },zoneOne);
    assert(await zoom() <= 17);
    const zoneTwo = await center();
    await page.evaluate(() => window.navigationTestMap.panBy([100,75],{animate:false,duration:0}));
    const moved = await center();
    assert(Math.hypot(zoneTwo.lat-moved.lat,zoneTwo.lng-moved.lng)>0.0001);
    await forest.tap();
    const near = ({lat,lng}) => {
      const map = window.navigationTestMap;
      const point = map.getCenter();
      return !(map.isMoving?.() ?? false) && Math.hypot(point.lat-lat,point.lng-lng)<0.00005;
    };
    await page.waitForFunction(near,zoneTwo);
    await north.tap();
    await page.waitForFunction(near,zoneOne);
    assert.equal(await north.getAttribute('aria-pressed'),'true');
    console.log('Initial map, zone overview and recenter after pan', flat ? '2D fallback' : '3D');
  } finally { await context.close(); }
}

async function run(browser, {flat, zone, id, pixels, width}) {
  const context = await browser.newContext({viewport:{width,height:678},hasTouch:true,
    permissions:['geolocation'],serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (zone === 2) await confirmForestForTest(page);
    const checkVoice = !flat && zone === 1 && id === '36';
    if (checkVoice) await page.addInitScript(() => {
      window.walkTestAudio = [];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when, offset, duration) {
        window.walkTestAudio.push({state:this.context.state,offset,duration});
        return start.call(this,when,offset,duration);
      };
    });
    await page.addInitScript(() => {
      const watchPosition = navigator.geolocation.watchPosition.bind(navigator.geolocation);
      navigator.geolocation.watchPosition = (success,fail,options) => {
        window.moveTestVisitor = coords => success({coords});
        return watchPosition(success,fail,options);
      };
    });
    await page.route('**/guide-landscape.js', async route => {
      if (flat) return route.fulfill({contentType:'application/javascript',body:''});
      const response = await route.fetch();
      const body = (await response.text()).replace('map.addControl(new gl.AttributionControl',
        'window.navigationTestMap = map; map.addControl(new gl.AttributionControl');
      return route.fulfill({response,body});
    });
    await page.goto(url+(flat ? '' : '?view=3d')+'#map/'+zone+'/'+id);
    if (!flat) await page.locator('.park-surface.maplibregl-map:not([aria-busy])').waitFor();
    const action = page.getByRole('button',{name:'Проложить маршрут'});
    await action.waitFor();
    await context.setGeolocation(await coordinates(page,pixels[0]));
    await action.click();
    await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
    await page.waitForFunction(() => document.querySelector('.map-walk-status')?.textContent.startsWith('Пешком'));
    if (checkVoice) {
      await page.getByRole('button',{name:'Голос',pressed:true}).waitFor();
      await page.waitForFunction(() => window.walkTestAudio.length > 0);
      const firstClip = await page.evaluate(() => window.walkTestAudio[0]);
      assert.equal(firstClip.state,'running');
      assert(firstClip.duration > 1);
    }
    if (flat) {
      await page.locator('.leaflet-visitor-navigation-pane path[stroke="#215fce"]').waitFor();
      await page.locator('.leaflet-visitor-navigation-pane path[fill="#2871e2"]').waitFor();
    } else {
      const readNavigation = () => page.evaluate(() => navigationTestMap.getStyle().sources.navigation.data.features);
      await page.waitForFunction(() => window.navigationTestMap?.getStyle()?.sources.navigation.data.features.length === 2);
      await page.locator('.map-route-marker[data-marker="finish"]').waitFor();
      const features = await readNavigation();
      const {guestNetwork,nearestGuestPoint} = await import('../public/demo/map-guest-geometry.js');
      const routePixels = await page.evaluate(async line => {
        const config = await fetch('map-alignment.json').then(response=>response.json());
        return line.map(([lng,lat]) => {
          const {x,y} = parkProjection.toRaster(config,L.latLng(lat,lng));
          return [x,y];
        });
      },features.find(item=>item.geometry.type==='LineString').geometry.coordinates);
      const edges = guestNetwork({paths},zone);
      for (let index=1; index<routePixels.length; index++) {
        const [ax,ay] = routePixels[index-1], [bx,by] = routePixels[index];
        const gap = nearestGuestPoint(edges,[(ax+bx)/2,(ay+by)/2]).distance;
        assert(gap < .03, 'Route leaves the marked path by ' + gap + ' plan pixels');
      }
      const oldPosition = features.find(item=>item.properties.visitor).geometry.coordinates;
      const noisy = {...await coordinates(page,pixels[1]),accuracy:100};
      await page.evaluate(coords => moveTestVisitor(coords),noisy);
      await page.getByText('Сигнал GPS неточный.',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Указать точку старта'}).waitFor();
      assert.deepEqual((await readNavigation()).find(item=>item.properties.visitor).geometry.coordinates,oldPosition);
      await page.evaluate(coords => moveTestVisitor(coords),await coordinates(page,pixels[1]));
      await page.waitForFunction(old => {
        const visitor = navigationTestMap.getStyle().sources.navigation.data.features.find(item=>item.properties.visitor);
        return visitor && visitor.geometry.coordinates.some((value,i)=>Math.abs(value-old[i])>1e-8);
      },oldPosition);
    }
    await page.getByRole('button',{name:'Завершить маршрут'}).click();
    await action.waitFor();
    await page.getByRole('button',{name:'Закрыть карточку места'}).click();
    await page.getByRole('button',{name:'Моё местоположение',exact:true}).click();
    if (flat) await page.locator('.leaflet-visitor-navigation-pane path[fill="#2871e2"]').waitFor();
    else await page.waitForFunction(() => navigationTestMap.getStyle().sources.navigation.data.features.length === 1);
    assert.deepEqual(errors,[]);
    console.log(flat ? '2D' : '3D',zone,id,'route and GPS marker passed');
  } finally {
    await context.close();
  }
}

async function deniedLocation(browser) {
  const page = await browser.newPage({viewport:{width:390,height:678},serviceWorkers:'block'});
  try {
    await page.addInitScript(() => {
      navigator.geolocation.watchPosition = (_success, fail) => {
        setTimeout(() => fail({code:1}),0);
        return 1;
      };
      navigator.geolocation.clearWatch = () => {};
    });
    await page.goto(url+'#map/1/36');
    await page.getByRole('button',{name:'Проложить маршрут'}).click();
    await page.getByText('Нет доступа к местоположению.').waitFor();
    await page.getByRole('button',{name:'Указать точку старта'}).click();
    const picker = page.locator('#map-search');
    await picker.getByRole('heading',{name:'Откуда',exact:true}).waitFor();
    assert.equal(await picker.getByRole('button',{name:'Моё местоположение'}).count(),0);
    console.log('Permission denial passed');
  } finally {
    await page.close();
  }
}

async function offlineRoutes(browser) {
  const context = await browser.newContext({viewport:{width:390,height:678},permissions:['geolocation']});
  try {
    const page = await context.newPage();
    await page.goto(url+'#map/1/36');
    await context.setGeolocation(await coordinates(page,[234,1389]));
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('button',{name:'Проложить маршрут'}).click();
    await page.waitForFunction(() => document.querySelector('.map-walk-status')?.textContent.startsWith('Пешком'));
    const forestStart = await coordinates(page,[1056,2178]);
    await context.setGeolocation(forestStart);
    await page.getByRole('button',{name:'Лясныя таямніцы'}).click();
    await page.evaluate(() => { location.hash = '#map/2/6'; });
    await page.getByText(schemeOnly,{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Проложить маршрут'}).count(),0);
    await page.getByRole('button',{name:'Путь из другой зоны'}).click();
    await page.getByText('К месту назначения нет подтверждённой гостевой дорожки.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Завершить маршрут'}).count(),0);
    assert.equal(await page.evaluate(() => navigator.onLine),false);
    console.log('Offline walking works on confirmed paths and excludes schematic forest paths.');
  } finally {
    await context.close();
  }
}

async function checkParkTransfer(browser, offline) {
  const context = await browser.newContext({viewport:{width:390,height:844},
    serviceWorkers:offline ? 'allow' : 'block',permissions:['geolocation']});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (!offline) await page.route('**/guide-landscape.js', route => route.fulfill({contentType:'application/javascript',body:''}));
    await page.goto(new URL('index.html#park',url).href);
    const external = [];
    page.on('request',request => { if (new URL(request.url()).origin !== new URL(url).origin) external.push(request.url()); });
    if (offline) {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await context.setOffline(true);
    }
    await page.getByRole('link',{name:/Спланировать визит/}).click();
    await page.waitForURL('**/index.html#visit');
    await page.getByRole('link',{name:'Как добраться'}).click();
    await page.waitForURL('**/map.html#map/1/directions');
    await page.getByRole('heading',{name:'Как добраться'}).waitFor();
    const documentStart = await page.evaluate(() => performance.timeOrigin);
    await page.waitForFunction(() => document.querySelectorAll('.map-route-marker[data-marker="bus"]').length === 2);
    await page.locator('[data-transfer-info="bus"]').waitFor();
    await page.getByText('Расписание автобуса',{exact:true}).click();
    await page.locator('#shuttle-schedule time[datetime="16:45"]').waitFor();
    const times = await page.locator('#shuttle-schedule dd').evaluateAll(lists =>
      lists.map(list => [...list.querySelectorAll('time')].map(time => time.dateTime)));
    assert.deepEqual(times,[
      ['09:00','10:00','11:00','13:00','14:00','15:00','16:00'],
      ['09:05','10:05','11:05','13:05','14:05','15:05','16:05'],
      ['09:15','10:15','11:15','13:15','14:15','15:15','16:15'],
      ['09:30','10:30','11:30','13:30','14:30','15:30','16:45'],
    ]);
    assert.deepEqual(await page.locator('.shuttle-park-stop dt a').allTextContents(),['Казачны мір','Лясныя таямніцы']);
    for (const [zone,name,pixel] of [
      [1,'Остановка «Казачны мір»',[234,1389]],
      [2,'Остановка «Лясныя таямніцы»',[1056,2178]],
    ]) {
      await context.setGeolocation(await coordinates(page,pixel));
      await page.getByRole('link',{name,exact:true}).click();
      await page.waitForURL('**/map.html#map/'+zone+'/park-shuttle-stop');
      await page.getByRole('heading',{name,exact:true}).waitFor();
      if (zone === 1) {
        await page.getByRole('button',{name:'Проложить маршрут'}).click();
        await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
        await page.getByText(/^Пешком \d+ м$/).waitFor();
      } else {
        await page.getByText(schemeOnly,{exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Проложить маршрут'}).count(),0);
      }
      await page.goBack();
      await page.locator('[data-transfer-info="bus"]').waitFor();
    }
    await page.getByRole('link',{name:'На машине'}).click();
    await page.waitForURL('**/map.html#map/1/directions/car');
    const distance = page.locator('.map-route-distance');
    await distance.waitFor();
    assert.match(await distance.textContent(),/^\d+,\d\sкм$/);
    assert.equal(await page.evaluate(() => performance.timeOrigin),documentStart);
    await page.waitForFunction(() => [...document.querySelectorAll('.map-route-marker')].map(pin => pin.dataset.marker).join('/') === 'start/finish');
    const finishParking = page.locator('.map-route-marker[data-marker="finish"]');
    assert.equal(await finishParking.locator('use').getAttribute('href'),'#route-parking');
    await page.waitForFunction(() => [
      '.map-route-marker[data-marker="finish"]','.map-transfer-points [data-marker="finish"] a'
    ].every(selector => {
      const rect = document.querySelector(selector)?.getBoundingClientRect();
      return rect && rect.width >= 48 && rect.height >= 48;
    }));
    await finishParking.click();
    await page.waitForURL('**/map.html#map/2/guest-parking');
    await page.getByRole('heading',{name:'Гостевая парковка «Лясныя таямніцы»'}).waitFor();
    await page.goBack();
    await distance.waitFor();
    if (!offline) {
      await page.locator('.leaflet-visitor-navigation-pane path[stroke="#215fce"]').waitFor();
    }
    await page.goBack();
    await page.locator('[data-transfer-info="bus"]').waitFor();
    await page.getByRole('link',{name:'Закрыть «Как добраться»'}).click();
    await page.getByRole('link',{name:'Как добраться'}).waitFor();
    assert.equal(await page.locator('.map-transfer-panel:visible').count(),0);
    assert.deepEqual(external,[]);
    await page.goto(new URL('map.html?transport=car#map/2',url).href);
    await page.waitForURL('**/map.html#map/2/directions/car');
    await distance.waitFor();
    assert.equal(await page.locator('.map-transfer-points [data-marker="finish"] a').getAttribute('href'),'#map/1/guest-parking');
    await page.goto(new URL('index.html#directions',url).href);
    await page.waitForURL('**/map.html#map/1/directions');
    assert.deepEqual(errors,[]);
    console.log(offline ? 'Transfer information, stops and car route available offline' : 'Transfer information, stops and car route passed in 2D');
  } finally {
    await context.close();
  }
}

async function checkWalkBetweenPlaces(browser, {zone, destination, origin, offline}) {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.requestedLocation = false;
      navigator.geolocation.watchPosition = () => { window.requestedLocation = true; };
    });
    await page.goto(url+'#map/'+zone+'/'+destination);
    if (offline) {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await context.setOffline(true);
      await page.reload();
    }
    if (zone === 1) {
      await page.getByRole('button',{name:/Откуда Моё местоположение/}).click();
      const picker = page.locator('#map-search');
      await picker.getByRole('heading',{name:'Откуда',exact:true}).waitFor();
      await picker.getByRole('searchbox').fill(origin);
      await picker.getByRole('button',{name:origin,exact:true}).click();
      await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
      await page.getByText(/^Пешком \d+ м$/).waitFor();
      await page.locator('.map-route-marker[data-marker="start"]').waitFor();
      await page.locator('.map-route-marker[data-marker="finish"]').waitFor();
    } else {
      await page.getByText(schemeOnly,{exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:/Откуда/}).count(),0);
      assert.equal(await page.locator('.map-route-marker[data-marker="finish"]').count(),0);
    }
    assert.equal(await page.evaluate(() => window.requestedLocation),false);
    assert.deepEqual(errors,[]);
    console.log('Manual walking route follows the path policy in zone',zone,offline ? 'offline' : 'online');
  } finally {
    await context.close();
  }
}

async function checkMapSearch(browser) {
  const context = await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true,
    serviceWorkers:'block',reducedMotion:'reduce'});
  try {
    const page = await context.newPage();
    const drawer = page.locator('#map-search');
    const query = drawer.getByRole('searchbox');
    await page.goto(url + '?view=2d#map/1');
    await page.getByRole('button',{name:'Найти животное или место'}).click();
    await query.fill('енот');
    const raccoon = drawer.getByRole('button',{name:/Енот-полоскун.*Только зона/i});
    await raccoon.click();
    const card = page.locator('.map-result');
    await card.locator('.map-place-heading + .map-zone-note').waitFor();
    assert.equal(await card.locator('.map-walk-button').count(),0);
    assert.equal(await card.getByRole('link',{name:'Енот в AR'}).getAttribute('href'),'ar-animals.html?selected=raccoon');
    await page.goBack();
    await raccoon.waitFor();
    assert.equal(await query.inputValue(),'енот');
    await query.fill('капибара');
    await drawer.getByRole('button',{name:/Капибара/i}).first().click();
    await card.locator('.map-walk-button:first-child').waitFor();
    assert.equal(await card.locator('.map-walk-button').innerText(),'Маршрут');
    await card.locator('.guide-listen').click();
    await card.locator('.guide-card-transcript details[open]').waitFor();
    await page.locator('.guide-stop').click();
    await page.locator('.map-home').click();
    await query.waitFor();
    assert.equal(await query.inputValue(),'капибара');
    await query.fill('лань');
    const matches = drawer.getByRole('group',{name:'Европейская лань'});
    const first = matches.getByRole('button',{name:/Вольер № 3\b.*Лясныя таямніцы/});
    const second = matches.getByRole('button',{name:/Вольер № 10\b.*Лясныя таямніцы/});
    await first.waitFor();
    assert.equal(await matches.getByRole('heading',{name:'Европейская лань'}).count(),1);
    assert.equal(await matches.locator('img').count(),1);
    const list = await drawer.locator('#animal-map-matches').boundingBox();
    for (const row of [first,second]) {
      const box = await row.boundingBox();
      assert(box && box.height >= 48 && box.height < 95);
      assert(box.y >= list.y && box.y + box.height <= list.y + list.height + 1);
    }
    assert.match(await first.textContent(),/Венгерский степной скот/i);
    assert.match(await second.textContent(),/Тарпановидная лошадь/i);
    await query.press('Tab');
    assert.equal(await first.evaluate(el=>document.activeElement===el),true);
    await first.press('Enter');
    await page.waitForURL('**/map.html?view=2d#map/2/3/animal/evropeyskaya-lan');
    const place = page.locator('.map-result');
    await place.getByRole('heading',{name:'Европейская лань'}).waitFor();
    assert.match(await place.locator('.map-place-heading p').textContent(),/Вольер № 3\b/);
    await place.getByText(schemeOnly,{exact:true}).waitFor();
    assert.equal(await place.getByRole('button',{name:'Проложить маршрут'}).count(),0);
    await place.getByRole('button',{name:'Путь из другой зоны'}).waitFor();
    await place.getByRole('button',{name:'Закрыть карточку места'}).click();
    await query.waitFor();
    assert.equal(await query.evaluate(el=>document.activeElement===el),true);
    assert.equal(await query.inputValue(),'лань');
    await second.click();
    await page.waitForURL('**/map.html?view=2d#map/2/10/animal/evropeyskaya-lan');
    await place.getByRole('heading',{name:'Европейская лань'}).waitFor();
    assert.match(await place.locator('.map-place-heading p').textContent(),/Вольер № 10\b/);
    await place.getByRole('button',{name:'Закрыть карточку места'}).click();
    await query.fill('');
    await drawer.getByRole('button',{name:'Животные',exact:true}).click();
    await drawer.getByRole('heading',{name:'Животные парка'}).waitFor();
    assert.equal(await drawer.locator('.animal-atlas').count(),1);
    await query.fill('лань');
    await matches.waitFor();
    assert.equal(await matches.getByRole('button').count(),2);
    assert.equal(await drawer.locator('.animal-atlas').count(),0);
    for (const theme of ['light','dark']) {
      const ratio = await query.evaluate((input,theme)=>{
        document.documentElement.classList.toggle('dark',theme==='dark');
        const colours = [getComputedStyle(input,'::placeholder').color,
          getComputedStyle(input.closest('label')).backgroundColor];
        const lum = colours.map(colour=>colour.match(/\d+/g).slice(0,3).map(Number)
          .map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4)
          .reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0)).sort((a,b)=>a-b);
        return (lum[1]+.05)/(lum[0]+.05);
      },theme);
      assert(ratio >= 4.5,`Search placeholder contrast is ${ratio} in ${theme}`);
    }
    console.log('Compact map search, both deer enclosures, keyboard return, discovery grid and placeholder contrast passed.');
  } finally {
    await context.close();
  }
}

async function checkWalkToTransfer(browser, {zone, exit, from, arrival, target, animal, slug, offline}) {
  const context = await browser.newContext({viewport:{width:390,height:844},permissions:['geolocation'],
    serviceWorkers:offline ? 'allow' : 'block'});
  try {
    const page = await context.newPage();
    if (zone === 2) await confirmForestForTest(page);
    const animalSuffix = '/animal/' + slug;
    const destination = '#map/' + (3 - zone) + '/' + target + animalSuffix;
    const destinationAction = zone === 1 ? 'Путь из другой зоны' : 'Проложить маршрут';
    await page.goto(url+destination);
    const outsideExit = await coordinates(page,arrival);
    await context.setGeolocation(await coordinates(page,from));
    if (offline) {
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      await context.setOffline(true);
      await page.reload();
    }
    await page.getByRole('button',{name:destinationAction}).click();
    await page.waitForURL('**/map.html#map/'+zone+'/'+exit);
    await page.getByText(/^До выхода · \d+ м$/).waitFor();
    const onward = page.getByRole('link',{name:'Автобус или машина'});
    assert.equal(await onward.isVisible(),false);
    await context.setGeolocation(outsideExit);
    await page.getByText('Вы у выхода.',{exact:true}).waitFor();
    await onward.click();
    await page.waitForURL('**/map.html#map/'+zone+'/directions/to/'+target+animalSuffix);
    const continuation = page.getByRole('link',{name:'После приезда · '+animal});
    await continuation.waitFor();
    await page.getByRole('link',{name:'На машине',exact:true}).click();
    await page.waitForURL('**/map.html#map/'+zone+'/directions/car/to/'+target+animalSuffix);
    const park = zone === 1 ? 'Казачны мір' : 'Лясныя таямніцы';
    assert.match(await page.locator('.map-transfer-points [data-marker="start"] strong').innerText(),new RegExp(park));
    await continuation.click();
    await page.waitForURL('**/map.html'+destination);
    await page.getByRole('button',{name:destinationAction}).waitFor();
    console.log('Walk to the exit and transfer from zone',zone,offline ? 'offline' : 'online');
  } finally {
    await context.close();
  }
}

(async () => {
  await graphChecks();
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE,
    args:['--no-proxy-server','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    await checkZoneFraming(browser,false);
    await checkZoneFraming(browser,true);
    await checkMapSearch(browser);
    await run(browser,{flat:false,zone:1,id:'36',pixels:[[234,1389],[216,1384]],width:555});
    await run(browser,{flat:false,zone:1,id:'cafe-13',pixels:[[234,1389],[216,1384]],width:390});
    await run(browser,{flat:true,zone:2,id:'6',pixels:[[1056,2178],[1033,2171]],width:390});
    await deniedLocation(browser);
    await offlineRoutes(browser);
    await checkParkTransfer(browser,false);
    await checkParkTransfer(browser,true);
    await checkWalkBetweenPlaces(browser,{zone:1,destination:'36',origin:'Альпака',offline:false});
    await checkWalkBetweenPlaces(browser,{zone:2,destination:'6',origin:'Голубой баран',offline:true});
    await checkWalkToTransfer(browser,{zone:1,exit:'exit',from:[382.801,1100.838],arrival:[221.976,1386.684],target:'6',animal:'Альпака',slug:'alpaka',offline:true});
    await checkWalkToTransfer(browser,{zone:2,exit:'entrance',from:[1056,2178],arrival:[940.415,1746.495],target:'36',animal:'Капибара',slug:'kapibara',offline:false});
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
