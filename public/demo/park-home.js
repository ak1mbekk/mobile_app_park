(() => {
  const portal = window.parkGuideConfig?.ticketPortal;
  if (portal) {
    for (const link of document.querySelectorAll('a[data-ticket-portal]')) {
      const address = portal[link.dataset.ticketPortal];
      if (!address) continue;
      link.href = address;
      link.hidden = false;
      link.closest('.screen').querySelector('[data-portal-fallback]').hidden = true;
    }
  }
  document.getElementById('home-search').addEventListener('submit', event => {
    event.preventDefault();
    const query = event.currentTarget.elements.q.value.trim();
    window.parkGuideHistory.push('#animals', {catalogState:{query}});
    show();
  });
  let lastView;
  const usesSpeciesCapybara = () => window.parkGuideData.live ||
    Object.hasOwn(window.parkGuideData.speciesLocations ?? {}, 'kapibara');
  function syncMapLinks() {
    let zone;
    try { zone = localStorage.getItem('park-map-zone'); } catch {}
    if (zone !== '1' && zone !== '2') return;
    for (const link of document.querySelectorAll('[data-map-zone]')) {
      link.hash = link.hash.replace(/^#map\/[12](?=\/|$)/, '#map/' + zone);
    }
  }

  function show() {
    const [route, subsection] = location.hash.slice(1).split('/');
    if (route === 'animal' && usesSpeciesCapybara()) {
      window.conceptReplace('species/kapibara');
      return;
    }
    if (route === 'map') {
      window.parkGuideHistory.replaceDocument('map.html' + location.search + location.hash);
      return;
    }
    if (route === 'directions') {
      window.parkGuideHistory.replaceDocument('map.html#map/1/directions');
      return;
    }
    const active = window.showGuideScreen(route, subsection);
    const view = ['species','audio','visitor'].includes(active.id) ? location.hash : active.id;
    const changed = view !== lastView;
    lastView = view;
    if (changed) window.scrollTo(0, 0);
    document.dispatchEvent(new CustomEvent('conceptscreen', {detail:active.id}));
    const title = active.querySelector('h1');
    if (title && changed) {
      title.tabIndex = -1;
      title.focus({preventScroll:true});
    }
    document.title = active.id === 'park' ? 'Парк животных' : (title?.textContent || 'Путеводитель') + ' · Парк животных';
  }
  window.conceptReplace = route => {
    history.replaceState(history.state, '', '#' + route);
    show();
  };
  window.conceptGo = route => {
    if (location.hash === '#' + route) return;
    window.parkGuideHistory.push('#' + route);
    show();
  };
  window.conceptStart = show;
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('[data-go], a[href^="#"]');
    if (!link) return;
    const route = link.dataset.go || link.hash.slice(1);
    if (!link.dataset.go) {
      const screen = document.getElementById(route.split('/')[0]);
      if (link.target || !screen?.matches('main > .screen') || link.hash === location.hash) return;
    }
    event.preventDefault();
    window.conceptGo(route);
  });
  window.addEventListener('hashchange', show);
  window.addEventListener('pageshow', syncMapLinks);
  syncMapLinks();
  const redirectPublishedCapybara = () => {
    if (usesSpeciesCapybara() && location.hash === '#animal') show();
  };
  window.parkGuideData.ready.then(redirectPublishedCapybara);
  window.parkGuideData.subscribe(redirectPublishedCapybara);
  document.addEventListener('parkspecieslocationschanged', redirectPublishedCapybara);
  show();
})();
