(() => {
  const mapScreen = document.getElementById('map');
  const search = document.getElementById('map-search');
  let announcedUrl;

  function announceMap() {
    announcedUrl = location.href;
    mapScreen.classList.add('current');
    document.dispatchEvent(new CustomEvent('conceptscreen', {detail:'map'}));
  }

  window.conceptReplace = (route, {announce = true} = {}) => {
    const next = '#' + route;
    if (location.hash !== next) history.replaceState(history.state, '', next);
    if (announce) announceMap();
    else announcedUrl = location.href;
  };

  window.conceptGo = route => {
    const next = '#' + route;
    if (location.hash !== next) window.parkGuideHistory.push(next);
    announceMap();
  };

  function activeZone() {
    return document.querySelector('.visitor-zone-switch [data-zone][aria-pressed="true"]')?.dataset.zone || '1';
  }

  document.addEventListener('click', event => {
    const shell = event.target.closest('[data-shell]');
    if (!shell) return;
    event.preventDefault();
    if (!search.hidden) search.querySelector('.map-search-close').click();
    window.conceptReplace(`map/${activeZone()}`);
  });

  function onHistoryChange() {
    if (location.href !== announcedUrl) announceMap();
  }
  window.addEventListener('popstate', onHistoryChange);
  window.addEventListener('hashchange', onHistoryChange);
  if (!location.hash.startsWith('#map/')) history.replaceState(history.state, '', '#map/1');
  const entry = new URL(location.href);
  const transport = entry.searchParams.get('transport');
  if (transport === 'bus' || transport === 'car') {
    entry.searchParams.delete('transport');
    const zone = entry.hash.split('/')[1] === '2' ? 2 : 1;
    entry.hash = '#map/' + zone + '/directions' + (transport === 'car' ? '/car' : '');
    history.replaceState(history.state, '', entry);
  }
  announcedUrl = location.href;
  mapScreen.classList.add('current');
  function applyCatalogue(entries) {
    const species = new Map(entries.map(entry => [entry.slug, entry]));
    window.parkGuide.speciesPhoto = slug => species.get(slug)?.thumbnail;
    window.parkGuide.speciesName = slug => species.get(slug)?.name;
    document.dispatchEvent(new Event('parkcatalogready'));
  }
  function loadCatalogue() {
    window.parkGuideData.load('catalogue.json').then(applyCatalogue)
      .catch(() => { /* Place names and the built-in markers also work offline. */ });
  }
  loadCatalogue();
  document.addEventListener('parkcataloguechanged', loadCatalogue);
  window.parkGuideData.subscribe(source => {
    if (source) applyCatalogue(source.animals);
    else if (source === false) applyCatalogue([]);
    else loadCatalogue();
  });
})();
