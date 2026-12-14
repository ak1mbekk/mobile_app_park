// The camera and the offline viewer share one skeleton and one WebGL context.
(() => {
  const byId = id => document.getElementById(id);
  const camera = byId('camera');
  const layer = byId('camera-animal');
  const host = byId('park-model');
  const poster = byId('model-poster');
  const choices = byId('animal-actions');
  const hud = camera.querySelector('.camera-hud');
  const buttons = camera.querySelector('.camera-actions');
  const toggle = byId('camera-toggle');
  const forward = byId('camera-forward');
  function showHint() {
    if (camera.dataset.feed === 'preview' && !byId('camera-message').textContent) {
      byId('camera-message').textContent = 'Проведи по еноту, чтобы повернуть его.';
    }
  }
  let rig, failed = false, rendered = false, action = 'Idle';

  function showPoster() {
    failed = true;
    poster.hidden = false;
    host.hidden = true;
    choices.hidden = true;
    layer.removeAttribute('data-interactive');
  }
  function sync() {
    const state = camera.dataset.feed;
    const placed = !layer.hidden && state === 'live';
    const show = placed || state === 'preview';
    if (state && state !== 'off') {
      const dest = placed ? hud : buttons;
      if (toggle.parentElement !== dest) dest.prepend(toggle);
      buttons.hidden = false;
      forward.hidden = !show;
      camera.toggleAttribute('data-placed', placed);
    }
    if (!show || camera.hidden || document.hidden) {
      rig?.pause();
      choices.hidden = true;
      return;
    }
    if (failed || !window.ParkRaccoon) return showPoster();
    if (rig) {
      choices.hidden = !rendered;
      if (rendered) showHint();
      rig.resume();
      return;
    }
    host.hidden = false;
    try {
      rig = window.ParkRaccoon.mount(host, {
        src:'assets/ar/raccoon.glb', action,
        onReady() {
          rendered = true;
          showHint();
          layer.setAttribute('data-interactive', '');
          poster.hidden = true;
          choices.hidden = camera.hidden || layer.hidden || document.hidden;
        },
        onError:showPoster,
      });
    } catch { showPoster(); }
  }
  choices.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target || !rig || failed) return;
    action = target.dataset.motion === action ? 'Idle' : target.dataset.motion;
    rig.setAction(action);
    for (const button of choices.children) {
      button.setAttribute('aria-pressed', String(button.dataset.motion === action));
    }
  });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) rig?.dispose();
  });
  window.ParkScene = {sync};
})();
