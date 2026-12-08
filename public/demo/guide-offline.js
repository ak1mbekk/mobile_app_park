(() => {
  const title = document.getElementById('profile-offline-title');
  const status = document.getElementById('profile-offline-status');
  const card = title?.closest('.profile-offline');
  const progress = card?.querySelector('.profile-offline-progress');
  const progressPercent = progress?.querySelector('[data-offline-percent]');
  const minimumProgressTime = 5000;
  const downloadLimit = 12000;
  const retryDelay = 20000;
  const {cacheName, previousCacheName} = window.parkGuideAudio;
  const photoCacheName = 'animal-park-map:guide-photos-v1';
  const base = new URL('./', document.baseURI);
  let canSave = window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window;
  const packaged = ['bundled','api'].includes(window.parkGuideConfig?.mode);
  const trackCount = window.parkGuideAudio.queue('1').length;
  const cachedTracks = new Set();
  const photoRequests = new Set();
  let mapReady = false;
  let photosReady = false;

  let currentRequest;
  let currentJob;
  let downloadStartedAt;
  let retry;
  let saved = false;
  let updateJob;
  let updateRetry;

  function report(state, text) {
    if (!card) return;
    const available = state === 'bundled' || state === 'saved' || state === 'updating';
    const completed = cachedTracks.size + Number(mapReady) + Number(photosReady);
    const percent = available ? 100 : Math.round(100 * completed / (trackCount + 2));
    title.textContent = available ? (packaged ? 'Доступно офлайн' : 'Путеводитель скачан') :
      state === 'unavailable' ? 'Сохранение недоступно' : 'Путеводитель офлайн';
    card.dataset.state = state;
    status.dataset.state = state;
    if (status.textContent !== text) status.textContent = text;
    progress.setAttribute('aria-label', state === 'offline' ? 'Ожидание интернета' :
      state === 'retrying' ? 'Ожидание повторной загрузки' :
      state === 'finishing' ? 'Путеводитель скачан' : 'Скачивание путеводителя');
    progress.setAttribute('aria-valuenow', String(percent));
    progress.style.setProperty('--offline-progress', `${percent}%`);
    progressPercent.textContent = `${percent}%`;
  }

  function reportProgress() {
    const partial = `${mapReady ? 'Карта сохранена' : 'Карта ещё не сохранена'} · аудио ${cachedTracks.size} из ${trackCount} · ${photosReady ? 'фото сохранены' : 'фото ещё загружаются'}.`;
    if (navigator.onLine) report('saving', 'Скачиваем путеводитель. ' + partial);
    else report('offline', 'Скачивание продолжится при подключении к интернету. ' + partial);
  }

  function markSaved() {
    saved = true;
    if (packaged) report('bundled', 'Карта и аудиогид установлены вместе с приложением.');
    else report('saved', 'Карта, фото и аудиогид сохранены.');
  }

  function stopRequest() {
    currentRequest?.abort();
    for (const controller of photoRequests) controller.abort();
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

  async function cachedMap() {
    const files = ['index.html','map.html','catalogue.json'].map(file => caches.match(new URL(file, base)));
    const [index, map, catalogue] = await Promise.all(files);
    return index?.ok && map?.ok && catalogue?.ok ? catalogue : null;
  }

  async function waitForShell(previous) {
    const script = new URL('guide-worker.js',base);
    // Reinstall the shell if browser storage was cleared but its worker survived.
    if (previous?.active?.scriptURL === script.href && !previous.installing) script.search = 'restore=1';
    const registration = await navigator.serviceWorker.register(script);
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
    const catalogue = await cachedMap();
    if (!catalogue) throw new Error('Offline map is incomplete');
    return catalogue;
  }

  async function missingPhotos(catalogue) {
    const paths = new Set((await catalogue.json()).map(entry => entry.thumbnail).filter(path =>
      /^assets\/(?:species\/)?[a-z0-9_-]+\.(?:webp|jpe?g|png)$/i.test(path)));
    const urls = [...paths].map(path => new URL(path, base).href);
    const copies = await Promise.all(urls.map(url => caches.match(url)));
    return urls.filter((_,index) => !copies[index]?.ok || !copies[index].headers.get('content-type')?.startsWith('image/'));
  }

  async function downloadPhoto(url, cache) {
    const controller = new AbortController();
    photoRequests.add(controller);
    const timer = setTimeout(() => controller.abort(),downloadLimit);
    try {
      const response = await fetch(url,{cache:'reload',signal:controller.signal});
      const type = response.headers.get('content-type');
      if (!response.ok || !type?.startsWith('image/')) throw new Error('Photo unavailable');
      const blob = await response.blob();
      if (!blob.size) throw new Error('Empty photo');
      await cache.put(url,new Response(blob,{headers:{'Content-Type':type}}));
    } finally {
      clearTimeout(timer);
      photoRequests.delete(controller);
    }
  }

  async function savePhotos(urls) {
    if (urls.length) {
      const cache = await caches.open(photoCacheName);
      const batchSize = 8;
      let failed;
      for (let first = 0; first < urls.length; first += batchSize) {
        if (!navigator.onLine) throw new DOMException('Connection unavailable','AbortError');
        const results = await Promise.allSettled(urls.slice(first,first + batchSize).map(url => downloadPhoto(url,cache)));
        failed ??= results.find(result => result.status === 'rejected');
      }
      if (failed) throw failed.reason;
    }
    photosReady = true;
    reportProgress();
  }

  async function downloadTrack(url, cache) {
    const controller = new AbortController();
    currentRequest = controller;
    let timer;
    function watchTransfer() {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), downloadLimit);
    }
    watchTransfer();
    try {
      const response = await fetch(url, {cache:'no-store', signal:controller.signal});
      if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) {
        throw new Error('Recording unavailable');
      }
      let blob;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        const chunks = [];
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          chunks.push(part.value);
          watchTransfer();
        }
        blob = new Blob(chunks);
      } else {
        blob = await response.blob();
      }
      const length = Number(response.headers.get('content-length'));
      if (!blob.size || (!response.headers.has('content-encoding') && length && length !== blob.size)) {
        throw new Error('Incomplete recording');
      }
      await cache.put(url, new Response(blob, {headers:{'Content-Type':'audio/mpeg'}}));
    } finally {
      clearTimeout(timer);
      currentRequest = undefined;
    }
  }

  async function saveRecordings(recordings) {
    const cache = await caches.open(cacheName);
    for (const url of recordings) {
      if (cachedTracks.has(url)) continue;
      if (!navigator.onLine) throw new DOMException('Connection unavailable','AbortError');
      await downloadTrack(url, cache);
      cachedTracks.add(url);
      reportProgress();
    }
  }

  async function saveForWalk() {
    const urls = queue();
    const [registration, catalogue, recordings] = await Promise.all([
      navigator.serviceWorker.getRegistration(base), cachedMap(), Promise.all(urls.map(readSavedAudio))
    ]);
    cachedTracks.clear();
    urls.forEach((url,i) => { if (recordings[i]) cachedTracks.add(url); });
    mapReady = Boolean(registration?.active && registration.scope === base.href && catalogue);
    const missing = mapReady ? await missingPhotos(catalogue) : null;
    photosReady = missing?.length === 0;
    if (mapReady && photosReady && cachedTracks.size === trackCount) return markSaved();
    reportProgress();
    if (!navigator.onLine) return;
    downloadStartedAt ??= performance.now();
    const preparePhotos = async () => {
      if (missing) return savePhotos(missing);
      const readyCatalogue = await waitForShell(registration);
      mapReady = true;
      reportProgress();
      await savePhotos(await missingPhotos(readyCatalogue));
    };
    const results = await Promise.allSettled([saveRecordings(urls), preparePhotos()]);
    const failed = results.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    // Keep the indicator visible briefly without delaying access to the saved files.
    saved = true;
    const remaining = minimumProgressTime - (performance.now() - downloadStartedAt);
    if (card && remaining > 0) {
      report('finishing', 'Карта, фото и аудиогид сохранены.');
      await new Promise(resolve => setTimeout(resolve, remaining));
    }
    markSaved();
  }

  function updateRecordings() {
    if (!navigator.onLine || updateJob || document.hidden) return;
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

  function start() {
    if (currentJob || document.hidden) return;
    if (saved || !canSave) {
      updateRecordings();
      return;
    }
    clearTimeout(retry);
    currentJob = saveForWalk().catch(error => {
      if (error.name === 'SecurityError') {
        canSave = false;
        report('unavailable','Браузер запрещает сохранять данные.');
      } else if (!navigator.onLine) reportProgress();
      else report('retrying','Скачивание прервалось. Повторим автоматически.');
    }).finally(() => {
      currentJob = undefined;
      if (saved) updateRecordings();
      else if (canSave && navigator.onLine) retry = setTimeout(start, retryDelay);
    });
  }

  window.addEventListener('offline', () => {
    stopRequest();
    if (!saved && canSave) reportProgress();
  });
  if (packaged) markSaved();
  else if (!canSave) {
    report('unavailable', 'Сохранение недоступно в этом браузере.');
  }

  window.addEventListener('online', () => {
    if (currentJob) currentJob.then(() => start());
    else start();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
  navigator.connection?.addEventListener('change', start);
  window.addEventListener('load', () => {
    start();
    if (canSave && navigator.onLine) navigator.serviceWorker.getRegistration(base)
      .then(registration => registration?.update()).catch(() => {});
  }, {once:true});
  if (window.parkGuideData.apiUrl('/api/v1/audio')) setInterval(start,60000);
})();
