'use strict';
const byId = (id) => document.getElementById(id);
const reading = byId('reading');
const quizForm = byId('quiz-form');
const answerList = byId('answers');
const rewardIntro = byId('reward-intro');
const prize = byId('prize-dialog');
const questionBank = [
  {
    "text": "Что видно на следе передней лапы енота?",
    "options": [
      "Три широких пальца",
      "Пять длинных пальцев",
      "Четыре пальца и пятку",
      "Перепонки между пальцами"
    ],
    "correct": 1,
    "explanation": "У передней лапы енота пять подвижных пальцев. На мягкой земле их длинные отпечатки напоминают ладонь.",
    "topicId": "fact-hands",
    "topicTitle": "След как ладошка"
  },
  {
    "text": "Какое чувство помогает еноту искать добычу под водой?",
    "options": [
      "Зрение",
      "Слух",
      "Осязание",
      "Обоняние"
    ],
    "correct": 2,
    "explanation": "Енот ощупывает дно чувствительными передними лапами. Так он может найти добычу среди камней, даже если её плохо видно.",
    "topicId": "fact-water",
    "topicTitle": "Что енот ищет у воды"
  },
  {
    "text": "По каким приметам ты узнаешь енота?",
    "options": [
      "Тёмная маска и хвост в кольцах",
      "Белый хвост и чёрные уши",
      "Пятна на спине и рыжий хвост",
      "Полоса на спине и короткий хвост"
    ],
    "correct": 0,
    "explanation": "Енота-полоскуна выдают тёмная шерсть вокруг глаз и чередующиеся кольца на хвосте.",
    "topicId": "fact-tail",
    "topicTitle": "Маска и кольца"
  },
  {
    "text": "Что в меню енота говорит о том, что он всеяден?",
    "options": [
      "Ягоды и орехи",
      "Раки и моллюски",
      "Жуки и личинки",
      "Ягоды и раки"
    ],
    "correct": 3,
    "explanation": "Енот всеяден. Он может есть растительную пищу, например ягоды, и животную, например раков.",
    "topicId": "fact-food",
    "topicTitle": "Меню по сезону"
  }
];
const storageKey = 'park-ar-raccoon-prototype-v4';
const factIds = questionBank.map((question) => question.topicId);
const trailComplete = byId('trail-complete');
const packAddress = document.body.dataset.telegramPack;
const hasTelegramPack = /^https:\/\/t\.me\/addstickers\/[A-Za-z0-9_]+\/?$/.test(packAddress);
const savedState = readSavedProgress();
const legacyProgress = Math.max(0, Math.min(1, Number(savedState.readingProgress) || 0));
const hasTrailState = Array.isArray(savedState.openedFacts);
let legacyTestUnlocked = hasLegacyAccess(savedState);
const openedFacts = new Set(factIds.filter((id) => hasTrailState && savedState.openedFacts.includes(id)));
let lastFactId = factIds.includes(savedState.lastFactId) ? savedState.lastFactId : null;
if (!lastFactId && !hasTrailState && legacyProgress > 0) {
  lastFactId = factIds[Math.min(factIds.length - 1, Math.floor(legacyProgress * factIds.length))];
}
let awardEarned = savedState.awardEarned === true;
let rewardIntroSeen = savedState.trailInviteSeen === true;
let inviteOnScroll = false;
let trailCompleteSeen = savedState.trailCompleteSeen === true;
let resumeTrail = Boolean(lastFactId);
let currentView = null;
let placementTouches = 0;
let cameraRequest = 0;
let cameraState = 'off';
let preferCamera = true;
const draftKey = 'park-guide:quiz:raccoon:1';
let questionIndex = 0;
let submissions = [];
let attemptComplete = false;
let prizeCleanup;
let prizeSession = 0;

function saveQuiz() {
  try {
    localStorage.setItem(draftKey, JSON.stringify({ questionIndex, submissions }));
  } catch { /* The current attempt still works in private mode. */ }
}

function restoreQuiz() {
  if (!testUnlocked()) return;
  let draft;
  try { draft = JSON.parse(localStorage.getItem(draftKey)); } catch { return; }
  if (!draft || !Array.isArray(draft.submissions) || draft.submissions.length > questionBank.length ||
      !Number.isInteger(draft.questionIndex) || !questionBank[draft.questionIndex] ||
      draft.submissions.length < draft.questionIndex ||
      !draft.submissions.every((answer, i) => Number.isInteger(answer) && answer >= 0 && answer < questionBank[i].options.length)) return;
  questionIndex = draft.questionIndex;
  submissions = draft.submissions;
}

function restartQuiz() {
  questionIndex = 0;
  submissions = [];
  attemptComplete = false;
  saveQuiz();
  renderQuestion();
  show('quiz');
}
restoreQuiz();

function testUnlocked() {
  return awardEarned || legacyTestUnlocked || openedFacts.size === factIds.length;
}

function parseSavedProgress(raw) {
  try {
    const state = JSON.parse(raw);
    return state && typeof state === 'object' && !Array.isArray(state) ? state : {};
  } catch { return {}; }
}

function readSavedProgress() {
  try { return parseSavedProgress(localStorage.getItem(storageKey)); } catch { return {}; }
}

function hasLegacyAccess(state) {
  return state.legacyTestUnlocked === true || (!Array.isArray(state.openedFacts) && Number(state.readingProgress) >= 1);
}

function mergeProgress(state) {
  for (const id of factIds) {
    if (Array.isArray(state.openedFacts) && state.openedFacts.includes(id)) openedFacts.add(id);
  }
  awardEarned ||= state.awardEarned === true;
  rewardIntroSeen ||= state.trailInviteSeen === true;
  trailCompleteSeen ||= state.trailCompleteSeen === true;
  legacyTestUnlocked ||= hasLegacyAccess(state);
}

function saveProgress(factId) {
  const stored = readSavedProgress();
  mergeProgress(stored);
  lastFactId = factId ?? (factIds.includes(stored.lastFactId) ? stored.lastFactId : lastFactId);
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      readingProgress: testUnlocked() ? 1 : openedFacts.size / factIds.length,
      awardEarned, rewardIntroSeen, trailInviteSeen: rewardIntroSeen, openedFacts: factIds.filter((id) => openedFacts.has(id)),
      lastFactId, trailCompleteSeen, legacyTestUnlocked,
    }));
  } catch {}
  updateProgress();
}

function updateProgress() {
  const unlocked = testUnlocked();
  const percent = awardEarned ? 100 : unlocked ? 80 : openedFacts.size * 20;
  document.querySelectorAll('.progress-rail').forEach((rail) => {
    rail.setAttribute('aria-label', 'Общий прогресс');
    rail.setAttribute('aria-valuenow', percent);
    rail.firstElementChild.style.width = percent + '%';
    rail.querySelector('[data-progress-percent]').textContent = percent + '%';
  });
  document.querySelectorAll('.progress-icon').forEach((icon) => {
    icon.classList.toggle('done', awardEarned);
    icon.setAttribute('aria-label', awardEarned ? 'Открыть подарок' : 'Награда за тест');
  });
  document.querySelectorAll('.progress-label').forEach((label) => {
    const trail = `Собрано следов · ${openedFacts.size} из ${factIds.length}`;
    const step = awardEarned ? 'Тест пройден' : unlocked ? 'Тест открыт' : trail;
    if (label.textContent !== step) label.textContent = step;
    if (!label.querySelector('.trail-prints')) {
      const strip = document.createElement('span');
      strip.className = 'trail-prints';
      strip.setAttribute('aria-hidden', 'true');
      strip.innerHTML = factIds.map(() => '<svg viewBox="0 0 24 24"><use href="#i-paw"/></svg>').join('');
      label.append(strip);
    }
    label.querySelectorAll('.trail-prints svg').forEach((paw, i) => {
      paw.classList.toggle('marked', openedFacts.has(factIds[i]));
    });
  });
  factIds.forEach((id) => byId(id).toggleAttribute('data-revealed', openedFacts.has(id)));
  byId('start-quiz').disabled = !unlocked;
  byId('start-quiz').hidden = !unlocked;
  byId('resume-trail').hidden = unlocked;
  byId('study-end').classList.toggle('locked', !unlocked);
  const active = !attemptComplete && submissions.length > 0;
  const badge = awardEarned && !active;
  byId('study-end-title').textContent = badge ? 'Твой знак «Следопыт»' : unlocked ? 'Пора проверить себя' : 'Тест в конце тропы';
  byId('study-end-copy').textContent = badge ? 'Все четыре ответа верны.' : active
    ? 'Ответы сохранены.' : unlocked ? 'Четыре вопроса про енота.' : 'Прочитай оставшиеся факты. Следы отметятся сами.';
  byId('start-quiz').textContent = badge ? 'Моя награда' : active ? 'Продолжить с вопроса ' + (questionIndex + 1)
    : attemptComplete ? 'Мой результат' : 'Начать тест';
  byId('start-over').hidden = !unlocked || !(active || badge || attemptComplete);
  byId('start-over').textContent = active ? 'Начать заново' : 'Пройти ещё раз';
  if (currentView === 'quiz') showQuizAccess();
  watchTrailEnd();
}

const scrollPhase = byId('learn-phase');
const artStage = byId('learn-stage');
const scrollPresentation = window.ParkFactsMotion?.mountFactsScroll(byId('learn-scroll'));
const learnArt = byId('learn-art');
const mediaMotion = matchMedia('(prefers-reduced-motion: reduce)');
/**
 * A fixed-camera, scroll-scrubbed cutout scene. All asset geometry uses 0–1
 * coordinates relative to the complete image, including transparent padding.
 * Supply loaded images: { image, wrist: [x,y], tip: [x,y], digits: [{root,
 * tip, curl, radius}], scale }. curl is signed degrees, radius is a fraction
 * of the shorter image side and scale is wrist-to-tip length / scene span.
 */
function createGestureRenderer(canvas, options) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The gesture scene requires a 2D canvas.');

  const doc = canvas.ownerDocument;
  const layer = doc.createElement('canvas');
  const layerContext = layer.getContext('2d');
  const mesh = createMeshCompositor();
  let meshDrawing = false;
  const unit = Math.PI / 180;
  const contactMoment = .54;
  const [contactX, contactY] = options.contact ?? [.52, .48];
  const closestGap = options.gap ?? 7.5;
  const reduce = options.reducedMotion ?? doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let progress = 0;
  let previousFrame = '';

  function clamp(value) {
    return Math.max(0, Math.min(1, value));
  }

  function ease(start, end, value) {
    const t = clamp((value - start) / (end - start));
    return t * t * (3 - 2 * t);
  }

  function createMeshCompositor() {
    const surface = doc.createElement('canvas');
    const gl = surface.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false});
    if (!gl) return null;
    const vertexSource = `
      attribute vec2 aPosition;
      attribute vec2 aTexture;
      uniform vec2 uSize;
      varying vec2 vTexture;
      void main() {
        vec2 point = aPosition / uSize * 2.0 - 1.0;
        gl_Position = vec4(point.x, -point.y, 0.0, 1.0);
        vTexture = aTexture;
      }
    `;
    const fragmentSource = `
      #ifdef GL_FRAGMENT_PRECISION_HIGH
      precision highp float;
      #else
      precision mediump float;
      #endif
      varying vec2 vTexture;
      uniform sampler2D uTexture;
      void main() { gl_FragColor = texture2D(uTexture, vTexture); }
    `;

    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
      gl.deleteShader(shader);
      return null;
    }

    const vertex = compile(gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return null;
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;

    const position = gl.getAttribLocation(program, 'aPosition');
    const texturePosition = gl.getAttribLocation(program, 'aTexture');
    const size = gl.getUniformLocation(program, 'uSize');
    const textureUniform = gl.getUniformLocation(program, 'uTexture');
    const prepared = new WeakMap();
    let lost = false;
    surface.addEventListener('webglcontextlost', () => { lost = true; });
    gl.useProgram(program);
    gl.enableVertexAttribArray(position);
    gl.enableVertexAttribArray(texturePosition);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(textureUniform, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    function buffers(asset) {
      const previous = prepared.get(asset);
      if (previous) return previous;
      const coords = new Float32Array(asset.coordinates.length);
      for (let index = 0; index < asset.vertices.length; index++) {
        const point = asset.vertices[index];
        coords[index * 2] = point.x / asset.raster.width;
        coords[index * 2 + 1] = point.y / asset.raster.height;
      }
      const indices = new Uint16Array(asset.cells.length * 6);
      for (let index = 0; index < asset.cells.length; index++) {
        const cell = asset.cells[index];
        indices.set([
          cell.topLeft, cell.topRight, cell.bottomLeft,
          cell.bottomRight, cell.bottomLeft, cell.topRight,
        ], index * 6);
      }
      const positionBuffer = gl.createBuffer();
      const textureBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, textureBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, coords, gl.STATIC_DRAW);
      const elementBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elementBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, asset.raster);
      const result = {positionBuffer, textureBuffer, elementBuffer, texture, count: indices.length};
      prepared.set(asset, result);
      return result;
    }

    return {
      surface,
      begin(width, height) {
        if (lost || gl.isContextLost()) return false;
        if (surface.width !== width || surface.height !== height) {
          surface.width = width;
          surface.height = height;
          gl.viewport(0, 0, width, height);
        }
        gl.uniform2f(size, width, height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return true;
      },
      draw(asset) {
        const data = buffers(asset);
        gl.bindTexture(gl.TEXTURE_2D, data.texture);
        gl.bindBuffer(gl.ARRAY_BUFFER, data.positionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, asset.coordinates, gl.DYNAMIC_DRAW);
        gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, data.textureBuffer);
        gl.vertexAttribPointer(texturePosition, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, data.elementBuffer);
        gl.drawElements(gl.TRIANGLES, data.count, gl.UNSIGNED_SHORT, 0);
      },
    };
  }

  function prepare(asset, defaults) {
    const image = asset.image;
    const imageWidth = image.naturalWidth || image.width;
    const imageHeight = image.naturalHeight || image.height;
    if (!imageWidth || !imageHeight) throw new Error('Load both gesture cutouts before creating the renderer.');

    const rasterScale = Math.min(1, 960 / Math.max(imageWidth, imageHeight));
    const raster = doc.createElement('canvas');
    raster.width = Math.max(1, Math.round(imageWidth * rasterScale));
    raster.height = Math.max(1, Math.round(imageHeight * rasterScale));
    const rasterContext = raster.getContext('2d', {willReadFrequently: true});
    rasterContext.imageSmoothingQuality = 'high';
    rasterContext.drawImage(image, 0, 0, raster.width, raster.height);
    const width = raster.width;
    const height = raster.height;
    const shorterSide = Math.min(width, height);
    const fromImage = ([x, y]) => ({x: x * width, y: y * height});
    const wrist = fromImage(asset.wrist ?? asset.forearm ?? defaults.wrist);
    const tip = fromImage(asset.tip ?? asset.fingertip ?? defaults.tip);
    const length = Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
    if (!length) throw new Error('Gesture wrist and fingertip anchors must be distinct.');
    const bodyDirection = Math.atan2(tip.y - wrist.y, tip.x - wrist.x);
    const forearmStretch = asset.forearmStretch ?? 1;
    const outerSide = defaults.outerSide;
    const forearmWidth = outerSide < 0 ? wrist.x : width - wrist.x;
    const bodyX = (tip.x - wrist.x) / length;
    const bodyY = (tip.y - wrist.y) / length;
    const digits = (asset.digits ?? defaults.digits).map((digit, index) => {
      const root = fromImage(digit.root);
      const end = fromImage(digit.tip);
      const distance = Math.hypot(end.x - root.x, end.y - root.y);
      const curl = digit.curl ?? digit.bend ?? 22;
      const limit = outerSide < 0 && index === 0 ? (asset.indexCurlLimit ?? 5) : 26;
      return {
        root,
        axisX: (end.x - root.x) / distance,
        axisY: (end.y - root.y) / distance,
        distance,
        radius: shorterSide * (digit.radius ?? .09),
        curl: Math.min(limit, Math.max(-limit, curl)) * unit,
      };
    }).filter(digit => digit.distance > 0);

    function bind(x, y) {
      const axisPosition = ((x - wrist.x) * bodyX + (y - wrist.y) * bodyY) / length;
      const nearWrist = 1 - ease(-.08, .48, axisPosition);
      const pawBend = outerSide > 0 ? .58 * ease(.08, .53, axisPosition) : 0;
      const wristWeight = nearWrist - pawBend;
      let totalWeight = 0;
      const influences = [];
      for (const digit of digits) {
        const dx = x - digit.root.x;
        const dy = y - digit.root.y;
        const along = (dx * digit.axisX + dy * digit.axisY) / digit.distance;
        const across = Math.abs(dx * digit.axisY - dy * digit.axisX);
        const weight = ease(-.12, .23, along) * (1 - ease(1.02, 1.24, along)) *
          (1 - ease(digit.radius * .40, digit.radius * 1.23, across));
        if (weight < .002) continue;
        totalWeight += weight;
        influences.push({dx, dy, weight, bend: digit.curl * ease(.0, .98, along)});
      }
      const stretch = Math.min(0, axisPosition) * length * (forearmStretch - 1);
      const edgeRatio = (x - wrist.x) * outerSide / Math.max(1, forearmWidth);
      const extension = ease(.04, .99, edgeRatio);
      return {x, y, wristWeight, influences, divisor: Math.max(1, totalWeight), stretchX: stretch * bodyX, stretchY: stretch * bodyY, extension};
    }

    const columns = Math.max(9, Math.round(30 * width / Math.max(width, height)));
    const rows = Math.max(9, Math.round(30 * height / Math.max(width, height)));
    const stepX = width / columns;
    const stepY = height / rows;
    const vertices = [];
    for (let row = 0; row <= rows; row++) {
      for (let column = 0; column <= columns; column++) {
        vertices.push(bind(column * stepX, row * stepY));
      }
    }

    let alpha = null;
    try { alpha = rasterContext.getImageData(0, 0, width, height).data; } catch { /* Remote images can deny an alpha read. */ }

    // Sample the alpha-bearing cut edge, not the height of the transparent raster.
    // Only the forearm behind the wrist may receive any additional extension.
    function findCutEdge() {
      if (!alpha) return [];
      const farX = outerSide < 0 ? 0 : width - 1;
      const range = Math.max(1, Math.round(width * .06));
      for (let inset = 0; inset < range; inset++) {
        const x = farX - outerSide * inset;
        let first = height, last = -1, visibleRows = 0;
        for (let y = 0; y < height; y++) {
          if (alpha[(y * width + x) * 4 + 3] < 18) continue;
          first = Math.min(first, y);
          last = y;
          visibleRows++;
        }
        if (visibleRows < height * .035) continue;
        const edge = [];
        for (let step = 0; step <= 8; step++) edge.push(bind(x, first + (last - first) * step / 8));
        return edge;
      }
      return [];
    }

    // Extreme alpha pixels also account for an index tip that curves beyond
    // its authoring anchor after the motion rig bends the cutout.
    function findOutline() {
      if (!alpha) return [bind(0, 0), bind(width, 0), bind(width, height), bind(0, height)];
      const outline = [];
      function occupied(x, y) {
        return alpha[(y * width + x) * 4 + 3] >= 24;
      }
      for (let x = 0; x < width; x += 3) {
        let first = 0, last = height - 1;
        while (first < height && !occupied(x, first)) first++;
        if (first === height) continue;
        while (last > first && !occupied(x, last)) last--;
        outline.push(bind(x, first), bind(x, last));
      }
      for (let y = 0; y < height; y += 3) {
        let first = 0, last = width - 1;
        while (first < width && !occupied(first, y)) first++;
        if (first === width) continue;
        while (last > first && !occupied(last, y)) last--;
        outline.push(bind(first, y), bind(last, y));
      }
      return outline;
    }

    const cells = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const x = column * stepX;
        const y = row * stepY;
        const xMin = Math.max(0, Math.floor(x) - 2);
        const yMin = Math.max(0, Math.floor(y) - 2);
        const xMax = Math.min(width, Math.ceil(x + stepX) + 2);
        const yMax = Math.min(height, Math.ceil(y + stepY) + 2);
        if (alpha && !cellHasContent(xMin, yMin, xMax, yMax)) continue;
        const first = row * (columns + 1) + column;
        cells.push({
          x, y, xMin, yMin,
          rasterWidth: xMax - xMin,
          rasterHeight: yMax - yMin,
          topLeft: first, topRight: first + 1,
          bottomLeft: first + columns + 1, bottomRight: first + columns + 2,
        });
      }
    }

    function cellHasContent(xMin, yMin, xMax, yMax) {
      for (let y = yMin; y < yMax; y += 1) {
        for (let x = xMin; x < xMax; x += 1) {
          if (alpha[(y * width + x) * 4 + 3] > 4) return true;
        }
      }
      return false;
    }

    return {
      raster, vertices, cells, stepX, stepY, wrist, tip: bind(tip.x, tip.y), length, bodyDirection,
      scale: asset.scale ?? defaults.scale,
      outerSide, cutEdge: findCutEdge(), outline: findOutline(),
      tilt: (asset.tilt ?? 0) * unit,
      coordinates: new Float32Array(vertices.length * 2),
    };
  }

  const hand = prepare(options.hand, {
    wrist: [.17, .78], tip: [.87, .28], scale: .43, outerSide: -1,
    digits: [
      {root: [.56, .42], tip: [.87, .28], curl: 16},
      {root: [.54, .52], tip: [.81, .48], curl: 23},
      {root: [.43, .63], tip: [.64, .77], curl: -13},
    ],
  });
  const paw = prepare(options.paw, {
    wrist: [.82, .25], tip: [.18, .69], scale: .275, outerSide: 1,
    digits: [
      {root: [.42, .52], tip: [.18, .69], curl: -18},
      {root: [.51, .56], tip: [.34, .82], curl: -22},
    ],
  });

  function deform(vertex, asset, curl, flex, result) {
    const wx = vertex.x - asset.wrist.x + vertex.stretchX;
    const wy = vertex.y - asset.wrist.y + vertex.stretchY;
    const angle = flex * vertex.wristWeight;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    let x = asset.wrist.x + wx * cos - wy * sin;
    let y = asset.wrist.y + wx * sin + wy * cos;
    for (const influence of vertex.influences) {
      const bend = influence.bend * curl;
      const sinBend = Math.sin(bend);
      const cosBend = Math.cos(bend);
      const weight = influence.weight / vertex.divisor;
      x += ((cosBend - 1) * influence.dx - sinBend * influence.dy) * weight;
      y += (sinBend * influence.dx + (cosBend - 1) * influence.dy) * weight;
    }
    result[0] = x;
    result[1] = y;
  }

  const point = [0, 0];
  const anchor = [0, 0];

  function poseTransform(asset, pose, span) {
    const angle = pose.angle * unit - asset.bodyDirection + asset.tilt;
    const zoom = span * asset.scale / asset.length;
    const sin = Math.sin(angle) * zoom;
    const cos = Math.cos(angle) * zoom;
    const flex = pose.flex * unit;
    deform(asset.tip, asset, pose.curl, flex, anchor);
    const x = pose.x - anchor[0] * cos + anchor[1] * sin;
    const y = pose.y - anchor[0] * sin - anchor[1] * cos;
    const side = asset.outerSide;
    let lead = 0;
    for (const edge of asset.outline) {
      deform(edge, asset, pose.curl, flex, point);
      const projected = x + point[0] * cos - point[1] * sin;
      lead = Math.max(lead, (pose.x - projected) * side);
    }
    return {sin, cos, flex, curl: pose.curl, x: x + lead * side, y};
  }

  function compose(asset, frame, sceneWidth, sceneHeight, dpr) {
    const xy = asset.coordinates;
    const {x: originX, y: originY, sin, cos, flex, curl} = frame;
    const outerSide = asset.outerSide;
    const stageEdge = outerSide < 0 ? -4 * dpr : sceneWidth + 4 * dpr;
    let extension = 0;
    for (const edge of asset.cutEdge) {
      deform(edge, asset, curl, flex, point);
      const x = originX + point[0] * cos - point[1] * sin;
      const weight = Math.max(.25, edge.extension);
      extension = Math.max(extension, (stageEdge - x) * outerSide / weight);
    }
    const outward = extension * outerSide;

    const margin = 4 * dpr;
    let minY = Infinity, maxY = -Infinity;
    for (const edge of asset.outline) {
      deform(edge, asset, curl, flex, point);
      const x = originX + point[0] * cos - point[1] * sin + outward * edge.extension;
      if (x < -margin || x > sceneWidth + margin) continue;
      const y = originY + point[0] * sin + point[1] * cos;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    let shiftY = Math.max(0, margin - minY);
    if (maxY + shiftY > sceneHeight - margin) shiftY = sceneHeight - margin - maxY;
    const safeOriginY = originY + shiftY;

    for (let index = 0; index < asset.vertices.length; index++) {
      const vertex = asset.vertices[index];
      deform(vertex, asset, curl, flex, point);
      const x = point[0];
      const y = point[1];
      xy[index * 2] = originX + x * cos - y * sin + outward * vertex.extension;
      xy[index * 2 + 1] = safeOriginY + x * sin + y * cos;
    }

    if (meshDrawing) {
      mesh.draw(asset);
      return;
    }

    layerContext.setTransform(1, 0, 0, 1, 0, 0);
    layerContext.clearRect(0, 0, layer.width, layer.height);
    layerContext.globalCompositeOperation = 'source-over';
    layerContext.imageSmoothingQuality = 'high';
    for (const cell of asset.cells) {
      triangle(asset, cell, cell.topLeft, cell.topRight, cell.bottomLeft, cell.x, cell.y, asset.stepX, asset.stepY);
      triangle(asset, cell, cell.bottomRight, cell.bottomLeft, cell.topRight,
        cell.x + asset.stepX, cell.y + asset.stepY, -asset.stepX, -asset.stepY);
    }
    context.drawImage(layer, 0, 0);
  }

  function triangle(asset, cell, a, b, c, sourceX, sourceY, stepX, stepY) {
    const xy = asset.coordinates;
    const ax = xy[a * 2], ay = xy[a * 2 + 1];
    const bx = xy[b * 2], by = xy[b * 2 + 1];
    const cx = xy[c * 2], cy = xy[c * 2 + 1];
    const midX = (ax + bx + cx) / 3;
    const midY = (ay + by + cy) / 3;
    // Extend clip boundaries by a device-pixel fraction to suppress hairline seams.
    const extend = 2.8 / Math.max(5, Math.hypot(ax - cx, ay - cy), Math.hypot(ax - bx, ay - by));
    const xx = (bx - ax) / stepX, xyAxis = (by - ay) / stepX;
    const yx = (cx - ax) / stepY, yy = (cy - ay) / stepY;

    layerContext.save();
    layerContext.beginPath();
    layerContext.moveTo(ax + (ax - midX) * extend, ay + (ay - midY) * extend);
    layerContext.lineTo(bx + (bx - midX) * extend, by + (by - midY) * extend);
    layerContext.lineTo(cx + (cx - midX) * extend, cy + (cy - midY) * extend);
    layerContext.closePath();
    layerContext.clip();
    layerContext.setTransform(xx, xyAxis, yx, yy, ax - xx * sourceX - yx * sourceY, ay - xyAxis * sourceX - yy * sourceY);
    layerContext.drawImage(asset.raster,
      cell.xMin, cell.yMin, cell.rasterWidth, cell.rasterHeight,
      cell.xMin, cell.yMin, cell.rasterWidth, cell.rasterHeight);
    layerContext.restore();
  }

  function render(value = progress) {
    progress = clamp(Number(value) || 0);
    const time = reduce ? contactMoment : progress;
    const logicalWidth = canvas.clientWidth;
    const logicalHeight = canvas.clientHeight;
    if (!logicalWidth || !logicalHeight) return;
    const dpr = Math.min(2, Math.max(1, doc.defaultView.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(logicalWidth * dpr));
    const height = Math.max(1, Math.round(logicalHeight * dpr));
    const frame = `${width}/${height}/${time}`;
    if (frame === previousFrame) return;
    previousFrame = frame;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      layer.width = width;
      layer.height = height;
    }
    if (layer.width !== width || layer.height !== height) {
      layer.width = width;
      layer.height = height;
    }
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, width, height);
    meshDrawing = mesh?.begin(width, height) ?? false;

    const approach = ease(.015, .46, time);
    const withdrawal = ease(.60, .99, time);
    const arrivalArc = Math.sin(approach * Math.PI);
    const retreatArc = Math.sin(withdrawal * Math.PI);
    const touch = ease(.24, contactMoment, time) * (1 - ease(contactMoment, .89, time));
    const rock = ease(.46, .52, time) - ease(.55, .60, time);
    const span = Math.min(width, height * 1.45);
    const centerX = width * contactX;
    const centerY = height * contactY;
    const initialGap = width * .24 * (1 - approach);
    const halfGap = closestGap * dpr * .5;
    const exitGap = width * .55 * withdrawal;
    const pawFlex = -7 + 20 * ease(.05, .28, time) - 25 * ease(.26, .53, time) +
      32 * ease(.60, .81, time) - 14 * ease(.81, .99, time);

    const pawFrame = poseTransform(paw, {
      x: centerX + halfGap + initialGap + exitGap,
      y: centerY + span * (.09 * (1 - approach) + .038 * arrivalArc + .14 * withdrawal + .030 * retreatArc),
      angle: 193 - 9 * approach + 16 * withdrawal - 1.8 * rock,
      flex: pawFlex,
      curl: .12 + .72 * touch + .12 * rock + .16 * withdrawal,
    }, span);
    const handFrame = poseTransform(hand, {
      x: centerX - halfGap - initialGap - exitGap,
      y: centerY - span * (.075 * (1 - approach) + .045 * arrivalArc + .12 * withdrawal + .035 * retreatArc),
      angle: 17 - 12 * approach + 16 * withdrawal + 2.4 * rock,
      flex: -6 * (1 - approach) + 8 * touch + 3 * rock - 7 * withdrawal,
      curl: .13 + .85 * touch + .04 * rock + .20 * withdrawal,
    }, span);
    compose(paw, pawFrame, width, height, dpr);
    compose(hand, handFrame, width, height, dpr);
    if (meshDrawing) context.drawImage(mesh.surface, 0, 0);
  }

  const observer = new doc.defaultView.ResizeObserver(() => render());
  observer.observe(canvas);
  render(progress);
  return {render, resize: () => { previousFrame = ''; render(); }, destroy: () => observer.disconnect()};
}
const heroPoster = learnArt.querySelector('.hero-poster');
const heroCanvas = learnArt.querySelector('canvas');
const heroHeading = artStage.querySelector('h2');
let gesturePending = false;
let gestureRenderer;

function gestureCutout(source, rect, wrist, tip, reach, bends) {
  const [x, y, width, height] = rect;
  const cutout = document.createElement('canvas');
  cutout.width = width;
  cutout.height = height;
  cutout.getContext('2d').drawImage(source, ...rect, 0, 0, width, height);
  const local = ([left, top]) => [(left - x) / width, (top - y) / height];
  return {
    image: cutout,
    wrist: local(wrist),
    tip: local(tip),
    scale: reach,
    digits: bends.map(([root, end, curl, radius]) => ({
      root: local(root), tip: local(end), curl, radius,
    })),
  };
}

function prepareHero() {
  if (gesturePending) return;
  gesturePending = true;
  const naturalHand = new Image();
  naturalHand.src = "assets/ar/encounter-hand.webp";
  Promise.all([heroPoster.decode(), naturalHand.decode()]).then(() => {
    const hand = gestureCutout(naturalHand, [0, 0, naturalHand.naturalWidth, naturalHand.naturalHeight], [1200, 369], [2011, 424], .425, [
      [[1584, 292], [2011, 424], 0, .09],
      [[1707, 405], [1778, 663], 3, .11],
      [[1620, 491], [1543, 688], 3, .10],
      [[1536, 513], [1448, 632], 2, .08],
      [[1425, 464], [1741, 583], -2, .10],
    ]);
    const paw = gestureCutout(heroPoster, [1090, 350, 684, 362], [1500, 549], [1128, 514], .292, [
      [[1290, 510], [1118, 520], -9, .11],
      [[1300, 530], [1157, 599], -13, .10],
      [[1320, 555], [1212, 629], -12, .10],
      [[1364, 580], [1255, 649], -9, .10],
    ]);
    gestureRenderer = createGestureRenderer(heroCanvas, {
      hand, paw, contact: [.525, .48], gap: 5.8, reducedMotion: false,
    });
    gestureRenderer.render(mediaMotion.matches ? .54 : scrollPresentation?.get() ?? 0);
    learnArt.dataset.ready = '';
    scheduleReading();
  }).catch((error) => {
    console.warn('Using the still image for the gesture scene.', error);
  });
}

function drawHeroFrame(progress) {
  const approach = scrollPhase.querySelector('.opening-track');
  if (approach) approach.style.opacity = String(clamp(1 - progress * 2.45));
  const spaceAboveTitle = heroHeading.offsetTop + artStage.getBoundingClientRect().top - reading.getBoundingClientRect().top - progress * 100;
  heroHeading.style.opacity = mediaMotion.matches ? '' : String(clamp(spaceAboveTitle / 26));
  scrollPresentation?.set(progress);
  if (!gestureRenderer) prepareHero();
  else gestureRenderer.render(mediaMotion.matches ? .54 : progress);
}

let pendingReadFrame = 0;
const clamp = (number) => Math.min(1, Math.max(0, number));

function readProgress() {
  pendingReadFrame = 0;
  if (currentView !== 'learn') return;
  const pinnedTravel = Math.max(1, scrollPhase.offsetHeight - artStage.offsetHeight);
  // Stretch the existing close pose without moving the fingertips or the retreat.
  const y = Math.max(0, reading.scrollTop);
  const arrival = pinnedTravel * .60;
  const progress = y < arrival ? .46 * y / arrival
    : y < pinnedTravel ? .46 + .14 * (y - arrival) / (pinnedTravel - arrival)
    : .60 + .40 * (y - pinnedTravel) / Math.max(124, artStage.offsetHeight * .52);
  drawHeroFrame(clamp(progress));
  if (inviteOnScroll && !rewardIntroSeen && !testUnlocked() &&
      y >= (mediaMotion.matches ? 42 : pinnedTravel + 84) &&
      !document.hidden && !document.querySelector('dialog[open]')) {
    showInvite();
  }
  const bounds = reading.getBoundingClientRect();
  for (const trail of reading.querySelectorAll('.trail-waypoint')) {
    const amount = (bounds.bottom - trail.getBoundingClientRect().top) / Math.min(205, bounds.height * .46);
    const steps = Math.round(clamp(amount) * 6);
    if (Number(trail.dataset.steps) !== steps) {
      trail.dataset.steps = steps;
      trail.querySelectorAll('use').forEach((foot, i) => foot.classList.toggle('stepped', i < steps));
    }
  }
}

function showInvite() {
  inviteOnScroll = false;
  rewardIntroSeen = true;
  saveProgress();
  rewardIntro.showModal();
  syncReadTimers();
}

function scheduleReading() {
  if (!pendingReadFrame) pendingReadFrame = requestAnimationFrame(readProgress);
}

let openingCamera = null;
let cameraPlayback = null;
let suspendedPlacement = 0;

function setPlacement(touches) {
  placementTouches = touches;
  const placed = touches === 2;
  const marker = byId('place-animal');
  const live = cameraState === 'live';
  marker.hidden = !live || placed;
  marker.classList.toggle('first-touch', touches === 1);
  marker.setAttribute('aria-label', 'Коснуться метки, ' + touches + ' из 2');
  byId('camera-animal').hidden = !placed && cameraState !== 'preview';
  byId('camera-restart').hidden = !placed || !live;
  byId('camera-forward').parentElement.hidden = !placed && cameraState !== 'preview';
  byId('camera-count').hidden = !live || touches !== 1;
  if (live) {
    byId('camera-title').textContent = ['Наведи камеру на землю', 'Коснись метки ещё раз', 'Енот рядом'][touches];
    byId('camera-message').textContent = [
      'Выбери ровное место и коснись метки дважды.',
      'Держи телефон неподвижно.',
      'При движении телефона енот останется на экране.'
    ][touches];
  }
  window.ParkScene?.sync();
}

function setCameraState(state, message = '') {
  cameraState = state;
  byId('camera').dataset.feed = state;
  byId('camera-wait').hidden = state !== 'pending';
  byId('camera-toggle-label').textContent = state === 'preview' ? 'Включить камеру' : 'Без камеры';
  byId('camera-title').textContent = state === 'pending' ? 'Включаем камеру…' : 'Просмотр без камеры';
  byId('camera-message').textContent = message;
  setPlacement(state === 'live' ? suspendedPlacement : 0);
  if (state !== 'pending') suspendedPlacement = 0;
}

function stopCameraFeed({ suspend = false } = {}) {
  if (!suspend) suspendedPlacement = 0;
  else if (cameraState === 'live') suspendedPlacement = placementTouches;
  cameraRequest += 1;
  cameraPlayback?.abort();
  cameraPlayback = null;
  const video = byId('camera-video');
  video.hidden = true;
  video.pause();
  video.srcObject?.getTracks().forEach(track => track.stop());
  video.srcObject = null;
  cameraState = 'off';
  byId('camera').dataset.feed = 'off';
  window.ParkScene?.sync();
}

function previewWithoutCamera(reason) {
  stopCameraFeed();
  preferCamera = false;
  setCameraState('preview', reason);
}

// play() may resolve with a black surface before Android composites its first frame.
// The opaque waiting layer stays above the playing video until that frame is ready.
function playFirstCameraFrame(video, signal) {
  return new Promise((resolve, reject) => {
    let done = false;
    let frame, paint;
    const timeout = setTimeout(() => finish(new Error('Camera stream stalled')), 10000);
    const cancel = () => finish(new DOMException('Camera stopped', 'AbortError'));
    function finish(error) {
      if (done) return;
      done = true;
      signal.removeEventListener('abort', cancel);
      clearTimeout(timeout);
      if (frame !== undefined) video.cancelVideoFrameCallback?.(frame);
      if (paint !== undefined) cancelAnimationFrame(paint);
      if (error) reject(error);
      else resolve();
    }
    function checkFrame() {
      if (done) return;
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight && !video.paused) finish();
      else paint = requestAnimationFrame(checkFrame);
    }
    signal.addEventListener('abort', cancel, {once: true});
    // Subscribe before play() to catch even a single, stationary first frame.
    if (video.requestVideoFrameCallback) frame = video.requestVideoFrameCallback(checkFrame);
    video.play().then(() => {
      if (!done && frame === undefined) paint = requestAnimationFrame(checkFrame);
    }, finish);
  });
}

async function startCameraFeed() {
  if (document.hidden || currentView !== 'camera' || cameraState === 'pending' || cameraState === 'live') return;
  if (!navigator.mediaDevices?.getUserMedia) {
    previewWithoutCamera('На этом устройстве камера недоступна. Можно перейти к фактам.');
    return;
  }
  preferCamera = true;
  const request = ++cameraRequest;
  const video = byId('camera-video');
  setCameraState('pending', 'Разреши доступ к камере или выбери «Без камеры».');

  // A system permission prompt can briefly hide the WebView. Reuse its outstanding
  // request even if the visitor switches away and returns before it resolves.
  if (openingCamera) {
    openingCamera.request = request;
    return;
  }
  const attempt = { request };
  openingCamera = attempt;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' } }
    });
    openingCamera = null;
    if (attempt.request !== cameraRequest || document.hidden || currentView !== 'camera') {
      stream.getTracks().forEach(track => track.stop());
      if (attempt.request === cameraRequest) stopCameraFeed({suspend: true});
      return;
    }
    cameraPlayback = new AbortController();
    const { signal } = cameraPlayback;
    video.hidden = false;
    video.srcObject = stream;
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (attempt.request === cameraRequest) previewWithoutCamera('Камера отключилась. Можно включить её снова.');
      }, {signal});
    }
    await playFirstCameraFrame(video, signal);
    if (attempt.request !== cameraRequest) return;
    if (document.hidden || currentView !== 'camera') return stopCameraFeed({suspend: true});
    setCameraState('live');
  } catch (error) {
    if (openingCamera === attempt) openingCamera = null;
    if (attempt.request !== cameraRequest) return;
    previewWithoutCamera(error.name === 'NotAllowedError'
      ? 'Доступ к камере можно разрешить в настройках.'
      : 'Камера недоступна. Можно попробовать ещё раз.');
  }
}

function renderQuestion({focus = false} = {}) {
  const question = questionBank[questionIndex];
  byId('question-number').textContent = 'Вопрос ' + (questionIndex + 1) + ' из ' + questionBank.length;
  Array.from(byId('quiz-steps').children).forEach((step, index) => {
    step.classList.toggle('is-current', index === questionIndex);
    step.classList.toggle('is-answered', Number.isInteger(submissions[index]));
  });
  byId('question-text').textContent = question.text;
  answerList.replaceChildren(...question.options.map((option, index) => {
    const label = document.createElement('label');
    label.className = 'choice';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'answer';
    input.value = index;
    input.checked = submissions[questionIndex] === index;
    const text = document.createElement('span');
    text.className = 'choice-text';
    text.textContent = option;
    label.append(input, text);
    return label;
  }));
  const submit = byId('check-answer');
  submit.textContent = questionIndex + 1 === questionBank.length ? 'Проверить' : 'Дальше';
  submit.disabled = !Number.isInteger(submissions[questionIndex]);
  byId('previous-question').textContent = questionIndex === 0 ? 'К фактам' : 'Назад';
  if (focus && !mediaMotion.matches) {
    byId('quiz-scroll').animate([{opacity: .25, transform: 'translateY(7px)'}, {opacity: 1, transform: 'none'}],
      {duration: 210, easing: 'ease-out'});
  }
  byId('quiz-scroll').scrollTop = 0;
  if (focus) byId('question-text').focus({preventScroll:true});
}

function showQuizAccess() {
  const unlocked = testUnlocked();
  byId('quiz-content').hidden = !unlocked;
  byId('quiz-locked').hidden = unlocked;
  if (unlocked && !answerList.children.length) renderQuestion();
}

function show(name, {resume = true, intro = true} = {}) {
  if (name === 'quiz' && attemptComplete) name = 'result';
  if (!byId(name) || currentView === name) return;
  if (currentView === 'camera') stopCameraFeed();
  document.querySelectorAll('.view').forEach((section) => { section.hidden = section.id !== name; });
  currentView = name;
  if (name === 'camera') {
    if (preferCamera) startCameraFeed();
    else setCameraState('preview');
  }
  if (name === 'learn') {
    window.ParkFactsMotion?.mountArticleIllustrations?.(reading);
    if (resumeTrail) {
      resumeTrail = false;
      if (resume) goToFact(lastFactId, {focus: false});
    }
    scheduleReading();
  }
  const unlocked = testUnlocked();
  updateProgress();
  if (!rewardIntro.open) {
    const heading = name === 'quiz' && unlocked
      ? byId('question-text') : name === 'result' ? byId('result-title') : byId(name).querySelector('h1');
    heading?.focus({preventScroll:true});
  }
  inviteOnScroll = name === 'learn' && intro && !unlocked && !rewardIntroSeen && reading.scrollTop < 10;
  scheduleTrailCheck();
}

function openPrize() {
  if (!awardEarned || prize.open) return;
  const session = ++prizeSession;
  const gift = byId('gift-reveal');
  const done = byId('prize-done');
  const telegram = byId('telegram-link');
  prize.dataset.phase = 'closed';
  byId('prize-title').textContent = 'Подарок твой!';
  byId('prize-copy').textContent = 'Все четыре ответа верны.';
  telegram.hidden = true;
  done.hidden = false;
  done.textContent = 'Открыть подарок';
  prize.showModal();

  function revealed() {
    if (!prize.open || session !== prizeSession) return;
    prize.dataset.phase = 'revealed';
    byId('prize-title').textContent = 'Ты — следопыт!';
    byId('prize-copy').textContent = hasTelegramPack
      ? 'Знак сохранён. Забирай стикеры с енотом.'
      : 'Знак сохранён. Его можно открыть в разделе «Факты».';
    if (hasTelegramPack) {
      telegram.href = packAddress;
      telegram.hidden = false;
    }
    done.hidden = hasTelegramPack;
    done.textContent = 'Готово';
    if (prize.querySelector('.gr-button') === document.activeElement || done === document.activeElement ||
        document.activeElement === document.body) {
      (hasTelegramPack ? telegram : done).focus({preventScroll: true});
    }
  }

  try {
    prizeCleanup = window.ParkFactsMotion.mountPrize(gift, revealed);
    const button = gift.querySelector('.gr-button');
    button.addEventListener('click', () => {
      if (prize.dataset.phase !== 'closed') return;
      prize.dataset.phase = 'opening';
      button.focus({preventScroll: true});
      done.hidden = true;
    });
    button.focus({preventScroll: true});
  } catch {
    // Keep an earned badge available even if this device cannot mount the visual effect.
    const badge = document.createElement('div');
    badge.className = 'tracker-award';
    const mascot = document.createElement('img');
    mascot.src = 'assets/park-search-raccoon-winter.webp';
    mascot.alt = '';
    badge.append(mascot, 'Следопыт');
    gift.replaceChildren(badge);
    revealed();
  }
}

function finishQuiz() {
  const missed = questionBank.flatMap((question, index) =>
    submissions[index] === question.correct ? [] : [{question, index}]);
  const score = questionBank.length - missed.length;
  const passed = !missed.length;
  attemptComplete = true;
  awardEarned ||= passed;
  try { localStorage.removeItem(draftKey); } catch {}
  byId('result-title').textContent = passed ? 'Все ответы верны!' :
    score === 3 ? 'Ещё чуть-чуть!' : 'Попробуй ещё, дружок!';
  byId('quiz-score').textContent = score + ' из ' + questionBank.length + ' верно';
  byId('result-body').textContent = passed ? 'Теперь у тебя есть знак «Следопыт».'
    : awardEarned ? 'Твой знак «Следопыт» сохранён.' : 'У тебя получится. Подарок уже совсем близко!';
  byId('quiz-review').hidden = passed;
  byId('quiz-review-items').replaceChildren(...missed.map(({question, index}) => {
    const item = document.createElement('li');
    item.dataset.topic = question.topicId;
    const title = document.createElement('h3');
    title.textContent = question.text;
    const answer = document.createElement('p');
    answer.className = 'review-answer';
    answer.textContent = 'Твой ответ — ' + question.options[submissions[index]].toLocaleLowerCase('ru') + '.';
    const solution = document.createElement('strong');
    solution.textContent = question.options[question.correct] + '. ';
    const explanation = document.createElement('p');
    explanation.append(solution, question.explanation);
    const factLink = document.createElement('button');
    factLink.type = 'button';
    factLink.className = 'review-link';
    factLink.textContent = 'К этому факту';
    factLink.setAttribute('aria-label', 'К факту «' + question.topicTitle + '»');
    factLink.addEventListener('click', () => {
      show('learn', {resume: false, intro: false});
      goToFact(question.topicId, {showContent: true});
    });
    item.append(title, answer, explanation, factLink);
    return item;
  }));
  byId('retry-quiz').textContent = passed ? 'Пройти ещё раз' : 'Попробовать ещё раз';
  byId('reopen-prize').hidden = !awardEarned;
  const result = byId('result-title').closest('.result');
  byId('quiz-review').scrollTop = 0;
  result.dataset.outcome = passed ? 'passed' : 'retry';
  saveProgress();
  show('result');
  result.scrollTop = 0;
  if (passed) openPrize();
}

document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    const destination = button.dataset.view;
    if (button.id === 'start-quiz' && awardEarned && (attemptComplete || !submissions.length)) {
      openPrize();
      return;
    }
    if (button.closest('#quiz-locked') && rewardIntroSeen) {
      resumeUnreadFact();
      return;
    }
    if (currentView === 'fact-detail') {
      if (destination === 'learn') {
        byId('detail-back').click();
        return;
      }
      if (history.state?.raccoonDetail) {
        viewAfterDetail = destination;
        history.back();
        return;
      }
      history.replaceState(history.state, '', '#facts');
    }
    show(destination);
  });
});
document.querySelectorAll('[data-open-prize]').forEach((button) => {
  button.addEventListener('click', () => {
    if (awardEarned) openPrize();
    else if (!rewardIntro.open) showInvite();
  });
});
byId('dismiss-reward').addEventListener('click', () => {
  rewardIntro.close();
  if (currentView !== 'learn') return;
  const first = byId('fact-hands').querySelector('.trail-entry');
  if (first.getBoundingClientRect().top > reading.getBoundingClientRect().top + 8) {
    first.scrollIntoView({block:'start', behavior:mediaMotion.matches ? 'instant' : 'smooth'});
  }
});
byId('close-intro').addEventListener('click', () => rewardIntro.close());

byId('place-animal').addEventListener('click', () => {
  if (placementTouches >= 2) return;
  setPlacement(placementTouches + 1);
  if (placementTouches === 2) byId('camera-forward').focus({ preventScroll: true });
});
byId('camera-restart').addEventListener('click', () => {
  setPlacement(0);
  byId('place-animal').focus({ preventScroll: true });
});
byId('camera-toggle').addEventListener('click', () => {
  if (cameraState === 'preview') startCameraFeed();
  else previewWithoutCamera();
});
window.addEventListener('pagehide', () => stopCameraFeed({suspend: true}));
function resumeCameraView() {
  if (currentView !== 'camera' || document.hidden || cameraState !== 'off') return;
  if (preferCamera) startCameraFeed();
  else setCameraState('preview');
}
window.addEventListener('pageshow', resumeCameraView);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) resumeCameraView();
  else if (currentView === 'camera' && !(cameraState === 'pending' && openingCamera)) {
    stopCameraFeed({suspend: true});
  }
});
byId('reread-facts').addEventListener('click', () => {
  show('learn', {resume: false, intro: false});
  goToFact(factIds[0]);
});
reading.addEventListener('scroll', scheduleReading, {passive:true});
window.addEventListener('resize', scheduleReading);
mediaMotion.addEventListener('change', scheduleReading);
quizForm.addEventListener('change', (event) => {
  if (event.target.name !== 'answer') return;
  submissions[questionIndex] = Number(event.target.value);
  saveQuiz();
  updateProgress();
  byId('check-answer').disabled = false;
});
byId('previous-question').addEventListener('click', () => {
  if (attemptComplete) return;
  if (questionIndex === 0) { show('learn', {resume: false, intro: false}); return; }
  questionIndex -= 1;
  saveQuiz();
  updateProgress();
  renderQuestion({focus: true});
});
quizForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (attemptComplete || !testUnlocked()) return;
  const selected = answerList.querySelector('input:checked');
  if (!selected) return;
  submissions[questionIndex] = Number(selected.value);
  if (questionIndex + 1 === questionBank.length) finishQuiz();
  else {
    questionIndex += 1;
    saveQuiz();
    updateProgress();
    renderQuestion({focus:true});
  }
});
byId('retry-quiz').addEventListener('click', restartQuiz);
byId('start-over').addEventListener('click', restartQuiz);
byId('reopen-prize').addEventListener('click', openPrize);
byId('close-prize').addEventListener('click', () => prize.close());
byId('prize-done').addEventListener('click', () => {
  if (prize.dataset.phase === 'closed') prize.querySelector('.gr-button')?.click();
  else if (prize.dataset.phase === 'revealed') prize.close();
});
prize.addEventListener('close', () => {
  if (prize.open) return;
  prizeSession++;
  prizeCleanup?.();
  prizeCleanup = undefined;
  byId('gift-reveal').replaceChildren();
});

const detailTopics = {"fact-hands":{"title":"След как ладошка","lead":"Отпечаток рассказывает о еноте даже тогда, когда самого зверька уже не видно. Форма отдельных следов и их расположение помогают восстановить, как он шёл.","sections":[{"heading":"Ладошка и ступня","paragraphs":["Разгляди передний след от кончиков пальцев до основания. У енота тонкие пальцы с когтями. На чётком отпечатке различимы продолговатые следы пальцев, и вместе они похожи на раскрытую ладошку.","На задней лапе также пять пальцев. Её отпечаток длиннее и напоминает маленькую ступню. Если рядом сохранились оба следа, сравни их длину и контур. Разница лучше видна на мягком грунте."]},{"heading":"Два следа рядом","paragraphs":["Когда енот идёт шагом, задняя лапа часто опускается рядом с передней лапой с противоположной стороны. Так образуются пары коротких и длинных отпечатков. По нескольким таким парам можно представить, как он переступал.","На сухом песке края осыпаются, а в снегу рисунок меняется при оттепели. Если отпечаток смазан, поищи более чёткий след рядом. Форма целой дорожки подскажет больше, чем один отпечаток."]},{"heading":"Лапы в движении","paragraphs":["Присмотрись, как енот подбирает мелкую пищу. Он может обхватить её пальцами, повернуть и ощупать. Тактильная чувствительность передних лап помогает обследовать неровности и узкие щели, куда трудно заглянуть.","Когти помогают держаться на стволе. А при спуске по дереву енот способен развернуть задние лапы так, чтобы спуститься головой вниз."]}]},"fact-water":{"title":"Что енот ищет у воды","lead":"У кромки воды часть поисков скрыта от глаз. Следи за передними лапами енота, чтобы понять, что происходит между камнями и на дне.","sections":[{"heading":"Поиск на мелководье","paragraphs":["Енот может зайти в мелкий ручей и ощупывать дно. В таких местах ему попадаются водные насекомые, раки и моллюски. Даже когда добыча скрыта водой или камнями, зверёк может обнаружить её на ощупь.","Корм бывает скользким, и удерживать его помогают острые когти. На берегу енот обследует находки и другими способами. Например, может поднести предмет к носу, чтобы уловить его запах."]},{"heading":"Как выглядит «полоскание»","paragraphs":["В неволе иногда можно увидеть, как енот окунает в воду уже найденный кусочек и перебирает его лапами. От этих движений и возникло сравнение с полосканием. Похожие движения передних лап помогают ему искать пищу на дне водоёма.","Есть предположение, что вода помогает лапам лучше чувствовать поверхность предмета. Когда воды рядом нет, енот может съесть ту же пищу как есть. Если наблюдаешь зверька у миски, обрати внимание, принёс ли он кусочек с собой или только ищет его лапами."]},{"heading":"Зачем селиться у воды","paragraphs":["Лес у ручья объединяет сразу несколько удобных мест. Между камнями есть мелкая добыча, на берегу можно искать растительный корм, а в старом дереве может найтись укрытие. Енот хорошо плавает, поэтому вода доступна ему и как место поиска пищи, и как часть обычной среды обитания."]}]},"fact-tail":{"title":"Маска и кольца","lead":"Когда зверёк на секунду выглядывает из-за ствола, рассмотреть его целиком трудно. Для первого знакомства полезно запомнить, как выглядят морда, уши и хвост.","sections":[{"heading":"Приметы крупным планом","paragraphs":["Тёмный рисунок на морде проходит через глаза. Светлая шерсть подчёркивает его по краям, особенно над глазами и сбоку от носа. У енота также небольшие округлые уши со светлой окантовкой.","Основной цвет шерсти бывает серым или буроватым. Оттенки шерсти различаются от зверька к зверьку. Сочетание маски и колец на длинном пушистом хвосте легко запомнить. Если на фотографии хвост закрыт ветками, присмотрись к рисунку на морде."]},{"heading":"Что видно днём","paragraphs":["Еноты чаще ищут пищу в тёмное время суток. Днём они обычно отдыхают, и всё же тёплым солнечным днём енота иногда можно заметить на ветке. Он может лежать на ней вытянувшись или свернуться в развилке ствола.","Во время прогулки обрати внимание на старые деревья с дуплами и широкими ветвями. Такие деревья помогают представить, где енот проводит время между выходами за кормом."]},{"heading":"Одно дерево, несколько укрытий","paragraphs":["Енот хорошо лазает, а крупное дупло может служить ему убежищем и местом, где самка выращивает детёнышей. Подходящие укрытия встречаются и на земле. В разных местах еноты пользуются пустыми норами, расщелинами между камнями и полыми упавшими стволами.","У одного зверька может быть несколько убежищ. Поэтому привычное место отдыха сегодня бывает пустым, хотя енот продолжает жить поблизости."]}]},"fact-food":{"title":"Меню по сезону","lead":"Представь одну прогулку вдоль ручья. Под кустом нашлись ягоды, возле берега попался рак. Оба места могут стать остановками на кормовом маршруте енота.","sections":[{"heading":"Где меняется меню","paragraphs":["На лесной опушке енот может найти ежевику, малину или дикий виноград. В лесу ему попадаются орехи и жёлуди, а на открытых участках среди травы — насекомые. По краям ручья или пруда добавляется водная добыча.","Когда созревают плоды, их становится легче найти. В другую пору доступны другие корма. Поэтому меню енота из леса у реки может отличаться от меню зверька, который живёт рядом с полями."]},{"heading":"Какие бывают запасы","paragraphs":["В холодных районах еноту особенно важно хорошо кормиться перед зимой. Осенью он накапливает жир. Этот запас помогает переносить недели, когда из-за холода зверёк долго остаётся в укрытии.","Во время оттепели енот может выйти из дупла или норы и снова поискать корм. В местах с мягкими зимами енот может искать корм и зимой."]},{"heading":"От Канады до Панамы","paragraphs":["На родине енота-полоскуна встречаются очень разные места, от прохладных лесов до тёплых областей Центральной Америки. Влажные низины, леса у водоёмов и сельские окраины дают разные сочетания пищи и укрытий.","Представь карту такого места. Отметь ягодный куст, старое дуплистое дерево и мелководье. Один и тот же зверёк может найти там корм разного происхождения и место для отдыха."]}]}};
let returnToFacts;
let viewAfterDetail;
let activeDetailId;

function detailTopicId() {
  const match = /^#more\/(fact-[a-z]+)$/.exec(location.hash);
  return match && detailTopics[match[1]] ? match[1] : null;
}

function presentFactDetail(id) {
  const topic = detailTopics[id];
  const illustration = byId(id).querySelector('figure img');
  const detailImage = byId('detail-image');
  activeDetailId = id;
  byId('fact-detail-title').textContent = topic.title;
  byId('detail-lead').textContent = topic.lead;
  detailImage.src = illustration.src;
  detailImage.alt = illustration.alt;
  const kind = {"fact-hands":"tracks","fact-water":"water","fact-tail":"markings","fact-food":"diet"}[id];
  byId('detail-article').dataset.kind = kind;

  byId('detail-sections').replaceChildren(...topic.sections.map(({heading, paragraphs}) => {
    const section = document.createElement('section');
    const title = document.createElement('h2');
    title.textContent = heading;
    section.append(title);
    const body = paragraphs.map((text) => {
      const paragraph = document.createElement('p');
      paragraph.textContent = text;
      return paragraph;
    });
    section.append(...body);
    return section;
  }));
  show('fact-detail');
  byId('detail-content').scrollTop = 0;
  byId('fact-detail-title').focus({preventScroll: true});
  scheduleTrailCheck();
}

function goToFact(id, {focus = true, showContent = false} = {}) {
  const stop = byId(id).querySelector('.trail-entry');
  const content = byId(id + '-core');
  const title = byId(id + '-title');
  const fits = content.firstElementChild.getBoundingClientRect().bottom - stop.getBoundingClientRect().top + 28 <= reading.clientHeight;
  const target = showContent && !fits ? title : stop;
  const top = reading.scrollTop + target.getBoundingClientRect().top - reading.getBoundingClientRect().top - 12;
  reading.scrollTo({top, behavior: 'instant'});
  if (focus) {
    title.focus({preventScroll: true});
  }
}

function restoreFacts() {
  show('learn', {resume: false, intro: false});
  if (returnToFacts && returnToFacts.id === activeDetailId) {
    reading.scrollTo({top: returnToFacts.scrollTop, behavior: 'instant'});
    returnToFacts.button.focus({preventScroll: true});
  } else goToFact(activeDetailId);
  returnToFacts = undefined;
  activeDetailId = undefined;
}

function syncDetail() {
  const id = detailTopicId();
  const next = viewAfterDetail;
  viewAfterDetail = undefined;
  if (id) presentFactDetail(id);
  else if (next) show(next);
  else if (currentView === 'fact-detail') restoreFacts();
}

reading.querySelectorAll('[data-fact-more]').forEach((button) => {
  button.addEventListener('click', () => {
    const id = button.dataset.factMore;
    returnToFacts = {id, scrollTop: reading.scrollTop, button};
    try {
      history.pushState({...history.state, raccoonDetail: true}, '', '#more/' + id);
    } catch {}
    presentFactDetail(id);
  });
});

byId('detail-back').addEventListener('click', () => {
  if (history.state?.raccoonDetail && detailTopicId()) {
    history.back();
    return;
  }
  try { history.replaceState(history.state, '', '#facts'); } catch {}
  restoreFacts();
});
window.addEventListener('popstate', syncDetail);

function resumeUnreadFact() {
  const missing = factIds.find(id => !openedFacts.has(id));
  if (!missing) return;
  show('learn', {resume: false, intro: false});
  const heading = byId(missing).querySelector('.trail-entry');
  const text = byId(missing + '-core').firstElementChild;
  const required = text.getBoundingClientRect().bottom - heading.getBoundingClientRect().top + 12;
  goToFact(missing, {showContent: required > reading.clientHeight});
}
byId('resume-trail').addEventListener('click', resumeUnreadFact);

// Count the main fact itself (not a passing title or illustration). A detailed
// article is another reading path to the same fact, including a direct link.
const readDelay = 1100;
const readTimers = new Map();
const mainFacts = factIds.map(id => [id, [...byId(id + '-core').children]]);
const detailContent = byId('detail-content');
function readableFacts() {
  if (document.hidden || document.querySelector('dialog[open]')) return [];
  const detail = currentView === 'fact-detail';
  if (!detail && currentView !== 'learn') return [];
  const root = (detail ? detailContent : reading).getBoundingClientRect();
  function readable(element) {
    const rect = element.getBoundingClientRect();
    const pixels = Math.min(root.bottom, rect.bottom) - Math.max(root.top, rect.top);
    return pixels > 0 && pixels >= .65 * Math.min(rect.height, root.height);
  }
  if (detail) {
    return activeDetailId && [...detailContent.querySelectorAll('p')].some(readable)
      ? [activeDetailId] : [];
  }
  return mainFacts.filter(([, parts]) => parts.some(readable)).map(([id]) => id);
}
function syncReadTimers() {
  const visible = readableFacts();
  for (const id of factIds) {
    if (openedFacts.has(id) || !visible.includes(id)) {
      clearTimeout(readTimers.get(id));
      readTimers.delete(id);
    } else if (!readTimers.has(id)) {
      readTimers.set(id, setTimeout(() => {
        readTimers.delete(id);
        if (openedFacts.has(id) || !readableFacts().includes(id)) return;
        openedFacts.add(id);
        saveProgress(id);
      }, readDelay));
    }
  }
}
let trailFrame = 0;
function scheduleTrailCheck() {
  if (trailFrame || openedFacts.size === factIds.length) return;
  trailFrame = requestAnimationFrame(() => {
    trailFrame = 0;
    syncReadTimers();
  });
}
reading.addEventListener('scroll', scheduleTrailCheck, {passive: true});
detailContent.addEventListener('scroll', scheduleTrailCheck, {passive: true});
window.addEventListener('resize', scheduleTrailCheck);
document.addEventListener('visibilitychange', syncReadTimers);
for (const dialog of [rewardIntro, prize, trailComplete]) {
  dialog.addEventListener('close', scheduleTrailCheck);
  dialog.addEventListener('toggle', syncReadTimers);
}

const endObserver = new IntersectionObserver(([entry]) => {
  if (entry.intersectionRatio < .55 || currentView !== 'learn' || openedFacts.size !== factIds.length) return;
  if (byId('fact-food').querySelector('.zooming')) return;
  if (trailCompleteSeen || awardEarned || rewardIntro.open || prize.open) return;
  trailCompleteSeen = true;
  saveProgress();
  trailComplete.showModal();
  endObserver.disconnect();
}, {root: reading, threshold: .55});
function watchTrailEnd() {
  if (openedFacts.size === factIds.length && !trailCompleteSeen && !awardEarned) {
    endObserver.observe(byId('study-end'));
  }
}
byId('trail-continue').addEventListener('click', () => {
  trailComplete.close();
  show('quiz');
});
byId('trail-dismiss').addEventListener('click', () => trailComplete.close());

window.addEventListener('storage', (event) => {
  if (event.key !== storageKey || event.storageArea !== localStorage || event.newValue === null) return;
  mergeProgress(parseSavedProgress(event.newValue));
  const stored = readSavedProgress();
  mergeProgress(stored);
  const storedFacts = Array.isArray(stored.openedFacts) ? stored.openedFacts : [];
  const missingFact = factIds.some((id) => openedFacts.has(id) && !storedFacts.includes(id));
  const stale = missingFact || (awardEarned && stored.awardEarned !== true)
    || (trailCompleteSeen && stored.trailCompleteSeen !== true)
    || (rewardIntroSeen && stored.trailInviteSeen !== true)
    || (legacyTestUnlocked && !hasLegacyAccess(stored));
  if (stale) saveProgress();
  else updateProgress();
});

reading.querySelectorAll('.habitat').forEach((photo) => {
  const section = photo.closest('.story-topic');
  const spots = [...photo.querySelectorAll('.spot')];
  const note = section.querySelector('.lens-note');
  const commands = spots.map(spot => spot.getAttribute('aria-label'));
  function setFocus(selected) {
    spots.forEach((spot, index) => {
      const current = spot === selected;
      spot.setAttribute('aria-pressed', String(current));
      spot.setAttribute('aria-label', current ? 'Вернуть общий план' : commands[index]);
      note.children[index].hidden = !current;
    });
    photo.classList.toggle('zooming', Boolean(selected));
    if (selected) {
      const focus = value => Math.max(0, Math.min(100, (Number(value) - 25) * 2));
      photo.style.setProperty('--origin', focus(selected.dataset.x) + '% ' + focus(selected.dataset.y) + '%');
    }
    note.hidden = !selected;
    if (!selected && section.id === 'fact-food') {
      endObserver.unobserve(byId('study-end'));
      watchTrailEnd();
    }
    syncReadTimers();
    scheduleReading();
  }
  spots.forEach(spot => spot.addEventListener('click', () =>
    setFocus(spot.getAttribute('aria-pressed') === 'true' ? null : spot)));
  photo.addEventListener('keydown', event => {
    if (event.key === 'Escape') setFocus(null);
  });
});
setPlacement(0);
const initialDetail = detailTopicId();
if (initialDetail) {
  if (!history.state?.raccoonDetail) {
    const detailHash = location.hash;
    try {
      history.replaceState(history.state, '', '#facts');
      history.pushState({...history.state, raccoonDetail: true}, '', detailHash);
    } catch {}
  }
  presentFactDetail(initialDetail);
} else show(location.hash === '#facts' ? 'learn' : 'camera');
