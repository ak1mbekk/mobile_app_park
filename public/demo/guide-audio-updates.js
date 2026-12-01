(() => {
  const index = window.parkGuideData.apiUrl('/api/v1/audio');
  const recordings = new Map();
  const database = index && globalThis.indexedDB && globalThis.crypto?.subtle ?
    new Promise((resolve,reject) => {
      const request = indexedDB.open('park-guide-recordings:' + index.origin,1);
      request.onupgradeneeded = () => request.result.createObjectStore('recordings',{keyPath:'file'});
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(() => null) : Promise.resolve(null);

  async function restore() {
    const db = await database;
    if (!db) return;
    return new Promise((resolve,reject) => {
      const request = db.transaction('recordings').objectStore('recordings').getAll();
      request.onsuccess = () => {
        for (const entry of request.result) recordings.set(entry.file,entry);
        resolve();
      };
      request.onerror = () => reject(request.error);
    });
  }
  const ready = restore().catch(() => {});

  function commit(db,entry) {
    return new Promise((resolve,reject) => {
      const transaction = db.transaction('recordings','readwrite');
      const store = transaction.objectStore('recordings');
      const request = store.get(entry.file);
      let accepted;
      request.onsuccess = () => {
        const saved = request.result;
        accepted = saved?.revision >= entry.revision ? saved : entry;
        if (accepted === entry) store.put(entry);
      };
      transaction.oncomplete = () => {
        recordings.set(entry.file,accepted);
        resolve();
      };
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function validIndex(data) {
    return data?.schema === 1 && Number.isSafeInteger(data.revision) && data.revision > 0 &&
      Array.isArray(data.tracks) && data.tracks.length <= 256 &&
      new Set(data.tracks.map(track => track?.file)).size === data.tracks.length &&
      data.tracks.every(track => typeof track?.file === 'string' && /^[a-z0-9-]{1,64}$/.test(track.file) &&
        typeof track.sha256 === 'string' && /^[a-f0-9]{64}$/.test(track.sha256) &&
        Number.isSafeInteger(track.bytes) && track.bytes > 0 && track.bytes <= 16 * 1024 * 1024);
  }

  async function download(url,signal,timeout,read) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal.throwIfAborted();
    signal.addEventListener('abort',abort,{once:true});
    const timer = setTimeout(() => controller.abort(new DOMException('Download timed out','TimeoutError')),timeout);
    try {
      const response = await fetch(url,{signal:controller.signal,credentials:'omit',redirect:'error',cache:'no-cache'});
      return response.ok ? await read(response) : null;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort',abort);
    }
  }

  async function verifiedRecording(track,signal) {
    const url = new URL('/api/v1/audio/' + track.sha256 + '.mp3',index);
    const blob = await download(url,signal,12000,response =>
      response.headers.get('content-type')?.startsWith('audio/mpeg') ? response.blob() : null);
    if (!blob || blob.size !== track.bytes) return null;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
    const sha256 = [...digest].map(byte => byte.toString(16).padStart(2,'0')).join('');
    return sha256 === track.sha256 ? blob : null;
  }

  async function refresh(zone,signal,onDownload) {
    const db = await database;
    if (!db) return;
    await ready;
    const data = await download(index,signal,3500,response => response.json());
    if (!validIndex(data)) return;
    const tracks = new Map(data.tracks.map(track => [track.file,track]));
    let incomplete = false;
    for (const {file} of window.parkGuideAudio.orderedStops(zone)) {
      const track = tracks.get(file);
      const saved = recordings.get(file);
      if (!track || (saved && saved.revision >= data.revision)) continue;
      const reuse = saved?.sha256 === track.sha256;
      if (!reuse) onDownload();
      const blob = reuse ? saved.blob : await verifiedRecording(track,signal);
      signal.throwIfAborted();
      if (blob) await commit(db,{file,revision:data.revision,sha256:track.sha256,blob});
      else incomplete = true;
    }
    return incomplete;
  }

  window.parkGuideAudioUpdates = {ready, refresh, recording:file => recordings.get(file)?.blob};
})();
