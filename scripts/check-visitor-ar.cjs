const assert = require('node:assert/strict');
const { chromium } = require('playwright');

// Run against the local visitor server. Chromium supplies a synthetic capture
// device so this test never opens a physical camera.
const demo = new URL('/demo/', process.argv[2] || 'http://127.0.0.1:8170/');
const url = page => new URL(page, demo).href;
const stickerPacks = {
  raccoon: process.env.PARK_VISITOR_TELEGRAM_PACK_URL ?? 'https://t.me/addstickers/AnimalParkBy',
  caracal: process.env.PARK_VISITOR_CARACAL_TELEGRAM_PACK_URL ?? 'https://t.me/addstickers/AnimalParkByCaracal',
  capybara: process.env.PARK_VISITOR_CAPYBARA_TELEGRAM_PACK_URL ?? 'https://t.me/addstickers/AnimalParkByCapybara',
};
const configuredPacks = Object.values(stickerPacks).filter(Boolean);
assert.equal(new Set(configuredPacks.map(link => link.toLowerCase().replace(/\/$/, ''))).size,
  configuredPacks.length, 'Animals must have distinct Telegram packs');
const observations = [
  ['fact-hands', 'Чья это ладошка?'],
  ['fact-water', 'Что он ищет под водой?'],
  ['fact-tail', 'Узнаешь его в темноте?'],
  ['fact-food', 'Что сегодня на ужин?'],
];

async function checkSingleSwipe(page) {
  const reading = page.locator('#reading');
  const marks = page.locator('#learn .progress-label .trail-prints svg.marked');
  await page.waitForSelector('#learn-art[data-ready]', {state: 'attached'});
  assert.equal(await reading.evaluate(el => el.scrollTop), 0);
  assert.equal(await marks.count(), 0);
  assert.equal(await page.locator('#start-quiz').isEnabled(), false);
  // An abrupt jump should count only the last answer, if it is in view.
  await reading.evaluate(async el => {
    el.scrollTo({top: el.scrollHeight, behavior: 'instant'});
    // Let the scroll handler apply the initial offset for the pinned scene.
    // The native scrollTop alone does not tell us what the visitor can see.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  await page.waitForFunction(() => {
    const view = document.querySelector('#reading').getBoundingClientRect();
    const end = document.querySelector('#study-end').getBoundingClientRect();
    return end.top < view.bottom && end.bottom <= view.bottom + 2 && end.bottom > view.top;
  });
  const last = reading.locator('[data-fact-core]').last();
  await last.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.waitForSelector('#learn .trail-prints svg:last-child.marked',{state:'attached'});
  assert.equal(await marks.count(), 1, 'Skipped observations must remain unread');
  assert.ok(await page.locator('#start-quiz').isDisabled());
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.reload();
  await page.waitForSelector('#learn');
  assert.equal(await marks.count(), 1, 'Only the last observation should be saved');
  assert.equal(await page.locator('#learn .trail-prints svg:last-child.marked').count(),1);
  await page.tap('#learn .subnav [data-view=quiz]');
  await page.tap('#quiz-locked [data-view=learn]');
  await page.waitForSelector('#learn .trail-prints svg:first-child.marked',{state:'attached'});
  assert.equal(await marks.count(),2);
}

async function readObservations(page, count) {
  for (let i=0; i<count; i++) {
    const article = page.locator('#reading .story-topic').nth(i);
    await article.locator('[data-fact-core]').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.waitForFunction(index=>document.querySelectorAll('#reading .story-topic')[index].hasAttribute('data-revealed'),i);
  }
}

async function resetTrail(page) {
  // All storage belongs to this isolated test browser context.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.waitForSelector('#learn');
  assert.equal(await page.locator('#learn .trail-prints svg.marked').count(), 0);
}

async function checkTrail(page) {
  const reading = page.locator('#reading');
  const prints = page.locator('#learn .progress-label .trail-prints svg');
  await page.waitForSelector('#learn-art[data-ready] canvas');
  assert.equal(await reading.evaluate(el => el.scrollTop), 0);
  assert.equal(await prints.count(), 4);
  assert.equal(await page.locator('#start-quiz').isEnabled(), false);
  assert.equal(await reading.locator('.story-topic').count(), 4);
  const invite = reading.locator('#trail-invite');
  const prompt = (await invite.innerText()).replace(/\s+/g, ' ');
  assert.match(prompt, /Знак «Следопыт»/i);
  assert.match(prompt, /4 верных ответа/i);
  assert.ok(await invite.evaluate(el => {
    const before = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    return before(document.querySelector('#learn-phase'), el) && before(el, document.querySelector('#fact-hands'));
  }));
  await invite.evaluate(el => el.scrollIntoView({block: 'start', behavior: 'instant'}));
  await page.tap('#begin-trail');
  await page.waitForFunction(() => {
    const view = document.querySelector('#reading').getBoundingClientRect();
    return document.querySelector('#begin-trail').getBoundingClientRect().bottom <= view.top &&
      document.querySelector('#fact-hands-title').getBoundingClientRect().bottom < view.bottom;
  });
  assert.equal(await page.locator('dialog[open]').count(), 0);

  for (const [index, [id, title]] of observations.entries()) {
    const fact = reading.locator('#' + id);
    assert.equal((await fact.locator('h3').textContent()).trim().replace(/\s+/g, ' '), title);
    assert.equal(await fact.locator('figure[data-article-scroll] img').count(), 1);
    assert.equal(await fact.locator('[data-fact-more]').count(), 1);
    // Apart from scrolling, no interaction is needed to earn each print.
    await fact.locator('#' + id + '-core p').first().evaluate(el =>
      el.scrollIntoView({block: 'center', behavior: 'instant'}));
    await page.waitForFunction(count =>
      document.querySelectorAll('#learn .progress-label .trail-prints svg.marked').length === count, index + 1);
    assert.ok(await prints.nth(index).evaluate(el => el.classList.contains('marked')));
    assert.equal(await page.locator('#start-quiz').isEnabled(), index === observations.length - 1);
  }
  await page.locator('#study-end').evaluate(el => el.scrollIntoView({block: 'end', behavior: 'instant'}));
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await page.reload();
  await page.waitForSelector('#learn');
  assert.equal(await page.locator('#camera-video').evaluate(video => video.srcObject), null);
  assert.equal(await page.locator('#learn .progress-label .trail-prints svg.marked').count(), 4);
  await page.tap('#start-quiz');
}

const answerOrder = page => page.locator('#answers input').evaluateAll(inputs => inputs.map(input => Number(input.value)));
const answer = (page, id) => page.locator('#answers input[value="' + id + '"]');

async function chooseAnswer(page, id) {
  const order = await answerOrder(page);
  assert.deepEqual(order.slice().sort(), [0, 1, 2, 3]);
  await page.locator('#answers label.choice:has(input[value="' + id + '"])').tap();
  return order.indexOf(id);
}

const capybaraMotions = [['Walk','Гуляет'], ['Eat','Ест траву'], ['Shake','Отряхивается']];

async function checkCapybaraMotions(page, panel) {
  const controls = page.locator(panel);
  await controls.waitFor();
  assert.deepEqual(await controls.locator('button').evaluateAll(buttons =>
    buttons.map(button => [button.dataset.motion, button.textContent])), capybaraMotions);
  assert.ok(await controls.evaluate(el => el.scrollWidth <= el.clientWidth + 1 &&
    [...el.children].every(button => {
      const box = button.getBoundingClientRect();
      return button.scrollWidth <= button.clientWidth + 1 && box.left >= -1 && box.right <= innerWidth + 1 &&
        box.top >= -1 && box.bottom <= innerHeight + 1 &&
        button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })), 'A capybara action is clipped or covered in ' + panel);
  for (const [action] of capybaraMotions) {
    await controls.locator('[data-motion=' + action + ']').tap();
    assert.equal(await controls.locator('[aria-pressed=true]').getAttribute('data-motion'), action);
  }
}

async function checkCapybaraTrail(page) {
  await page.tap('.animal-switch [data-animal=capybara]');
  assert.equal(await page.locator('.animal-open').innerText(), 'Встретить в AR');
  await page.tap('.animal-open');
  await page.waitForURL(url('ar-animals.html?animal=capybara#camera'));
  await page.waitForSelector('#camera[data-feed=preview] #animal-actions');
  assert.equal(await page.locator('#camera h1').innerText(), 'Капибара');
  assert.equal(await page.locator('#camera').getAttribute('data-model'), 'assets/ar/capybara.glb');
  assert.equal(await page.locator('#model-poster').getAttribute('src'), 'assets/capybara.webp');
  assert.equal(await page.locator('#learn-scroll .pool-canvas').count(), 0, 'Pool should load only with facts');
  assert.deepEqual(await page.locator('#camera .subnav button:visible').allInnerTexts(), ['Камера', 'Факты', 'Тест']);
  await page.tap('#camera-forward');
  await page.waitForURL(url('ar-animals.html?animal=capybara#facts'));
  await page.waitForSelector('#learn');
  assert.equal(await page.locator('#learn h1').innerText(), 'По следам капибары');
  const tabs = page.locator('.view:visible .subnav button:visible');
  assert.deepEqual(await tabs.allInnerTexts(), ['Камера', 'Факты', 'Тест']);
  const facts = await page.evaluate(() => window.ParkFactsMotion.capybaraFacts.map(
    ({title, text, correct}) => ({title, text, correct})));
  assert.equal(facts.length, 4);
  const reading = page.locator('#reading');
  const articles = reading.locator('.story-topic');
  const marks = page.locator('#learn .trail-prints svg.marked');
  const start = page.locator('#start-quiz');
  assert.equal(await articles.count(), 4);
  assert.equal(await marks.count(), 0, 'Capybara progress must be independent');
  assert.equal(await start.isEnabled(), false);
  await page.waitForSelector('#learn-scroll .pool-canvas');
  await page.locator('#learn-scroll').getByRole('button', {name: /К фактам/i}).waitFor();

  // The badge must reuse the reader entry. One Back from facts should
  // return to the camera even after opening a more detailed article.
  const entryDepth = await page.evaluate(() => history.length);
  await articles.first().locator('[data-fact-more]').tap();
  await page.waitForSelector('#fact-detail');
  await page.tap('#fact-detail .progress-icon');
  await page.waitForURL(/#facts$/);
  await page.waitForSelector('#learn');
  assert.equal(await page.evaluate(() => history.length), entryDepth + 1);
  assert.ok(await page.locator('#invite-title').evaluate(node => {
    const top = node.getBoundingClientRect().top - node.closest('#reading').getBoundingClientRect().top;
    return top >= 0 && top < 40;
  }));

  await page.tap('#learn .app-bar [data-guide-back]');
  await page.waitForURL(url('ar-animals.html?animal=capybara#camera'));
  await page.waitForSelector('#camera[data-feed=preview] #animal-actions');
  await page.tap('#camera-forward');
  await page.waitForSelector('#learn');
  assert.equal(await marks.count(), 0);

  // The locked test is a common first tap. At zero prints it must open the
  // first observation, not send a new visitor straight back to the pool.
  await page.tap('#learn .subnav [data-view="quiz"]');
  await page.tap('#quiz-locked [data-view="learn"]');
  await page.waitForSelector('#learn');
  await page.waitForFunction(() => {
    const view = document.querySelector('#reading').getBoundingClientRect();
    const title = document.querySelector('#fact-surface-title').getBoundingClientRect();
    return title.top >= view.top - 1 && title.bottom <= view.bottom;
  });

  // Read the first and last facts out of order. Jumping straight to the
  // footer must not credit the two skipped facts. Use the actual print
  // state to wait for each reading interval, even on a slow renderer.
  const order = [0, 3, 1, 2];
  for (const [step, index] of order.entries()) {
    const article = articles.nth(index);
    assert.equal(await article.locator('h3').textContent(), facts[index].title);
    if (index === 3) {
      await reading.evaluate(async el => {
        el.scrollTo({top: el.scrollHeight, behavior: 'instant'});
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
    }
    const entered = step > 0 && await article.locator('[data-fact-core]').evaluate(el => {
      el.scrollIntoView({block: 'center', behavior: 'instant'});
      return performance.now();
    });
    const revealed = await page.waitForFunction(i =>
      document.querySelectorAll('#reading .story-topic')[i].hasAttribute('data-revealed') && performance.now(), index);
    // The first and fourth can become visible before scrollIntoView above.
    // The two middle answers, however, have just entered the reader.
    if (index === 1 || index === 2) {
      assert.ok(await revealed.jsonValue() - entered >= 700, 'Print credited before the reading interval');
    }
    assert.equal(await marks.count(), step + 1, 'Only observations read on screen should earn a print');
    assert.equal(await start.isEnabled(), step === facts.length - 1);
  }
  await reading.evaluate(el => el.scrollTo({top: el.scrollHeight, behavior: 'instant'}));
  await start.tap();
  await page.waitForSelector('#quiz');
  assert.deepEqual(await tabs.allInnerTexts(), ['Камера', 'Факты', 'Тест']);
  const initialSize = page.viewportSize();
  for (const {text, correct} of facts) {
    assert.equal(await page.locator('#question-text').textContent(), text);
    // Measure before a tap can scroll the fourth answer into view.
    for (const [width, height] of [[320,480],[375,736],[412,740],[568,320],[667,375],
      [initialSize.width,initialSize.height]]) {
      await page.setViewportSize({width,height});
      assert.ok(await page.locator('#quiz-scroll').evaluate(el => {
        const bounds = el.getBoundingClientRect();
        const choices = [...el.querySelectorAll('#answers label.choice')];
        return choices.length === 4 && choices.every(choice => {
          const box = choice.getBoundingClientRect();
          return box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1 && box.height >= 44 &&
            box.left >= bounds.left - 1 && box.right <= bounds.right + 1;
        });
      }), 'Clipped or undersized answer at ' + width + '×' + height + ' — ' + text);
    }
    await chooseAnswer(page, correct);
    await page.tap('#check-answer');
  }
  await page.waitForSelector('#prize-dialog[open][data-phase=box]');
  await page.tap('#open-box');
  await checkStickers(page, 'capybara', {followLink:true});
  await page.tap('#show-patch');
  await page.waitForSelector('#prize-dialog[open][data-phase=patch] #prize-title');
  assert.equal(await page.locator('#prize-title').innerText(), 'Знаток капибары');
  assert.ok(await page.locator('#show-stickers').isVisible());
  assert.equal(await page.locator('#telegram-link').isVisible(), false);
  await page.tap('#prize-done');
  assert.match(await page.locator('#quiz-score').textContent(), /4 из 4/);
  assert.deepEqual(await tabs.allInnerTexts(), ['Камера', 'Факты', 'Тест']);
  await page.goBack();
  await page.waitForSelector('#learn');
  assert.ok(await reading.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight < 3),
    'After finishing the quiz the new reward button should still be fully visible');
  await page.tap('#learn .subnav [data-view=camera]');
  await page.waitForSelector('#camera[data-feed=preview] #animal-actions');
  await page.tap('#camera .app-bar [data-guide-back]');
  await page.waitForSelector('#choose [data-animal=capybara][aria-pressed=true]');
}

async function checkResultReload(page) {
  await page.waitForSelector('#result');
  const score = await page.locator('#quiz-score').textContent();
  const review = await page.locator('#quiz-review-items li').allTextContents();
  await page.reload();
  await page.waitForSelector('#result');
  assert.equal(await page.locator('#quiz-score').textContent(), score);
  assert.deepEqual(await page.locator('#quiz-review-items li').allTextContents(), review);
  assert.equal(await page.locator('#prize-dialog').isVisible(), false);
}

async function checkTelegramHandoff(page, animal, expected) {
  const context = page.context();
  const capture = route => route.fulfill({ contentType:'text/plain', body:'Captured locally' });
  await context.route(expected, capture);
  try {
    const [external] = await Promise.all([page.waitForEvent('popup'), page.tap('#telegram-link')]);
    try {
      await external.waitForURL(expected);
      assert.equal(await external.locator('body').innerText(), 'Captured locally');
      assert.ok(await external.evaluate(() => window.opener === null && !document.referrer));
    } finally {
      await external.close();
    }

    // Reopen the same earned reward. In Android the WebView intercepts
    // main-frame navigations, so the tap must target the current tab.
    const android = await context.newPage();
    try {
      await android.addInitScript(() => { window.Capacitor = {getPlatform: () => 'android'}; });
      await android.goto(url('ar-animals.html?animal=' + animal + '#result'));
      await android.tap('#reopen-prize');
      const link = android.locator('#prize-dialog[open][data-phase=stickers] #telegram-link');
      await link.waitFor();
      assert.equal(await link.getAttribute('href'), expected, animal);
      assert.equal(await link.getAttribute('target'), '_self', animal);
      await Promise.all([android.waitForURL(expected), link.tap()]);
      assert.equal(await android.locator('body').innerText(), 'Captured locally');
    } finally {
      await android.close();
    }
  } finally {
    await context.unroute(expected, capture);
  }
}

async function checkStickers(page, animal, {followLink = false} = {}) {
  const pack = page.locator('#prize-dialog[open][data-phase=stickers] .sticker-print');
  await pack.waitFor();
  assert.equal(await page.isVisible('#prize-title'),false);
  const images = await pack.locator('a[download] img').evaluateAll(nodes => Promise.all(nodes.map(async img => {
    await img.decode();
    const link = img.closest('a');
    return [link.download, img.src === link.href, img.naturalWidth, img.naturalHeight];
  })));
  const reactions = {
    raccoon: ['laugh','what','not-me','morning','running','where'],
    caracal: ['slyshal','osuzhdayu','denyak-net','ya-vsyo','shlyopnu','pon'],
    capybara: ['mne-po-kayfu','kapibardak','uzhe-lechu','ya-v-resurse','popodrobnee','reshaem-vopros'],
  };
  const poses = ['hello','love','sleep','walk', ...reactions[animal]];
  assert.deepEqual(images, poses.map(pose=>[animal+'-'+pose+'.webp',true,512,512]));
  const rows = await pack.locator('a[download]').evaluateAll(links => {
    const counts = new Map();
    for (const link of links) counts.set(link.offsetTop, (counts.get(link.offsetTop) || 0) + 1);
    return [...counts.values()];
  });
  assert.deepEqual(rows, [4,3,3]);
  assert.ok(await page.isVisible('#show-patch'));
  assert.ok(await page.isVisible('#pack-note'));
  const expected = stickerPacks[animal];
  const telegram = page.locator('#telegram-link');
  assert.ok(await telegram.isVisible(), animal);
  assert.equal(await telegram.getAttribute('href'), expected, animal);
  assert.equal(await telegram.getAttribute('target'), '_blank');
  if (followLink) await checkTelegramHandoff(page, animal, expected);
  assert.ok(await pack.isVisible(), 'The sticker sheet should stay open for ' + animal);
}

async function checkQuiz(page) {
  const box = page.locator('#prize-dialog[open] [data-stage="box"] .gr-button');
  const badge = page.locator('#prize-dialog[open] img.tracker-patch');
  const choose = async (step, index) => {
    assert.equal(await page.locator('#question-number').textContent(), 'Вопрос ' + (step + 1) + ' из 4');
    const position = await chooseAnswer(page, index);
    assert.equal(await page.locator('#result').isVisible(), false);
    assert.equal(await page.locator('#prize-dialog').isVisible(), false);
    return position;
  };
  const checkBadge = async () => {
    await badge.waitFor();
    await badge.evaluate(img => img.decode());
    assert.equal(await box.isVisible(), false);
    assert.match(await page.locator('#prize-dialog').innerText(), /Следопыт/i);
  };
  for (const [step, wrong] of [0, 1, 1, 2].entries()) {
    await choose(step, wrong);
    if (step === 2) {
      const order = await answerOrder(page);
      await page.reload();
      if (!await page.locator('#quiz').isVisible()) {
        await page.tap('.view:visible .subnav [data-view="quiz"]');
      }
      assert.equal(await page.locator('#question-number').textContent(), 'Вопрос 3 из 4');
      assert.deepEqual(await answerOrder(page), order);
      assert.equal(await answer(page, wrong).isChecked(), true);
      await page.tap('#previous-question');
      assert.equal(await answer(page, 1).isChecked(), true);
      await page.tap('#check-answer');
      assert.deepEqual(await answerOrder(page), order);
      assert.equal(await answer(page, wrong).isChecked(), true);
    }
    await page.tap('#check-answer');
  }
  assert.equal(await page.locator('#quiz-review-items li').count(), 4);
  assert.equal(await page.textContent('#result-title'), 'Молодец!');
  assert.match(await page.textContent('#result-body'), /У тебя получится!/);
  assert.equal(await page.isVisible('#quiz-review'), false);
  assert.equal(await page.isVisible('#toggle-review'), true);
  assert.ok(await page.locator('#retry-quiz').evaluate(button => {
    const rect = button.getBoundingClientRect();
    const view = button.closest('.result').getBoundingClientRect();
    return rect.top >= view.top && rect.bottom <= view.bottom &&
      button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
  }), 'Retry must be reachable before scrolling through all missed answers');
  await checkResultReload(page);
  assert.equal(await page.locator('#prize-dialog').isVisible(), false);
  assert.equal(await page.locator('#telegram-link').getAttribute('href'), null);
  const retry = async answers => {
    const positions = [];
    await page.tap('#retry-quiz');
    for (const [step, index] of answers.entries()) {
      positions.push(await choose(step, index));
      await page.tap('#check-answer');
    }
    return positions;
  };
  const raccoonKey = await retry([1, 2, 0, 3]);
  await box.waitFor();
  assert.ok(await page.locator('#open-box').isVisible());
  assert.equal(await badge.isVisible(), false);
  await box.tap();
  await page.waitForSelector('#prize-dialog[data-phase="opening"]');
  await checkStickers(page, 'raccoon', {followLink:true});
  await page.tap('#show-patch');
  await checkBadge();
  await page.tap('#prize-done');
  await page.waitForSelector('#prize-dialog[open]', {state: 'detached'});
  await page.waitForSelector('#result');
  assert.match(await page.locator('#quiz-score').textContent(), /4\s*(из|\/)\s*4/);
  assert.equal(await page.textContent('#result-title'), 'Все ответы верны!');
  await checkResultReload(page);

  // An earned badge survives a later failed attempt. Its copy must not
  // overwrite the latest score or imply that the retry was perfect.
  await retry([1, 2, 0, 2]);
  assert.match(await page.locator('#quiz-score').textContent(), /3\s*(из|\/)\s*4/);
  assert.equal(await page.locator('#quiz-review-items li').count(), 1);
  assert.equal(await page.textContent('#result-title'), 'Молодец!');
  assert.match(await page.textContent('#result-body'), /чуть-чуть/);
  assert.equal(await page.isVisible('#quiz-review'), false);
  await page.tap('#toggle-review');
  assert.equal(await page.isVisible('#quiz-review .review-correct'), true);
  await page.tap('#toggle-review');
  assert.equal(await page.isVisible('#quiz-review'), false);
  await checkResultReload(page);
  assert.equal(await page.locator('#prize-dialog').isVisible(), false);
  const perfect = /все (?:четыре |4 )?ответ(?:а|ы) верны|4\s*(из|\/)\s*4\s*верно/i;
  assert.doesNotMatch(await page.locator('#result').innerText(), perfect);
  await page.tap('#reopen-prize');
  await checkStickers(page, 'raccoon');
  await page.tap('#show-patch');
  await checkBadge();
  assert.doesNotMatch(await page.locator('#prize-dialog').innerText(), perfect);
  await page.tap('#close-prize');
  await page.tap('#reread-facts');
  assert.doesNotMatch(await page.locator('#study-end').innerText(), perfect);
  await page.reload();
  await page.waitForSelector('#learn');
  await page.tap('#learn .progress-icon');
  await checkStickers(page, 'raccoon');
  await page.tap('#show-patch');
  await checkBadge();
  assert.doesNotMatch(await page.locator('#prize-dialog').innerText(), perfect);
  assert.match(await page.locator('#prize-copy').textContent(), /3\s*(из|\/)\s*4/);
  await page.tap('#show-stickers');
  await checkStickers(page, 'raccoon');
  await page.tap('#show-patch');
  await page.tap('#prize-done');
  assert.equal(await page.locator('#prize-dialog').isVisible(), false);
  return raccoonKey;
}

const installXR = async page=>await page.addInitScript(()=>{
  // Synthetic poses only. Chrome still renders the production rig and GL shaders.
  Object.defineProperty(navigator,'xr',{configurable:true,value:{
    isSessionSupported:async()=>true,
    requestSession:async()=>Object.assign(new EventTarget(),{
      domOverlayState:{type:'screen'},visibilityState:'visible',updateRenderState(){},
      requestReferenceSpace:async()=>new EventTarget(),requestHitTestSource:async()=>({cancel(){}}),
      requestAnimationFrame:cb=>{window.advanceFrame=cb},
      async end(){this.dispatchEvent(new Event('end'))}
    })
  }});
  window.XRWebGLLayer=class {
    constructor(){this.framebuffer=null}
    getViewport(){return {x:0,y:0,width:300,height:150}}
  };
});
const checkFloor = async (page, animal)=>{
  assert.match(await page.locator('#camera-message').innerText(),/Нажми «Найти пол»/);
  assert.equal(await page.locator('#camera-animal').isVisible(), false);
  await page.tap('#place-animal');
  await page.waitForFunction(()=>typeof window.advanceFrame==='function');
  await page.evaluate(()=>{
    let clock=0;
    const eye={x:0,y:1.55,z:0};
    const matrix=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
    const views=[{projectionMatrix:matrix,transform:{inverse:{matrix},position:eye}}];
    function frames(normal,y,angle,moving=false) {
      for(let i=0;i<8;i++){
        const position={x:moving?i%2:0,y,z:-1.55};
        window.advanceFrame(clock+=100,{
          getViewerPose:()=>({transform:{matrix:{9:angle},position:eye},views}),
          getHitTestResults:()=>[{getPose:()=>({transform:{position,matrix:{5:normal}}})}]
        });
      }
    }
    for(const args of [[0,0,.6],[-1,0,.6],[1,.8,.6],[1,0,-.6],[1,0,.6,true]]){
      frames(...args);
      if(!document.querySelector('#floor-actions').hidden)throw Error('Invalid placement '+args);
    }
    frames(1,0,.6);
  });
  assert.equal(await page.locator('#floor-actions [data-motion=Walk]').getAttribute('aria-pressed'),'true');
  if (animal === 'capybara') await checkCapybaraMotions(page, '#floor-actions');
  await page.evaluate(()=>window.advanceFrame(5100,{getViewerPose:()=>null}));
  assert.match(await page.locator('#floor-status').textContent(),/Верни/);
  await page.tap('#floor-close');
  await page.waitForSelector('#animal-actions');
};

// No physical camera or file picker. Exercise both bridge contracts in the
// actual reward UI, including a WebKit environment without HTMLDialogElement.
async function checkMobileFallbacks(browser) {
  for (const platform of ['ios', 'android']) {
    const page = await browser.newPage({viewport:{width:320,height:568}, isMobile:true,
      hasTouch:true, reducedMotion:'reduce', serviceWorkers:'block'});
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    try {
      await page.addInitScript(platform => {
        if (platform === 'ios') {
          for (const method of ['open','showModal','close']) delete HTMLDialogElement.prototype[method];
        }
        Object.defineProperty(navigator,'xr',{value:undefined});
        window.files = [];
        window.Capacitor = {getPlatform:()=>platform, Plugins:{ParkStickers:{save:async ({filename})=>{
          window.files.push(filename);
          if (window.fail) throw Error('export unavailable');
          return {status:window.cancelSave ? 'cancelled' : 'saved'};
        }}}};
        const animal = new URLSearchParams(location.search).get('animal');
        if (animal) {
          const key = animal === 'raccoon' ? 'park-ar-raccoon-prototype-v4' : 'park-ar-' + animal + '-v1';
          localStorage.setItem(key,JSON.stringify({awardEarned:true}));
          localStorage.setItem('park-guide:quiz:' + animal + ':result','4');
        }
      }, platform);
      await page.goto(url('ar-animals.html'));
      await page.waitForSelector('.animal-open[href]');
      assert.equal(await page.locator('.animal-open').innerText(), 'Посмотреть в 3D');
      await page.tap('.animal-open');
      await page.waitForSelector('#camera[data-feed=preview]');
      assert.equal(new URL(page.url()).searchParams.get('mode'), '3d');
      assert.equal(await page.innerText('#camera [data-view=camera]'),'3D');
      assert.equal(await page.locator('video').first().evaluate(v=>v.srcObject),null);
      for (const animal of Object.keys(stickerPacks)) {
        await page.goto(url('ar-animals.html?animal=' + animal + '#result'));
        await page.tap('#reopen-prize');
        await page.tap('#open-box');
        const grid = page.locator('.sticker-print');
        await grid.waitFor();
        assert.equal(await grid.locator('button:enabled').count(),10);
        assert.equal(await grid.locator('a').count(),0);
        const names = await grid.locator('img').evaluateAll(imgs=>imgs.map(img=>new URL(img.src).pathname.split('/').pop()));
        for (const button of await grid.locator('button').all()) await button.tap();
        assert.deepEqual(await page.evaluate(()=>window.files.splice(0)),names);
        assert.equal(await page.innerText('#pack-note'),'Стикер сохранён.');
        await page.evaluate(()=>window.cancelSave=true);
        await grid.locator('button').first().tap();
        assert.match(await page.innerText('#pack-note'),/отменено/);
        await page.evaluate(()=>window.fail=true);
        await grid.locator('button').first().tap();
        assert.match(await page.innerText('#pack-note'),/Не удалось/);
        await page.tap('#show-patch');
        await page.tap('#prize-done');
        await page.waitForFunction(()=>!history.state?.trailPrize);
        assert.equal(await page.locator('#result').getAttribute('aria-hidden'),null);
        await page.tap('#reopen-prize');
        await grid.waitFor();
        await page.keyboard.press('Escape');
        await page.waitForFunction(()=>!history.state?.trailPrize);
        assert.ok(await page.locator('#prize-dialog').isHidden());
      }
      assert.deepEqual(errors,[]);
    } finally { await page.close(); }
  }
}

async function check(browser) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    permissions: ['camera'], serviceWorkers: 'block', locale: 'ru-RU',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  // Context routing also covers the first request of a newly opened tab.
  await context.route('**/*', route => new URL(route.request().url()).origin === demo.origin
    ? route.continue() : route.abort());

  for (const file of ['index.html', 'map.html', 'ar-animals.html?v=1']) {
    const response = await context.request.get(url(file));
    assert.equal(response.status(), 200);
    const policy = response.headers()['permissions-policy'];
    assert.ok(policy.includes(file.startsWith('ar-') ? 'camera=(self)' : 'camera=()'), file);
    assert.ok(policy.includes('microphone=()'), file);
  }

  await installXR(page);
  await page.goto(url('index.html#park'));
  await page.tap('a.z-ar-primary');
  await page.waitForSelector('#choose');
  assert.equal(await page.locator('#animal-selector .animal-switch button').count(),3);
  assert.equal(await page.locator('#camera-video').evaluate(video=>video.srcObject),null);
  await page.tap('#animal-selector .animal-switch [data-animal=raccoon]');
  await page.waitForSelector('#animal-selector .animal-deck[data-state=ready][data-animal=raccoon] canvas');
  assert.equal(await page.locator('#camera-video').evaluate(video=>video.srcObject),null);
  assert.equal(await page.locator('.animal-open').innerText(), 'Встретить в AR');
  await page.tap('#animal-selector .animal-open');
  await page.waitForSelector('#camera[data-feed=live]');


  assert.match(await page.locator('#camera-toggle').innerText(), /Посмотреть без камеры/i);
  assert.equal(await page.locator('#camera-video').evaluate(video => video.srcObject.getAudioTracks().length), 0);
  const track = await page.evaluateHandle(() => document.getElementById('camera-video').srcObject.getVideoTracks()[0]);
  assert.equal(await track.evaluate(t => t.readyState), 'live');
  await checkFloor(page);
  for (const action of ['Walk', 'Eat', 'Rest']) {
    const control = page.locator('#animal-actions [data-motion="' + action + '"]');
    await control.tap();
    assert.equal(await control.getAttribute('aria-pressed'), 'true');
  }
  await page.tap('#camera-forward');
  assert.equal(await track.evaluate(t => t.readyState), 'ended');
  await track.dispose();
  await checkSingleSwipe(page);
  await resetTrail(page);
  await checkTrail(page);
  const raccoonKey = await checkQuiz(page);

  // Voluntarily leaving live mode must also work with permission granted.
  await page.tap('#learn .subnav [data-view="camera"]');
  if (await page.locator('#camera[data-feed=preview]').count()) await page.tap('#camera-toggle');
  await page.waitForSelector('#camera[data-feed=live]');
  await page.tap('#camera-toggle');
  await page.waitForSelector('#camera[data-feed=preview] #camera-animal');
  assert.equal(await page.locator('#camera-video').evaluate(video => video.srcObject), null);
  await page.goBack();
  await page.waitForSelector('#learn');

  await page.setViewportSize({width: 320, height: 568});
  await page.goto(url('ar-animals.html?animal=caracal#camera'));
  await page.waitForSelector('#camera[data-feed=live]');
  assert.equal(await page.locator('#camera h1').innerText(),'Каракал');
  assert.equal(await page.locator('#camera').getAttribute('data-model'),'assets/ar/caracal.glb');
  assert.equal(await page.locator('#model-poster').getAttribute('src'),'assets/ar/caracal-portrait.webp');
  assert.doesNotMatch(await page.locator('#camera').innerText(),/енот/i);
  const catActions = ['Гуляет','Ест','Играет'];
  assert.deepEqual(await page.locator('#floor-actions button').allTextContents(),catActions);
  await checkFloor(page);
  assert.deepEqual(await page.locator('#animal-actions button').allTextContents(),catActions);
  assert.ok(await page.locator('#animal-actions').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  for (const action of ['Walk','Eat','Play']) {
    const control = page.locator('#animal-actions [data-motion="'+action+'"]');
    await control.tap();
    assert.equal(await control.getAttribute('aria-pressed'),'true');
  }
  await page.goto(url('ar-animals.html?animal=capybara#camera'));
  await page.waitForSelector('#camera[data-feed=live]');
  assert.equal(await page.locator('#camera-title').innerText(), 'Найди место для капибары');
  assert.doesNotMatch(await page.locator('#camera').innerText(), /енот|каракал/i);
  const loaded = page.waitForResponse(url('assets/ar/capybara.glb'));
  await checkFloor(page, 'capybara');
  assert.ok((await loaded).ok(), 'The AR capybara model must load from the visitor server');
  await checkCapybaraMotions(page, '#animal-actions');
  await page.tap('#camera-forward');
  await page.waitForSelector('#learn-scroll .pool-canvas');
  assert.equal(await page.locator('#camera-video').evaluate(video => video.srcObject), null);

  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')),
    });
  });
  await page.goto(url('ar-animals.html?case=denied#camera'));
  await page.waitForSelector('#camera[data-feed=preview] #camera-animal');
  assert.ok(await page.locator('#camera-toggle').isVisible());
  await page.tap('#camera-forward');
  await page.waitForSelector('#learn');
  assert.equal(await page.locator('#reading').evaluate(el => el.scrollTop), 0);
  assert.equal(await page.locator('#learn .trail-prints svg.marked').count(), 4);
  assert.ok(await page.locator('#learn-phase').evaluate(el =>
    el.offsetHeight <= document.querySelector('#learn-stage').offsetHeight + 1));
  assert.ok(await page.locator('#reading').evaluate(el => el.scrollWidth <= el.clientWidth + 1));

  await resetTrail(page);
  await checkSingleSwipe(page);

  // Start a fresh visit and read the full stories instead of the short answers.
  await resetTrail(page);
  for (const [index, [id]] of observations.entries()) {
    const more = page.locator('#' + id + ' [data-fact-more]');
    await more.tap();
    await page.waitForSelector('#detail-sections p');
    assert.ok(await page.locator('#fact-detail .app-bar').evaluate(bar => {
      const positions = Array.from(bar.children, item => {
        const rect = item.getBoundingClientRect();
        return rect.top + rect.height / 2;
      });
      return Math.max(...positions) - Math.min(...positions) <= 1;
    }), 'Detail toolbar should stay on one row');
    await page.locator('#detail-sections p').first().evaluate(el => el.scrollIntoView({block: 'center'}));
    await page.waitForFunction(count =>
      document.querySelectorAll('#learn .progress-label .trail-prints svg.marked').length === count, index + 1);
    if (index === 0) await page.goBack();
    else if (index === 1) await page.tap('#fact-detail [data-guide-back]');
    else if (index === 2) await page.tap('#detail-back');
    else await page.evaluate(() => document.querySelector('#fact-detail:not([hidden]) #detail-back').click());
    await page.waitForURL(/#facts$/);
    await page.waitForSelector('#learn');
    assert.ok(await more.evaluate(el => {
      const box = el.getBoundingClientRect();
      const view = document.querySelector('#reading').getBoundingClientRect();
      return box.bottom > view.top && box.top < view.bottom;
    }));
  }
  await page.tap('#start-quiz');
  await page.waitForSelector('#answers label.choice');
  assert.ok(await page.locator('#quiz-scroll').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await page.goBack();
  await page.waitForSelector('#learn');
  await page.goto(url('ar-animals.html'));
  await checkCapybaraTrail(page);
  await page.tap('.animal-switch [data-animal=caracal]');
  await page.tap('.animal-open');
  await page.waitForSelector('#camera[data-feed=preview] #animal-actions');
  assert.match(page.url(),/animal=caracal#camera$/);
  assert.doesNotMatch(await page.locator('#camera').innerText(),/енот/i);
  await page.tap('#camera .app-bar [data-guide-back]');
  await page.waitForSelector('[data-animal=caracal][aria-pressed=true]');
  await page.tap('.animal-open');
  await page.waitForSelector('#camera[data-feed=preview] #animal-actions');
  await page.tap('#camera .subnav [data-view="learn"]');
  await page.waitForSelector('#learn-scroll svg[role=img]');
  assert.equal(await page.locator('#invite-title').innerText(),'Знак «Знаток каракала»');
  assert.equal(await page.locator('#learn [data-view="camera"]').innerText(),'Камера');
  const marks = page.locator('#learn .progress-label .marked');
  assert.equal(await marks.count(),0,'Caracal progress must be independent');
  await page.tap('#learn .progress-icon');
  assert.ok(await page.locator('#invite-title').evaluate(heading=>{
    const view = document.querySelector('#reading').getBoundingClientRect();
    const box = heading.getBoundingClientRect();
    return box.top >= view.top && box.bottom <= view.bottom;
  }), 'The reward shortcut must land on the explanation, including during the caracal intro');
  await page.tap('#begin-trail');
  await page.tap('#fact-ears [data-fact-more]');
  await page.waitForSelector('#detail-sections p');
  await page.goBack();
  await page.waitForSelector('#learn');
  await readObservations(page,4);
  await page.locator('#reading').evaluate(el=>el.scrollTop=el.scrollHeight);
  await page.waitForSelector('#start-quiz:enabled');
  assert.equal(await marks.count(),4);
  await page.tap('#start-quiz');
  const caracalKey = [];
  for(const [i,n] of [1,2,0,3].entries()){
    caracalKey.push(await chooseAnswer(page, n));
    await page.tap('#check-answer');
    if(i===0){
      const order = await answerOrder(page);
      await page.reload();
      await page.waitForSelector('#question-text');
      assert.match(await page.locator('#question-number').innerText(),/2 из 4/);
      assert.deepEqual(await answerOrder(page), order);
    }
  }
  assert.notDeepEqual(caracalKey, raccoonKey, 'Different animals must not share the answer pattern');
  // Closing an unopened box must leave it available after a failed retry.
  await page.waitForSelector('#prize-dialog[data-phase=box]');
  await page.tap('#close-prize');
  await checkResultReload(page);
  await page.tap('#retry-quiz');
  for (const id of [1,2,0,2]) {
    await chooseAnswer(page, id);
    await page.tap('#check-answer');
  }
  assert.match(await page.locator('#quiz-score').textContent(), /3 из 4/);
  await checkResultReload(page);
  await page.tap('#reopen-prize');
  await page.waitForSelector('#prize-dialog[data-phase=box]');
  assert.doesNotMatch(await page.locator('#prize-dialog').innerText(), /все четыре ответа верны/i);
  await page.tap('#open-box');
  await checkStickers(page, 'caracal', {followLink:true});
  await page.tap('#show-patch');
  await page.waitForSelector('#prize-title');
  assert.match(await page.locator('#prize-copy').textContent(), /3 из 4/);
  assert.equal(await page.locator('#prize-title').innerText(),'Знаток каракала');
  assert.ok(await page.locator('.tracker-patch').evaluate(el=>el.src.includes('caracal-patch') && el.naturalWidth>0));
  assert.ok(await page.locator('#show-stickers').isVisible());
  assert.equal(await page.locator('#telegram-link').isVisible(),false);
  await page.tap('#prize-done');
  for (const last of [3,2,2]) {
    await page.tap('#retry-quiz');
    for (const n of [1,2,0,last]) {
      await chooseAnswer(page, n);
      await page.tap('#check-answer');
    }
    await page.waitForSelector('#result');
    const expected = last===3 ? '4 из 4' : '3 из 4';
    assert.ok((await page.locator('#quiz-score').textContent()).includes(expected));
    assert.equal(await page.locator('#prize-dialog').isVisible(),false);
    assert.match(await page.locator('#result-body').textContent(),/Знаток каракала.*сохранён/);
    if (last === 2) {
      // One scroll area on a short screen. A retry should return to the
      // heading, even when the previous review was scrolled to its buttons.
      const scroller = page.locator('#result .result');
      assert.equal(await scroller.evaluate(el => el.scrollTop), 0);
      assert.equal(await page.isVisible('#quiz-review'), false);
      await page.tap('#toggle-review');
      assert.ok(await page.locator('#quiz-review').evaluate(el => el.scrollHeight <= el.clientHeight + 1));
      assert.ok(await scroller.evaluate(el => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop > 0;
      }));
    }
    await page.tap('#reopen-prize');
    await checkStickers(page, 'caracal');
    await page.tap('#show-patch');
    await page.waitForSelector('#prize-dialog[data-phase=patch]');
    assert.ok((await page.locator('#prize-copy').textContent()).includes(expected));
    await page.tap('#prize-done');
  }
  // A pre-shuffle result has a score but no choices to review. A newer
  // unfinished draft must still resume with the original option order.
  await page.evaluate(() => localStorage.setItem('park-guide:quiz:caracal:result', '2'));
  await page.reload();
  await page.waitForSelector('#result');
  assert.match(await page.locator('#quiz-score').textContent(), /2 из 4/);
  assert.equal(await page.textContent('#result-title'), 'Молодец!');
  assert.match(await page.textContent('#result-body'), /Половина ответов верна/);
  assert.equal(await page.locator('#quiz-review-items li').count(), 0);
  assert.equal(await page.isVisible('#toggle-review'), false);
  assert.ok(await page.locator('#reopen-prize').isVisible());
  await page.evaluate(() => localStorage.setItem('park-guide:quiz:caracal:1',
    JSON.stringify({questionIndex: 1, submissions: [1, 2]})));
  await page.goto(url('ar-animals.html?animal=caracal&legacy=1#quiz'));
  await page.waitForSelector('#question-text');
  assert.match(await page.locator('#question-number').innerText(), /2 из 4/);
  assert.deepEqual(await answerOrder(page), [0, 1, 2, 3]);
  assert.equal(await answer(page, 2).isChecked(), true);
  assert.deepEqual(errors, []);
  await context.close();
}

async function checkTrailReturn(browser) {
  const context = await browser.newContext({
    viewport:{width:320,height:568}, isMobile:true, hasTouch:true,
    reducedMotion:'reduce', locale:'ru-RU', serviceWorkers:'block',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(11000);
  await page.addInitScript(() => Object.defineProperty(navigator,'xr',{value:undefined}));
  await page.route('**/*', route => new URL(route.request().url()).origin === demo.origin
    ? route.continue() : route.abort());
  try {
    for (const animal of ['raccoon','caracal','capybara']) {
      await page.goto(url('ar-animals.html?animal=' + animal + '#camera'));
      await page.waitForSelector('#animal-actions');
      await page.tap('#animal-actions [data-motion=Eat]');
      await page.tap('#camera-forward');
      const reader = page.locator('#reading');
      const marks = page.locator('#learn .trail-prints svg.marked');
      assert.equal(await marks.count(),0);
      await page.tap('#learn .subnav [data-view=quiz]');
      assert.equal(await page.locator('#quiz-locked button').innerText(),'К первому факту');
      await page.tap('#quiz-locked [data-view=learn]');
      await page.waitForSelector('#learn .trail-prints svg:first-child.marked',{state:'attached'});
      if (animal === 'caracal') {
        await page.locator('#fact-ears .story-more').tap();
        assert.equal(await page.locator('#fact-detail-title').innerText(),'Два звука сразу');
        assert.match(await page.locator('#detail-image').getAttribute('src'),/caracal-portrait/);
        await page.tap('#detail-back');
        await page.waitForURL(/#facts$/);
      }
      await readObservations(page,3);
      await marks.nth(2).waitFor({state:'attached'});
      assert.equal(await marks.count(),3);
      const top = await reader.evaluate(el => el.scrollTop);
      assert.ok(top>0);
      await page.tap('#learn .subnav [data-view=camera]');
      await page.waitForSelector('#animal-actions');
      assert.equal(await page.locator('#animal-actions [aria-pressed=true]').count(),0);
      // The unselected action must actually be still, even after playing Eat.
      const canvas = page.locator('#park-model canvas');
      const before = await canvas.screenshot();
      await page.waitForTimeout(360);
      assert.ok((await canvas.screenshot()).equals(before),'Model kept moving without an active action');
      const zoom = page.locator('#model-closeup');
      await zoom.tap();
      assert.equal(await zoom.getAttribute('aria-pressed'),'true');
      const portrait = await canvas.screenshot();
      assert.ok(!portrait.equals(before),'Portrait did not reframe the model');
      assert.ok((await canvas.screenshot()).equals(portrait),'Portrait moved under reduced motion');
      await zoom.tap();
      assert.equal(await zoom.getAttribute('aria-pressed'),'false');
      assert.ok((await canvas.screenshot()).equals(before),'Zoom out did not restore the full view');
      await page.tap('#camera-forward');
      assert.ok(Math.abs((await reader.evaluate(el => el.scrollTop))-top)<2,'Camera return lost the reading position');
      await page.tap('#learn .subnav [data-view=quiz]');
      assert.equal(await page.locator('#quiz-locked h2').innerText(),'Остался один факт');
      await page.tap('#quiz-locked [data-view=learn]');
      await marks.nth(3).waitFor({state:'attached'});
      assert.ok(await page.locator('#start-quiz').isEnabled());
    }
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.BROWSER_EXE, headless: true,
    args: ['--use-fake-device-for-media-stream','--enable-unsafe-swiftshader'],
  });
  try {
    await check(browser);
    await checkTrailReturn(browser);
    await checkMobileFallbacks(browser);
    console.log('AR checks passed. All three animals, capybara pool, camera, placement, single swipe, details, history, draft, gift, badge, stickers, retry, fallback, reduced motion.');
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
