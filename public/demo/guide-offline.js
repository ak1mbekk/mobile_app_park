(() => {
  const button = document.getElementById('save-profile-guide');
  const title = document.getElementById('profile-offline-title');
  const status = document.getElementById('profile-offline-status');
  const card = button?.closest('.profile-offline');
  const downloadLimit = 12000;
  const retryDelay = 20000;
  const {cacheName, previousCacheName} = window.parkGuideAudio;
  const base = new URL('./', document.baseURI);
  const connection = navigator.connection;
  const canSave = window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window;
  const packaged = ['bundled','api'].includes(window.parkGuideConfig?.mode);
  const saving = 'Сохраняем путеводитель…';

  let currentRequest;
  let currentJob;
  let retry;
  let saved = false;
  let partialSummary = '';
  let updateJob;
  let updateRetry;

  function report(state, text) {
    if (!button || !status || !title) return;
    const available = state === 'saved' || state === 'updating';
    title.textContent = available ? 'Путеводитель скачан' : 'Путеводитель офлайн';
    if (card) card.dataset.state = state;
    status.dataset.state = state;
    status.textContent = text;
    status.classList.toggle('z-sr', available);
    button.hidden = available || state === 'unavailable';
    button.disabled = state === 'saving' || state === 'offline';
    button.setAttribute('aria-busy', String(state === 'saving'));
  }

  function reportConnection() {
    if (saved || !canSave) return;
    const online = navigator.onLine;
    const notice = online
      ? (connection?.saveData ? 'Включена экономия трафика.' : 'Слабая связь.') + ' Сохранение продолжится при хорошем соединении.'
      : 'Нет связи. Подключитесь к интернету, чтобы сохранить путеводитель.';
    report(online ? 'weak' : 'offline', partialSummary ? notice + ' ' + partialSummary + '.' : notice);
  }

  function markSaved() {
    saved = true;
    report('saved', 'Карта и аудиогид сохранены.');
  }

  function weakConnection() {
    return connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType) ||
      (connection?.downlink > 0 && connection.downlink < 0.5);
  }

  function stopRequest() {
    currentRequest?.abort();
    updateJob?.abort();
    clearTimeout(retry);
    clearTimeout(updateRetry);
  }

  function selectedZone() {
    const zoneFromRoute = /^#(?:audio|map)\/([12])(?:\/|$)/.exec(location.hash)?.[1];
    const zoneFromFilter = document.querySelector('#audio-zone-filter [aria-pressed="true"]')?.dataset.zone;
    return zoneFromRoute || zoneFromFilter || '1';
  }

  function queue() {
    return window.parkGuideAudio.queue(selectedZone()).map(path => new URL(path, base).href);
  }

  async function readSavedAudio(url) {
    return await caches.match(url, {cacheName})
      ?? await caches.match(url, {cacheName:previousCacheName, ignoreSearch:true});
  }

  async function restoreSavedState() {
    if (packaged) return markSaved();
    const registration = await navigator.serviceWorker.getRegistration(base);
    const pages = ['index.html','map.html'].map(file => caches.match(new URL(file, base)));
    const [savedPages, recordings] = await Promise.all([
      Promise.all(pages), Promise.all(queue().map(readSavedAudio)),
    ]);
    const mapReady = Boolean(registration?.active && savedPages.every(Boolean));
    const count = recordings.filter(Boolean).length;
    if (mapReady && count === recordings.length) return markSaved();
    const mapStatus = mapReady ? 'Карта сохранена' : 'Карта не сохранена';
    const audioStatus = count ? `аудио ${count} из ${recordings.length}` : 'аудио не сохранено';
    partialSummary = `${mapStatus} · ${audioStatus}`;
    if (navigator.onLine) report('pending', partialSummary);
    else reportConnection();
  }

  async function waitForShell() {
    const registration = await navigator.serviceWorker.register('guide-worker.js');
    const worker = registration.installing || registration.waiting || registration.active;
    if (!worker) throw new Error('Offline worker unavailable');
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => done(new DOMException('Slow guide download', 'TimeoutError')), 30000);
      function done(error) {
        clearTimeout(timer);
        worker.removeEventListener('statechange', changed);
        if (error) reject(error);
        else resolve();
      }
      function changed() {
        if (worker.state === 'activated') done();
        if (worker.state === 'redundant') done(new Error('Guide download failed'));
      }
      worker.addEventListener('statechange', changed);
      changed();
    });
  }

  async function downloadTrack(url, cache) {
    const controller = new AbortController();
    currentRequest = controller;
    const timer = setTimeout(() => controller.abort(), downloadLimit);
    try {
      const response = await fetch(url, {cache:'no-store', signal:controller.signal});
      if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) {
        throw new Error('Recording unavailable');
      }
      const bytes = await response.arrayBuffer();
      const length = Number(response.headers.get('content-length'));
      if (!bytes.byteLength || (!response.headers.has('content-encoding') && length && length !== bytes.byteLength)) {
        throw new Error('Incomplete recording');
      }
      await cache.put(url, new Response(bytes, {headers:{'Content-Type':'audio/mpeg'}}));
    } finally {
      clearTimeout(timer);
      currentRequest = undefined;
    }
  }

  async function saveRecordings() {
    const cache = await caches.open(cacheName);
    const recordings = queue();
    let completed = 0;
    for (const url of recordings) {
      if (!await readSavedAudio(url)) {
        if (!navigator.onLine || weakConnection()) throw new DOMException('Connection unavailable', 'AbortError');
        await downloadTrack(url, cache);
      }
      completed += 1;
      if (navigator.onLine) {
        report('saving', `${saving} Аудиозаписи ${completed} из ${recordings.length}.`);
      }
    }
  }

  async function saveForWalk() {
    report('saving', saving);
    const results = await Promise.allSettled([saveRecordings(), waitForShell()]);
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    markSaved();
  }

  async function showFailure(error) {
    await restoreSavedState().catch(() => {});
    if (saved) return;
    if (!navigator.onLine || weakConnection() || ['AbortError','TimeoutError'].includes(error.name)) {
      reportConnection();
    } else report('error', 'Сохранение прервалось. Попробуйте ещё раз.');
  }

  function updateRecordings() {
    if (!navigator.onLine || weakConnection() || updateJob || document.hidden) return;
    clearTimeout(updateRetry);
    const controller = new AbortController();
    updateJob = controller;
    let downloadStarted = false;
    let shouldRetry = false;
    window.parkGuideAudioUpdates.refresh(selectedZone(),controller.signal,() => {
      downloadStarted = true;
      if (saved) report('updating', 'Обновляем аудиогид… Сохранённые записи доступны.');
    }).then(incomplete => {
      shouldRetry = incomplete;
    }).catch(() => {
      shouldRetry = true;
    }).finally(() => {
      updateJob = undefined;
      if (saved && downloadStarted) markSaved();
      if (shouldRetry && navigator.onLine) updateRetry = setTimeout(updateRecordings,retryDelay);
    });
  }

  function start({manual = false} = {}) {
    clearTimeout(retry);
    if (!navigator.onLine) { reportConnection(); return; }
    if (saved || !canSave) {
      updateRecordings();
      return;
    }
    if (currentJob || (document.hidden && !manual)) return;
    if (weakConnection()) {
      reportConnection();
      retry = setTimeout(start, retryDelay);
      return;
    }
    currentJob = saveForWalk().catch(showFailure).finally(() => {
      currentJob = undefined;
      updateRecordings();
      if (!saved && navigator.onLine) retry = setTimeout(start, retryDelay);
    });
  }

  window.addEventListener('offline', () => {
    stopRequest();
    reportConnection();
    if (canSave && !saved) restoreSavedState().catch(() => {});
  });
  if (button) {
    if (canSave) button.onclick = () => start({manual:true});
    else button.hidden = true;
  }
  if (!canSave && !packaged) {
    report('unavailable', 'Сохранение недоступно в этом браузере.');
  }

  window.addEventListener('online', () => {
    if (currentJob) currentJob.then(() => start());
    else start();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  connection?.addEventListener('change', () => {
    if (weakConnection() && ((!saved && canSave) || updateJob)) { stopRequest(); reportConnection(); }
    start();
  });
  window.addEventListener('load', () => {
    if (canSave || packaged) restoreSavedState().catch(() => {}).finally(() => start());
    else start();
    if (canSave && navigator.onLine) navigator.serviceWorker.getRegistration(base)
      .then(registration => registration?.update()).catch(() => {});
  }, {once:true});
  if (window.parkGuideData.apiUrl('/api/v1/audio')) setInterval(start,60000);
  if (!navigator.onLine) reportConnection();
})();
