const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Run against the local visitor server. Chromium supplies a synthetic capture
// device so this test never opens a physical camera.
const demo = new URL('/demo/', process.argv[2] || 'http://127.0.0.1:8170/');
const url = page => new URL(page, demo).href;

async function check(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    permissions: ['camera'], serviceWorkers: 'block', locale: 'ru-RU',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => new URL(route.request().url()).origin === demo.origin
    ? route.continue() : route.abort());

  for (const file of ['index.html', 'map.html', 'ar-animals.html?v=1']) {
    const response = await context.request.get(url(file));
    assert.equal(response.status(), 200);
    const policy = response.headers()['permissions-policy'];
    assert.ok(policy.includes(file.startsWith('ar-') ? 'camera=(self)' : 'camera=()'), file);
    assert.ok(policy.includes('microphone=()'), file);
  }

  await page.goto(url('index.html#park'));
  await page.tap('a.z-ar-primary');
  await page.waitForSelector('#camera[data-feed=live]');
  const finder = page.locator('.camera-visual');
  const original = await finder.boundingBox();
  const track = await page.evaluateHandle(() => document.getElementById('camera-video').srcObject.getVideoTracks()[0]);
  assert.equal(await track.evaluate(t => t.readyState), 'live');
  await page.tap('#place-animal');
  assert.equal(await page.locator('#camera-animal').isVisible(), false);
  assert.deepEqual(await finder.boundingBox(), original);
  await page.tap('#place-animal');
  await page.waitForSelector('#camera-animal');
  await page.waitForSelector('#animal-actions');
  assert.deepEqual(await finder.boundingBox(), original);
  for (const action of ['Walk', 'Eat', 'Rest']) {
    const control = page.locator('#animal-actions [data-motion="' + action + '"]');
    await control.tap();
    assert.equal(await control.getAttribute('aria-pressed'), 'true');
  }
  await page.tap('#camera-forward');
  assert.equal(await track.evaluate(t => t.readyState), 'ended');
  await track.dispose();
  assert.equal(await page.locator('#reward-intro').isVisible(), false);
  await page.locator('#reading').evaluate(el => el.scrollTop = 320);
  await page.tap('#dismiss-reward');
  const lens = page.locator('#fact-hands .spot');
  await lens.tap();
  assert.equal(await page.locator('#fact-hands .lens-note').isVisible(), true);
  await lens.tap();

  const facts = await page.locator('[data-fact-core]').all();
  assert.equal(facts.length, 4);
  for (const [index, fact] of facts.entries()) {
    await fact.evaluate(el => el.firstElementChild.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await page.waitForFunction(value =>
      document.querySelector('#learn [data-progress-percent]').textContent === value, (index + 1) * 20 + '%');
  }
  await page.locator('#study-end').evaluate(el => el.scrollIntoView({block:'end', behavior:'instant'}));
  await page.tap('#trail-dismiss');
  await page.goto(url('ar-animals.html#facts'));
  await page.waitForSelector('#learn');
  assert.equal(await page.locator('#learn [data-progress-percent]').textContent(), '80%');
  assert.equal(await page.locator('#camera-video').evaluate(video => video.srcObject), null);
  assert.equal(await page.locator('#learn .trail-prints .marked').count(), 4);

  const enterQuiz = () => page.tap('#learn .subnav [data-view="quiz"]');
  const choose = index => page.locator('#answers label.choice').nth(index).tap();
  await enterQuiz();
  for (const [step, wrong] of [0, 1, 1, 2].entries()) {
    await choose(wrong);
    assert.equal(await page.locator('#result').isVisible(), false);
    if (step === 2) {
      await page.reload();
      await enterQuiz();
      assert.equal(await page.locator('#question-number').textContent(), 'Вопрос 3 из 4');
      assert.equal(await page.locator('input[name=answer]').nth(wrong).isChecked(), true);
    }
    await page.tap('#check-answer');
  }
  assert.equal(await page.locator('#quiz-review-items li').count(), 4);
  assert.equal(await page.locator('#prize-dialog').isVisible(), false);
  await page.tap('#retry-quiz');
  for (const correct of [1, 2, 0, 3]) {
    await choose(correct);
    await page.tap('#check-answer');
  }
  await page.tap('#prize-done');
  await page.waitForSelector('#prize-dialog[data-phase=revealed] .tracker-award');
  await page.tap('#close-prize');
  await page.reload();
  assert.equal(await page.locator('#learn [data-progress-percent]').textContent(), '100%');
  assert.equal(await page.locator('#start-quiz').textContent(), 'Моя награда');
  await page.tap('#learn .progress-icon');
  await page.waitForSelector('#prize-dialog .gr-button');
  await page.tap('#close-prize');

  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
    });
  });
  await page.goto(url('ar-animals.html'));
  await page.waitForSelector('#camera[data-feed=preview] #camera-animal');
  assert.ok(await page.locator('#camera-toggle').isVisible());
  await page.tap('#camera-forward');
  await page.waitForSelector('#learn');
  assert.deepEqual(errors, []);
  await context.close();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_EXE, headless: true,
    args: ['--use-fake-device-for-media-stream','--enable-unsafe-swiftshader'],
  });
  try {
    await check(browser);
    console.log('AR checks passed. Camera, placement, reading, progress, quiz, reward, fallback.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
