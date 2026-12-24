'use strict';
const byId = (id) => document.getElementById(id);
const chosen = new URLSearchParams(location.search).get('animal');
const isCaracal = chosen === 'caracal';
const isCapybara = chosen === 'capybara';
if (!isCaracal && !isCapybara && chosen !== 'raccoon' && (!location.hash || location.hash === '#ar')) {
  byId('choose').hidden = false;
  window.ParkFactsMotion.mountPicker(byId('animal-selector'));
} else {
  startAnimalTrail();
}

function configureCamera(animalName, whose) {
  byId('camera').querySelector('h1').textContent = animalName;
  const poster = byId('model-poster');
  // Change the poster while the camera view is still hidden. Never show the
  // previous animal, even if the WebGL context cannot be created.
  poster.removeAttribute('src');
  poster.src = isCapybara ? 'assets/capybara.webp' : 'assets/ar/caracal-portrait.webp';
  poster.alt = animalName;
  byId('park-model').setAttribute('aria-label', animalName + '. Проведи по ' + (isCapybara ? 'ней' : 'нему') + ', чтобы повернуть.');
  for (const id of ['animal-actions','floor-actions']) {
    const controls = byId(id);
    controls.setAttribute('aria-label','Действия ' + whose);
    controls.querySelector('[data-motion="Eat"]').textContent = isCapybara ? 'Ест траву' : 'Ест';
    const extra = controls.querySelector('[data-motion="Rest"]');
    extra.dataset.motion = isCapybara ? 'Shake' : 'Play';
    extra.textContent = isCapybara ? 'Отряхивается' : 'Играет';
    if (isCaracal) extra.setAttribute('aria-label','Играет с клубком');
  }
}

function configureTrail(facts, whose) {
  const species = isCapybara ? 'capybara' : 'caracal';
  const about = isCapybara ? 'капибаре' : 'каракале';
  const withAnimal = isCapybara ? 'капибарой' : 'каракалом';
  document.body.dataset.trail = species;
  document.title = 'По следам ' + whose + ' · Парк животных';
  byId('reading').setAttribute('aria-label','Факты о ' + about);
  document.querySelectorAll('#learn h1,#fact-detail h1,#quiz h1,#result h1').forEach(title => {
    title.textContent = 'По следам ' + whose;
  });
  document.querySelectorAll('.progress-icon img,.trail-patch,.tracker-patch').forEach(image => {
    image.src = 'assets/ar/'+species+'-patch.webp';
  });
  document.querySelector('.tracker-patch').alt = 'Вышитая нашивка с '+withAnimal;
  // Four visible toes with retracted claws, including the small trail between stories.
  const paw = 'M5 18C5 15 8 15 9 12Q12 8 15 12C16 15 19 15 19 18C19 23 14 20 12 20C10 20 5 23 5 18Z M2 10a2 2.8 0 1 0 4 0a2 2.8 0 1 0 -4 0 M7 6a2 3 0 1 0 4 0a2 3 0 1 0 -4 0 M13 6a2 3 0 1 0 4 0a2 3 0 1 0 -4 0 M18 10a2 2.8 0 1 0 4 0a2 2.8 0 1 0 -4 0';
  for (const id of ['i-paw','print']) {
    const symbol = byId(id);
    const path = document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',isCapybara ? 'M4 17Q4 14 7 12L9 10Q12 8 15 10L18 13Q23 19 17 21Q12 22 7 21Q4 21 4 17M2 9a2 3.1 0 1 0 4 0a2 3.1 0 1 0 -4 0M7 5a2 3.7 0 1 0 4 0a2 3.7 0 1 0 -4 0M13 5a2 3.7 0 1 0 4 0a2 3.7 0 1 0 -4 0M18 9a2 3.1 0 1 0 4 0a2 3.1 0 1 0 -4 0' : paw);
    symbol.setAttribute('viewBox','0 0 24 24');
    symbol.replaceChildren(path);
  }
  document.querySelectorAll('.story-topic').forEach((article,i)=>{
    const {topicId:id,title,answer,focus,alt}=facts[i];
    article.id=id;
    article.setAttribute('aria-labelledby',id+'-title');
    const heading=article.querySelector('h3');
    heading.id=id+'-title';
    heading.textContent=title;
    const image=article.querySelector('figure img');
    image.src='assets/ar/'+species+'-'+(i+1)+'.webp';
    image.alt=alt;
    const core=article.querySelector('[data-fact-core]');
    core.id=id+'-core';
    const strong=document.createElement('strong');
    strong.textContent=focus;
    const [before,after]=answer.split(focus);
    core.firstElementChild.replaceChildren(before,strong,after);
    const more=article.querySelector('[data-fact-more]');
    more.dataset.factMore=id;
    more.setAttribute('aria-label','Узнать больше. '+title);
  });
}

function startAnimalTrail() {
const trailFacts = isCapybara ? window.ParkFactsMotion.capybaraFacts : isCaracal ? window.ParkFactsMotion.caracalFacts : null;
const camera = byId('camera');
const animalName = isCapybara ? 'Капибара' : isCaracal ? 'Каракал' : 'Енот';
const whose = isCapybara ? 'капибары' : isCaracal ? 'каракала' : 'енота';
const animalObject = isCapybara ? 'капибару' : whose;
const rotationHint = isCapybara ? 'Проведи по капибаре, чтобы повернуть её.'
  : 'Проведи по ' + (isCaracal ? 'каракалу' : 'еноту') + ', чтобы повернуть его.';
if (trailFacts) {
  configureCamera(animalName, whose);
  configureTrail(trailFacts, whose);
}
camera.dataset.model = isCapybara ? 'assets/ar/capybara.glb' : isCaracal ? 'assets/ar/caracal.glb' : 'assets/ar/raccoon.glb';
camera.dataset.rotationHint = rotationHint;
if (trailFacts || chosen === 'raccoon') {
  const back = camera.querySelector('[data-guide-back]');
  // Keep old links to the pool usable even without a previous camera entry.
  if (isCapybara) byId('learn').querySelector('[data-guide-back]').setAttribute('href','ar-animals.html');
  back.setAttribute('href','ar-animals.html');
  back.setAttribute('aria-label','К выбору животного');
  // The camera is also a tab. Its explicit exit should not bounce between
  // the camera and the last quiz result. System Back still visits every tab.
  back.addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const distance = history.state?.toAnimalPicker;
    if (distance === undefined) return;
    event.preventDefault();
    if (distance > 0) history.go(-distance);
    else location.replace('ar-animals.html');
  });
}
const reading = byId('reading');
const quizForm = byId('quiz-form');
const answerList = byId('answers');
const prize = byId('prize-dialog');
const questionBank = trailFacts ? trailFacts.map(fact=>({...fact,topicTitle:fact.title})) : [
  {
    "text": "Сколько пальцев на передней лапе енота?",
    "options": ["Три", "Пять", "Четыре", "Шесть"],
    "correct": 1,
    "explanation": "У передней лапы енота пять подвижных пальцев. На мягкой земле их длинные отпечатки напоминают ладонь.",
    "topicId": "fact-hands",
    "topicTitle": "След как ладошка"
  },
  {
    "text": "Какое чувство выручает енота в мутной воде?",
    "options": [
      "Зрение",
      "Слух",
      "Осязание",
      "Обоняние"
    ],
    "correct": 2,
    "explanation": "Чувствительными пальцами енот нащупывает раков между камнями даже в мутной воде.",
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
const animalKey = isCapybara ? 'capybara' : isCaracal ? 'caracal' : 'raccoon';
const awardName = isCapybara ? 'Знаток капибары' : isCaracal ? 'Знаток каракала' : 'Следопыт';
const awardLabel = '«' + awardName + '»';
byId('prize-title').textContent = awardName;
byId('invite-title').textContent = 'Знак ' + awardLabel;
const storageKey = trailFacts ? 'park-ar-'+animalKey+'-v1' : 'park-ar-raccoon-prototype-v4';
const factIds = questionBank.map((question) => question.topicId);
byId('quiz-locked').prepend(byId('learn').querySelector('.progress-label').cloneNode(true));
const defaultPacks = {
  raccoon: 'https://t.me/addstickers/AnimalParkBy',
  caracal: 'https://t.me/addstickers/AnimalParkByCaracal',
  capybara: 'https://t.me/addstickers/AnimalParkByCapybara',
};
const packAttribute = animalKey === 'raccoon' ? 'telegramPack' : animalKey + 'TelegramPack';
const packAddress = document.body.dataset[packAttribute] ?? defaultPacks[animalKey];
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
// The standalone HTML guide can keep a temporary in-memory store if the
// browser denies access to persistent storage.
const temporaryStore = window.parkTemporaryStorage === true;
let awardSaved = awardEarned && !temporaryStore;
let progressPending = false;
let resultPending = null;
let attemptId = 0;
let draftPending = false;
let currentView = null;

let cameraRequest = 0;
let cameraState = 'off';
const threeDOnly = new URLSearchParams(location.search).get('mode') === '3d';
let preferCamera = !threeDOnly;
const draftKey = 'park-guide:quiz:' + animalKey + ':1';
let questionIndex = 0;
let submissions = [];
let optionOrder = null;
let attemptComplete = false;
const resultKey = 'park-guide:quiz:' + animalKey + ':result';
let latestScore = null;
let latestAnswers = null;
let reviewReturn;

// Keep answer IDs stable. Only the order of the four radio buttons changes.
function originalOrder() {
  return questionBank.map(question => question.options.map((_, index) => index));
}

function shuffledOrder() {
  const rows = originalOrder();
  for (const row of rows) {
    for (let i = row.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [row[i], row[j]] = [row[j], row[i]];
    }
  }
  // Give the two animals disjoint sets of answer patterns, even offline in
  // separate tabs. Rotating a four-choice row once flips the sum's parity.
  const slots = rows.map((row, i) => row.indexOf(questionBank[i].correct));
  const sum = slots.reduce((total, slot) => total + slot, 0);
  const last = rows[rows.length - 1];
  if (sum % 2 !== Number(isCaracal)) {
    last.push(last.shift());
    slots[slots.length - 1] = last.indexOf(questionBank[slots.length - 1].correct);
  }
  // Rotating by two keeps that parity and prevents a repeated solution on retry.
  if (slots.every(slot => slot === slots[0])) {
    rows[0].push(...rows[0].splice(0, 2));
    slots[0] = rows[0].indexOf(questionBank[0].correct);
  }
  if (optionOrder && slots.every((slot, i) => slot === optionOrder[i].indexOf(questionBank[i].correct))) {
    const row = slots[0] === slots[1] ? rows[0] : last;
    row.push(...row.splice(0, 2));
  }
  return rows;
}

function validAnswers(answers) {
  return Array.isArray(answers) && answers.length <= questionBank.length &&
    answers.every((answer, i) => Number.isInteger(answer) && answer >= 0 && answer < questionBank[i].options.length);
}

function validOrder(order) {
  return Array.isArray(order) && order.length === questionBank.length && order.every((row, i) =>
    Array.isArray(row) && row.length === questionBank[i].options.length && new Set(row).size === row.length &&
    row.every(value => Number.isInteger(value) && value >= 0 && value < row.length));
}

function readQuiz(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

function scoreCopy() {
  return latestScore === null ? '' : 'Последняя попытка — ' + latestScore + ' из ' + questionBank.length + '.';
}

function validResult(value) {
  return validAnswers(value?.submissions) && value.submissions.length === questionBank.length;
}

function resultId(value) {
  return Number.isSafeInteger(value?.attemptId) && value.attemptId > 0 ? value.attemptId : 0;
}

function latestResult(progress) {
  const result = readQuiz(resultKey);
  const backup = progress.quizResult;
  return validResult(backup) && (!validResult(result) || resultId(backup) > resultId(result))
    ? backup : result;
}

function saveQuiz() {
  if (!attemptId) attemptId = Math.max(Date.now(), resultId(latestResult(readSavedProgress())) + 1);
  try {
    localStorage.setItem(draftKey, JSON.stringify({ questionIndex, submissions, optionOrder, attemptId }));
    draftPending = false;
  } catch { draftPending = true; }
}

function restoreQuiz() {
  const result = latestResult(savedState);
  // An interrupted save can leave the completed quiz as the only copy of the
  // award. Recompute old results from the actual answers, never a bare score.
  if (!awardEarned && validResult(result) &&
      (result.awardEarned === true || countCorrect(result.submissions) === questionBank.length)) {
    awardEarned = true;
    saveProgress();
  }
  if (!testUnlocked()) return;
  if (Number.isInteger(result) && result >= 0 && result <= questionBank.length) {
    // Older versions saved only a number. Never invent the visitor's choices.
    latestScore = result;
  } else if (validResult(result)) {
    latestAnswers = result.submissions;
    latestScore = countCorrect(latestAnswers);
    if (validOrder(result.optionOrder)) optionOrder = result.optionOrder;
  }
  attemptComplete = latestScore !== null;
  const draft = readQuiz(draftKey);
  if (resultId(result) && resultId(draft) === resultId(result)) return;
  if (!validAnswers(draft?.submissions) ||
      !Number.isInteger(draft.questionIndex) || !questionBank[draft.questionIndex] ||
      draft.submissions.length < draft.questionIndex) return;
  attemptComplete = false;
  attemptId = resultId(draft);
  questionIndex = draft.questionIndex;
  submissions = draft.submissions;
  // Pre-shuffle drafts displayed the canonical order.
  optionOrder = validOrder(draft.optionOrder) ? draft.optionOrder : originalOrder();
}

function restartQuiz() {
  reviewReturn = undefined;
  attemptId = 0;
  questionIndex = 0;
  submissions = [];
  optionOrder = shuffledOrder();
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
  awardSaved ||= !temporaryStore && state.awardEarned === true;
  legacyTestUnlocked ||= hasLegacyAccess(state);
}

function saveProgress(factId) {
  const stored = readSavedProgress();
  mergeProgress(stored);
  lastFactId = factId ?? (factIds.includes(stored.lastFactId) ? stored.lastFactId : lastFactId);
  const result = readQuiz(resultKey);
  // Each durable write must suffice on its own. Only duplicate the answers in
  // progress if the dedicated key failed, and retire a superseded backup.
  const backup = resultPending ?? stored.quizResult;
  const quizResult = validResult(backup) && resultId(backup) > resultId(result) ? backup : undefined;
  try {
    localStorage.setItem(storageKey, JSON.stringify({
      readingProgress: testUnlocked() ? 1 : openedFacts.size / factIds.length,
      awardEarned, openedFacts: factIds.filter((id) => openedFacts.has(id)),
      lastFactId, legacyTestUnlocked, quizResult,
    }));
    if (quizResult && quizResult === resultPending) {
      clearFinishedDraft(quizResult);
      resultPending = null;
    }
    progressPending = false;
    awardSaved = awardEarned && !temporaryStore;
  } catch {
    progressPending = true;
    awardSaved = !temporaryStore && (stored.awardEarned === true ||
      (validResult(result) && (result.awardEarned === true || countCorrect(result.submissions) === questionBank.length)));
  }
  updateProgress();
  return !progressPending;
}

function clearFinishedDraft(result) {
  // A new attempt (possibly in another tab) must not be removed on retry.
  try {
    if (resultId(readQuiz(draftKey)) === result.attemptId) localStorage.removeItem(draftKey);
  } catch { /* restoreQuiz ignores a draft with the completed attempt ID. */ }
}

function saveResult() {
  try {
    localStorage.setItem(resultKey, JSON.stringify(resultPending));
    clearFinishedDraft(resultPending);
    resultPending = null;
  } catch { /* saveProgress will try the same snapshot in the progress record. */ }
}

function retryProgress() {
  if (resultPending) saveResult();
  if (progressPending) saveProgress(lastFactId);
  if (draftPending && !attemptComplete) {
    saveQuiz();
    updateProgress();
  }
}

function updateProgress(firstWin = false) {
  const unlocked = testUnlocked();
  const remaining = factIds.length - openedFacts.size;
  const remainingLabel = ['','Остался один факт','Осталось два факта','Осталось три факта','Осталось четыре факта'][remaining];
  if (!unlocked && currentView === 'quiz') {
    const nextFact = factIds.find(id => !openedFacts.has(id));
    const photo = byId(nextFact).querySelector('figure img');
    byId('next-fact-photo').src = photo.src;
    const locked = byId('quiz-locked');
    locked.querySelector('h2').textContent = openedFacts.size ? remainingLabel : 'Сначала узнай ' + (isCapybara ? 'о капибаре' : isCaracal ? 'о каракале' : 'об еноте');
    byId('next-fact-copy').textContent = openedFacts.size
      ? byId(nextFact + '-title').textContent
      : 'Прочитай четыре факта, чтобы открыть тест. Следы отметятся сами.';
    locked.querySelector('button').textContent = openedFacts.size ? 'Продолжить чтение' : 'К первому факту';
  }
  const invite = byId('trail-invite');
  if (awardEarned && !invite.hasAttribute('data-earned')) {
    invite.setAttribute('data-earned', '');
    const lines = invite.querySelectorAll('p');
    lines[0].textContent = 'Знак уже у тебя. Можешь перечитать факты и пройти тест ещё раз.';
    lines[1].hidden = true;
  }
  document.querySelectorAll('.progress-icon').forEach((icon) => {
    icon.classList.toggle('done', awardEarned);
    icon.setAttribute('aria-label', (awardEarned ? 'Мой знак ' : 'Как получить знак ') + awardLabel);
  });
  document.querySelectorAll('.progress-label').forEach((label) => {
    const score = label.querySelector('.print-score');
    const text = 'Следы ' + openedFacts.size + ' из ' + factIds.length;
    if (score.textContent !== text) score.textContent = text;
    const prints = label.querySelector('.trail-prints');
    const gap = factIds.findIndex(id => !openedFacts.has(id));
    const adjacent = gap === -1 ? openedFacts.size : gap;
    prints.style.setProperty('--amount',Math.max(0,adjacent-1)/(factIds.length-1));
    let delay = 0;
    prints.querySelectorAll('svg').forEach((paw, i) => {
      const filled = openedFacts.has(factIds[i]);
      if (filled && !paw.classList.contains('marked')) {
        paw.style.setProperty('--wait', delay + 'ms');
        delay += 150;
      }
      paw.classList.toggle('marked',filled);
    });
  });
  factIds.forEach((id) => byId(id).toggleAttribute('data-revealed', openedFacts.has(id)));
  byId('start-quiz').disabled = !unlocked;
  byId('start-quiz').hidden = !unlocked;
  byId('resume-trail').hidden = unlocked;
  byId('study-end').classList.toggle('locked', !unlocked);
  const active = !attemptComplete && submissions.length > 0;
  const badge = awardEarned && !active;
  byId('study-end-title').textContent = badge ? 'Твой знак ' + awardLabel : unlocked ? 'Пора проверить себя' : remainingLabel;
  byId('study-end-copy').textContent = badge ? scoreCopy() || 'Знак уже у тебя.' : active
    ? (draftPending || temporaryStore ? 'Ответы доступны только в этой вкладке.' : 'Ответы сохранены.')
    : unlocked ? (isCapybara ? 'Четыре вопроса про капибару.' : isCaracal ? 'Четыре вопроса про каракала.' : 'Четыре вопроса про енота.') : 'Следы отметятся сами, когда прочитаешь текст.';
  byId('start-quiz').textContent = badge ? 'Моя награда' : active ? 'Продолжить с вопроса ' + (questionIndex + 1)
    : attemptComplete ? 'Мой результат' : 'Начать тест';
  byId('start-over').hidden = !unlocked || !(active || badge || attemptComplete);
  byId('start-over').textContent = active ? 'Начать заново' : 'Пройти ещё раз';
  if (currentView === 'quiz') showQuizAccess();
  if (currentView === 'result') updateResultCopy(firstWin);
  if (prize.open) updatePrizeCopy();
}

const scrollPhase = byId('learn-phase');
const artStage = byId('learn-stage');
// The pool creates its own WebGL context. Wait until the reader opens.
let scrollPresentation = isCapybara ? null
  : isCaracal ? window.ParkFactsMotion.mountCaracal(byId('learn-scroll')) : window.ParkFactsMotion?.mountFactsScroll(byId('learn-scroll'));
const learnArt = trailFacts ? null : byId('learn-art');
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
    const initialGap = width * .095 * (1 - approach);
    const halfGap = closestGap * dpr * .5;
    const exitGap = width * .54 * withdrawal;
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
const heroPoster = learnArt?.querySelector('.hero-poster');
const heroCanvas = learnArt?.querySelector('canvas');
const trailBody = byId('trail-body');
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
  if (isCapybara) { scrollPresentation.set(mediaMotion.matches ? 0 : progress); return; }
  if (isCaracal) { scrollPresentation.set(mediaMotion.matches ? 1 : progress); return; }
  scrollPresentation?.set(progress);
  if (!gestureRenderer) prepareHero();
  else gestureRenderer.render(mediaMotion.matches ? .54 : progress);
}

let pendingReadFrame = 0;
const clamp = (number) => Math.min(1, Math.max(0, number));
let previousTime = 0;
let playhead = 0;
let bypassIntro = false;
let settling = false;

// Reversible scroll timeline in milliseconds. Cap visual speed only inside
// the opening scene. Native scrolling, momentum and focus remain untouched.
const approachMs = isCaracal ? 430 : 355;
const holdMs = isCapybara ? 380 : isCaracal ? 330 : 620;
const retreatMs = trailFacts ? 175 : 340;
const releaseMs = approachMs + holdMs;
const durationMs = releaseMs + retreatMs;

function syncViewport() {
  bypassIntro = true;
  if (pendingReadFrame) cancelAnimationFrame(pendingReadFrame);
  readProgress(performance.now());
}

function readProgress(now) {
  pendingReadFrame = 0;
  if (currentView !== 'learn') return;
  const travel = Math.max(1, scrollPhase.offsetHeight - artStage.offsetHeight);
  // The hand-to-paw contact is the useful interaction point.  Put it a little
  // before the middle of the opening so a normal swipe reaches it without a
  // long, precise drag, while leaving enough travel for the retreat.
  const reach = travel * .36;
  const exit = Math.max(124, artStage.offsetHeight * .52);
  const y = Math.max(0, reading.scrollTop);
  const goal = y < reach ? approachMs * y / reach
    : y < travel ? approachMs + holdMs * (y - reach) / (travel - reach)
    : releaseMs + retreatMs * (y - travel) / exit;
  const dt = Math.max(0, Math.min(42, now - previousTime));
  previousTime = now;
  const skip = bypassIntro || mediaMotion.matches;
  bypassIntro = false;
  if (skip || (playhead >= durationMs && goal >= durationMs && !settling)) {
    playhead = goal;
    settling = false;
  } else if (settling && goal >= playhead) {
    // Let long swipes catch up to the native list without jumping past the card.
    playhead += (goal - playhead) * (1 - Math.exp(-dt / 72));
    if (goal - playhead < 1) {
      playhead = goal;
      settling = false;
    }
  } else {
    if (playhead > durationMs) playhead = durationMs;
    const diff = goal - playhead;
    // Follow a fling promptly, but cap the catch-up so the animal never
    // teleports through the contact pose.
    playhead += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.65);
    settling = playhead >= durationMs && goal > playhead;
  }
  const position = playhead < approachMs ? reach * playhead / approachMs
    : playhead < releaseMs ? reach + (travel - reach) * (playhead - approachMs) / holdMs
    : travel + exit * (playhead - releaseMs) / retreatMs;
  const pose = isCapybara ? position / travel : isCaracal ? Math.min(1, position / (travel * .85)) : playhead < approachMs ? .46 * playhead / approachMs
    : playhead < releaseMs ? .46 + .14 * (playhead - approachMs) / holdMs
    : .60 + .40 * (playhead - releaseMs) / retreatMs;
  // Make both the stage and the following card follow the same visual scroll
  // offset even when a fling takes the native scrollport past the whole scene.
  const shift = skip ? 0 : y - position;
  const delayed = !skip && Math.abs(shift) > .01;
  const pinned = Math.min(position, travel);
  // Keep the title centred until the eyes appear. Then move the short
  // paper stage and the first paragraph together into their normal flow.
  let inset = 0;
  if (isCaracal && !mediaMotion.matches) {
    const t = clamp((position / travel - .72) / .48);
    inset = Math.max(0, reading.clientHeight - artStage.offsetHeight) * (1 - t*t*(3 - 2*t));
  }
  artStage.style.transform = mediaMotion.matches ? '' : 'translate3d(0,' + (pinned + shift + inset * .5) + 'px,0)';
  trailBody.style.transform = delayed || inset ? 'translate3d(0,' + (shift + inset) + 'px,0)' : '';
  if (delayed) scheduleReading();
  if (pose <= 1 || (scrollPresentation?.get() ?? 0) < 1 || mediaMotion.matches) drawHeroFrame(clamp(pose));
  checkTrail();
  const bounds = reading.getBoundingClientRect();
  window.ParkFactsMotion?.syncArticleOffset?.(reading, bounds, delayed || inset > 0);
  for (const trail of reading.querySelectorAll('.trail-waypoint')) {
    const amount = (bounds.bottom - trail.getBoundingClientRect().top) / Math.min(205, bounds.height * .46);
    const steps = Math.round(clamp(amount) * 6);
    if (Number(trail.dataset.steps) !== steps) {
      trail.dataset.steps = steps;
      trail.querySelectorAll('use').forEach((foot, i) => foot.classList.toggle('stepped', i < steps));
    }
  }
}

function scheduleReading() {
  if (!pendingReadFrame) pendingReadFrame = requestAnimationFrame(readProgress);
}

let openingCamera = null;
let cameraPlayback = null;
// WebXR and the native camera use the same controls. Manual placement
// has its own video layer and never claims to track a physical surface.
let floorVisit = null;
const floorUI = byId('floor-controls');
const floorStatus = byId('floor-status');
const floorActions = byId('floor-actions');
const floorRestart = byId('floor-restart');
// The in-app camera is a sibling of the guide. Only its transparent WebGL
// canvas covers ARCore/ARKit or the explicitly labelled manual video mode.
const floorFacts = byId('floor-facts');
const floorManual = byId('floor-manual');
const floorConfirm = byId('floor-confirm');
const floorHelp = byId('floor-help');
const floorClose = byId('floor-close');
const guide = document.querySelector('main.phone');
function leaveAppCamera(v) {
  clearTimeout(v.hint);
  v.app?.stop();
  delete floorUI.dataset.phase;
  document.documentElement.classList.remove('in-camera');
  guide.removeAttribute('aria-hidden');
  guide.removeAttribute('inert');
  floorConfirm.hidden = floorFacts.hidden = floorManual.hidden = floorHelp.hidden = true;
  floorRestart.textContent = 'Поставить заново';
  floorClose.textContent = 'Закрыть AR';
}
function cameraHint(v) {
  clearTimeout(v.hint);
  floorStatus.textContent = 'Без привязки к полу. Перемещай одним пальцем, поворачивай и меняй размер двумя.';
  v.hint = setTimeout(() => { if (floorVisit === v) floorStatus.textContent = ''; }, 5400);
}
function setAppPhase(v, phase) {
  if (floorVisit !== v) return;
  clearTimeout(v.hint);
  floorUI.dataset.phase = phase;
  const manual = phase === 'manual';
  const visible = phase === 'placed' || manual;
  if (phase === 'search' || phase === 'opening') {
    v.origin = null;
    v.running = false;
    markFloorAction();
  }
  floorActions.hidden = !visible;
  floorConfirm.hidden = phase !== 'confirm';
  const tentative = ['tight','confirm','aim'].includes(phase);
  floorRestart.hidden = !visible && phase !== 'lost' && !tentative;
  floorRestart.textContent = manual ? 'По центру' : tentative ? 'Другое место' : 'Поставить заново';
  floorHelp.hidden = !manual;
  if (manual) {
    floorUI.querySelector('.floor-canvas')?.addEventListener('pointerdown', () => {
      clearTimeout(v.hint);
      floorStatus.textContent = '';
    }, {signal:v.abort.signal});
  }
  floorManual.hidden = true;
  if (visible && !v.origin) {
    v.origin = true;
    v.running = !mediaMotion.matches;
    markFloorAction(v.running ? 'Walk' : '');
  }
  if (manual) return cameraHint(v);
  floorStatus.textContent = ({
    opening: 'Разреши доступ к камере для встречи.',
    loading: 'Загружаем ' + animalObject + '…',
    search: 'Выбери свободный участок пола в двух шагах от себя. Медленно веди камеру, затем задержи её на месте.',
    confirm: 'Зелёный контур на полу? Если он на столе или диване, выбери другое место.',
    tight: 'Здесь тесно. Покажи больше свободного пола или выбери другое место.',
    aim: 'Направь камеру на выбранное место так, чтобы контур целиком попал в кадр.',
    lost: 'Верни камеру к месту, где было животное.',
    placed: '',
  })[phase];
  if (phase === 'search' || phase === 'lost' || phase === 'tight' || phase === 'aim') {
    v.hint = setTimeout(() => {
      if (floorVisit === v && navigator.mediaDevices?.getUserMedia) floorManual.hidden = false;
    }, 7500);
  }
}
function enterAppCamera(plugin) {
  if (floorVisit || currentView !== 'camera' || document.hidden) return;
  // Normalise old guide links before the native document/origin check.
  if (!location.hash || location.hash === '#ar') history.replaceState(history.state,'','#camera');
  stopCameraFeed();
  const v = floorVisit = {inApp:true, abort:new AbortController(), app:null};
  setCameraState('tracking');
  floorUI.hidden = false;
  floorFacts.hidden = false;
  floorClose.textContent = 'Закрыть';
  document.documentElement.classList.add('in-camera');
  floorClose.focus({preventScroll:true});
  guide.setAttribute('aria-hidden','true');
  guide.setAttribute('inert','');
  try {
    v.app = window.ParkFactsMotion.nativeEncounter({
      plugin, host:floorUI, model:camera.dataset.model, graphics:window.ParkRaccoon,
      playVideo:playFirstCameraFrame,
      phase:phase => setAppPhase(v,phase),
      space:blocked => {
        if (v !== floorVisit || floorUI.dataset.phase !== 'placed') return;
        floorStatus.textContent = blocked ? 'Мало места для прогулки. Покажи больше пола или нажми «Поставить заново».' : '';
      },
      moving:() => v.running,
      fail:message => { if (v === floorVisit) previewWithoutCamera(message); },
    });
    v.app.start().catch(() => {
      if (floorVisit === v) previewWithoutCamera('Не удалось запустить камеру. Попробуй ещё раз.');
    });
  } catch {
    previewWithoutCamera('Камера недоступна. Можно посмотреть ' + animalObject + ' в 3D.');
  }
}
floorHelp.onclick = () => { if (floorVisit?.app) cameraHint(floorVisit); };
floorFacts.onclick = () => {
  if (!floorVisit?.app) return;
  preferCamera = false;
  show('learn');
};
floorConfirm.onclick = () => floorVisit?.app?.confirm();
floorManual.onclick = () => {
  const v = floorVisit;
  if (!v?.app || floorManual.hidden) return;
  v.origin = null;
  v.app.useVideo();
};
function markFloorAction(action = '') {
  for (const button of floorActions.children) button.setAttribute('aria-pressed', String(button.dataset.motion === action));
}
function clearFloor(v) {
  if (v.inApp) leaveAppCamera(v);
  v.abort.abort();
  try { v.hit?.cancel(); } catch { /* Session already ended. */ }
  v.scene?.release();
  v.origin = v.sample = null;
  v.session?.end().catch(() => {});
}
function leaveFloor() {
  const v = floorVisit;
  if (!v) return;
  floorVisit = null;
  floorActions.hidden = floorRestart.hidden = true;
  markFloorAction();
  clearFloor(v);
  floorUI.hidden = true;
}
function resetFloor() {
  if (!floorVisit) return;
  if (floorVisit.app) {
    const manual = floorUI.dataset.phase === 'manual';
    floorVisit.origin = manual;
    floorVisit.running = manual && !mediaMotion.matches;
    markFloorAction(floorVisit.running ? 'Walk' : '');
    floorVisit.app.reset();
    return;
  }
  floorVisit.origin = floorVisit.sample = null;
  floorActions.hidden = floorRestart.hidden = true;
  floorStatus.textContent = 'Медленно проведи камерой по свободному участку пола.';
  markFloorAction();
}
floorUI.addEventListener('beforexrselect', e => e.preventDefault());
byId('floor-close').onclick = () => previewWithoutCamera();
byId('model-retry').onclick = () => previewWithoutCamera();
floorRestart.onclick = resetFloor;
mediaMotion.addEventListener('change', () => {
  if (!mediaMotion.matches || !floorVisit?.origin) return;
  // Keep the tracked pose and continue drawing. Only the animation clock
  // stops, so a visitor can still choose an action deliberately.
  floorVisit.running = false;
  markFloorAction();
});
floorActions.onclick = e => {
  const key = e.target.closest('[data-motion]')?.dataset.motion;
  if (!key || !floorVisit?.origin) return;
  (floorVisit.app ?? floorVisit.scene).play(key);
  floorVisit.running = true;
  markFloorAction(key);
};
async function enterFloor() {
  if (floorVisit || currentView !== 'camera') return;
  stopCameraFeed();
  const v = floorVisit = {abort:new AbortController()};
  setCameraState('tracking', 'Направь камеру на пол.');
  floorUI.hidden = false;
  resetFloor();
  function fallback(message) {
    if (v === floorVisit) previewWithoutCamera(message);
  }
  try {
    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures:['local-floor','hit-test','dom-overlay'], domOverlay:{root:floorUI}
    });
    if (v !== floorVisit) { await session.end(); return; }
    v.session = session;
    session.addEventListener('end', () => {
      v.session = null;
      fallback('');
    }, {once:true});
    const gl = document.createElement('canvas').getContext('webgl2',{alpha:true,xrCompatible:true,antialias:true});
    if (!gl || !session.domOverlayState) throw Error('AR rendering unavailable');
    // This canvas is bound to the session. A new session (and canvas) must
    // be started by the visitor, unlike a temporary loss of the floor pose.
    const lost = () => fallback('Показ в AR прервался. Включи камеру ещё раз.');
    gl.canvas.addEventListener('webglcontextlost', lost, {once:true,signal:v.abort.signal});
    if (gl.isContextLost()) return lost();
    const layer = new XRWebGLLayer(session,gl,{alpha:true});
    session.updateRenderState({baseLayer:layer});
    const space = await session.requestReferenceSpace('local-floor');
    const viewer = await session.requestReferenceSpace('viewer');
    if (v !== floorVisit) return;
    space.addEventListener('reset',resetFloor,{signal:v.abort.signal});
    v.hit = await session.requestHitTestSource({space:viewer,entityTypes:['plane']});
    if (v !== floorVisit) { v.hit?.cancel(); return; }
    v.scene = await ParkRaccoon.floorScene(gl,v.abort.signal,camera.dataset.model);
    if (v !== floorVisit) { v.scene.release(); return; }
    const tell = text => { if (floorStatus.textContent !== text) floorStatus.textContent=text; };
    function frame(time, xrFrame) {
      if (v !== floorVisit) return;
      try {
        if (gl.isContextLost()) return lost();
        session.requestAnimationFrame(frame);
        gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);
        gl.clearColor(0,0,0,0);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        const pose = xrFrame.getViewerPose(space);
        if (!pose || pose.emulatedPosition || session.visibilityState !== 'visible') {
          v.sample = null;
          tell('Верни камеру к тому месту на полу.');
          return;
        }
        if (!v.origin) {
          const hit = xrFrame.getHitTestResults(v.hit)[0]?.getPose(space);
          const point = hit && ParkRaccoon.floorSample(hit.transform,pose.transform);
          if (!point) {
            v.sample = null;
            tell('Наведи камеру на пол в двух шагах от себя.');
            return;
          }
          const a = v.sample;
          if (!a || time-a.last>180 || Math.hypot(a.x-point.x,a.z-point.z)>.13 || Math.abs(a.y-point.y)>.035) {
            v.sample = {...point,since:time,last:time};
            tell('Подержи телефон неподвижно…');
            return;
          }
          a.last = time;
          if (time-a.since<520) return;
          v.origin = {x:a.x,y:a.y,z:a.z};
          v.scene.reset(pose.transform.position,v.origin);
          v.running = !mediaMotion.matches;
          floorActions.hidden = floorRestart.hidden = false;
          markFloorAction(v.running ? 'Walk' : '');
        }
        tell('');
        v.scene.step(time,v.running);
        for (const view of pose.views) {
          const viewport = layer.getViewport(view);
          gl.viewport(viewport.x,viewport.y,viewport.width,viewport.height);
          v.scene.draw(view,v.origin,viewport.height);
        }
      } catch { fallback('Отслеживание пола прервалось. Попробуй ещё раз.'); }
    }
    session.requestAnimationFrame(frame);
  } catch (error) {
    fallback(error.name === 'NotAllowedError' ? 'Доступ к AR не разрешён.' : 'Не удалось распознать пол. Можно посмотреть ' + animalObject + ' в 3D.');
  }
}
let floorSupported = threeDOnly ? false : undefined;
function labelCameraTab() {
  for (const label of document.querySelectorAll('.guide-ar-tabs [data-view="camera"] > span:last-child')) {
    label.textContent = floorSupported === false ? '3D' : 'Камера';
  }
}
if (threeDOnly) labelCameraTab();
function setCameraState(state, message = '') {
  cameraState = state;
  const preview = state === 'preview';
  byId('camera-toggle').removeAttribute('aria-expanded');
  byId('camera').dataset.feed = state;
  byId('camera-wait').hidden = state !== 'pending' && state !== 'tracking';
  byId('camera-toggle-label').textContent = preview ? (floorSupported === false ? 'Как включить AR' : 'Включить камеру') : 'Посмотреть без камеры';
  byId('camera-title').textContent = preview ? animalName + ' в 3D' : state === 'live' ? 'Найди место для ' + whose : state === 'tracking' ? 'Ищем пол…' : 'Включаем камеру…';
  byId('camera-message').textContent = message;
  byId('camera-animal').hidden = !preview;
  byId('place-animal').hidden = state !== 'live';
  byId('camera-forward').hidden = !preview;
  byId('camera-forward').parentElement.hidden = false;
  window.ParkScene?.sync();
}
function stopCameraFeed() {
  leaveFloor();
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
  if (currentView === 'camera') byId('camera-toggle').focus({preventScroll:true});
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
  if (document.hidden || currentView !== 'camera' || floorVisit || cameraState === 'pending' || cameraState === 'live') return;
  const app = window.ParkFactsMotion.nativeAR();
  if (app) {
    floorSupported = true;
    labelCameraTab();
    preferCamera = true;
    return enterAppCamera(app.plugin);
  }
  const capabilityRequest = ++cameraRequest;
  const supported = await window.ParkFactsMotion.supportsAnimalAR();
  if (capabilityRequest !== cameraRequest || currentView !== 'camera' || document.hidden) return;
  floorSupported = supported;
  labelCameraTab();
  if (!floorSupported) {
    previewWithoutCamera(rotationHint);
    return;
  }
  preferCamera = true;
  const request = ++cameraRequest;
  const video = byId('camera-video');
  setCameraState('pending', 'Разреши доступ к камере или выбери «Посмотреть без камеры».');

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
      if (attempt.request === cameraRequest) stopCameraFeed();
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
    if (document.hidden || currentView !== 'camera') return stopCameraFeed();
    setCameraState('live','Нажми «Найти пол» и наведи камеру на свободное место перед собой.');
  } catch (error) {
    if (openingCamera === attempt) openingCamera = null;
    if (attempt.request !== cameraRequest) return;
    previewWithoutCamera(error.name === 'NotAllowedError'
      ? 'Доступ к камере можно разрешить в настройках.'
      : 'Камера недоступна. Можно попробовать ещё раз.');
  }
}

function renderQuestion({focus = false} = {}) {
  if (!optionOrder) {
    optionOrder = shuffledOrder();
    saveQuiz();
  }
  const question = questionBank[questionIndex];
  byId('question-number').textContent = 'Вопрос ' + (questionIndex + 1) + ' из ' + questionBank.length;
  Array.from(byId('quiz-steps').children).forEach((step, index) => {
    step.classList.toggle('is-current', index === questionIndex);
    step.classList.toggle('is-answered', Number.isInteger(submissions[index]));
  });
  byId('question-text').textContent = question.text;
  answerList.replaceChildren(...optionOrder[questionIndex].map(index => {
    const label = document.createElement('label');
    label.className = 'choice';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'answer';
    input.value = index;
    input.checked = submissions[questionIndex] === index;
    const text = document.createElement('span');
    text.className = 'choice-text';
    text.textContent = question.options[index];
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

// Only this visit owns the bookmark. A fresh animal selection still opens the intro.
// Anchor on the nearest heading so a rotation in camera mode keeps the text in view.
let bookmark = history.state?.trailBookmark;
function rememberReading() {
  if (currentView !== 'learn') return;
  const frame = reading.getBoundingClientRect();
  if (!frame.height) return;
  const top = reading.scrollTop;
  let distance = frame.height;
  bookmark = {top, animal:animalKey};
  // The result and the saved draft can make the final action taller while
  // the reader is hidden. Keep the end visible, even after a rotation.
  if (top > 0 && reading.scrollHeight - reading.clientHeight - top <= 3) {
    bookmark.atEnd = true;
    return;
  }
  if (top < scrollPhase.offsetHeight - artStage.offsetHeight) return;
  for (const id of factIds) {
    const offset = byId(id+'-title').getBoundingClientRect().top - frame.top;
    if (Math.abs(offset) < distance) {
      distance = Math.abs(offset);
      bookmark = {top, animal:animalKey, id, offset};
    }
  }
}
function restoreReading() {
  if (bookmark?.animal !== animalKey || !Number.isFinite(bookmark.top)) return;
  let top = bookmark.top;
  trailBody.style.transform = '';
  if (bookmark.atEnd) top = reading.scrollHeight;
  else if (factIds.includes(bookmark.id) && Number.isFinite(bookmark.offset)) {
    top = reading.scrollTop + byId(bookmark.id+'-title').getBoundingClientRect().top
      - reading.getBoundingClientRect().top - bookmark.offset;
  }
  reading.scrollTo({top, behavior:'instant'});
}
const routes = {camera:'#camera', learn:'#facts', quiz:'#quiz', result:'#result'};
function show(name, {fromHistory = false, firstWin = false} = {}) {
  if (name === 'quiz' && attemptComplete) name = 'result';
  if (name === 'result' && latestScore === null) name = 'quiz';
  if (!byId(name) || currentView === name) return;
  const from = currentView;
  if (from === 'learn') rememberReading();
  if (from && !fromHistory && routes[name]) {
    const replace = (from === 'quiz' && name === 'result') || (from === 'result' && name === 'quiz');
    try {
      const current = history.state?.toAnimalPicker ?? (history.state?.guideBack ? 1 : 0);
      const toAnimalPicker = current && !replace ? current + 1 : current;
      history[replace ? 'replaceState' : 'pushState']({guideBack:true, toAnimalPicker, trailBookmark:bookmark}, '', routes[name]);
    } catch { /* The guide also works with history disabled. */ }
  }
  if (from === 'camera') stopCameraFeed();
  document.querySelectorAll('.view').forEach(section => { section.hidden = section.id !== name; });
  currentView = name;
  if (name === 'result') renderResult();
  if (name === 'camera') {
    if (preferCamera) startCameraFeed();
    else setCameraState('preview',floorSupported === false ? rotationHint : '');
  }
  if (name === 'learn') {
    if (isCapybara && !scrollPresentation) scrollPresentation = window.ParkFactsMotion.mountCapybara(byId('learn-scroll'));
    window.ParkFactsMotion?.mountArticleIllustrations?.(reading);
    restoreReading();
    syncViewport();
  }
  updateProgress(firstWin);
  const heading = name === 'quiz' && testUnlocked() ? byId('question-text')
    : name === 'result' ? byId('result-title') : byId(name).querySelector('h1');
  if (name !== 'result' || !restoreReview()) heading?.focus({preventScroll:true});
  scheduleTrailCheck();
}

// Keep the route and scroll position under the dialog. Native Back and Escape
// close the dialog directly, while browser Back consumes the extra entry first.
function recordPrizeHistory() {
  try {
    if (history.state?.trailPrize !== animalKey) {
      history.pushState({...history.state, trailPrize:animalKey}, '');
    } else if (history.state.prizeClosing) {
      history.replaceState({...history.state, prizeClosing:false}, '');
    }
  } catch {}
}
function releasePrizeHistory() {
  if (prize.open || history.state?.trailPrize !== animalKey || history.state.prizeClosing) return;
  try {
    history.replaceState({...history.state, prizeClosing:true}, '');
    history.back();
  } catch {}
}
// Native dialog.close() dispatches "close" on the next animation frame. A
// reload can win that race, so mark the entry as soon as "open" is removed.
new MutationObserver(releasePrizeHistory).observe(prize, {attributeFilter:['open']});

function updatePrizeCopy() {
  const score = latestScore === questionBank.length ? '4 из 4 верно.' : scoreCopy();
  byId('prize-copy').textContent = [score, awardSaved ? 'Знак сохранён.'
    : 'Не удалось сохранить знак. Награда доступна до закрытия страницы.'].filter(Boolean).join(' ');
}

const giftKey = 'park-guide:quiz:' + animalKey + ':unwrapped';
let unwrapped = false;
try { unwrapped = localStorage.getItem(giftKey) === '1'; } catch {}
let removeBox;
const nativeStickers = ['android','ios'].includes(window.Capacitor?.getPlatform?.());
const stickerExport = window.Capacitor?.Plugins?.ParkStickers;
const packNote = byId('pack-note');
const stickerHint = nativeStickers && typeof stickerExport?.save !== 'function'
  ? (hasTelegramPack ? 'Забери весь набор в Telegram.' : 'Сохранение файлов недоступно.')
  : packNote.textContent;
let savingSticker = false;
async function saveSticker(filename) {
  if (savingSticker) return;
  savingSticker = true;
  packNote.textContent = 'Выбери папку для стикера.';
  try {
    const result = await stickerExport.save({filename});
    if (result?.status === 'saved') packNote.textContent = 'Стикер сохранён.';
    else if (result?.status === 'cancelled') packNote.textContent = 'Сохранение отменено.';
    else throw Error('Sticker export failed');
  } catch {
    packNote.textContent = 'Не удалось сохранить стикер. Попробуй ещё раз.';
  } finally { savingSticker = false; }
}
function prepareStickers() {
  if (!savingSticker) packNote.textContent = stickerHint;
  const grid = prize.querySelector('.sticker-print');
  if (!grid.childElementCount) {
    const reactions = {
      raccoon: [
        ['laugh','Смех до слёз'], ['what','Чего?'], ['not-me','Это не я!'],
        ['morning','Доброе утречко!'], ['running','Уже бегу!'], ['where','Ты где?']
      ],
      caracal: [
        ['slyshal','Я всё слышал'], ['osuzhdayu','Осуждаю'], ['denyak-net','Деняк нет'],
        ['ya-vsyo','Я всё'], ['shlyopnu','Ща как шлёпну'], ['pon','Пон']
      ],
      capybara: [
        ['mne-po-kayfu','Мне по кайфу'], ['kapibardak','Капибардак'], ['uzhe-lechu','Уже лечу'],
        ['ya-v-resurse','Я в ресурсе'], ['popodrobnee','Поподробнее'], ['reshaem-vopros','Решаем вопрос']
      ]
    };
    const poses = [
      ['hello','Привет!'], ['love','Сердце'], ['sleep','Сладких снов'], ['walk','Идём гулять?'],
      ...reactions[animalKey]
    ];
    for (const [pose, label] of poses) {
      const filename = animalKey + '-' + pose + '.webp';
      const sticker = new Image(512, 512);
      sticker.alt = label;
      sticker.src = 'assets/ar/' + filename;
      const link = document.createElement(nativeStickers ? 'button' : 'a');
      if (nativeStickers) {
        link.type = 'button';
        link.disabled = typeof stickerExport?.save !== 'function';
        link.addEventListener('click', () => saveSticker(filename));
      } else {
        link.href = sticker.src;
        link.download = filename;
      }
      link.setAttribute('aria-label', link.disabled ? label : 'Сохранить стикер «' + label + '»');
      link.append(sticker);
      grid.append(link);
    }
  }
  return grid.querySelector('img').src;
}
function showReward(stage) {
  for (const section of prize.querySelectorAll('section[data-stage]')) {
    section.hidden = section.dataset.stage !== stage;
  }
  prize.dataset.phase = stage;
  prize.setAttribute('aria-labelledby', stage === 'patch' ? 'prize-title' : stage + '-title');
  prize.scrollTop = 0;
  const action = stage === 'box' ? 'open-box' : stage === 'patch' ? 'prize-done' : 'show-patch';
  if (prize.open) byId(action).focus({preventScroll:true});
}
function revealStickers() {
  if (!prize.open || !['box','opening'].includes(prize.dataset.phase)) return;
  unwrapped = true;
  try { localStorage.setItem(giftKey, '1'); } catch {}
  showReward('stickers');
  removeBox?.();
  removeBox = undefined;
}
// WebKit before iOS 15.4 treats dialog as an ordinary element. Keep Back,
// focus and the close event identical for both types of dialog.
function displayPrize() {
  if (typeof prize.showModal === 'function' && typeof prize.close === 'function') {
    prize.showModal();
    return;
  }
  const previous = document.activeElement;
  const background = document.querySelector('.view:not([hidden])');
  const cover = document.createElement('div');
  cover.className = 'prize-backdrop';
  prize.before(cover);
  cover.append(prize);
  prize.setAttribute('role','dialog');
  prize.setAttribute('aria-modal','true');
  if (!('open' in prize)) Object.defineProperty(prize, 'open', {get: () => prize.hasAttribute('open')});
  prize.setAttribute('open','');
  byId('close-prize').focus({preventScroll:true});
  background?.setAttribute('aria-hidden','true');
  function keys(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      prize.close();
    } else if (event.key === 'Tab') {
      const buttons = Array.from(prize.querySelectorAll('button:enabled,a[href]')).filter(el => el.getClientRects().length);
      const first = buttons[0], last = buttons[buttons.length - 1];
      if (!prize.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  }
  document.addEventListener('keydown', keys);
  prize.close = () => {
    if (!prize.open) return;
    document.removeEventListener('keydown', keys);
    prize.removeAttribute('open');
    cover.replaceWith(prize);
    background?.removeAttribute('aria-hidden');
    previous?.focus({preventScroll:true});
    prize.dispatchEvent(new Event('close'));
  };
}

function openPrize() {
  if (!awardEarned || prize.open) return;
  const success = latestScore === questionBank.length;
  // An unopened first gift remains accessible even if its dialog was dismissed.
  const box = !unwrapped;
  const firstSticker = prepareStickers();
  prize.querySelector('[data-stage="box"] p').textContent = success
    ? 'Все четыре ответа верны.' : 'Твой подарок за прошлую победу ждёт тебя.';
  byId('prize-kicker').textContent = box ? 'Тропа пройдена' : 'Твоя награда';
  updatePrizeCopy();
  byId('prize-done').textContent = currentView === 'result' ? 'К результату' : 'К фактам';
  const telegram = byId('telegram-link');
  telegram.hidden = !hasTelegramPack;
  if (hasTelegramPack) {
    telegram.href = packAddress;
    // Let Capacitor hand the external HTTPS link to Android's app resolver.
    telegram.target = window.Capacitor?.getPlatform?.() === 'android' ? '_self' : '_blank';
  }
  if (box) {
    byId('open-box').disabled = false;
    const host = byId('gift-reveal');
    try {
      removeBox = window.ParkFactsMotion.mountPrize(host, revealStickers, firstSticker);
      host.querySelector('.gr-button').addEventListener('click', () => {
        prize.dataset.phase = 'opening';
        byId('open-box').disabled = true;
      }, {once:true});
    } catch {
      host.replaceChildren();
    }
  }
  const stage = box ? 'box' : 'stickers';
  showReward(stage);
  displayPrize();
  recordPrizeHistory();
  showReward(stage);
}

function countCorrect(answers) {
  return questionBank.filter((question, index) => answers[index] === question.correct).length;
}

function finishQuiz() {
  if (!attemptId) saveQuiz(); // A legacy draft may already have the last answer selected.
  latestAnswers = submissions.slice();
  latestScore = countCorrect(latestAnswers);
  const passed = latestScore === questionBank.length;
  mergeProgress(readSavedProgress());
  const firstWin = passed && !awardEarned;
  attemptComplete = true;
  awardEarned ||= passed;
  draftPending = false;
  resultPending = { submissions: latestAnswers, optionOrder, awardEarned, attemptId };
  saveResult();
  saveProgress();
  show('result', {firstWin});
  if (firstWin) openPrize();
}

// A storage event can unlock the award without replacing this tab's answers
// or rebuilding the expanded review under the reader's finger.
function updateResultCopy(firstWin) {
  const score = latestScore;
  const passed = score === questionBank.length;
  const saved = awardSaved ? 'Твой знак ' + awardLabel + ' сохранён.'
    : 'Не удалось сохранить знак. Награда доступна до закрытия страницы.';
  const encouragement = [
    'Загляни в факты ещё раз. У тебя получится!',
    'Один ответ уже верный! Подсказки к остальным есть в фактах.',
    'Половина ответов верна. Ещё два — и всё получится!',
    'Совсем чуть-чуть не хватило!'
  ];
  byId('result-body').textContent = passed
    ? (firstWin && awardSaved ? 'Теперь у тебя есть знак ' + awardLabel + '.' : saved)
    : encouragement[score] + (awardEarned ? ' ' + saved : '');
  byId('reopen-prize').hidden = !awardEarned;
  byId('retry-save').hidden = !awardEarned || awardSaved || temporaryStore;
}

function renderResult() {
  const score = latestScore;
  const passed = score === questionBank.length;
  const missed = questionBank.flatMap((question, index) =>
    !latestAnswers || latestAnswers[index] === question.correct ? [] : [{question, index}]);
  byId('result-title').textContent = passed ? 'Все ответы верны!' : 'Молодец!';
  byId('quiz-score').textContent = score + ' из ' + questionBank.length + ' верно';
  byId('toggle-review').hidden = !missed.length;
  setReviewOpen(false);
  byId('quiz-review-items').replaceChildren(...missed.map(({question, index}) => {
    const item = document.createElement('li');
    item.dataset.topic = question.topicId;
    const meta = document.createElement('span');
    meta.className = 'review-number';
    meta.textContent = 'Вопрос ' + (index + 1) + ' из 4';
    const image = document.createElement('img');
    image.alt = '';
    image.src = byId(question.topicId).querySelector('figure img').src;
    const title = document.createElement('h3');
    title.textContent = question.text;
    const answer = document.createElement('p');
    answer.className = 'review-answer';
    answer.textContent = question.options[latestAnswers[index]];
    answer.setAttribute('aria-label', 'Твой ответ — ' + answer.textContent);
    const solution = document.createElement('p');
    solution.className = 'review-correct';
    solution.textContent = question.options[question.correct];
    solution.setAttribute('aria-label', 'Верный ответ — ' + solution.textContent);
    const explanation = document.createElement('p');
    explanation.className = 'review-explanation';
    explanation.textContent = question.explanation;
    const factLink = document.createElement('button');
    factLink.type = 'button';
    factLink.className = 'review-link';
    factLink.textContent = 'К этому факту';
    factLink.setAttribute('aria-label', 'К факту «' + question.topicTitle + '»');
    factLink.addEventListener('click', () => {
      reviewReturn = {
        id:question.topicId,
        offset:factLink.getBoundingClientRect().top - result.getBoundingClientRect().top,
      };
      show('learn');
      goToFact(question.topicId, {showContent: true});
    });
    item.append(image, meta, title, answer, solution, explanation, factLink);
    return item;
  }));
  byId('retry-quiz').textContent = passed ? 'Пройти ещё раз' : 'Попробовать ещё раз';
  const result = byId('result-title').closest('.result');
  byId('quiz-review').scrollTop = 0;
  result.dataset.outcome = passed ? 'passed' : 'retry';
  result.scrollTop = 0;
}

function restoreReview() {
  if (!reviewReturn) return false;
  const {id, offset} = reviewReturn;
  reviewReturn = undefined;
  const link = byId('quiz-review-items').querySelector('[data-topic="' + id + '"] .review-link');
  if (!link) return false;
  setReviewOpen(true);
  const container = link.closest('.result');
  const actions = container.querySelector('.quiz-result-actions');
  const reserved = getComputedStyle(actions).position === 'sticky' ? actions.offsetHeight : 0;
  const limit = container.clientHeight - reserved - link.offsetHeight;
  const target = Math.max(0, Math.min(offset, limit));
  container.scrollTop += link.getBoundingClientRect().top - container.getBoundingClientRect().top - target;
  link.focus({preventScroll:true});
  // Browsers can reset focus to the body after the popstate handler returns.
  requestAnimationFrame(() => {
    if (currentView === 'result' && document.activeElement === document.body) {
      link.focus({preventScroll:true});
    }
  });
  return true;
}

document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => {
    const destination = button.dataset.view;
    if (button.id === 'start-quiz' && awardEarned && (attemptComplete || !submissions.length)) {
      openPrize();
      return;
    }
    if (button.closest('#quiz-locked')) {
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
// offsetTop ignores the pinned intro's temporary translation and the rise
// of incoming headings. #reading is the positioned scroll container.
function readingTop(node) {
  let top = 0;
  for (let el = node; el && el !== reading; el = el.offsetParent) top += el.offsetTop;
  return top;
}
function showInvitation(animate = false) {
  // The detail page already has a reader entry immediately behind it.
  // Reuse it so Back from the invitation doesn't reopen the same detail.
  if (currentView === 'fact-detail') leaveFactDetail();
  else if (currentView !== 'learn') show('learn');
  const smooth = animate && !mediaMotion.matches;
  const invite = byId('trail-invite');
  // Only scroll the reader, even when the guide is embedded in an iframe.
  const top = readingTop(invite);
  reading.scrollTo({top,behavior:smooth ? 'smooth' : 'instant'});
  if (!smooth) syncViewport();
  byId('invite-title').focus({preventScroll:true});
}
if (isCapybara) byId('learn-scroll').addEventListener('capy-start', () => showInvitation(true));
document.querySelectorAll('[data-open-prize]').forEach((button) => {
  button.addEventListener('click', () => awardEarned ? openPrize() : showInvitation());
});
byId('begin-trail').addEventListener('click', () => goToFact(factIds[0], {smooth:true}));

byId('place-animal').addEventListener('click', enterFloor);
byId('camera-toggle').addEventListener('click', () => {
  if (cameraState !== 'preview') return previewWithoutCamera();
  if (floorSupported !== false) return startCameraFeed();
  const open = byId('camera-toggle').getAttribute('aria-expanded') !== 'true';
  byId('camera-toggle').setAttribute('aria-expanded',String(open));
  byId('camera-toggle-label').textContent = open ? 'Свернуть' : 'Как включить AR';
  byId('camera-message').textContent = open
    ? 'Для AR открой путеводитель на телефоне с поддержкой WebXR и разреши доступ к камере. Здесь доступен режим 3D.'
    : camera.hasAttribute('data-still') ? 'Можно перейти к фактам.'
    : rotationHint;
});
window.addEventListener('pagehide', () => stopCameraFeed());
function resumeCameraView() {
  if (currentView !== 'camera' || document.hidden || cameraState !== 'off') return;
  if (preferCamera) startCameraFeed();
  else setCameraState('preview');
}
window.addEventListener('pageshow', resumeCameraView);
document.addEventListener('visibilitychange', () => {
  if (floorVisit) {
    // The native permission sheet may briefly hide the document. Once
    // running, always release capture on backgrounding. Resume by user tap.
    if (floorVisit.inApp && document.hidden && floorUI.dataset.phase !== 'opening') {
      previewWithoutCamera('Камера остановлена. Можно включить её снова.');
    }
    return;
  }
  if (!document.hidden) resumeCameraView();
  else if (currentView === 'camera' && !(cameraState === 'pending' && openingCamera)) {
    stopCameraFeed();
  }
});
byId('reread-facts').addEventListener('click', () => {
  show('learn');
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
  if (questionIndex === 0) { show('learn'); return; }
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
function setReviewOpen(open) {
  const button = byId('toggle-review');
  button.setAttribute('aria-expanded', String(open));
  button.textContent = open ? 'Скрыть разбор' : 'Посмотреть разбор';
  byId('quiz-review').hidden = !open;
  button.closest('.result').classList.toggle('review-open', open);
}

byId('toggle-review').addEventListener('click', event => {
  const toggle = event.currentTarget;
  const opening = byId('quiz-review').hidden;
  setReviewOpen(opening);
  const container = toggle.closest('.result');
  const target = matchMedia('(max-height:590px)').matches ? byId('quiz-review') : toggle;
  const top = opening ? target.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 8 : 0;
  container.scrollTo({top, behavior: mediaMotion.matches ? 'instant' : 'smooth'});
});
byId('retry-save').addEventListener('click', () => {
  retryProgress();
  if (awardSaved) byId('result-title').focus({preventScroll:true});
  else byId('result-body').textContent = 'Сохранить знак пока не получилось. Попробуй освободить место на устройстве.';
});
byId('retry-quiz').addEventListener('click', restartQuiz);
byId('start-over').addEventListener('click', restartQuiz);
byId('reopen-prize').addEventListener('click', () => openPrize());
byId('open-box').addEventListener('click', () => {
  const button = byId('gift-reveal').querySelector('.gr-button');
  if (button) button.click();
  else revealStickers();
});
byId('show-patch').addEventListener('click', () => showReward('patch'));
byId('show-stickers').addEventListener('click', () => showReward('stickers'));
prize.addEventListener('close', () => {
  releasePrizeHistory();
  removeBox?.();
  removeBox = undefined;
  byId('gift-reveal').replaceChildren();
});
byId('close-prize').addEventListener('click', () => prize.close());
byId('prize-done').addEventListener('click', () => prize.close());

const detailTopics = trailFacts ? Object.fromEntries(trailFacts.map(fact=>[fact.topicId,{
  title:fact.detailTitle, lead:fact.detailLead,
  sections:fact.sections.map(([heading,paragraph])=>({heading,paragraphs:[paragraph]}))
}])) : {"fact-hands":{"title":"След как ладошка","lead":"Посмотри, как енот растопырил пальцы на коре. Представь, какой след оставит такая лапа на мокром песке.","sections":[{"heading":"Ладошка и ступня","paragraphs":["У енота пять длинных пальцев с когтями. На мягкой земле каждый палец оставляет узкую полоску. Вместе они напоминают отпечаток раскрытой ладони.","На задней лапе также пять пальцев. Её отпечаток длиннее и напоминает маленькую ступню. Если рядом сохранились оба следа, сравни их длину и контур. Разница лучше видна на мягком грунте."]},{"heading":"Два следа рядом","paragraphs":["Когда енот идёт шагом, задняя лапа часто опускается рядом с передней лапой с противоположной стороны. Так образуются пары коротких и длинных отпечатков. По нескольким таким парам можно представить, как он переступал.","На сухом песке края осыпаются, а в снегу рисунок меняется при оттепели. Если отпечаток смазан, поищи более чёткий след рядом. Форма целой дорожки подскажет больше, чем один отпечаток."]},{"heading":"Лапы в движении","paragraphs":["Присмотрись, как енот подбирает мелкую пищу. Он может обхватить её пальцами, повернуть и ощупать. Тактильная чувствительность передних лап помогает обследовать неровности и узкие щели, куда трудно заглянуть.","Когти помогают держаться на стволе. А при спуске по дереву енот способен развернуть задние лапы так, чтобы спуститься головой вниз."]}]},"fact-water":{"title":"Что енот ищет у воды","lead":"У кромки воды часть поисков скрыта от глаз. Следи за передними лапами енота, чтобы понять, что происходит между камнями и на дне.","sections":[{"heading":"Поиск на мелководье","paragraphs":["Енот может зайти в мелкий ручей и ощупывать дно. В таких местах ему попадаются водные насекомые, раки и моллюски. Даже когда добыча скрыта водой или камнями, зверёк может обнаружить её на ощупь.","Корм бывает скользким, и удерживать его помогают острые когти. На берегу енот обследует находки и другими способами. Например, может поднести предмет к носу, чтобы уловить его запах."]},{"heading":"Как выглядит «полоскание»","paragraphs":["В неволе иногда можно увидеть, как енот окунает в воду уже найденный кусочек и перебирает его лапами. От этих движений и возникло сравнение с полосканием. Похожие движения передних лап помогают ему искать пищу на дне водоёма.","Есть предположение, что вода помогает лапам лучше чувствовать поверхность предмета. Когда воды рядом нет, енот может съесть ту же пищу как есть. Если наблюдаешь зверька у миски, обрати внимание, принёс ли он кусочек с собой или только ищет его лапами."]},{"heading":"Зачем селиться у воды","paragraphs":["Лес у ручья объединяет сразу несколько удобных мест. Между камнями есть мелкая добыча, на берегу можно искать растительный корм, а в старом дереве может найтись укрытие. Енот хорошо плавает, поэтому вода доступна ему и как место поиска пищи, и как часть обычной среды обитания."]}]},"fact-tail":{"title":"Маска и кольца","lead":"Когда зверёк на секунду выглядывает из-за ствола, рассмотреть его целиком трудно. Для первого знакомства полезно запомнить, как выглядят морда, уши и хвост.","sections":[{"heading":"Приметы крупным планом","paragraphs":["Тёмный рисунок на морде проходит через глаза. Светлая шерсть подчёркивает его по краям, особенно над глазами и сбоку от носа. У енота также небольшие округлые уши со светлой окантовкой.","Основной цвет шерсти бывает серым или буроватым. Оттенки шерсти различаются от зверька к зверьку. Сочетание маски и колец на длинном пушистом хвосте легко запомнить. Если на фотографии хвост закрыт ветками, присмотрись к рисунку на морде."]},{"heading":"Что видно днём","paragraphs":["Еноты чаще ищут пищу в тёмное время суток. Днём они обычно отдыхают, и всё же тёплым солнечным днём енота иногда можно заметить на ветке. Он может лежать на ней вытянувшись или свернуться в развилке ствола.","Во время прогулки обрати внимание на старые деревья с дуплами и широкими ветвями. Такие деревья помогают представить, где енот проводит время между выходами за кормом."]},{"heading":"Одно дерево, несколько укрытий","paragraphs":["Енот хорошо лазает, а крупное дупло может служить ему убежищем и местом, где самка выращивает детёнышей. Подходящие укрытия встречаются и на земле. В разных местах еноты пользуются пустыми норами, расщелинами между камнями и полыми упавшими стволами.","У одного зверька может быть несколько убежищ. Поэтому привычное место отдыха сегодня бывает пустым, хотя енот продолжает жить поблизости."]}]},"fact-food":{"title":"Меню по сезону","lead":"Представь одну прогулку вдоль ручья. Под кустом нашлись ягоды, возле берега попался рак. Оба места могут стать остановками на кормовом маршруте енота.","sections":[{"heading":"Где меняется меню","paragraphs":["На лесной опушке енот может найти ежевику, малину или дикий виноград. В лесу ему попадаются орехи и жёлуди, а на открытых участках среди травы — насекомые. По краям ручья или пруда добавляется водная добыча.","Когда созревают плоды, их становится легче найти. В другую пору доступны другие корма. Поэтому меню енота из леса у реки может отличаться от меню зверька, который живёт рядом с полями."]},{"heading":"Какие бывают запасы","paragraphs":["В холодных районах еноту особенно важно хорошо кормиться перед зимой. Осенью он накапливает жир. Этот запас помогает переносить недели, когда из-за холода зверёк долго остаётся в укрытии.","Во время оттепели енот может выйти из дупла или норы и снова поискать корм. В местах с мягкими зимами енот может искать корм и зимой."]},{"heading":"От Канады до Панамы","paragraphs":["На родине енота-полоскуна встречаются очень разные места, от прохладных лесов до тёплых областей Центральной Америки. Влажные низины, леса у водоёмов и сельские окраины дают разные сочетания пищи и укрытий.","Представь карту такого места. Отметь ягодный куст, старое дуплистое дерево и мелководье. Один и тот же зверёк может найти там корм разного происхождения и место для отдыха."]}]}};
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
  const ears = id === 'fact-ears';
  detailImage.src = ears ? 'assets/ar/caracal-portrait.webp' : illustration.src;
  detailImage.alt = ears ? 'Уши каракала крупным планом. На кончиках длинные чёрные кисточки.' : illustration.alt;
  detailImage.classList.toggle('ear-closeup',ears);
  const kind = {
    "fact-hands":"tracks", "fact-water":"water", "fact-tail":"markings", "fact-food":"diet",
    "fact-surface":"water", "fact-webbing":"tracks", "fact-incisors":"diet",
    "fact-coat":"markings", "fact-dusk":"diet"
  }[id];
  byId('detail-article').dataset.kind = kind || animalKey;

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

function goToFact(id, {focus = true, showContent = false, smooth = false} = {}) {
  syncViewport();
  const stop = byId(id).querySelector('.trail-entry');
  const content = byId(id + '-core');
  const title = byId(id + '-title');
  const fits = readingTop(content) + content.offsetHeight - readingTop(stop) + 10 <= reading.clientHeight;
  const target = showContent && !fits ? title : stop;
  const top = readingTop(target);
  const animate = smooth && !mediaMotion.matches;
  reading.scrollTo({top, behavior: animate ? 'smooth' : 'instant'});
  if (!animate) syncViewport();
  if (focus) {
    title.focus({preventScroll: true});
  }
}

function restoreFacts() {
  show('learn', {fromHistory:true});
  if (returnToFacts && returnToFacts.id === activeDetailId) {
    reading.scrollTo({top: returnToFacts.scrollTop, behavior: 'instant'});
    syncViewport();
    returnToFacts.button.focus({preventScroll: true});
  } else goToFact(activeDetailId);
  returnToFacts = undefined;
  activeDetailId = undefined;
}

function syncDetail() {
  if (history.state?.trailPrize === animalKey && awardEarned) {
    openPrize();
    return;
  }
  if (prize.open) prize.close();
  const id = detailTopicId();
  if (id && currentView === 'fact-detail' && activeDetailId === id) return;
  const next = viewAfterDetail;
  viewAfterDetail = undefined;
  if (id) presentFactDetail(id);
  else if (next) show(next);
  else if (currentView === 'fact-detail' && location.hash === '#facts') restoreFacts();
  else {
    const screen = Object.keys(routes).find(key => routes[key] === location.hash);
    show(screen ?? 'camera', {fromHistory:true});
  }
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

function leaveFactDetail() {
  if (currentView !== 'fact-detail') return;
  // Restore the reader immediately, including when Android delays popstate.
  restoreFacts();
  if (history.state?.raccoonDetail && detailTopicId()) {
    history.back();
    return;
  }
  try { history.replaceState(history.state, '', '#facts'); } catch {}
}
byId('detail-back').addEventListener('click', leaveFactDetail);
byId('fact-detail').querySelector('[data-guide-back]').addEventListener('click', event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  leaveFactDetail();
});
window.addEventListener('popstate', syncDetail);

function resumeUnreadFact() {
  const missing = factIds.find(id => !openedFacts.has(id));
  if (!missing) return;
  show('learn');
  goToFact(missing, {showContent:true});
}
byId('resume-trail').addEventListener('click', resumeUnreadFact);

// Check the displayed text after the opening scene's scroll compensation.
const mainFacts = factIds.map(id => [id, byId(id + '-core')]);
const detailContent = byId('detail-content');
const pendingReads = new Map();
const readingDelay = 1000;
const readingPrints = ['learn','fact-detail'].map(view =>
  Array.from(byId(view).querySelectorAll('.progress-label .trail-prints svg')));
function disarmPrint(id) {
  const pending = pendingReads.get(id);
  if (!pending) return;
  clearTimeout(pending.timer);
  pendingReads.delete(id);
  for (const badges of readingPrints) badges[factIds.indexOf(id)]?.classList.remove('is-reading');
}
function checkTrail() {
  if (!pendingReads.size && openedFacts.size === factIds.length) return;
  const detail = currentView === 'fact-detail';
  const active = !document.hidden && !prize.open && (currentView === 'learn' || detail);
  const viewport = active && (detail ? detailContent : reading).getBoundingClientRect();
  const now = performance.now();
  for (const [id, core] of mainFacts) {
    let readable = false;
    if (viewport && !openedFacts.has(id) && (!detail || activeDetailId === id)) {
      const rect = (detail ? byId('detail-article') : core).getBoundingClientRect();
      const visible = Math.min(rect.bottom,viewport.bottom) - Math.max(rect.top,viewport.top);
      readable = viewport.height > 0 && rect.height > 0 &&
        visible >= (detail ? .55 : .86) * Math.min(rect.height,viewport.height);
    }
    if (!readable) { disarmPrint(id); continue; }
    const pending = pendingReads.get(id);
    if (pending) {
      if (now - pending.start < readingDelay) continue;
      disarmPrint(id);
      openedFacts.add(id);
      saveProgress(id);
    } else {
      for (const badges of readingPrints) badges[factIds.indexOf(id)]?.classList.add('is-reading');
      pendingReads.set(id,{start:now,timer:setTimeout(scheduleTrailCheck,readingDelay+8)});
    }
  }
}
let trailFrame = 0;
function scheduleTrailCheck() {
  if (trailFrame || (!pendingReads.size && openedFacts.size === factIds.length)) return;
  trailFrame = requestAnimationFrame(() => {
    trailFrame = 0;
    checkTrail();
  });
}
detailContent.addEventListener('scroll', scheduleTrailCheck, {passive: true});
window.addEventListener('resize', scheduleTrailCheck);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pendingReads.forEach((value,id)=>disarmPrint(id));
  else {
    retryProgress();
    scheduleTrailCheck();
  }
});
window.addEventListener('focus', retryProgress);
window.addEventListener('pagehide', retryProgress);
prize.addEventListener('close', retryProgress);
prize.addEventListener('close', scheduleTrailCheck);

window.addEventListener('storage', (event) => {
  // A retry must not overwrite more recent answers submitted in another tab.
  if (event.key === resultKey || event.key === draftKey) {
    resultPending = null;
    draftPending = false;
  }
  if (event.key !== storageKey || event.storageArea !== localStorage || event.newValue === null) return;
  mergeProgress(parseSavedProgress(event.newValue));
  const stored = readSavedProgress();
  mergeProgress(stored);
  for (const id of pendingReads.keys()) if (openedFacts.has(id)) disarmPrint(id);
  const storedFacts = Array.isArray(stored.openedFacts) ? stored.openedFacts : [];
  const missingFact = factIds.some((id) => openedFacts.has(id) && !storedFacts.includes(id));
  const stale = missingFact || (awardEarned && stored.awardEarned !== true)
    || (legacyTestUnlocked && !hasLegacyAccess(stored));
  if (stale) saveProgress();
  else {
    progressPending = false;
    updateProgress();
  }
});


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
} else if (location.hash === '#quiz' || location.hash === '#result') {
  show(location.hash === '#result' ? 'result' : 'quiz');
} else show(location.hash === '#facts' ? 'learn' : 'camera');
if (history.state?.trailPrize === animalKey) {
  if (history.state.prizeClosing || !awardEarned) history.back();
  else openPrize();
}
}
