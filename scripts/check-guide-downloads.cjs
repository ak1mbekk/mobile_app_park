const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const base = process.argv[2] || 'http://127.0.0.1:8170/demo/';
const audioPage = base + 'index.html#audio';
const profilePage = base + 'index.html#profile';
const profileStatus = '#profile-offline-status';
const progressSelector = '.profile-offline-progress[role="progressbar"]';
const waiting = {timeout:25000};

function fetchRecorder() {
  const fetchNative = window.fetch;
  window.audioRequests = [];
  window.holdRecording = '';
  window.fetch = async (request, options) => {
    const match = /\/assets\/audio\/([^/?]+)\.mp3/.exec(String(request));
    if (match) {
      const file = match[1];
      window.audioRequests.push(file);
      if (file === window.holdRecording) {
        await new Promise((resume, reject) => {
          const signal = options.signal;
          const abort = () => reject(signal.reason);
          signal.addEventListener('abort', abort, {once:true});
          window.releaseRecording = () => {
            signal.removeEventListener('abort', abort);
            window.holdRecording = '';
            resume();
          };
        });
      }
    }
    return fetchNative(request, options);
  };
}

async function testResume(browser) {
  const context = await browser.newContext({viewport:{width:390,height:760}});
  try {
    await context.addInitScript(fetchRecorder);
    await context.addInitScript(() => {
      Object.defineProperty(navigator,'connection',{value:undefined});
      window.addEventListener('load', () => { window.holdRecording = 'llama'; });
    });
    const page = await context.newPage();
    await page.goto(audioPage + '/2/7');
    await page.waitForFunction(() => window.audioRequests.includes('llama'), null, waiting);
    assert.deepEqual(await page.evaluate(() => window.audioRequests), ['watusi','alpaca','llama']);
    assert.equal(await page.locator('#save-guide, #offline-guide-status, .guide-sync-status').count(), 0);
    await page.locator('.z-dock a[href="#profile"]').click();
    await page.locator(profileStatus + '[data-state="saving"]').waitFor(waiting);
    assert.equal(await page.locator('#profile .profile-header + .profile-offline + nav').count(), 1);
    const heading = page.locator('#profile-offline-title');
    assert.equal(await heading.innerText(), 'Путеводитель офлайн');
    assert.equal(await page.locator('#save-profile-guide, #profile .profile-offline button').count(), 0);
    const progress = page.locator(progressSelector);
    assert(await progress.isVisible());
    assert.equal(await progress.getAttribute('aria-label'), 'Скачивание путеводителя');
    assert(await progress.locator('.offline-download-icon').isVisible());
    assert(!await progress.locator('.offline-wait-icon').isVisible());
    assert.equal(await progress.locator('[data-offline-percent]').innerText(), `${await progress.getAttribute('aria-valuenow')}%`);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller),null,waiting);
    await context.setOffline(true);
    await page.locator(profileStatus + '[data-state="offline"]').filter({hasText:'Карта сохранена · аудио 2 из 13'}).waitFor(waiting);
    const partial = Number(await progress.getAttribute('aria-valuenow'));
    assert(partial > 0 && partial < 100);
    assert.equal(await progress.locator('[data-offline-percent]').innerText(), `${partial}%`);
    assert.equal(await progress.evaluate(bar => bar.style.getPropertyValue('--offline-progress')), `${partial}%`);
    assert.equal(await progress.getAttribute('aria-label'), 'Ожидание интернета');
    assert(await progress.locator('.offline-wait-icon').isVisible());
    assert(!await progress.locator('.offline-download-icon').isVisible());
    await page.reload();
    await page.locator(profileStatus + '[data-state="offline"]').filter({hasText:'Карта сохранена · аудио 2 из 13'}).waitFor(waiting);
    assert.equal(Number(await progress.getAttribute('aria-valuenow')), partial);
    assert.deepEqual(await page.evaluate(() => window.audioRequests), []);
    await page.goBack();
    await page.waitForURL(audioPage + '/2/7');
    await page.locator('.guide-listen:visible').click();
    await page.getByText('Запись не сохранена. Доступен текст рассказа.',{exact:true}).waitFor(waiting);
    await page.getByRole('button',{name:'Закрыть плеер'}).click();

    await page.evaluate(() => { window.holdRecording = 'camel-donkey'; });
    await context.setOffline(false);
    await page.waitForFunction(() => window.audioRequests.includes('camel-donkey'),null,waiting);
    assert(Number(await progress.getAttribute('aria-valuenow')) >= partial);
    await page.evaluate(() => window.releaseRecording());
    await page.locator(profileStatus + '[data-state="saved"]').waitFor({...waiting,state:'attached'});
    assert.deepEqual(await page.evaluate(() => window.audioRequests),
      ['llama','camel-donkey','lamancha-boer','capybara','raccoon','caracal','fallow-deer','european-bison','red-deer','moose','yak']);
    await page.locator('.z-dock a[href="#profile"]').click();
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    assert.equal(await heading.innerText(), 'Путеводитель скачан');
    assert(!await progress.isVisible());
    assert(await page.locator('.profile-offline-check').isVisible());

    await context.setOffline(true);
    await page.goto('about:blank');
    await page.goto(profilePage);
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    assert.equal(await heading.innerText(), 'Путеводитель скачан');
    for (const [label,hash] of [['Вход','sign-in'],['Мои билеты','tickets']]) {
      await page.locator('#profile.current').getByRole('link',{name:label,exact:true}).click();
      const screen = page.locator('#' + hash + '.current');
      await screen.waitFor(waiting);
      assert.equal(await page.locator('.z-dock a[aria-current="page"]').getAttribute('href'),'#profile');
      await screen.locator('[data-guide-back]').click();
      await page.locator('#profile.current').waitFor(waiting);
    }
    await page.goto(audioPage + '/1/15.1');
    await page.locator('.guide-listen:visible').click();
    await page.waitForFunction(() => document.querySelector('.guide-player audio').currentTime > .2, null, waiting);
    assert(await page.locator('.guide-story-photos img').first().evaluate(image => image.decode().then(() => true)));

    for (const [slug, file, title, minimumDuration] of [
      ['zubr', 'european-bison', 'Европейский зубр', 47],
      ['olen-blagorodnyij', 'red-deer', 'Благородный олень', 27],
      ['los', 'moose', 'Лось', 32],
      ['yak', 'yak', 'Як', 33],
    ]) {
      await page.goto(base + 'index.html#species/' + slug);
      await page.locator(`#species-listen .guide-listen[data-story="${file}"]`).click();
      await page.waitForFunction(({title, minimumDuration}) => {
        const audio = document.querySelector('.guide-player audio');
        const nowPlaying = document.querySelector('.guide-player .guide-now strong')?.textContent;
        return nowPlaying === title && audio?.currentTime > .2 && audio.duration > minimumDuration;
      }, {title, minimumDuration}, waiting);
    }
  } finally { await context.close(); }
}

async function testWeakConnection(browser, type) {
  const context = await browser.newContext();
  try {
    await context.addInitScript(fetchRecorder);
    await context.addInitScript(type => {
      const link = new EventTarget();
      Object.assign(link,{type,effectiveType:'2g',downlink:0.2});
      Object.defineProperty(navigator, 'connection', {value:link});
    },type);
    const page = await context.newPage();
    await page.goto(profilePage);
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    assert.deepEqual(await page.evaluate(() => window.audioRequests),
      ['watusi','lamancha-boer','camel-donkey','alpaca','llama','capybara','raccoon','caracal','fallow-deer','european-bison','red-deer','moose','yak']);

    await page.reload();
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    assert.equal(await page.locator('#profile .profile-offline button').count(),0);
    assert.deepEqual(await page.evaluate(() => window.audioRequests), []);
  } finally { await context.close(); }
}

async function testTransferTimeout(browser) {
  const context = await browser.newContext();
  try {
    await context.addInitScript(fetchRecorder);
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', {value:undefined});
      const schedule = window.setTimeout.bind(window);
      window.setTimeout = (callback, delay, ...args) => {
        if (delay === 12000 && window.holdRecording) delay = 100;
        if (delay === 20000) delay = 700;
        return schedule(callback, delay, ...args);
      };
      window.addEventListener('load', () => { window.holdRecording = 'watusi'; });
    });
    const page = await context.newPage();
    await page.goto(profilePage);
    await page.locator(profileStatus + '[data-state="retrying"]').waitFor(waiting);
    assert(await page.locator(progressSelector).isVisible());
    await page.evaluate(() => { window.holdRecording = ''; });
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    const requests = await page.evaluate(() => window.audioRequests);
    assert(requests.filter(file => file === 'watusi').length >= 2);
    assert.equal(new Set(requests).size,13);
  } finally { await context.close(); }
}

async function testPhotoRetry(browser) {
  const context = await browser.newContext({viewport:{width:390,height:760}});
  try {
    await context.addInitScript(() => {
      const fetchNative = window.fetch;
      window.failPhoto = true;
      window.fetch = (url, options) => {
        if (window.failPhoto && options?.cache === 'reload' && String(url).endsWith('/olen-pyatnistyij.webp')) {
          return Promise.resolve(new Response(null,{status:503}));
        }
        return fetchNative(url,options);
      };
    });
    const page = await context.newPage();
    await page.goto(profilePage);
    await page.locator(profileStatus + '[data-state="retrying"]').waitFor(waiting);
    const check = page.locator('.profile-offline-check');
    const progress = page.locator(progressSelector);
    assert(!await check.isVisible());
    assert(Number(await progress.getAttribute('aria-valuenow')) < 100);
    await context.setOffline(true);
    await page.reload();
    await page.locator(profileStatus + '[data-state="offline"]').waitFor(waiting);
    assert(!await check.isVisible());
    await page.evaluate(() => { window.failPhoto = false; });
    await context.setOffline(false);
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    assert(await check.isVisible());
    const missing = await page.evaluate(async () => {
      const catalogue = await caches.match(new URL('catalogue.json',location.href));
      const photos = new Set((await catalogue.json()).map(animal=>animal.thumbnail).filter(Boolean));
      const results = await Promise.all([...photos].map(photo=>caches.match(new URL(photo,location.href))));
      return results.filter(copy=>!copy?.ok || !copy.headers.get('content-type')?.startsWith('image/')).length;
    });
    assert.equal(missing,0);
    await context.setOffline(true);
    await page.goto(base + 'index.html#species/olen-pyatnistyij');
    await page.waitForFunction(()=>document.querySelector('#species-photo img')?.naturalWidth > 0,null,waiting);
  } finally { await context.close(); }
}

async function testCaracalPlayback(browser) {
  const context = await browser.newContext({viewport:{width:390,height:760}});
  try {
    const page = await context.newPage();
    async function playCaracal(card) {
      await card.locator('.guide-listen[data-story="caracal"]').click();
      await page.waitForFunction(() => {
        const audio = document.querySelector('.guide-player audio');
        const title = document.querySelector('.guide-player .guide-now strong')?.textContent;
        return title === 'Каракал' && audio?.currentTime > .2 &&
          (audio.currentSrc.endsWith('/assets/audio/caracal.mp3') || audio.currentSrc.startsWith('blob:'));
      }, null, waiting);
      const player = page.locator('.guide-player');
      const pause = player.getByRole('button',{name:'Пауза',exact:true});
      assert.equal(await pause.locator('use').getAttribute('href'), '#audio-pause-icon');
      await pause.click();
      const resume = player.getByRole('button',{name:'Продолжить',exact:true});
      assert.equal(await resume.locator('use').getAttribute('href'), '#audio-play-icon');
      await resume.click();
      await pause.waitFor(waiting);
      await page.getByRole('button',{name:'Закрыть плеер'}).click();
    }
    async function openCaracalOnMap() {
      await page.goto(base + 'map.html#map/1');
      await page.locator('.map-search-toggle').click();
      await page.locator('#animal-map-matches').getByRole('button',{name:'Животные',exact:true}).click();
      await page.locator('#animal-map-query').fill('Каракал');
      await page.locator('#animal-map-matches').getByRole('button',{name:/Каракал/}).click();
      const card = page.locator('.place-info:visible');
      await card.getByRole('heading',{name:'Каракал',exact:true}).waitFor(waiting);
      await card.getByRole('button',{name:/Слушать\. Каракал/}).waitFor(waiting);
      assert.equal(await card.getByText('Аудиогид',{exact:true}).count(), 0);
      return card;
    }

    await page.goto(base + 'index.html#species/karakal');
    const transcript = page.locator('#species-audio details');
    await transcript.locator('summary').click();
    assert.match(await transcript.textContent(), /чёрные кисточки/);
    assert.doesNotMatch(await transcript.textContent(), /\u0301/);
    await playCaracal(page.locator('#species-listen'));
    await page.getByRole('button',{name:'На карте',exact:true}).click();
    await page.locator('.place-info:visible').getByRole('heading',{name:'Каракал',exact:true}).waitFor(waiting);
    assert.equal(new URL(page.url()).hash, '#map/1/40.2/animal/karakal');
    await playCaracal(await openCaracalOnMap());

    await page.goto(profilePage);
    await page.locator(profileStatus + '[data-state="saved"]').waitFor(waiting);
    await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, waiting);
    await context.setOffline(true);
    await page.goto(base + 'index.html#species/karakal');
    await playCaracal(page.locator('#species-listen'));
    await playCaracal(await openCaracalOnMap());
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.BROWSER_EXE});
  try {
    await testResume(browser);
    for (const type of ['wifi','cellular']) await testWeakConnection(browser,type);
    await testTransferTimeout(browser);
    await testPhotoRetry(browser);
    await testCaracalPlayback(browser);
    console.log('Download order, reconnect, photo retry, timeout and playback from the catalogue and map online and offline passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
