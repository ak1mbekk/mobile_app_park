const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.PARK_MAP_URL || 'http://127.0.0.1:8170/demo/map.html';

async function checkMath() {
  const {phoneHeading,movementHeading} = await import('../public/demo/map-heading.js');
  assert.equal(phoneHeading({absolute:false,alpha:270,beta:0,gamma:0}),null);
  assert.equal(phoneHeading({webkitCompassHeading:0,webkitCompassAccuracy:10}),0);
  assert.equal(phoneHeading({webkitCompassHeading:45,webkitCompassAccuracy:60}),null);
  assert.equal(Math.round(phoneHeading({absolute:true,alpha:270,beta:0,gamma:0})),90);
  assert.equal(Math.round(phoneHeading({absolute:true,alpha:270,beta:90,gamma:0})),90);
  assert.equal(Math.round(phoneHeading({absolute:true,alpha:0,beta:0,gamma:0},90)),90);
  const first = {coords:{latitude:53,longitude:26,accuracy:4},timestamp:1000};
  const later = {coords:{latitude:53,longitude:26.0002,accuracy:4},timestamp:5000};
  assert.equal(movementHeading(first,later),90);
  assert.equal(movementHeading(first,{...later,coords:first.coords}),null);
}

async function checkMap(browser,{flat,denied,width}) {
  const context = await browser.newContext({viewport:{width,height:760},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    if (flat) await page.route('**/guide-landscape.js', route => route.fulfill({body:'',contentType:'text/javascript'}));
    await page.addInitScript(deny => {
      Object.defineProperty(DeviceOrientationEvent,'requestPermission',{
        value:async () => deny ? 'denied' : 'granted', configurable:true,
      });
      const callbacks = new Map();
      let counter = 0;
      window.headingTest = {
        watches:()=>callbacks.size,
        position(coords,time) {
          for (const {yes} of callbacks.values()) yes({coords,timestamp:time});
        },
        denyLocation() {
          for (const {no} of callbacks.values()) no({code:1});
        },
        loseLocation() {
          for (const {no} of callbacks.values()) no({code:2});
        },
      };
      Object.defineProperty(navigator,'geolocation',{value:{
        watchPosition(yes,no) { callbacks.set(++counter,{yes,no}); return counter; },
        clearWatch(id) { callbacks.delete(id); },
      }});
    },denied);
    await page.clock.install();
    await page.goto(url+(flat ? '' : '?view=3d')+'#map/1');
    if (!flat) await page.locator('.park-surface.maplibregl-map:not([aria-busy])').waitFor();
    const compass = page.getByRole('button',{name:'Направление',exact:true});
    const locate = page.getByRole('button',{name:'Моё местоположение',exact:true});
    await locate.waitFor();
    assert.equal(await compass.isVisible(),false);
    await locate.tap();
    const gps = await page.evaluate(async () => {
      const cal = await fetch('map-alignment.json').then(response=>response.json());
      const read = parkProjection.crs.pointToLatLng(parkProjection.toWorld(cal,312.819,1368.881),16);
      return {latitude:read.lat,longitude:read.lng,accuracy:5,speed:null,heading:null};
    });
    await page.evaluate(coords=>headingTest.position(coords,Date.now()),gps);
    await compass.tap();
    await page.getByRole('button',{name:'Направление',exact:true,pressed:true}).waitFor();
    const bounds = await compass.boundingBox();
    assert(bounds.width>=44 && bounds.height>=44 && bounds.x+bounds.width<=width);
    await page.evaluate(coords=>headingTest.position(coords,Date.now()),gps);
    const point = page.locator('.map-heading-marker');
    await point.waitFor();
    assert.equal(await point.getAttribute('data-source'),null);
    if (denied) {
      await page.evaluate(coords=>{
        headingTest.position({...coords,longitude:coords.longitude+.00001},Date.now()+1000);
      },gps);
      assert.equal(await point.getAttribute('data-source'),null);
      await page.evaluate(coords=>{
        headingTest.position({...coords,longitude:coords.longitude+.00024},Date.now()+8000);
      },gps);
      await page.locator('.map-heading-marker[data-source=gps]').waitFor();
      await page.getByText('Направление движения по GPS.',{exact:true}).waitFor();
      await page.evaluate(()=>headingTest.denyLocation());
      await page.getByText('Разрешите доступ к геолокации.',{exact:true}).waitFor();
    } else {
      const orient = alpha => page.evaluate(alpha=>{
        dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute',{absolute:true,alpha,beta:30,gamma:0}));
      },alpha);
      await orient(270);
      await page.locator('.map-heading-marker[data-source=compass]').waitFor();
      const first = await point.evaluate(el=>el.style.transform);
      await orient(180);
      await page.waitForFunction(before=>document.querySelector('.map-heading-marker').style.transform!==before,first);
      for (const angle of [165,150,135,120,105]) {
        await page.clock.fastForward(3400);
        await orient(angle);
      }
      await page.locator('.map-heading-marker[data-source=compass]').waitFor({timeout:2000});
      await page.evaluate(()=>headingTest.loseLocation());
      await point.waitFor({state:'detached'});
      await page.getByText('Ожидаем сигнал GPS…',{exact:true}).waitFor();
      await page.evaluate(coords=>headingTest.position(coords,Date.now()),gps);
      await page.locator('.map-heading-marker[data-source=compass]').waitFor();
      await page.locator('.map-search-toggle').tap();
      await page.locator('#animal-map-query').fill('капибара');
      await page.locator('#animal-map-matches .map-search-match').first().tap();
      await page.getByRole('button',{name:'Проложить маршрут'}).tap();
      await page.evaluate(coords=>headingTest.position(coords,Date.now()),gps);
      await page.getByRole('button',{name:'Завершить маршрут'}).waitFor();
      await page.waitForFunction(()=>headingTest.watches()===1);
      await compass.tap();
      await point.waitFor({state:'detached'});
      assert.equal(await page.evaluate(()=>headingTest.watches()),1);
      await page.clock.fastForward(16000);
      await compass.tap();
      await page.getByRole('button',{name:'Направление',exact:true,pressed:true}).waitFor();
      await orient(90);
      await page.locator('.map-heading-marker[data-source=compass]').waitFor({timeout:2000});
      assert.equal(await page.evaluate(()=>headingTest.watches()),1);
      await compass.tap();
      await page.getByRole('button',{name:'Завершить маршрут'}).tap();
      assert.equal(await page.evaluate(()=>headingTest.watches()),0);
    }
    if (denied) {
      await compass.tap();
      await page.getByRole('button',{name:'Направление',exact:true,pressed:false}).waitFor();
    }
    assert.deepEqual(errors,[]);
    console.log(flat ? '2D compass' : '3D compass',denied ? 'GPS fallback and denied permission' : 'stationary rotation, GPS loss and shared route location');
  } finally { await context.close(); }
}

(async () => {
  await checkMath();
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try {
    await checkMap(browser,{flat:false,denied:false,width:360});
    await checkMap(browser,{flat:true,denied:false,width:390});
    await checkMap(browser,{flat:true,denied:true,width:430});
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
