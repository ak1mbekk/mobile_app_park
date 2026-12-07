const PLAN_WIDTH = 2064;
const PLAN_HEIGHT = 2369;
const PLAN_VIEW_BOX = `0 0 ${PLAN_WIDTH} ${PLAN_HEIGHT}`;

function escapeAttribute(value) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function localImage(value) {
  const href = String(value ?? '').trim().replaceAll('\\', '/');
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(href);
  if (!href || href.startsWith('//') || /[\u0000-\u001f\u007f]/.test(href) ||
    (hasScheme && !/^file:\/\/\/[^/]/i.test(href))) {
    throw new TypeError('Укажите локальный путь к техническому плану');
  }
  return escapeAttribute(href);
}

function pixelRing(ring) {
  if (!Array.isArray(ring) || ring.length < 3 || !ring.every(point =>
    Array.isArray(point) && point.length === 2 && point.every(value => Number.isFinite(value) && value >= 0 && value <= 1))) {
    return [];
  }
  return ring.map(([x, y]) => [x * PLAN_WIDTH, y * PLAN_HEIGHT]);
}

function scriptData(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, character =>
    `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function renderEnclosureReview({ rows, map, imageHref }) {
  const reportRows = rows.map(row => ({
    id: String(row.id),
    label: String(row.label ?? ''),
    staff: pixelRing(row.ring),
    candidates: (row.candidates ?? []).map(candidate => ({
      key: String(candidate.key),
      score: Number.isFinite(candidate.score) ? candidate.score : null,
    })),
    guideKey: row.guideKey == null ? '' : String(row.guideKey),
  }));
  const keys = new Set(reportRows.flatMap(row => [row.guideKey, ...row.candidates.map(candidate => candidate.key)]).filter(Boolean));
  const guideRings = Object.fromEntries([...keys].map(key => [key, {
    ring: Object.hasOwn(map.enclosures ?? {}, key) ? pixelRing(map.enclosures[key]) : [],
    schematic: (map.schematic ?? []).includes(key),
  }]));
  const data = scriptData({ rows: reportRows, guideRings, width: PLAN_WIDTH, height: PLAN_HEIGHT });
  const raster = `<image href="${localImage(imageHref)}" x="0" y="0" width="${PLAN_WIDTH}" height="${PLAN_HEIGHT}" preserveAspectRatio="none"/>`;

  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Сверка контуров вольеров</title>
<style>
* { box-sizing: border-box; }
body { margin: 0; color: #17243b; background: #f7f8fa; font: 1rem/1.45 system-ui, sans-serif; }
main { max-width: 76rem; margin: auto; padding: 1rem; }
h1 { margin: 0; font-size: clamp(1.45rem, 3vw, 2rem); line-height: 1.2; }
p { margin: .5rem 0 0; }
.caption { color: #49556b; }
.controls, .maps { display: grid; gap: 1rem; margin-block-start: 1rem; }
.controls label { display: grid; min-width: 0; gap: .25rem; font-weight: 600; }
select { width: 100%; min-width: 0; min-height: 48px; padding: .5rem; border: 1px solid #738095; border-radius: .25rem; background: white; color: inherit; font: inherit; }
:focus-visible { outline: 3px solid #135b9f; outline-offset: 3px; }
.legend { display: flex; flex-wrap: wrap; gap: .5rem 1rem; padding: 0; margin: 1rem 0 .25rem; list-style: none; }
.legend li { display: flex; align-items: center; gap: .5rem; }
.swatch { width: 1.6rem; border-top: 3px solid #b91c3e; }
.swatch.guide { border-top: 3px dashed #0658a2; }
#selection-note { margin: 0; overflow-wrap: anywhere; }
figure { min-width: 0; margin: 0; }
figcaption { margin-bottom: .35rem; font-weight: 650; }
figure svg { display: block; width: 100%; border: 1px solid #adb8c8; background: white; }
#detail { height: clamp(18rem, 56vh, 37rem); }
#overview { max-height: 37rem; }
polygon, .crop-window { vector-effect: non-scaling-stroke; }
.staff-outline { stroke: #b91c3e; fill: #b91c3e22; stroke-width: 3px; stroke-linejoin: round; }
.guide-outline { stroke: #0658a2; fill: #0658a218; stroke-width: 3px; stroke-dasharray: 8 5; stroke-linejoin: round; }
.crop-window { fill: none; stroke: #17243b; stroke-dasharray: 3 3; stroke-width: 1px; }
@media (min-width: 45rem) {
  main { padding: 1.5rem; }
  .controls { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  .maps { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); align-items: start; }
}
</style>
</head>
<body>
<main>
  <h1>Сверка контуров вольеров</h1>
  <p class="caption">Выберите запись ZooKeeper и сравните её с вариантами на техническом плане. Выбор действует только при просмотре отчёта.</p>
  <div class="controls">
    <label>Вольер ZooKeeper <select id="staff-enclosure"></select></label>
    <label>Контур путеводителя <select id="guide-enclosure"></select></label>
  </div>
  <ul class="legend">
    <li><span class="swatch" aria-hidden="true"></span>ZooKeeper</li>
    <li><span class="swatch guide" aria-hidden="true"></span>Путеводитель</li>
  </ul>
  <p id="selection-note" class="caption" aria-live="polite"></p>
  <div class="maps">
    <figure>
      <figcaption>Участок крупно</figcaption>
      <svg id="detail" viewBox="${PLAN_VIEW_BOX}" role="img" aria-label="Увеличенный участок с контурами ZooKeeper и путеводителя">
        ${raster}
        <polygon class="staff-outline"/><polygon class="guide-outline"/>
      </svg>
    </figure>
    <figure>
      <figcaption>Весь технический план</figcaption>
      <svg id="overview" viewBox="${PLAN_VIEW_BOX}" role="img" aria-label="Расположение выбранного участка на всём плане">
        ${raster}
        <polygon class="staff-outline"/><polygon class="guide-outline"/>
        <rect class="crop-window"/>
      </svg>
    </figure>
  </div>
</main>
<script type="application/json" id="report-data">${data}</script>
<script>
  const { rows, guideRings, width, height } = JSON.parse(document.getElementById('report-data').textContent);
  const staffSelect = document.getElementById('staff-enclosure');
  const guideSelect = document.getElementById('guide-enclosure');
  const note = document.getElementById('selection-note');
  const detail = document.getElementById('detail');
  const overview = document.getElementById('overview');
  const cropOutline = overview.querySelector('.crop-window');
  const scores = new Intl.NumberFormat('ru', { maximumFractionDigits: 3 });

  function writeOutline(selector, ring) {
    const points = ring.map(point => point.join(',')).join(' ');
    for (const polygon of document.querySelectorAll(selector)) polygon.setAttribute('points', points);
  }

  function crop(points) {
    if (!points.length) return [0, 0, width, height];
    const xs = points.map(point => point[0]);
    const ys = points.map(point => point[1]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const padding = Math.max(34, span * .17);
    function axis(values, limit) {
      const min = Math.min(...values), max = Math.max(...values);
      const length = Math.min(limit, Math.max(120, max - min + 2 * padding));
      const start = Math.max(0, Math.min(limit - length, (min + max - length) / 2));
      return [start, length];
    }
    const [x, w] = axis(xs, width);
    const [y, h] = axis(ys, height);
    return [x, y, w, h];
  }

  function display() {
    const row = rows[Number(staffSelect.value)];
    const key = guideSelect.value;
    const candidate = Object.hasOwn(guideRings, key) ? guideRings[key] : undefined;
    const guide = candidate?.ring ?? [];
    const staff = row?.staff ?? [];
    const area = crop([...staff, ...guide]);
    for (const [index, attribute] of ['x', 'y', 'width', 'height'].entries()) {
      cropOutline.setAttribute(attribute, staff.length || guide.length ? area[index] : 0);
    }
    detail.setAttribute('viewBox', area.join(' '));
    writeOutline('.staff-outline', staff);
    writeOutline('.guide-outline', guide);
    const messages = [];
    if (!row) messages.push('Нет записей для сравнения.');
    else {
      messages.push('ZooKeeper № ' + row.id + (staff.length ? '.' : ' — контур отсутствует.'));
      if (key) {
        const type = guide.length ? (candidate.schematic ? 'схематический контур' : 'контур') : 'контур отсутствует';
        messages.push('Путеводитель ' + key + ' — ' + type + '.');
      }
    }
    note.textContent = messages.join(' ');
  }

  function chooseStaff() {
    const row = rows[Number(staffSelect.value)];
    guideSelect.replaceChildren(new Option('Без контура путеводителя', ''));
    const shown = new Set();
    for (const candidate of row?.candidates ?? []) {
      if (!candidate.key || shown.has(candidate.key)) continue;
      shown.add(candidate.key);
      const score = candidate.score == null ? '' : ' · оценка ' + scores.format(candidate.score);
      guideSelect.add(new Option(candidate.key + score, candidate.key));
    }
    if (row?.guideKey && !shown.has(row.guideKey)) {
      guideSelect.add(new Option(row.guideKey + ' · указан для сверки', row.guideKey));
    }
    guideSelect.value = row?.guideKey || (shown.values().next().value ?? '');
    guideSelect.disabled = guideSelect.options.length === 1;
    display();
  }

  rows.forEach((row, index) => {
    const label = row.label || 'без подписи';
    staffSelect.add(new Option((index + 1) + ' / ' + rows.length + ' · ' + row.id + ' — ' + label, String(index)));
  });
  if (!rows.length) {
    staffSelect.add(new Option('Нет записей', ''));
    staffSelect.disabled = true;
  }
  staffSelect.addEventListener('change', chooseStaff);
  guideSelect.addEventListener('change', display);
  chooseStaff();
</script>
</body>
</html>`;
}
