const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = process.env.PARK_DEMO_URL || 'http://127.0.0.1:8170/demo/';

async function activeTab(page, name) {
  const active = page.locator('.slide-tabs > [aria-current="page"]');
  await active.filter({hasText:name}).waitFor();
  assert.equal(await active.count(),1);
  await page.waitForFunction(() => {
    const selected = document.querySelector('.slide-tabs > [aria-current="page"]');
    const cursor = document.querySelector('.slide-tabs-cursor');
    return cursor && selected &&
      Math.abs(cursor.getBoundingClientRect().left - selected.getBoundingClientRect().left) < 1 &&
      getComputedStyle(selected.querySelector('.slide-tabs-icon'), '::before').content !== 'none';
  });
}

async function checkSlide(page, name, destination, reduced = false) {
  const target = page.locator('.slide-tabs > a').filter({hasText:name});
  assert.equal(await target.evaluate(link => getComputedStyle(link).webkitTapHighlightColor),'rgba(0, 0, 0, 0)');
  const sameDocument = await target.evaluate(link => {
    sessionStorage.removeItem('checked-tab-motion');
    sessionStorage.removeItem('checked-tab-screen');
    const url = new URL(link.href);
    if (url.pathname !== location.pathname || url.search !== location.search) return false;
    link.addEventListener('click', () => requestAnimationFrame(() => {
      const screen = document.querySelector('main > .screen.current');
      const style = getComputedStyle(screen);
      sessionStorage.setItem('checked-tab-screen', JSON.stringify({
        route:screen.id, transform:style.transform, animation:style.animationName
      }));
    }), {once:true});
    return true;
  });
  await target.tap();
  await page.waitForURL(destination);
  if (sameDocument) {
    await page.waitForFunction(() => sessionStorage.getItem('checked-tab-screen') !== null);
    const frame = JSON.parse(await page.evaluate(() => sessionStorage.getItem('checked-tab-screen')));
    assert.deepEqual(frame, {route:destination.split('#')[1], transform:'none', animation:'none'},
      'The first frame after the tap must show the destination in its final position');
  }
  await activeTab(page,name);
  if (!reduced) {
    await page.waitForFunction(() => sessionStorage.getItem('checked-tab-motion') !== null);
    assert.equal(await page.evaluate(() => sessionStorage.getItem('checked-tab-motion')),'sliding');
  } else {
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.slide-tabs-cursor')).transitionProperty), 'none');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('checked-tab-motion')),null);
  }
}

async function checkRapidTaps(page) {
  await page.goto(new URL('index.html#park',base).href);
  const tabs = page.locator('.slide-tabs > a');
  await tabs.filter({hasText:'Животные'}).tap();
  await tabs.filter({hasText:'Профиль'}).tap();
  await tabs.filter({hasText:'Главная'}).tap();
  await activeTab(page,'Главная');
  await page.goBack();
  await activeTab(page,'Профиль');
  await page.goBack();
  await activeTab(page,'Животные');
}

async function checkFirstScreen(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  try {
    // The first paint must use the requested screen before the rest of the app starts.
    await page.route('**/park-home.js',route => route.fulfill({contentType:'application/javascript',body:''}));
    for (const hash of ['profile','sign-in','tickets']) {
      await page.goto('about:blank');
      await page.goto(new URL('index.html#' + hash,base).href);
      assert.equal(await page.locator('main > .screen.current').getAttribute('id'),hash);
      await activeTab(page,'Профиль');
    }
  } finally {
    await page.close();
  }
}

async function checkGuestActions(browser) {
  const page = await browser.newPage({viewport:{width:360,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  try {
    await page.goto(new URL('index.html#park',base).href);
    await page.locator('.slide-tabs a[href="#profile"]').tap();
    await activeTab(page,'Профиль');
    const profile = page.locator('#profile.current');
    const policy = profile.getByRole('link',{name:/Политика конфиденциальности/});
    assert.equal(await policy.getAttribute('href'),'https://animal-park.by/privacy.pdf');
    assert.equal(await policy.getAttribute('target'),'_blank');
    for (const [label,hash] of [['Вход','sign-in'],['Мои билеты','tickets']]) {
      const link = profile.getByRole('link',{name:label,exact:true});
      assert.equal(await link.getAttribute('href'),'#' + hash);
      await link.tap();
      const screen = page.locator('#' + hash + '.current');
      await screen.waitFor();
      await activeTab(page,'Профиль');
      assert.equal(await screen.locator('a[data-ticket-portal][href]').count(),0);
      if (hash === 'sign-in') {
        await screen.locator('a[href="#tickets"]').tap();
        await page.locator('#tickets.current').waitFor();
        await page.goBack();
        await screen.waitFor();
      } else {
        assert.equal(await screen.locator('a[href^="mailto:"]').getAttribute('href'),'mailto:support@animal-park.by');
        assert.equal(await screen.locator('a[href^="tel:"]').getAttribute('href'),'tel:+375293031717');
      }
      await screen.locator('[data-guide-back]').tap();
      await profile.waitFor();
    }
    await page.goBack();
    await activeTab(page,'Главная');

    await page.goto(new URL('index.html#visit',base).href);
    const buy = page.getByRole('link',{name:'Купить билеты на сайте парка'});
    assert.equal(await buy.getAttribute('target'),'_blank');
    assert.match(await buy.getAttribute('href'),/^https:\/\/animal-park\.by\/tickets\//);
    await page.context().route('https://animal-park.by/tickets/**', route => route.fulfill({body:'Ticket page'}));
    const [external] = await Promise.all([page.waitForEvent('popup'),buy.tap()]);
    await external.close();
    assert(page.url().endsWith('#visit'));

    await page.goto(new URL('index.html#audio',base).href);
    const field = page.locator('#audio-search');
    const box = await page.locator('#audio-controls [role=search]').boundingBox();
    assert(box && box.height >= 44);
    for (const point of [[18,3],[box.width-16,box.height-3]]) {
      await field.blur();
      await page.touchscreen.tap(box.x + point[0],box.y + point[1]);
      assert(await field.evaluate(node => node === document.activeElement));
    }
    await field.fill('каракал');
    await page.getByRole('button',{name:'Очистить поиск'}).tap();
    assert.equal(await field.inputValue(),'');
    assert(await field.evaluate(node => node === document.activeElement));
  } finally { await page.close(); }
}

async function checkConfiguredTicketPortal(browser) {
  const page = await browser.newPage({serviceWorkers:'block'});
  const ticketPortal = {signIn:'https://tickets.example.org/login',tickets:'https://tickets.example.org/orders'};
  try {
    await page.route(/\/guide-config\.js(?:\?|$)/,route => route.fulfill({
      contentType:'application/javascript',
      body:'window.parkGuideConfig = ' + JSON.stringify({mode:'web',ticketPortal})
    }));
    await page.context().route('https://tickets.example.org/**', route => route.fulfill({body:'Ticket portal fixture'}));
    for (const [key,hash] of [['signIn','sign-in'],['tickets','tickets']]) {
      await page.goto(new URL('index.html#' + hash,base).href);
      const link = page.locator('#' + hash + '.current [data-ticket-portal="' + key + '"]');
      assert.equal(await link.getAttribute('href'),ticketPortal[key]);
      assert.equal(await link.getAttribute('target'),'_blank');
      assert.match(await link.getAttribute('rel'),/\bnoopener\b/);
      const [portal] = await Promise.all([page.waitForEvent('popup'),link.click()]);
      await portal.waitForURL(ticketPortal[key]);
      await portal.close();
      await activeTab(page,'Профиль');
      assert.equal(new URL(page.url()).hash,'#' + hash);
    }
  } finally { await page.close(); }
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE,
    args:['--no-proxy-server']});
  try {
    await checkFirstScreen(browser);
    await checkGuestActions(browser);
    await checkConfiguredTicketPortal(browser);
    for (const reduced of [false,true]) {
      const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
        reducedMotion:reduced ? 'reduce' : 'no-preference',serviceWorkers:'block'});
      try {
        await page.addInitScript(() => {
          const save = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key,value) {
            if (key === 'park-tab-entry') throw new DOMException('Storage disabled for navigation handoff','SecurityError');
            return save.call(this,key,value);
          };
          document.addEventListener('transitionrun', event => {
            if (event.propertyName !== 'transform' || !event.target.matches('.slide-tabs-cursor')) return;
            const nav = event.target.closest('.slide-tabs');
            function sample() {
              const isSelected = icon => getComputedStyle(icon, '::before').content !== 'none';
              const selectedIcons = [...nav.querySelectorAll('.slide-tabs-icon')].filter(isSelected);
              const [active] = nav.querySelectorAll('[aria-current="page"]');
              if (selectedIcons.length !== 1 || !active?.contains(selectedIcons[0])) {
                sessionStorage.setItem('checked-tab-motion','duplicate highlight');
                return;
              }
              const x = event.target.getBoundingClientRect().left;
              if (Math.abs(x - active.getBoundingClientRect().left) <= 1) return;
              sessionStorage.setItem('checked-tab-motion','sliding');
              requestAnimationFrame(sample);
            }
            sample();
          });
        });
        const tabs = [
          ['Главная','index.html#park'],
          ['Животные','index.html#animals'],
          ['Карта','map.html#map/1'],
          ['Профиль','index.html#profile']
        ];
        for (const [from, source] of tabs) {
          for (const [to, destination] of tabs) {
            if (from === to) continue;
            await page.goto(new URL(source,base).href);
            await activeTab(page,from);
            await checkSlide(page,to,'**/'+destination,reduced);
          }
        }
        await page.goto(new URL('index.html#park',base).href);
        await activeTab(page,'Главная');
        await checkSlide(page,'Карта','**/map.html#map/1',reduced);
        await page.goBack();
        await activeTab(page,'Главная');
        await checkRapidTaps(page);
        console.log(reduced ? 'Immediate screens, reduced motion, rapid taps and Back passed'
          : 'Immediate screens, dock glide, rapid taps and Back passed');
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});
