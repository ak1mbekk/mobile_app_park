'use strict';

// Usage: node scripts/check-ar-gestures.cjs path/to/AnimalPark-Local.html
// Set BROWSER_EXE to use an installed Chrome instead of Playwright's Chromium.
const assert = require('node:assert/strict');
const { realpathSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function check(browser, file, width, height) {
  const context = await browser.newContext({
    viewport: {width, height}, isMobile: true, hasTouch: true, offline: true,
    locale: 'ru-RU', reducedMotion: 'no-preference', serviceWorkers: 'block',
  });
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  // Software WebGL may need several seconds for shader compilation and
  // the first frame after a species change.
  const modelTimeout = 60000;
  page.setDefaultTimeout(20000);
  const frame = page.frameLocator('iframe[name=park]');
  const el = selector => frame.locator(selector);
  const deck = el('#choose .animal-deck');
  const canvas = deck.locator('canvas');
  const pause = el('#choose .animal-pause');
  const open = el('#choose .animal-open');
  const animals = ['raccoon','caracal','capybara'];
  const about = {
    raccoon:'Узнаёт мир на ощупь', caracal:'Ловит птиц на лету', capybara:'Самый крупный грызун в мире',
  };
  const choice = id => '#choose .animal-switch button[data-animal="' + id + '"]';
  const reader = el('#reading');
  const hero = '#learn-scroll svg[role="img"]';
  const phase = name => el(hero + '[data-phase="' + name + '"]').waitFor();

  // Send real, continuous touch gestures with Chromium's normal click synthesis.
  async function swipe(x, y, dx, dy, reverse = false) {
    const steps = 8;
    for (let i = 0; i <= steps * (reverse ? 2 : 1); ++i) {
      const t = 1 - Math.abs(1 - i / steps);
      await client.send('Input.dispatchTouchEvent', {
        type: i ? 'touchMove' : 'touchStart',
        touchPoints: [{x:x + t*dx, y:y + t*dy, id:1}],
      });
      await page.waitForTimeout(20);
      if (dx && i === steps/2) await checkPicker();
    }
    await client.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  }

  async function selected(id, tipId = id) {
    await el(choice(id) + '[aria-pressed="true"]').waitFor();
    await el('#choose .animal-deck[data-animal="' + id + '"][data-state="ready"] canvas')
      .waitFor({timeout:modelTimeout});
    // The previous tooltip can remain in the DOM during its exit transition.
    await page.frame({name:'park'}).waitForFunction(id => {
      const tips = document.querySelectorAll('#choose .animal-tooltip');
      const tip = tips[0];
      if (tips.length !== 1 || tip.dataset.tip !== id ||
          !tip.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) ||
          Number(getComputedStyle(tip).opacity) < .98) return false;
      // Framer Motion's spring can keep moving after opacity reaches one.
      return Math.abs(tip.getBoundingClientRect().width - tip.offsetWidth) <= 1;
    },tipId);
    await el('#choose .animal-tooltip').waitFor({state:'visible'});
    await el('#animal-selector').evaluate(async node => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(resolve));
      const animations = node.getAnimations({subtree:true}).filter(a => a.effect.getTiming().iterations !== Infinity);
      await Promise.allSettled(animations.map(a => a.finished));
    });
    assert.equal(new URL(page.url()).hash,'#ar','Selection unexpectedly opened an animal');
    const eye = await canvas.evaluate(node => node.eyeCheck);
    assert.ok(eye?.valid > 0,id + ' preview did not upload a finite camera position');
    assert.equal(eye.invalid,null,id + ' preview uploaded invalid camera coordinates: ' + eye.invalid);
    const pressed = el('#choose .animal-switch button[aria-pressed="true"]');
    assert.equal(await pressed.count(),1);
    assert.equal(await pressed.getAttribute('data-animal'),id);
    const href = 'ar-animals.html?animal=' + id + '#camera';
    assert.equal(await deck.getAttribute('href'),null,'The 3D preview must not open the camera');
    assert.equal(await open.getAttribute('href'),href);
    assert.equal(await open.innerText(),'Встретить в AR');
    await checkPicker(id,tipId);
  }

  // Check in the iframe's coordinates, before Playwright can scroll a clipped
  // button into view. The three choices must also stay usable during a drag.
  async function checkPicker(selectedId,tipId) {
    const choices = await deck.evaluate(async (node,{id,tipId,description}) => {
      const buttons = [...document.querySelectorAll('#choose .animal-switch button')];
      const photos = buttons.map(button => button.querySelector('.animal-thumbnail img'));
      if (photos.length !== 3 || photos.includes(null)) throw new Error('Expected three portrait images');
      await Promise.all(photos.map(photo => photo.decode()));
      const visible = (element,owner,name) => {
        if (!element) throw new Error(name + ' is missing');
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.x + rect.width/2,rect.y + rect.height/2);
        if (!element.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) ||
            !rect.width || !rect.height || (owner && !owner.contains(hit))) throw new Error(name + ' is hidden');
        if (rect.left < -1 || rect.top < -1 || rect.right > innerWidth+1 || rect.bottom > innerHeight+1)
          throw new Error(name + ' extends outside the viewport');
        return rect;
      };
      const controls = [document.querySelector('#choose .app-bar'),node,...buttons,document.querySelector('#choose .animal-open')];
      const boxes = controls.map(control => {
        const name = control === node ? '3D preview' : control.dataset.animal || control.className;
        return {name,box:visible(control,control,name),choice:buttons.includes(control)};
      });
      for (const [i,{name,box,choice}] of boxes.entries()) {
        for (const other of boxes.slice(i+1)) {
          if (choice && other.choice) continue; // Only the portrait rims may overlap.
          const b = other.box;
          if (Math.min(box.right,b.right)-Math.max(box.left,b.left) > 1 &&
              Math.min(box.bottom,b.bottom)-Math.max(box.top,b.top) > 1)
            throw new Error(name + ' overlaps ' + other.name);
        }
      }
      const panel = document.querySelector('#animal-selector');
      if (panel.scrollWidth > panel.clientWidth+1 || panel.scrollHeight > panel.clientHeight+1)
        throw new Error('Animal picker overflows its panel');
      if (new Set(photos.map(photo => photo.currentSrc)).size !== 3)
        throw new Error('Expected three distinct portraits');
      if (node.closest('a[href]') || node.querySelector('.animal-slide,a[href]'))
        throw new Error('Unexpected photo slide or link in the 3D viewer');
      const crops = buttons.map((button,i) => {
        const animal = button.dataset.animal;
        if (button.querySelector(':scope > strong') || !button.getAttribute('aria-label')?.trim() ||
            !['true','false'].includes(button.getAttribute('aria-pressed')))
          throw new Error('Invalid portrait button: ' + animal);
        visible(photos[i],button,animal + ' portrait');
        const thumb = button.querySelector('.animal-thumbnail');
        const crop = visible(thumb,button,animal + ' crop');
        const radius = getComputedStyle(thumb).borderTopLeftRadius;
        if (Math.abs(crop.width-crop.height) > 1 ||
            parseFloat(radius) < (radius.endsWith('%') ? 50 : thumb.offsetWidth/2-.5))
          throw new Error(animal + ' portrait is not circular');
        // Check the actual hit target, including the corners of the central
        // 44 × 44 CSS pixels. A raised neighbour must not steal a touch.
        const x = crop.left + crop.width/2, y = crop.top + crop.height/2;
        const bounds = button.getBoundingClientRect();
        if (bounds.width < 44 || bounds.height < 44) throw new Error(animal + ' button is too small');
        for (const dx of [-21.5,0,21.5]) for (const dy of [-21.5,0,21.5]) {
          if (!button.contains(document.elementFromPoint(x+dx,y+dy)))
            throw new Error(animal + ' misses 44×44 touch area at ' + [dx,dy]);
        }
        return crop;
      });
      if (id) {
        for (let i = 1; i < crops.length; i++) {
          const left = crops[i-1], right = crops[i];
          const overlap = left.right - right.left;
          if (overlap <= 0 || overlap >= .5*Math.min(left.width,right.width))
            throw new Error('Unexpected portrait overlap: ' + overlap + 'px');
        }
        const surfaces = node.querySelectorAll('canvas');
        if (surfaces.length !== 1) throw new Error(id + ' needs exactly one canvas');
        const canvas = surfaces[0];
        const surface = visible(canvas,canvas,id + ' 3D preview');
        const frame = node.getBoundingClientRect();
        if (!canvas.width || !canvas.height || surface.left < frame.left-1 || surface.right > frame.right+1 ||
            surface.top < frame.top-1 || surface.bottom > frame.bottom+1)
          throw new Error(id + ' 3D preview is empty or clipped');
        const pause = document.querySelector('#choose .animal-pause');
        const control = visible(pause,pause,'Pause button');
        if (control.width < 44 || control.height < 44 || !['true','false'].includes(pause.getAttribute('aria-pressed')))
          throw new Error('Invalid 3D pause control');
        const tip = document.querySelector('#choose .animal-tooltip');
        const box = visible(tip,null,tipId + ' tooltip');
        const target = buttons.findIndex(button => button.dataset.animal === tipId);
        const crop = crops[target], x = crop.left + crop.width/2;
        if (tip.dataset.tip !== tipId || box.left > x || box.right < x || box.bottom > crop.top+1)
          throw new Error(tipId + ' tooltip is clipped or misplaced');
        const name = buttons[target].getAttribute('aria-label').split('. ')[0];
        for (const [selector,text] of [['strong',name],['span',description]]) {
          const label = tip.querySelector(selector);
          const rect = visible(label,null,tipId + ' ' + selector);
          if (label.textContent.trim() !== text || rect.left < box.left-1 || rect.right > box.right+1 ||
              rect.top < box.top-1 || rect.bottom > box.bottom+1 ||
              (label.clientWidth && label.scrollWidth > label.clientWidth+1) ||
              (label.clientHeight && label.scrollHeight > label.clientHeight+1))
            throw new Error(tipId + ' tooltip needs visible text: ' + text);
        }
      }
      return buttons.map(button => [button.dataset.animal,button.getAttribute('aria-label').split('. ')[0]]);
    },{id:selectedId,tipId,description:about[tipId]});
    assert.deepEqual(choices.map(([id]) => id),animals);
    assert.match(choices[0][1],/^Енот(?:-полоскун)?$/);
    assert.deepEqual(choices.slice(1).map(([,label]) => label),['Каракал','Капибара']);
  }

  async function tapChoice(id) {
    const box = await el(choice(id) + ' .animal-thumbnail').boundingBox();
    await page.touchscreen.tap(box.x + box.width/2,box.y + box.height/2);
    await selected(id);
  }

  // Locator.tap() may reposition a partly covered control before tapping it.
  // A visitor tapping the visible label must hit the control where it is.
  async function tapCenter(control) {
    await control.waitFor();
    const box = await control.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, 'Undersized tap target: ' + await control.innerText());
    assert.ok(await control.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return node.contains(document.elementFromPoint(rect.x + rect.width/2, rect.y + rect.height/2));
    }), 'Covered tap target: ' + await control.innerText());
    await page.touchscreen.tap(box.x + box.width/2, box.y + box.height/2);
  }

  // WebGL need not preserve its back buffer. Compare the composited pixels
  // at the centre, away from the pause control, tooltip and any hint text.
  async function previewPixels(clip) {
    const png = await page.screenshot({clip,scale:'css',timeout:modelTimeout});
    return page.evaluate(async data => {
      const bytes = Uint8Array.from(atob(data),c => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      const ctx = new OffscreenCanvas(64,64).getContext('2d');
      ctx.drawImage(image,0,0,64,64);
      image.close();
      return Array.from(ctx.getImageData(0,0,64,64).data);
    },png.toString('base64'));
  }

  function changedFraction(a,b) {
    let count = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2])) > 12) count++;
    }
    return count*4/a.length;
  }

  async function checkRotation() {
    const box = await canvas.boundingBox();
    const x = box.x + box.width/2, y = box.y + box.height/2;
    const dx = box.width*.32;
    const clip = {
      x:Math.round(box.x + box.width*.18), y:Math.round(box.y + box.height*.2),
      width:Math.floor(box.width*.64), height:Math.floor(box.height*.55),
    };
    assert.equal(await pause.getAttribute('aria-pressed'),'false');
    await tapCenter(pause);
    await el('#choose .animal-pause[aria-pressed=true]').waitFor();
    await page.touchscreen.tap(x,y);
    await selected('raccoon');
    const before = await previewPixels(clip);
    await page.waitForTimeout(300);
    assert.ok(changedFraction(before,await previewPixels(clip)) < .001,'The paused model kept moving');

    await swipe(x,y,-dx,0);
    await selected('raccoon');
    assert.equal(await pause.getAttribute('aria-pressed'),'true');
    const turned = await previewPixels(clip);
    const touchChange = changedFraction(before,turned);
    assert.ok(touchChange > .02,'Touch drag changed too little of the paused preview: ' + touchChange);

    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y,{steps:6});
    await page.mouse.up();
    await selected('raccoon');
    assert.equal(await pause.getAttribute('aria-pressed'),'true');
    const returned = await previewPixels(clip);
    const mouseChange = changedFraction(turned,returned);
    assert.ok(mouseChange > .02,'Mouse drag changed too little of the paused preview: ' + mouseChange);
    await page.mouse.click(x,y);
    await selected('raccoon');
    assert.equal(await pause.getAttribute('aria-pressed'),'true');
    await tapCenter(pause);
    await el('#choose .animal-pause[aria-pressed=false]').waitFor();
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(300);
      if (changedFraction(returned,await previewPixels(clip)) > .001) return;
    }
    assert.fail('The model did not resume after the second tap');
  }

  try {
    // Track the picker camera only. The shadow pass also writes a vec3, so a
    // healthy shadow must not mask a missing or invalid eye uniform.
    await page.addInitScript(() => {
      if (window === window.top) return;
      const gl = WebGL2RenderingContext.prototype;
      const {getUniformLocation,uniform3f} = gl;
      const eyes = new WeakSet();
      let firstFrame = true;
      gl.getUniformLocation = function(program,name) {
        const loc = getUniformLocation.call(this,program,name);
        if (loc && name === 'eye' && this.canvas.matches?.('#choose .animal-deck canvas')) {
          eyes.add(loc);
          this.canvas.eyeCheck = {valid:0,invalid:null};
        }
        return loc;
      };
      gl.uniform3f = function(loc,x,y,z) {
        if (eyes.has(loc)) {
          const check = this.canvas.eyeCheck;
          if ([x,y,z].every(Number.isFinite)) check.valid++;
          else check.invalid = [x,y,z].join(', ');
          if (firstFrame) {
            firstFrame = false;
            // Reproduce a resize redraw timestamped before the synchronous
            // initial draw. Restore RAF before any subsequent UI events.
            const raf = window.requestAnimationFrame;
            const early = Math.max(1,(document.timeline.currentTime ?? 0) - 3);
            window.requestAnimationFrame = callback => {
              window.requestAnimationFrame = raf;
              return raf.call(window,() => {
                window.dispatchEvent(new Event('resize'));
                callback(early);
              });
            };
            queueMicrotask(() => { window.requestAnimationFrame = raf; });
          }
        }
        return uniform3f.call(this,loc,x,y,z);
      };
    });
    await page.goto(file + '#ar',{timeout:modelTimeout});
    await selected('raccoon');
    // Hover changes the tooltip, keeping the model and camera link intact.
    const preview = await el(choice('caracal') + ' .animal-thumbnail').boundingBox();
    await page.mouse.move(preview.x + preview.width/2,preview.y + preview.height/2);
    await selected('raccoon','caracal');
    await page.mouse.move(1,1);
    await selected('raccoon');
    await checkRotation();

    // Only the portrait strip changes species. Exercise wrap-around in
    // both directions, including a drag back to the original touch point.
    const strip = await el('#choose .animal-switch').boundingBox();
    const middle = await el(choice('caracal') + ' .animal-thumbnail').boundingBox();
    const midX = middle.x + middle.width/2, midY = middle.y + middle.height/2;
    const delta = strip.width*.34;
    for (const direction of [-1,1]) {
      const order = direction < 0 ? ['caracal','capybara','raccoon'] : ['capybara','caracal','raccoon'];
      for (const id of order) {
        await swipe(midX,midY,direction*delta,0);
        await selected(id);
      }
    }
    await swipe(midX,midY,delta,0,true);
    await selected('raccoon');
    // A real mouse can still generate a click after returning to the
    // starting portrait. It must not activate that unselected button.
    await page.mouse.move(midX,midY);
    await page.mouse.down();
    await page.mouse.move(midX+delta,midY,{steps:6});
    await page.mouse.move(midX,midY,{steps:6});
    await page.mouse.up();
    await page.mouse.move(1,1);
    await selected('raccoon');
    await tapChoice('capybara');
    await tapCenter(open);
    await el('#camera-forward').waitFor();
    assert.equal(await el('#camera h1').innerText(),'Капибара');
    assert.equal(await el('#camera').getAttribute('data-model'),'assets/ar/capybara.glb');
    await el('#animal-actions').waitFor({timeout:modelTimeout});
    assert.deepEqual(await el('#animal-actions button').allTextContents(),['Гуляет','Ест траву','Отряхивается']);
    await tapCenter(el('#animal-actions [data-motion=Shake]'));
    await el('#animal-actions [data-motion=Shake][aria-pressed=true]').waitFor();
    await el('#camera-forward').tap();
    await reader.waitFor();
    assert.equal(await el('#learn h1').innerText(),'По следам капибары');
    assert.deepEqual(await el('#learn .subnav button:visible').allInnerTexts(),['Камера','Факты','Тест']);
    await el('#learn-scroll[data-phase=surface]').waitFor();
    await tapCenter(el('#learn-scroll').getByRole('button', {name: /К фактам/i}));
    await page.frame({name:'park'}).waitForFunction(() => {
      const view = document.querySelector('#reading').getBoundingClientRect();
      const invite = document.querySelector('#trail-invite').getBoundingClientRect();
      const title = document.querySelector('#invite-title').getBoundingClientRect();
      return Math.abs(invite.top - view.top) < 2 && title.bottom <= view.bottom;
    });
    if (width < height) {
      await el('#begin-trail').tap();
      await el('#fact-surface[data-revealed]').waitFor({state:'attached'});
      await tapCenter(el('#fact-surface [data-fact-more]'));
      await el('#fact-detail-title').waitFor();
      await el('#detail-back').tap();
      await reader.waitFor();
    }
    await el('#learn .app-bar [data-guide-back]').tap();
    await el('#camera-forward').waitFor();
    await el('#camera .app-bar [data-guide-back]').tap();
    await selected('capybara');
    await tapChoice('raccoon');
    await tapCenter(open);
    await el('#camera-forward').waitFor();
    assert.equal(await el('#camera h1').innerText(),'Енот-полоскун');
    await el('#camera .app-bar [data-guide-back]').tap();
    await selected('raccoon');
    await tapChoice('caracal');
    await tapCenter(open);
    await el('#camera-forward').waitFor();
    assert.equal(await el('#camera h1').innerText(),'Каракал');
    await el('#camera-forward').tap();
    await reader.waitFor();
    await phase('closed');
    const area = await reader.boundingBox();
    const travel = await reader.evaluate(node => {
      const scene = node.querySelector('#learn-phase');
      return scene.offsetHeight - node.querySelector('#learn-stage').offsetHeight;
    });
    assert.ok(travel > 0);
    const scroll = top => reader.evaluate((node,y)=>node.scrollTo({top:y,behavior:'instant'}),top);
    for (let pass = 0; pass < 2; pass++) {
      assert.equal(await reader.evaluate(node=>node.scrollTop),0);
      await scroll(travel*.45);
      await phase('tear');
      assert.ok((await el('#trail-invite').boundingBox()).y >= area.y+area.height-1,
        'The text appeared before the eyes');
      await scroll(travel*.90);
      await phase('eyes');
      await swipe(area.x+area.width*.5,area.y+area.height*.78,0,-area.height*.52);
      assert.ok(await reader.evaluate(node=>node.scrollTop)>travel*.90,'Vertical swipe blocked');
      await el('#trail-invite').evaluate(node=>node.scrollIntoView({block:'start',behavior:'instant'}));
      await el('#begin-trail').tap();
      // Wait until the smooth jump finishes, including on pass two when
      // the first print is already filled. In landscape the reader must
      // scroll past the photo to reach the answer.
      await reader.evaluate(node => new Promise((resolve,reject) => {
        const start = performance.now();
        const first = node.querySelector('.trail-entry');
        let stable = 0;
        function frame() {
          const dy = first.getBoundingClientRect().top - node.getBoundingClientRect().top;
          stable = Math.abs(dy)<1.5 ? stable+1 : 0;
          if (stable >= 3) return resolve();
          if (performance.now()-start > 5000) return reject(new Error('First fact missed by '+dy+'px'));
          requestAnimationFrame(frame);
        }
        frame();
      }));
      await el('#learn .trail-core').first().evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));
      await el('#learn .trail-prints svg.marked').first().waitFor({state:'attached'});
      assert.ok(await reader.evaluate(node=>node.scrollTop)>travel);
      await scroll(0);
      await phase('closed');
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.reload();
    await phase('eyes');
    assert.ok(await reader.evaluate(node => node.querySelector('#learn-phase').offsetHeight
      === node.querySelector('#learn-stage').offsetHeight), 'Reduced motion kept the intro delay');
    assert.deepEqual(errors,[]);
    console.log(width + '×' + height + ' OK');
  } finally {
    await context.close();
  }
}

(async () => {
  assert.ok(process.argv[2], 'Pass the local HTML file as the first argument');
  const file = pathToFileURL(realpathSync(process.argv[2])).href;
  const browser = await chromium.launch({
    headless:true, executablePath:process.env.BROWSER_EXE,
    args:['--enable-unsafe-swiftshader','--disable-background-networking'],
  });
  try {
    for (const [width, height] of [[320,568],[390,844],[844,390]]) await check(browser,file,width,height);
  } finally { await browser.close(); }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
