// The offline viewer uses the same animal rig and action slots as the AR session.
(() => {
  const byId = id => document.getElementById(id);
  const camera = byId('camera');
  const layer = byId('camera-animal');
  const host = byId('park-model');
  const poster = byId('model-poster');
  const choices = byId('animal-actions');
  const retry = byId('model-retry');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const bar = camera.querySelector('.app-bar');
  let rig, failed = false, rendered = false, action = 'Walk';
  let active = false, detail = null, recovered = false;
  function detailButton(id, label, title, icon, change) {
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.className = 'icon-button';
    button.hidden = true;
    button.title = title;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-controls', host.id);
    button.setAttribute('aria-pressed', 'false');
    button.innerHTML = '<svg class="svg" viewBox="0 0 24 24" aria-hidden="true">' + icon + '</svg>';
    const control = {
      button,
      setActive(enabled) {
        button.setAttribute('aria-pressed', String(enabled));
        button.title = enabled ? 'Показать целиком' : title;
        if (!failed) change(enabled);
      },
    };
    button.addEventListener('click', () => {
      if (!button.hidden) selectDetail(detail === control ? null : control);
    });
    return control;
  }
  const closeUp = detailButton('model-closeup', 'Мордочка крупным планом', 'Приблизить мордочку',
    '<circle cx="10.5" cy="10.5" r="7"/><path d="m15.5 15.5 5 5M7.5 10.5h6"/><path class="zoom-plus" d="M10.5 7.5v6"/>',
    enabled => rig.setCloseUp(enabled));
  const paws = detailButton('model-paws', 'Лапы крупным планом', 'Приблизить лапы',
    '<use href="#i-paw"/>', enabled => rig.setPaws(enabled));
  bar.querySelector('.balance').append(closeUp.button, paws.button);

  function showHint() {
    if (camera.dataset.feed === 'preview' && !byId('camera-message').textContent) {
      byId('camera-message').textContent = camera.dataset.rotationHint;
    }
  }
  function selectDetail(next) {
    if (detail === next) return;
    detail?.setActive(false);
    detail = next;
    detail?.setActive(true);
  }
  function syncControls() {
    const hidden = camera.dataset.feed !== 'preview' || camera.hidden || layer.hidden || document.hidden;
    choices.hidden = hidden || failed || !rendered;
    retry.hidden = hidden || !failed || !window.ParkRaccoon;
    closeUp.button.hidden = choices.hidden || typeof rig?.setCloseUp !== 'function';
    paws.button.hidden = choices.hidden || typeof rig?.setPaws !== 'function';
    bar.classList.toggle('has-details', !closeUp.button.hidden && !paws.button.hidden);
    if (detail?.button.hidden) selectDetail(null);
  }
  function selectMotion(next) {
    selectDetail(null);
    action = next;
    for (const button of choices.children) button.setAttribute('aria-pressed',String(button.dataset.motion === next));
    rig?.setAction(next);
  }

  function showPoster(_error, contextLost) {
    // mount disposes the broken rig and removes its canvas before notifying us.
    rig = null;
    failed = true;
    rendered = false;
    poster.hidden = false;
    host.hidden = true;
    syncControls();
    layer.removeAttribute('data-interactive');
    if (contextLost && !recovered && active && !document.hidden) {
      // Only retry once per visit, even if the driver keeps dropping contexts.
      recovered = true;
      failed = false;
      sync();
      return;
    }
    camera.setAttribute('data-still','');
    if (camera.dataset.feed === 'preview') {
      byId('camera-title').textContent = 'Модель не загрузилась';
      byId('camera-message').textContent = 'Можно перейти к фактам.';
    }
  }
  function sync() {
    const state = camera.dataset.feed;
    if (state !== 'preview' || camera.hidden || document.hidden) {
      if (state !== 'preview' || camera.hidden) {
        // AR and the pool create their own scenes. Release the preview first,
        // even if its model was fully loaded or a detail view was active.
        active = false;
        selectDetail(null);
        rig?.dispose();
        rig = null;
        rendered = false;
        poster.hidden = false;
        host.hidden = true;
        layer.removeAttribute('data-interactive');
      } else rig?.pause();
      syncControls();
      return;
    }
    if (!active) {
      active = true;
      failed = recovered = false;
      camera.removeAttribute('data-still');
      selectMotion(reduced.matches ? 'Idle' : 'Walk');
    }
    if (failed || !window.ParkRaccoon) return showPoster();
    if (rig) {
      syncControls();
      if (rendered) showHint();
      rig.resume();
      return;
    }
    syncControls();
    host.hidden = false;
    try {
      rig = window.ParkRaccoon.mount(host, {
        src:camera.dataset.model, action, actionInset:48,
        onReady() {
          rendered = true;
          showHint();
          layer.setAttribute('data-interactive', '');
          poster.hidden = true;
          syncControls();
        },
        onError:showPoster,
      });
    } catch { showPoster(); }
  }
  choices.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target || !rig || failed) return;
    selectMotion(target.dataset.motion);
  });
  reduced.addEventListener('change', () => {
    if (active && !failed) selectMotion(reduced.matches ? 'Idle' : 'Walk');
  });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('pagehide', event => {
    if (!event.persisted) rig?.dispose();
  });
  window.ParkScene = {sync};
})();
