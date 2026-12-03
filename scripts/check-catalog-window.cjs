const assert = require('node:assert/strict');
const {stat} = require('node:fs/promises');
const {join, resolve, sep} = require('node:path');
const {chromium, devices} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const animals = require('../public/demo/catalogue.json');

const demo = resolve(__dirname, '../public/demo');
const origin = 'http://park-catalogue.test';
const cards = '#catalog-list .animalcard';
const routeFor = animal => animal.slug === 'kapibara' ? 'animal' : 'species/' + animal.slug;

async function serveResources(route) {
  const url = new URL(route.request().url());
  if (url.origin !== origin || !url.pathname.startsWith('/demo/')) return route.abort();
  const file = resolve(demo, decodeURIComponent(url.pathname.slice('/demo/'.length)));
  if (!file.startsWith(demo + sep) || !(await stat(file).catch(() => null))?.isFile()) {
    return route.fulfill({status:404, body:'Not found'});
  }
  return route.fulfill({path:file});
}

async function swipe(page) {
  const client = await page.context().newCDPSession(page);
  const {width, height} = page.viewportSize();
  const x = Math.floor(width / 2);
  const y = height - 145;
  await client.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x,y}]});
  for (let step = 1; step <= 12; step++) {
    await client.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[{x,y:y - 38 * step}]});
  }
  await client.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  await page.waitForFunction(() => window.scrollY > 100);
  await client.detach();
}

async function visibleCount(page) {
  return page.locator(cards).evaluateAll(elements => elements.filter(el => {
    const {top, bottom} = el.getBoundingClientRect();
    return top < innerHeight && bottom > 0;
  }).length);
}

async function checkMobile(browser, model, checkEveryName, output) {
  const context = await browser.newContext({...devices[model], serviceWorkers:'block', reducedMotion:'reduce'});
  try {
    await context.route('**/*', serveResources);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const results = page.locator(cards);
    const search = page.locator('#animalSearch');
    const count = page.locator('#catalog-count');
    await page.goto(origin + '/demo/index.html#animals');
    await page.waitForFunction(total => document.getElementById('catalog-count').textContent === 'В каталоге: ' + total, animals.length);
    const initial = await results.count();
    assert(initial > 0 && initial < animals.length / 3);
    const initialHeight = await page.locator('#catalog-list').evaluate(grid => grid.offsetHeight);
    if (output && checkEveryName) {
      await results.first().locator('img').evaluate(img => img.decode());
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({path:join(output, 'after-pixel.png')});
    }
    await swipe(page);
    assert(await visibleCount(page) > 0);
    let peak = initial;
    for (const position of [0.25, 0.55, 0.8, 1]) {
      await page.evaluate(p => window.scrollTo(0, p * document.documentElement.scrollHeight), position);
      await page.waitForFunction(selector => [...document.querySelectorAll(selector)].some(card => {
        const box = card.getBoundingClientRect();
        return box.top < innerHeight && box.bottom > 0;
      }), cards);
      peak = Math.max(peak, await results.count());
      assert.equal(await page.locator('#catalog-list').evaluate(grid => grid.offsetHeight), initialHeight);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert(peak < animals.length / 3);
    if (checkEveryName) {
      const visibleIndexes = await page.evaluate(async selector => {
        const indexes = new Set();
        const step = Math.floor(innerHeight * 0.7);
        const lastPosition = document.documentElement.scrollHeight - innerHeight;
        for (let top = 0; top <= lastPosition + step; top += step) {
          scrollTo(0, Math.min(top, lastPosition));
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          for (const card of document.querySelectorAll(selector)) {
            const box = card.getBoundingClientRect();
            if (box.top < innerHeight && box.bottom > 0) indexes.add(Number(card.dataset.catalogIndex));
          }
        }
        return [...indexes].sort((a,b) => a - b);
      }, cards);
      assert.deepEqual(visibleIndexes, animals.map((_,index) => index));
    }
    const last = page.locator(cards + '[data-catalog-index="' + (animals.length - 1) + '"]');
    await page.waitForFunction(total => document.querySelector('[data-catalog-index="' + (total - 1) + '"]')?.getBoundingClientRect().top < innerHeight, animals.length);
    const lastRoute = await last.getAttribute('data-go');
    const beforeTap = await page.evaluate(() => window.scrollY);
    await last.tap();
    await page.locator('#species.current').waitFor();
    await page.reload();
    await page.locator('#species.current .p-back').tap();
    await page.waitForFunction(route => document.activeElement?.dataset.go === route, lastRoute);
    assert(Math.abs((await page.evaluate(() => window.scrollY)) - beforeTap) < 35);

    await page.evaluate(() => scrollTo(0, 0));
    await page.locator('#catalog-search-toggle').tap();
    await page.locator('#catalog-list [data-go="' + lastRoute + '"]').waitFor({state:'detached'});
    const lastAnimal = animals.find(animal => routeFor(animal) === lastRoute);
    const queries = checkEveryName ? animals : [lastAnimal, animals.find(animal => animal.slug === 'filin')];
    for (const animal of queries) {
      await search.fill(animal.name);
      assert.match(await count.textContent(), /^Найдено: [1-9]/);
      assert.equal(await page.locator('#catalog-list [data-go="' + routeFor(animal) + '"]').count(), 1, animal.name);
    }
    const latin = animals.find(animal => animal.slug === 'chernyij-lebed');
    await search.fill(latin.scientific.toUpperCase());
    assert.equal(await page.locator('#catalog-list [data-go="' + routeFor(latin) + '"]').count(), 1);
    await search.fill('');
    const birds = page.getByRole('button', {name:'Птицы', exact:true});
    await birds.tap();
    assert.equal(await birds.getAttribute('aria-pressed'), 'true');
    await search.fill('каракал');
    assert.equal(await results.count(), 0);
    assert(await page.locator('#animalEmpty').isVisible());
    await page.locator('#animalReset').tap();
    assert(await search.evaluate(el => el === document.activeElement));
    assert.equal(await count.textContent(), 'В каталоге: ' + animals.length);
    const next = await results.last().evaluate(card => {
      card.focus({preventScroll:true});
      return Number(card.dataset.catalogIndex) + 1;
    });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => Number(document.activeElement.dataset.catalogIndex)), next);
    if (checkEveryName) {
      await page.setViewportSize({width:320,height:760});
      await page.evaluate(() => scrollTo(0, 0));
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert(await visibleCount(page) > 0);
    }
    assert.deepEqual(errors, []);
    console.log(model + ': ' + initial + ' mounted initially, ' + peak + ' during scrolling; ' +
      queries.length + ' names, scientific name, group filter and scroll restoration passed.');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try {
    await checkMobile(browser, 'Pixel 7', true, process.env.CATALOG_OUTPUT);
    await checkMobile(browser, 'iPhone 15', false);
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
