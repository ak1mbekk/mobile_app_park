'use strict';

// Usage: node scripts/check-fact-scroll.cjs path/to/AnimalPark-Local.html
// Set BROWSER_EXE to use an installed Chrome instead of Playwright's Chromium.
const assert = require('node:assert/strict');
const { realpathSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const trails = [
  ['#facts', 'fact-water'],
  ['#caracal/facts', 'fact-jump'],
  ['#capybara/facts', 'fact-webbing'],
];

// Use the second photo so the opening scene has already scrolled away.
// Measure the actual rendered plane, not Framer Motion's internal progress.
async function poses(photo) {
  return photo.evaluate(async box => {
    const reader = box.closest('#reading');
    const plane = box.querySelector('.story-image-plane');
    const heading = box.closest('.story-topic').querySelector('.trail-copy');
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    await document.fonts.ready;
    await plane.querySelector('img').decode();
    const top = () => box.getBoundingClientRect().top - reader.getBoundingClientRect().top;
    // The caracal intro initially lowers the article, then removes that inset.
    const body = box.closest('#trail-body');
    const flowTop = () => reader.scrollTop + top() - new DOMMatrixReadOnly(body.style.transform || undefined).m42;
    const center = (reader.clientHeight - box.clientHeight) / 2;
    const entry = reader.clientHeight - box.clientHeight * 0.3;
    const results = [];
    for (const y of [entry, (entry + center) / 2, center, entry]) {
      reader.scrollTo({top: flowTop() - y, behavior: 'instant'});
      // Intro scroll compensation can still be releasing on the first jump.
      const deadline = performance.now() + 8000;
      let stable = 0, last;
      while (stable < 4) {
        await frame();
        if (!body.style.transform && Math.abs(top() - y) > 2) {
          reader.scrollTo({top: flowTop() - y, behavior: 'instant'});
        }
        const value = getComputedStyle(plane).transform;
        stable = !body.style.transform && Math.abs(top() - y) < 2 && value === last ? stable + 1 : 0;
        last = value;
        if (performance.now() > deadline) throw Error('Photo did not settle at ' + y + ', top=' + top());
      }
      const m = last === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(last);
      const title = getComputedStyle(heading).transform;
      results.push({
        scale: Math.hypot(m.m11, m.m12, m.m13),
        tilt: Math.abs(Math.atan2(m.m23, m.m33)) * 180 / Math.PI,
        rise: title === 'none' ? 0 : new DOMMatrixReadOnly(title).m42,
        still: m.isIdentity,
      });
    }
    return results;
  });
}

async function check(browser, file, width, height, reducedMotion) {
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: true, hasTouch: true, offline: true,
    locale: 'ru-RU', reducedMotion, serviceWorkers: 'block',
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(15000);
  try {
    for (const [hash, topic] of trails) {
      const label = width + '×' + height + ' ' + hash + ' ' + reducedMotion;
      await page.goto(file + hash);
      const photo = page.frameLocator('iframe[name=park]').locator('#' + topic + ' .habitat');
      await photo.locator('.story-image-plane img').waitFor();
      const samples = await poses(photo);
      const [start, mid, flat, back] = samples;
      const diagnostic = label + ' ' + JSON.stringify(samples);
      if (reducedMotion === 'reduce') {
        assert.ok(samples.every(p => p.still && !p.rise), 'Motion enabled despite reduced motion: ' + diagnostic);
      } else {
        assert.ok(start.scale < mid.scale && mid.scale < flat.scale && flat.scale - start.scale > .05,
          'Expected the photo to grow: ' + diagnostic);
        assert.ok(start.tilt > mid.tilt && mid.tilt > flat.tilt && start.tilt - flat.tilt > 3,
          'Expected the photo to straighten: ' + diagnostic);
        assert.ok(Math.abs(flat.scale - 1) < .04 && flat.tilt < 2, 'Not flat at center: ' + diagnostic);
        assert.ok(start.rise > mid.rise && mid.rise > flat.rise && flat.rise < 1, 'Heading did not rise: ' + diagnostic);
        assert.ok(Math.abs(start.scale - back.scale) < .015 && Math.abs(start.tilt - back.tilt) < 1 &&
          Math.abs(start.rise - back.rise) < 1,
          'Reverse scroll did not restore the entry pose: ' + diagnostic);
      }
      assert.deepEqual(errors, [], label);
      console.log(label + ' OK');
    }
  } finally { await page.close(); }
}

(async () => {
  assert.ok(process.argv[2], 'Pass the local HTML file as the first argument');
  const file = pathToFileURL(realpathSync(process.argv[2])).href;
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.BROWSER_EXE,
    args: ['--enable-unsafe-swiftshader', '--disable-background-networking'],
  });
  try {
    for (const [width, height] of [[320,568],[390,844]]) {
      for (const setting of ['no-preference', 'reduce']) await check(browser, file, width, height, setting);
    }
  } finally { await browser.close(); }
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
});
