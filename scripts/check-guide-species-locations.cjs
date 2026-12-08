const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { extname, resolve, sep } = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const demo = resolve(__dirname, '../public/demo');
const read = file => JSON.parse(readFileSync(resolve(demo,file),'utf8'));
const slug = 'evropeyskaya-lan';
const deer = read('catalogue.json').find(animal => animal.slug === slug);
const mapAlignment = read('map-alignment.json');
const enclosures = read('map-boundaries.json');
const visitorPaths = read('map-guest-paths.json');
// Test-only track joins the synthetic GPS start and the four guest destinations.
const testTrack = {id:'test-track',zone:2,name:'Дорожка для проверки',status:'open',
  points:[[1056,2178],[874,2230],[1086,2236],[944,1974],[1130,1900]]};
const routePlaces = new Set(['2/3','2/10','2/6','2/34']);
const testBoundaries = {...enclosures,
  enclosures:Object.fromEntries(Object.entries(enclosures.enclosures).filter(([id]) => !routePlaces.has(id))),
  schematic:enclosures.schematic.filter(id => !routePlaces.has(id)),
};
const speciesLocationPath = '/api/v1/species-locations';
const point = id => ({zone:2,id});
const placeHash = id => `#map/2/${id}/animal/${slug}`;
const mime = { '.js':'application/javascript', '.html':'text/html; charset=utf-8', '.css':'text/css',
  '.json':'application/json', '.geojson':'application/json', '.webp':'image/webp', '.ttf':'font/ttf', '.mp3':'audio/mpeg' };

async function fixture(browser, native = false, flat = true) {
  const origin = 'http://127.0.0.1:18441';
  const api = native ? 'https://guide-api.invalid' : origin;
  const context = await browser.newContext({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:'block'});
  const page = await context.newPage();
  const state = {locations:{},observed:{},status:200,checkedAge:0,requests:[],mode:'php'};
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  await page.addInitScript(() => {
    let active = 0;
    window.testGpsStarts = 0;
    navigator.geolocation.watchPosition = success => {
      const request = ++active;
      window.testGpsStarts++;
      setTimeout(() => { if (active === request) success({coords:window.testCoordinates}); },0);
      return request;
    };
    navigator.geolocation.clearWatch = () => { active++; };
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const {origin:host,pathname} = new URL(request.url());
    if (host !== origin && host !== api) return route.abort();
    const cors = {'access-control-allow-origin':origin,
      'access-control-expose-headers':'x-park-guide-source, x-park-guide-locations-checked-at, etag'};
    if (pathname === speciesLocationPath) {
      state.requests.push({host,headers:await request.allHeaders()});
      const headers = {...cors,'x-park-guide-locations-checked-at':String(Math.floor(Date.now()/1000)-state.checkedAge)};
      return state.status === 200 ? route.fulfill({headers,json:{locations:state.locations,observed:state.observed}})
        : route.fulfill({status:state.status,headers:cors});
    }
    if (pathname === '/demo/guide-publication.json') {
      if (state.mode !== 'full') return route.fulfill({status:404,headers:{...cors,'x-park-guide-source':'php-catalogue'}});
      return route.fulfill({headers:{...cors,etag:'"full"'},json:{
        animals:[deer],places:[{...point('10'),name:'Проверенный вольер',species:[slug],geo:[26.021,53.091]}],
        mapAlignment,enclosures,visitorPaths,feedings:read('feeding-programme.json'),
      }});
    }
    if (pathname === '/demo/guide-config.js' && native) {
      return route.fulfill({contentType:'application/javascript',body:`window.parkGuideConfig={mode:'api',origin:${JSON.stringify(api)}};`});
    }
    if (pathname === '/demo/guide-landscape.js') {
      const body = flat ? '' : readFileSync(resolve(demo,'guide-landscape.js'),'utf8')
        .replace('map.addControl(new gl.AttributionControl','window.testMap = map; map.addControl(new gl.AttributionControl');
      return route.fulfill({contentType:'application/javascript',body});
    }
    if (pathname === '/demo/map-guest-paths.json') {
      return route.fulfill({json:{...visitorPaths,paths:[...visitorPaths.paths,testTrack]}});
    }
    if (pathname === '/demo/map-boundaries.json') return route.fulfill({json:testBoundaries});
    if (!pathname.startsWith('/demo/')) return route.fulfill({status:404});
    const file = resolve(demo,decodeURIComponent(pathname.slice(6)));
    if (!file.startsWith(demo + sep)) return route.abort();
    let body;
    try { body = readFileSync(file); } catch { return route.fulfill({status:404}); }
    return route.fulfill({headers:cors,contentType:mime[extname(file)] || 'application/octet-stream',body});
  });
  const card = origin + '/demo/index.html#species/' + slug;
  return {context,page,state,origin,api,card,errors};
}

async function refresh(page) {
  await page.evaluate(() => window.parkGuideData.refresh());
}

async function listedPlaces(page, ids) {
  await page.waitForFunction(ids => {
    const actions = [...document.querySelectorAll('#other-enclosures button,#species-place:not([hidden])')];
    return actions.map(action => action.dataset.go?.split('/')[2]).sort().join(',') === ids.join(',');
  }, [...ids].sort());
}

function locations(state, ...ids) {
  state.locations = {[slug]:ids.map(point)};
}

async function webScenario(browser) {
  const {context,page,state,card,errors} = await fixture(browser);
  try {
    await page.goto(card);
    await page.waitForFunction(() => document.getElementById('species-location').textContent === 'Места по схеме парка');
    await listedPlaces(page,['3','10']);
    locations(state,'3','10');
    await refresh(page);
    await page.waitForFunction(() => document.getElementById('species-location').textContent === 'Места на карте парка');
    await page.locator(`[data-go="${placeHash('3').slice(1)}"]`).click();
    await page.waitForURL('**/map.html' + placeHash('3'));
    await page.getByRole('button',{name:'Проложить маршрут'}).waitFor();
    await page.evaluate(config => {
      const ll = parkProjection.crs.pointToLatLng(parkProjection.toWorld(config,1056,2178),16);
      window.testCoordinates = {latitude:ll.lat,longitude:ll.lng,accuracy:6};
    },mapAlignment);
    await page.getByRole('button',{name:'Проложить маршрут'}).click();
    await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();

    locations(state,'3','7','10');
    await refresh(page);
    await page.waitForFunction(slug=>parkGuideData.speciesLocations[slug].length===3,slug);
    assert.ok(page.url().endsWith(placeHash('3')));
    assert.equal(await page.evaluate(()=>window.testGpsStarts),1);

    locations(state,'10');
    await refresh(page);
    await page.waitForURL('**/map.html' + placeHash('10'));
    await page.getByText('Животное переместилось в другой вольер.').waitFor();
    await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
    assert.equal(await page.evaluate(()=>window.testGpsStarts),1);
    const old = await page.evaluate(()=>parkGuide.places.find(place=>place.zone===2&&place.id==='3'));
    assert.equal(old.name,'Вольер № 3');
    assert.deepEqual(old.species,['vengerskij-stepnoj-skot']);

    await page.getByRole('button',{name:/Откуда/}).click();
    await page.locator('#animal-map-query').fill('Голубой баран');
    await page.locator('#animal-map-matches').getByRole('button',{name:'Голубой баран'}).click();
    await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
    locations(state,'6');
    await refresh(page);
    await page.waitForURL('**/map.html' + placeHash('6'));
    await page.getByRole('button',{name:/Откуда Голубой баран/}).waitFor();
    await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
    assert.equal(await page.evaluate(()=>window.testGpsStarts),1);

    locations(state,'4','7');
    await refresh(page);
    await page.getByRole('heading',{name:'Выберите вольер'}).waitFor();
    assert.equal(await page.locator('.map-walk-button').count(),0);
    assert.equal(await page.locator('.map-species-places a').count(),2);
    await page.locator(`.map-species-places a[href="${placeHash('7')}"]`).click();
    await page.waitForURL('**/map.html' + placeHash('7'));
    await page.getByRole('button',{name:'Проложить маршрут'}).waitFor();
    assert.ok(await page.locator('.place-marker[data-place-id="7"]').count());
    const shared = await page.evaluate(()=>parkGuide.places.find(place=>place.zone===2&&place.id==='7'));
    assert.equal(shared.audioStory,'camel-donkey');
    assert.deepEqual(shared.species,['oslyi',slug]);
    await page.locator('.map-search-toggle').click();
    await page.locator('#animal-map-query').fill('Европейская лань');
    const deerGroup = page.locator('#animal-map-matches').getByRole('group',{name:'Европейская лань'});
    const matches = deerGroup.getByRole('button');
    await matches.first().waitFor();
    assert.deepEqual((await matches.locator('strong').allTextContents()).sort(),['Вольер № 4','Вольер № 7']);
    assert.deepEqual(await matches.locator('.map-search-location').allTextContents(),['Лясныя таямніцы','Лясныя таямніцы']);

    await page.goBack();
    await page.waitForURL(card);
    await listedPlaces(page,['4','7']);
    state.status = 500;
    await refresh(page);
    await page.waitForFunction(()=>parkGuideData.speciesLocationsStatus==='last-saved');
    await listedPlaces(page,['4','7']);
    state.status = 503;
    await refresh(page);
    await page.waitForFunction(()=>parkGuideData.speciesLocationsStatus==='last-saved');
    await listedPlaces(page,['4','7']);
    await context.setOffline(true);
    const reopened = await context.newPage();
    await reopened.goto(card);
    await listedPlaces(reopened,['4','7']);
    assert.equal(await reopened.evaluate(()=>parkGuideData.speciesLocationsStatus),'last-saved');
    assert.equal(await reopened.locator('#species-location').innerText(),'Последние сохранённые места');
    await reopened.close();
    await context.setOffline(false);
    state.status = 200;
    locations(state);
    await refresh(page);
    await page.waitForFunction(slug=>parkGuideData.speciesLocations?.[slug]?.length===0,slug);
    await listedPlaces(page,[]);
    assert.match(await page.locator('#species-location').textContent(),/уточняется/);
    state.mode = 'full';
    await refresh(page);
    await listedPlaces(page,['10']);
    assert.equal(await page.evaluate(()=>parkGuideData.speciesLocations),null);
    assert.deepEqual(errors,[]);
    console.log('PHP placements, exact selection, unique GPS/manual transfer, ambiguous choice, Back, fallback, and full precedence passed.');
  } finally { await context.close(); }
}

async function nativeScenario(browser) {
  const {context,page,state,api,card,errors} = await fixture(browser,true);
  try {
    locations(state,'7');
    await page.goto(card);
    await listedPlaces(page,['7']);
    assert.equal(state.requests[0].host,api);
    assert.equal(state.requests[0].headers.cookie,undefined);
    state.checkedAge = 601;
    await refresh(page);
    await page.waitForFunction(()=>parkGuideData.speciesLocationsStatus==='last-saved');
    await listedPlaces(page,['7']);
    assert.match(await page.locator('#species-location').textContent(),/сохранённое место/);
    assert.deepEqual(errors,[]);
    console.log('Native API origin and offline retention after the freshness window passed.');
  } finally { await context.close(); }
}

async function partialScenario(browser) {
  const {context,page,state,card,errors} = await fixture(browser);
  const camel = 'dvugorbyij-verblyud', nilgau = 'antilopa-nilgau';
  try {
    state.observed = {[slug]:[point('7')], [camel]:[{zone:1,id:'35'}], [nilgau]:[{zone:1,id:'9'}]};
    await page.goto(card);
    await listedPlaces(page,['3','7','10']);
    assert.equal(await page.locator('#other-enclosures [data-location-evidence="confirmed"]').count(),1);
    assert.equal(await page.locator('#other-enclosures [data-location-evidence="scheme"]').count(),2);
    await page.locator(`[data-go="${placeHash('3').slice(1)}"]`).click();
    await page.waitForURL('**/map.html' + placeHash('3'));
    state.observed[slug] = [point('6')];
    await refresh(page);
    await page.waitForFunction(slug=>parkGuideData.observedSpeciesLocations?.[slug]?.[0].id==='6',slug);
    assert.ok(page.url().endsWith(placeHash('3')));
    assert.match(await page.locator('.map-place-heading p').textContent(),/по схеме парка/);

    await page.locator('.map-search-toggle').click();
    await page.locator('#animal-map-query').fill('Двугорбый верблюд');
    const camelGroup = page.locator('#animal-map-matches').getByRole('group',{name:'Двугорбый верблюд'});
    const matches = camelGroup.getByRole('button');
    await matches.first().waitFor();
    const labels = await matches.allInnerTexts();
    assert.equal(labels.length,2);
    assert.ok(labels.some(label=>label.includes('Вольер № 35')&&label.includes('подтверждённое место')));
    assert.ok(labels.some(label=>label.includes('Вольер № 7')&&label.includes('по схеме парка')));
    await matches.filter({hasText:'Вольер № 35'}).click();
    await page.waitForURL('**/map.html#map/1/35/animal/' + camel);
    await page.getByRole('heading',{name:'Двугорбый верблюд'}).waitFor();
    assert.ok(await page.locator('.place-marker.observed-confirmed[data-place-id="35"]').count());
    assert.ok(await page.getByRole('button',{name:'Слушать'}).isVisible());
    assert.equal(await page.locator(`a[href*="#species/${camel}"]`).count(),0);

    await page.goBack();
    await page.waitForURL(card);
    await listedPlaces(page,['3','6','10']);
    await page.evaluate(slug=>{ location.hash='#species/'+slug; },nilgau);
    await page.locator('[data-go="map/1/9/animal/' + nilgau + '"]').waitFor();
    assert.match(await page.locator('#species-location').textContent(),/подтверждённое место/);
    assert.equal(await page.locator('#other-enclosures button').count(),0);
    await page.locator('#species-place').click();
    await page.waitForURL('**/map.html#map/1/9/animal/' + nilgau);
    await page.getByRole('heading',{name:'Антилопа Нильгау'}).waitFor();
    assert.doesNotMatch(await page.locator('.map-place-heading p').textContent(),/Виды не указаны/);
    state.status = 500;
    await refresh(page);
    await page.locator('.map-place-heading p').filter({hasText:'сохранённое место'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('Partial addition, no automatic move, exact map-only animal evidence/audio, and the nilgau card passed.');
  } finally { await context.close(); }
}

async function landscapeScenario(browser) {
  const {context,page,state,origin,errors} = await fixture(browser,false,false);
  try {
    const camel = 'dvugorbyij-verblyud';
    state.observed = {[camel]:[{zone:1,id:'35'}]};
    await page.goto(origin + '/demo/map.html?view=3d#map/1/35');
    await page.waitForFunction(() => window.testMap?.getStyle()?.sources.points.data.features
      .some(feature => feature.properties.id === '35' && feature.properties.observation === 'confirmed'));
    await page.getByRole('link',{name:/Двугорбый верблюд на карте/}).click();
    await page.waitForURL('**/map.html?view=3d#map/1/35/animal/' + camel);
    await page.getByRole('heading',{name:'Двугорбый верблюд'}).waitFor();
    state.observed = {};
    state.locations = {[camel]:[point('7')]};
    await refresh(page);
    await page.waitForURL('**/map.html?view=3d#map/2/7/animal/' + camel);
    await page.locator('.map-place-heading p').filter({hasText:'подтверждённое место'}).waitFor();
    const old = await page.evaluate(() => parkGuide.places.find(place=>place.zone===1 && place.id==='35'));
    assert.equal(old.name,'Вольер № 35');
    assert.deepEqual(old.residents,[]);
    assert.deepEqual(old.species,['oslyi']);
    state.locations = {[camel]:[]};
    await refresh(page);
    await page.getByText('Местоположение животного уточняется.').waitFor();
    assert.equal(await page.evaluate(slug=>parkGuide.places.some(place=>parkGuide.hasSpecies(place,slug)),camel),false);
    state.mode = 'full';
    await refresh(page);
    assert.equal(await page.evaluate(() => parkGuideData.observedSpeciesLocations),null);
    assert.equal(await page.evaluate(slug=>parkGuide.places.some(place=>parkGuide.hasSpecies(place,slug)),camel),false);
    assert.deepEqual(errors,[]);
    console.log('3D map reports partial, complete, removed, and full publication map-only states.');
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE,headless:true,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try { await webScenario(browser); await nativeScenario(browser); await partialScenario(browser); await landscapeScenario(browser); }
  finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
