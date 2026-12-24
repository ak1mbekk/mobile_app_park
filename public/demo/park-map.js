import { loadEnclosureOutlines, loadMapData, loadMapTerrain, mapPlaces, terrainUrl } from './map-data.js';
import { contains, width, height } from './map-boundary-geometry.js';
import { guestApproach, guestDirections, guestNetwork, guestPathsForZone, openGuestPathsForZone, routeBetweenGuestPoints } from './map-guest-geometry.js';
import { cueText, turnText, voiceCue, walkingGuidance } from './map-walk-guidance.js';
import { createWalkVoice } from './map-walk-voice.js';
import { headingMarker, trackMapHeading } from './map-heading.js';
import { parkExitIds, parkTransfer } from './park-transfer.js';
import { watchTransport } from './guide-transport.js';
import { createTransferPanel, placeRoute, routeMarker } from './map-transfer-panel.js';

(() => {
  const guide = window.parkGuide;
  const projection = window.parkProjection;
  const host = document.querySelector('#map .map-mount');
  const search = host.querySelector('#map-search');
  const searchToggle = host.querySelector('.map-search-toggle');
  const searchLabel = searchToggle.querySelector('span');
  const result = host.querySelector('.map-result');
  const surface = host.querySelector('.park-surface');
  const picker = host.querySelector('.place-picker select');
  const replaceMapHash = hash => window.conceptReplace(hash.slice(1),{announce:false});
  const card = result.querySelector('.place-info');
  const categoryBack = search.querySelector('.category-back');
  const summary = host.querySelector('.map-category-summary');
  const listButton = summary.querySelector('.category-list');
  const status = host.querySelector('.map-status');
  const locateButton = host.querySelector('.map-locate');
  const headingButton = host.querySelector('.map-heading-toggle');
  const legend = host.querySelector('.guest-path-key');
  const transferView = createTransferPanel(host);
  const transferPanel = transferView.panel;
  const terrainReference = {centerX:9601312.071205,centerY:5472047.323384,scale:0.59315515,angle:0.805739};
  const filterHint = document.createElement('p');
  filterHint.className = 'map-filter-hint';
  filterHint.setAttribute('role', 'status');
  filterHint.hidden = true;
  picker.parentElement.before(filterHint);
  const toolbar = host.querySelector('.visitor-map-head');
  const zoneButtons = host.querySelectorAll('[data-zone]');
  const serviceNames = {
    cafe: 'Кафе', rest: 'Места отдыха', feed: 'Корм для животных', wc: 'Туалеты',
    wash: 'Где вымыть руки', parking: 'Парковка', entrance: 'Вход', ticket: 'Касса', exit: 'Выход', gift: 'Сувениры',
    bus: 'Остановка автобуса'
  };
  const serviceKeyByName = new Map(Object.entries(serviceNames).map(([key,name]) => [name,key]));
  const serviceSearchTerms = {
    'Где вымыть руки':'умывальник умывальники рукомойник рукомойники раковина',
    'Туалеты':'туалет wc санузел уборная',
    'Корм для животных':'автомат с кормом кормушка выдача корма',
    'Парковка':'паркинг парковки стоянка',
    'Места отдыха':'место отдыха беседки скамейки лавочки отдых'
  };
  const views = new Map();
  const state = { zone: 1, id: '', animal: '', kind: 'all', service: '', transfer: '', transferTarget: null, transferAnimal: '' };
  const preferLandscape = new URLSearchParams(location.search).get('view') !== '2d';
  let landscape, landscapeFailed = false;
  const query = host.querySelector('#animal-map-query');
  const queryField = query.closest('label');
  const matchesPanel = host.querySelector('#animal-map-matches');
  const filterRows = host.querySelector('#map-filter-rows');
  const filterBulk = host.querySelector('.map-filter-bulk');
  const closeSearchButton = search.querySelector('.map-search-close');
  const filterToggle = toolbar.querySelector('.map-filter-toggle');
  const animalGlyph = 'M4 15c1-2 3-6 6-6s4 3 6 6c2 4-2 4-6 3-4 1-8 1-6-3Z M4 7v1m4-5v2m5-2v2m4 2v1';
  const filterKey = 'park-map-hidden-categories';
  const hiddenCategories = new Set();
  const categoryLabels = {animals:'Животные', ...serviceNames};
  const filterCategories = Object.entries(categoryLabels);
  try {
    const saved = JSON.parse(localStorage.getItem(filterKey));
    if (Array.isArray(saved)) saved.filter(key => Object.hasOwn(categoryLabels,key)).forEach(key => hiddenCategories.add(key));
  } catch {}
  const isFilterView = () => state.kind === 'service' && !state.service;
  let visitorPlaces = [];
  let dataReady = false;
  const normalize = value => value.toLocaleLowerCase('ru').replace(/ё/g, 'е');
  const searchMatches = (needle, terms) => {
    const text = normalize(terms.join(' '));
    return text.includes(needle) || needle.split(/\s+/).every(word => text.includes(word)) ||
      terms.some(term => term && normalize(term).replace(/\s+/g,'').includes(needle.replace(/\s+/g,'')));
  };
  const hasAnimals = place => Boolean(place.species?.length || place.residents?.length);

  function animalResults(place) {
    const animals = (place.species || []).map(animalInfo).filter(animal => animal.name);
    for (const name of place.residents || []) {
      const slug = guide.mapResidentSlug(name);
      if (!slug) animals.push({name});
      else if (guide.hasSpecies(place,slug) && !animals.some(animal => animal.slug === slug)) animals.push(animalInfo(slug));
    }
    return animals;
  }

  function animalInfo(slug) {
    const resident = guide.mapResident(slug);
    return {slug, name:slug === 'enot-poloskun' ? 'Енот-полоскун' :
      guide.speciesName?.(slug) || resident?.name || (slug === 'kapibara' ? 'Капибара' : ''),
      photo:guide.speciesPhoto?.(slug) || guide.speciesPortrait(slug), mapOnly:Boolean(resident)};
  }

  function openDirectory(kind, service = '') {
    if (originSearch) setSearch(false);
    query.value = '';
    const category = serviceNames[service];
    const candidates = category ? visitorPlaces.filter(p => serviceKeys(p).includes(category)) : [];
    const zone = candidates.length && !candidates.some(p => p.zone === state.zone) ? candidates[0].zone : state.zone;
    setSearch(!category);
    navigate({id:'',zone,kind,service});
    if (category) listButton.focus({preventScroll:true});
    else search.querySelector('h2').focus({preventScroll:true});
    matchesPanel.scrollTop = 0;
  }

  function categoryIcon(glyph) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');
    const path = document.createElementNS(icon.namespaceURI,'path');
    path.setAttribute('d',glyph);
    icon.append(path);
    return icon;
  }

  function categoryButton(title, glyph, activate) {
    const button = document.createElement('button');
    button.type = 'button';
    button.append(categoryIcon(glyph), document.createTextNode(title));
    button.onclick = activate;
    return button;
  }

  function searchPortrait(photo) {
    const image = residentPortrait(photo);
    image.loading = 'lazy';
    return image;
  }

  function searchResult({p, name:label, photo, slug}, animalsOnly, atlas, grouped) {
    const button = document.createElement('button');
    button.type = 'button';
    if (!atlas || grouped) button.className = 'map-search-match';
    const name = document.createElement('strong');
    name.textContent = grouped ? guide.locationLabel(p) : label;
    const zone = document.createElement('small');
    zone.className = 'map-search-location';
    zone.textContent = guide.zones[p.zone].name;
    if (!grouped && slug && animalPlaces(slug).length > 1) zone.textContent += ' · ' + guide.locationLabel(p);
    const evidence = slug && guide.locationEvidence(p,slug);
    if (evidence) zone.textContent += ' · ' + guide.evidenceLabels[evidence].toLocaleLowerCase('ru');
    if (!position(p)) zone.textContent += ' · Только зона';
    if (photo && !grouped) button.append(searchPortrait(photo));
    if (atlas && !grouped) button.append(name,zone);
    else {
      const copy = document.createElement('span');
      copy.className = 'map-search-match-copy';
      copy.append(name,zone);
      if (grouped) {
        const neighbours = [...new Set(animalResults(p).filter(animal => animal.slug !== slug).map(animal => animal.name))];
        if (neighbours.length) {
          const residents = document.createElement('small');
          residents.textContent = 'Также здесь · ' + neighbours.join(', ');
          copy.append(residents);
        }
      }
      button.append(copy);
    }
    button.onclick = () => {
      placeTrigger = {zone:p.zone,id:p.id,source:'search',animal:animalsOnly && !slug ? {name:label,photo} : null};
      navigate({zone:p.zone,id:p.id,animal:slug}, {fromSearch:true});
      card.querySelector('h2')?.focus({preventScroll:true});
    };
    return button;
  }

  function drawSearchResults(results, animalsOnly, atlas) {
    const groups = new Map();
    for (const item of results) {
      const key = item.slug || item;
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key).push(item);
    }
    let groupNumber = 0;
    for (const items of groups.values()) {
      if (items.length === 1) {
        matchesPanel.append(searchResult(items[0],animalsOnly,atlas,false));
        continue;
      }
      const group = document.createElement('div');
      group.className = 'map-search-group';
      group.setAttribute('role','group');
      const header = document.createElement('div');
      header.className = 'map-search-group-heading';
      const title = document.createElement('h3');
      title.id = 'map-search-group-' + ++groupNumber;
      title.textContent = items[0].name;
      group.setAttribute('aria-labelledby',title.id);
      const photo = items.find(item => item.photo)?.photo;
      if (photo) header.append(searchPortrait(photo));
      header.append(title);
      group.append(header, ...items.map(item => searchResult(item,animalsOnly,atlas,true)));
      matchesPanel.append(group);
    }
    if (!groups.size) matchesPanel.textContent = 'Совпадений нет';
  }

  function searchAnimals() {
    if (originSearch) {
      renderOriginMatches();
      return;
    }
    search.removeAttribute('data-origin-picker');
    const filters = isFilterView();
    search.toggleAttribute('data-filter-panel', filters);
    if (filters) {
      search.setAttribute('role','dialog');
      search.setAttribute('aria-modal','true');
    } else {
      search.removeAttribute('role');
      search.removeAttribute('aria-modal');
    }
    filterRows.hidden = !filters;
    filterBulk.hidden = !filters;
    queryField.hidden = filters;
    matchesPanel.hidden = filters;
    closeSearchButton.setAttribute('aria-label', filters ? 'Закрыть фильтр' : 'Закрыть поиск');
    if (filters) {
      categoryBack.hidden = true;
      search.querySelector('h2').textContent = 'Фильтр карты';
      return;
    }
    const needle = normalize(query.value.trim());
    const animalsOnly = state.kind === 'animals';
    const atlas = animalsOnly && !needle;
    matchesPanel.classList.toggle('animal-atlas', atlas);
    const servicesOnly = state.kind === 'service';
    const browsing = !animalsOnly && !state.service && !needle;
    const title = animalsOnly ? 'Животные парка' : servicesOnly ? serviceNames[state.service] || 'Места в парке' : 'Поиск по парку';
    search.querySelector('h2').textContent = title;
    query.placeholder = animalsOnly ? 'Найти животное' : servicesOnly ? 'Найти место' : 'Найти животное или место';
    query.setAttribute('aria-label',query.placeholder);
    categoryBack.hidden = !servicesOnly || !state.service;
    matchesPanel.classList.toggle('category-grid',browsing);
    matchesPanel.hidden = false;
    matchesPanel.replaceChildren();
    if (browsing) {
      if (!servicesOnly) matchesPanel.append(categoryButton('Животные',animalGlyph,()=>openDirectory('animals')));
      for (const [key,name] of Object.entries(serviceNames)) {
        matchesPanel.append(categoryButton(name,guide.serviceGlyphs[name],()=>openDirectory('service',key)));
      }
      return;
    }
    const results = [];
    for (const p of visitorPlaces) {
      if ((!needle && !servicesOnly && p.zone !== state.zone) || !directoryMatches(p)) continue;
      if (animalsOnly) {
        for (const animal of animalResults(p)) {
          const names = [animal.name, guide.zones[p.zone].name];
          if (p.species?.length === 1 && !p.residents?.length) names.push(p.name);
          if (searchMatches(needle,names)) {
            results.push({p,...animal});
          }
        }
      } else {
        const animals = animalResults(p);
        const matchingAnimals = !servicesOnly && needle ? animals.filter(a=>searchMatches(needle,[a.name])) : [];
        const match = matchingAnimals.find(a=>normalize(a.name) === needle) || (matchingAnimals.length === 1 ? matchingAnimals[0] : null);
        const terms = [p.name,guide.zones[p.zone].name,...serviceKeys(p),...serviceKeys(p).map(key=>serviceSearchTerms[key]),...(p.keywords || []),...animals.map(a => a.name)];
        if (searchMatches(needle,terms)) results.push({p,...(match || {name:p.name})});
      }
    }
    const exact = item => Number(normalize(item.name) === needle);
    const inZone = item => Number(item.p.zone === state.zone);
    results.sort((a,b) => exact(b) - exact(a) || inZone(b) - inZone(a) ||
      Number(Boolean(b.photo)) - Number(Boolean(a.photo)) || a.name.localeCompare(b.name,'ru'));
    drawSearchResults(results,animalsOnly,atlas);
  }
  query.oninput = searchAnimals;
  const markerSize = 44;
  const markerRadius = markerSize / 2;
  const serviceGap = markerSize + 2;
  const serviceOffsets = [L.point(0, 0)];
  for (const distance of [12, 24, 36, 48]) {
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      serviceOffsets.push(L.point(x * distance, y * distance));
    }
  }
  serviceOffsets.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  let map, layer, calibration, hitChooser;
  let boundaryData, boundarySource, guestData;
  let visualOutlines = null, outlineRequest;
  const mapOutlineLayers = new Map();
  const geometryByZone = new Map();
  function guestPaths() {
    return guestPathsForZone(guestData,state.zone)
      .map(path => ({id:path.id,status:path.status,line:path.points.map(([x,y]) => calibration
        ? projection.crs.pointToLatLng(projection.toWorld(calibration,x,y),16) : L.latLng(-y,x))}));
  }

  let refreshing;
  let mapReady = false, drawing = false, terrainFailed = false;
  let searchOpen = false, choosing = false, placeTrigger;
  let originSearch, routeOrigin;
  let framing = 'zone';
  let zoneFocus = 0;
  let flatZoneFocus = 0;
  const markers = new Map();
  const cafeGroups = new Map();
  const local = () => visitorPlaces.filter(point => point.zone === state.zone);
  const selectedPlace = () => local().find(point => point.id === state.id);
  const label = point => point.name;
  const serviceKeys = point => point.services || [point.service];
  const directoryMatches = point =>
    (state.kind === 'all' || isFilterView() || (state.kind === 'animals' ? hasAnimals(point) : Boolean(point.service))) &&
    (!state.service || serviceKeys(point).includes(serviceNames[state.service]));
  const visible = point => {
    if (!directoryMatches(point)) return false;
    if (state.transfer) return false;
    if (state.kind === 'animals' || state.service || (point.id === state.id && point.zone === state.zone)) return true;
    if (hiddenCategories.size === filterCategories.length) return false;
    return point.service
      ? serviceKeys(point).some(service => !hiddenCategories.has(serviceKeyByName.get(service)))
      : !hiddenCategories.has('animals');
  };

  const quickCategories = ['animals','cafe','wc','rest'];
  const extraFilters = [];
  const filterControls = new Map();
  function applyFilters() {
    try { localStorage.setItem(filterKey,JSON.stringify([...hiddenCategories])); } catch {}
    show();
  }
  for (const [key,name] of filterCategories) {
    const row = document.createElement('label');
    row.className = 'map-filter-row';
    const control = document.createElement('input');
    control.type = 'checkbox';
    control.setAttribute('role','switch');
    control.checked = !hiddenCategories.has(key);
    filterControls.set(key,control);
    control.addEventListener('change', () => {
      if (control.checked) hiddenCategories.delete(key);
      else hiddenCategories.add(key);
      applyFilters();
    });
    row.append(categoryIcon(key === 'animals' ? animalGlyph : guide.serviceGlyphs[name]), document.createTextNode(name),control);
    filterRows.append(row);
    if (!quickCategories.includes(key)) {
      row.hidden = true;
      extraFilters.push(row);
    }
  }
  const moreFilters = document.createElement('button');
  moreFilters.type = 'button';
  moreFilters.className = 'map-filter-more';
  moreFilters.textContent = 'Все категории';
  moreFilters.setAttribute('aria-expanded','false');
  moreFilters.onclick = () => {
    const expanded = moreFilters.getAttribute('aria-expanded') === 'false';
    moreFilters.setAttribute('aria-expanded',String(expanded));
    moreFilters.textContent = expanded ? 'Основные категории' : 'Все категории';
    extraFilters.forEach(row => row.hidden = !expanded);
  };
  filterBulk.onclick = () => {
    const showAll = hiddenCategories.size > 0;
    hiddenCategories.clear();
    for (const [key,control] of filterControls) {
      control.checked = showAll;
      if (!showAll) hiddenCategories.add(key);
    }
    applyFilters();
  };
  const filterActions = document.createElement('div');
  filterActions.className = 'map-filter-actions';
  filterActions.append(moreFilters);
  filterRows.append(filterActions);

  function parseRoute() {
    const [, zone, ...parts] = location.hash.slice(1).split('/');
    if (parts[0] === 'all') parts.shift();
    const kindIndex = parts.findIndex(part => part === 'animals' || part === 'service');
    const requestedId = kindIndex === 0 ? '' : parts[0] || '';
    const kind = parts[kindIndex] === 'animals' || parts[kindIndex] === 'service' ? parts[kindIndex] : 'all';
    const service = kind === 'service' && Object.prototype.hasOwnProperty.call(serviceNames, parts[kindIndex + 1]) ? parts[kindIndex + 1] : '';
    let rememberedZone;
    try { rememberedZone = localStorage.getItem('park-map-zone'); } catch {}
    const zoneNumber = (zone || rememberedZone) === '2' ? 2 : 1;
    const base = {zone:zoneNumber,id:'',animal:'',kind:'all',service:'',transfer:'',transferTarget:null,transferAnimal:''};
    if (parts[0] === 'directions') {
      const car = parts[1] === 'car';
      const [target, id, type, slug] = parts.slice(car ? 2 : 1);
      const transferAnimal = target === 'to' && type === 'animal' ? slug || '' : '';
      const preferred = {zone:3-zoneNumber,id};
      const transferTarget = target === 'to' && (transferAnimal
        ? animalPlace(transferAnimal,preferred) : currentPlace(preferred));
      if (transferAnimal && (!transferTarget || transferTarget.zone === zoneNumber)) {
        const place = transferTarget || preferred;
        replaceMapHash(placeRoute(place,transferAnimal));
        return {...base,zone:place.zone,id:transferTarget?.id ?? '',animal:transferAnimal};
      }
      return {...base,transfer:car ? 'car' : 'bus',transferTarget:transferTarget || null,transferAnimal};
    }
    const id = visitorPlaces.find(place => place.zone === zoneNumber && place.legacyId === requestedId)?.id ?? requestedId;
    const animal = parts[1] === 'animal' ? parts[2] || '' : '';
    if (animal) {
      const place = animalPlace(animal,{zone:zoneNumber,id});
      if (place && (place.zone !== zoneNumber || place.id !== id)) replaceMapHash(placeRoute(place,animal));
      return {...base,zone:place?.zone ?? zoneNumber,id:place?.id ?? '',animal};
    }
    if (guide.legacyCafeIds[zoneNumber]?.includes(id)) {
      replaceMapHash('#map/' + zoneNumber + '/service/cafe');
      return {...base,kind:'service',service:'cafe'};
    }
    if (id && !visitorPlaces.some(place=>place.zone===zoneNumber && place.id===id)) {
      const suffix = kind === 'all' ? '' : '/' + kind + (service ? '/' + service : '');
      replaceMapHash('#map/'+zoneNumber+suffix);
      return {...base,kind,service};
    }
    return {...base,id,kind,service};
  }

  function navigate(next, {fromSearch = false} = {}) {
    const value = { ...state, ...next };
    const route = ['map', value.zone];
    if (value.id) route.push(value.id);
    if (value.id && next.animal) route.push('animal',next.animal);
    if (value.kind !== 'all') route.push(value.kind);
    if (value.kind === 'service' && value.service) route.push(value.service);
    const hash = route.join('/');
    if (fromSearch) {
      // Keep the search on its original map entry, even for cross-zone picks.
      const mapSearch = {query:query.value, scroll:matchesPanel.scrollTop};
      history.replaceState({...history.state, mapSearch}, '');
      window.parkGuideHistory.push('#' + hash, {mapFromSearch:true});
    } else if (history.state?.mapSearch || (!value.id && history.state?.mapFromSearch)) {
      clearSearchHistory();
    }
    if (next.id) setSearch(false);
    window.conceptReplace(hash);
  }

  function clearSearchHistory() {
    const {mapSearch, mapFromSearch, ...retained} = history.state || {};
    history.replaceState(retained, '');
  }

  function restoreSearch() {
    const saved = history.state?.mapSearch;
    if (!dataReady || !saved) return;
    query.value = saved.query;
    setSearch(true);
    matchesPanel.scrollTop = saved.scroll;
    if (!queryField.hidden) query.focus({preventScroll:true});
  }
  window.addEventListener('popstate', restoreSearch);

  function updateSheets() {
    search.hidden = !searchOpen || choosing;
    result.hidden = searchOpen || choosing || card.hidden;
    summary.hidden = !state.service || Boolean(state.id) || searchOpen || choosing;
    locateButton.hidden = !calibration || searchOpen || choosing || !result.hidden;
    host.classList.toggle('category-on-map', !summary.hidden);
    if (!summary.hidden) {
      const count = local().filter(visible).length;
      listButton.textContent = serviceNames[state.service] + ' · ' + count + '  —  Список';
    }
    searchToggle.setAttribute('aria-expanded', String(!search.hidden && !isFilterView()));
    filterToggle.setAttribute('aria-expanded', String(!search.hidden && isFilterView()));
    filterToggle.toggleAttribute('data-filtered',hiddenCategories.size > 0);
    filterBulk.textContent = hiddenCategories.size ? 'Показать все метки' : 'Скрыть все метки';
    const name = !result.hidden && (state.animal ? animalInfo(state.animal).name : selectedPlace()?.name);
    searchLabel.textContent = name || 'Поиск';
    searchToggle.setAttribute('aria-label', name ? 'Найти животное или место. Выбрано: ' + name : 'Найти животное или место');
    updateHeadingControl();
    if (mapReady) updateStatus();
  }

  function setSearch(open, returnFocus = false) {
    if (!open && searchOpen && !originSearch && history.state?.mapSearch) clearSearchHistory();
    if (!open && originSearch) {
      query.value = originSearch.query;
      originSearch = null;
      searchAnimals();
    }
    const opening = open && !searchOpen;
    searchOpen = open;
    if (opening) searchAnimals();
    hitChooser?.dismiss();
    updateSheets();
    if (state.transfer && calibration !== undefined) updateDirections();
    if (open) search.querySelector('h2').focus({ preventScroll: true });
    else if (returnFocus) searchToggle.focus({ preventScroll: true });
  }

  function closeSearch() {
    if (originSearch) {
      setSearch(false);
      card.querySelector('.map-walk-origin:not([hidden]), .map-manual-start:not([hidden])')?.focus({preventScroll:true});
      return;
    }
    if (!isFilterView()) return setSearch(false,true);
    setSearch(false);
    navigate({kind:'all', service:''});
    filterToggle.focus({preventScroll:true});
  }

  function openPlace(id, source = 'map') {
    if (originSearch) {
      const origin = local().find(point => point.id === id && point.id !== state.id);
      if (origin && position(origin)) pickRouteOrigin(origin);
      return;
    }
    placeTrigger = { zone: state.zone, id, source };
    navigate({ id });
    card.querySelector('h2')?.focus({ preventScroll: true });
  }

  function openOriginPicker() {
    originSearch = {query:query.value};
    query.value = '';
    renderOriginMatches();
    setSearch(true);
    matchesPanel.scrollTop = 0;
  }

  function pickRouteOrigin(origin) {
    const destination = navigation?.destination;
    const animal = navigation?.animal || animalForPlace(selectedPlace());
    routeOrigin = origin;
    setSearch(false);
    findVisitor(selectedPlace(),origin,destination,animal);
    card.querySelector('.map-walk-origin')?.focus({preventScroll:true});
  }

  function renderOriginMatches() {
    search.removeAttribute('data-filter-panel');
    search.removeAttribute('role');
    search.removeAttribute('aria-modal');
    search.setAttribute('data-origin-picker','');
    search.querySelector('h2').textContent = 'Откуда';
    closeSearchButton.setAttribute('aria-label','Закрыть выбор начала маршрута');
    queryField.hidden = false;
    filterRows.hidden = true;
    filterBulk.hidden = true;
    categoryBack.hidden = true;
    matchesPanel.hidden = false;
    matchesPanel.classList.remove('category-grid','animal-atlas');
    query.placeholder = 'Найти животное или место';
    query.setAttribute('aria-label',query.placeholder);
    const words = normalize(query.value.trim()).split(/\s+/).filter(Boolean);
    const available = local().filter(point => point.id !== state.id && position(point) &&
      words.every(word => normalize([point.name,...animalResults(point).map(animal => animal.name)].join(' ')).includes(word)));
    const buttons = available.sort((a,b) => a.name.localeCompare(b.name,'ru')).map(point => {
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('strong');
      name.textContent = point.name;
      button.append(name);
      button.onclick = () => pickRouteOrigin(point);
      return button;
    });
    if (!words.length && !navigation?.manualStart) {
      buttons.unshift(categoryButton('Моё местоположение','M12 2v3m0 14v3M2 12h3m14 0h3 M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0',() => pickRouteOrigin(null)));
    }
    if (buttons.length) matchesPanel.replaceChildren(...buttons);
    else matchesPanel.textContent = 'Совпадений нет';
  }

  let closingPlace = false;
  async function closePlace() {
    if (closingPlace) return;
    const { id, zone } = state;
    if (!result.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      closingPlace = true;
      result.inert = true;
      const animation = result.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(8px)'}],
        {duration:125,easing:'ease-in',fill:'forwards'});
      await animation.finished.catch(() => {});
      animation.cancel();
      result.inert = false;
      closingPlace = false;
      if (state.id !== id || state.zone !== zone) return;
    }
    if (history.state?.mapFromSearch) {
      history.back();
      return;
    }
    const fromPicker = placeTrigger?.id === id && placeTrigger.zone === zone &&
      ['picker','search'].includes(placeTrigger.source);
    placeTrigger = undefined;
    navigate({ id: '' });
    if (fromPicker) {
      setSearch(true);
      query.focus({ preventScroll: true });
      return;
    }
    const target = surface.querySelector(`[data-place-id="${CSS.escape(id)}"]`);
    const bounds = target?.getBoundingClientRect();
    const viewport = surface.getBoundingClientRect();
    const inView = bounds && bounds.right > viewport.left && bounds.left < viewport.right &&
      bounds.bottom > viewport.top && bounds.top < viewport.bottom;
    (inView ? target : searchToggle).focus({ preventScroll: true });
  }

  function position(point) {
    if (point.approach) return terrainPosition(point.geo);
    if (calibration) return projection.position(calibration, point.zone, point);
    const pixel = projection.planPixel(point.zone, point);
    return pixel ? L.latLng(-pixel[1], pixel[0]) : null;
  }

  function boundary(point) {
    const ring = boundaryData?.enclosures[point.zone + '/' + point.id];
    return projectedFence(ring);
  }

  function visualBoundary(point) {
    const updated = visualOutlines?.[placeKey(point)];
    return updated ? projectedFence(updated) : boundary(point);
  }

  function projectedFence(vertices) {
    return vertices?.map(([x, y]) => {
      const px = x * width, py = y * height;
      return calibration ? projection.crs.pointToLatLng(projection.toWorld(calibration, px, py), 16) : L.latLng(-py, px);
    });
  }

  function zoneFenceSections() {
    return Object.entries(boundaryData?.segments || {})
      .filter(([key]) => key.startsWith(state.zone + '/') && !boundaryData.enclosures[key])
      .map(([,vertices]) => projectedFence(vertices));
  }

  function zoneContours(zone) {
    return Object.keys(boundaryData?.enclosures || {})
      .filter(key => key.startsWith(zone + '/'))
      .map(key => {
        const item = {zone, id:key.split('/')[1]};
        return {id:item.id, ring:visualBoundary(item), attached:attached(item)};
      });
  }

  function zoneGeometry() {
    let geometry = geometryByZone.get(state.zone);
    if (!geometry) {
      geometry = {paths:guestPaths(),contours:zoneContours(state.zone),fenceSections:zoneFenceSections()};
      geometryByZone.set(state.zone,geometry);
    }
    return geometry;
  }

  function showVisualOutlines(outlines) {
    const old = visualOutlines;
    if (JSON.stringify(old) === JSON.stringify(outlines)) return;
    visualOutlines = outlines;
    const keys = new Set([...Object.keys(old || {}), ...Object.keys(outlines || {})]);
    const zones = new Set([...keys].map(key => Number(key.split('/')[0])));
    for (const zone of zones) {
      const geometry = geometryByZone.get(zone);
      if (geometry) geometryByZone.set(zone, {...geometry, contours:zoneContours(zone)});
    }
    if (!zones.has(state.zone)) return;
    if (landscape) landscape.updateOutlines(zoneGeometry());
    for (const key of keys) {
      const outline = mapOutlineLayers.get(key);
      if (outline) {
        const [zone, id] = key.split('/');
        outline.setLatLngs(visualBoundary({zone:Number(zone), id}));
      }
    }
  }

  function cancelOutlineRequest() {
    outlineRequest?.abort();
    outlineRequest = null;
  }

  function refreshEnclosureOutlines() {
    const source = window.parkGuideData;
    if (!source.phpCatalogue || source.current !== null || boundarySource !== null || !navigator.onLine || !boundaryData) {
      cancelOutlineRequest();
      showVisualOutlines(null);
      return;
    }
    if (outlineRequest || document.hidden || !document.getElementById('map').classList.contains('current')) return;
    const base = boundaryData;
    const controller = new AbortController();
    outlineRequest = controller;
    const timeout = setTimeout(() => controller.abort(), 3500);
    loadEnclosureOutlines(base, controller.signal).then(outlines => {
      if (outlineRequest === controller && source.phpCatalogue && source.current === null && boundaryData === base) {
        showVisualOutlines(controller.signal.aborted ? null : outlines);
      }
    }).finally(() => {
      clearTimeout(timeout);
      if (outlineRequest === controller) outlineRequest = null;
    });
  }

  function attached(point){
    const key=point.zone+'/'+point.id, coord=calibration?.animalPositions?.[key];
    const ring=boundaryData?.enclosures[key];
    if(!coord || !ring)return true;
    const px=projection.toRaster(calibration,L.latLng(coord));
    return contains(ring,[px.x/width,px.y/height]);
  }

  function updateStatus() {
    const messages = [];
    const locating = search.hidden && !navigation?.place && navigation?.message;
    status.toggleAttribute('data-locate',Boolean(locating));
    if (locating) messages.push(navigation.message);
    else if (surface.hasAttribute('aria-busy')) messages.push('Загружаем карту…');
    else if (state.animal && !state.id && search.hidden && !animalPlaces(state.animal).length) messages.push('Местоположение животного уточняется.');
    else if (search.hidden && !state.transfer && !filterHint.hidden) messages.push(filterHint.textContent);
    else if (terrainFailed) messages.push('Подложка карты не загрузилась. Места доступны в списке.');
    else if (!calibration) messages.push('Открыта локальная карта. Географические точки сейчас недоступны.');
    else if (landscapeFailed) messages.push('Объёмная карта недоступна. Открыта обычная карта.');
    if (search.hidden && headingState.message) messages.push(headingState.message);
    const text = messages.join(' ');
    if (status.textContent !== text) status.textContent = text;
    status.hidden = !messages.length;
  }

  function showSurface() {
    surface.removeAttribute('aria-busy');
    updateStatus();
  }

  let navigation, visitorLocation, navigationLayer, locationBounds;
  let transferFramed = '';
  let headingState = {};
  let flatHeading, headingNeedsFocus;
  const headingTracker = trackMapHeading({
    contains: point => locationBounds?.contains(point),
    change(state) {
      headingState = state;
      if (!state.active) headingNeedsFocus = false;
      else if (state.focus) headingNeedsFocus = true;
      headingButton.setAttribute('aria-pressed',String(state.active));
      updateHeadingControl();
      headingButton.title = state.active ? 'Скрыть направление' : 'Показать направление';
      renderHeading();
      updateStatus();
    },
  });
  const routeVoice = createWalkVoice();
  let walkVoiceEnabled = true;
  let activeWalkCue;
  const guidePlayer = document.querySelector('.guide-player audio');
  const placeKey = point => point && point.zone + '/' + point.id;
  const planPoint = ([x,y]) => projection.crs.pointToLatLng(projection.toWorld(calibration,x,y),16);
  const rasterPoint = point => {
    const pixel = projection.toRaster(calibration,point);
    return [pixel.x,pixel.y];
  };

  const walkingMessage = {
    unavailable: () => 'К месту назначения нет подтверждённой гостевой дорожки.',
    'outside-network': () => 'Вы вне сети гостевых дорожек этой зоны.',
    disconnected: () => 'Между этими дорожками нет соединения.',
    nearby: () => 'Вы рядом с местом.',
    walking: metres => 'Пешком ' + metres + ' м',
  };

  function terrainPosition([lng,lat]) {
    const coordinate = L.latLng(lat,lng);
    if (calibration) return coordinate;
    const pixel = projection.toRaster(terrainReference,coordinate);
    return L.latLng(-pixel.y,pixel.x);
  }

  function renderHeading() {
    const {point,heading,source} = headingState;
    if (landscape) {
      landscape.setHeading(point,heading,source,headingNeedsFocus,cameraPadding,headingMarker);
      headingNeedsFocus = false;
      return;
    }
    if (!mapReady) return;
    if (!point) {
      flatHeading?.remove();
      flatHeading = null;
      return;
    }
    if (!flatHeading) {
      flatHeading = L.marker(point,{pane:'visitor-heading',interactive:false,keyboard:false,
        icon:L.divIcon({className:'map-heading-host',html:headingMarker(),iconSize:[42,42],iconAnchor:[21,21]})}).addTo(map);
    } else flatHeading.setLatLng(point);
    const visual = flatHeading.getElement().firstElementChild;
    if (source) visual.dataset.source = source;
    else delete visual.dataset.source;
    visual.style.transform = 'rotate(' + (heading ?? 0) + 'deg)';
    if (headingNeedsFocus) {
      headingNeedsFocus = false;
      framePlace(L.latLng(point),Math.max(map.getZoom(),17.5),'free');
    }
  }

  function updateHeadingControl() {
    headingButton.hidden = !calibration || !search.hidden ||
      !(headingState.active || visitorLocation || navigation?.watch != null || navigation?.route);
  }

  function syncHeadingLocation() {
    headingTracker.useRouteLocation(Boolean(navigation?.place && !navigation.origin && navigation.watch != null),
      navigation?.lastReading);
  }

  function pauseWalkVoice() {
    activeWalkCue = undefined;
    routeVoice.pause();
  }

  function speakWalk(request, immediate = false) {
    if (!request.voice || !request.guidance ||
        (!immediate && !request.origin && (!request.fix || request.accuracy > 25))) return;
    const sound = voiceCue(request.guidance.cue);
    if (!immediate && (request.heard.has(sound.key) || activeWalkCue?.key === sound.key)) return;
    if (guidePlayer && !guidePlayer.paused && !guidePlayer.ended) guidePlayer.pause();
    activeWalkCue = sound;
    routeVoice.play(sound)
      .then(played => { if (played) request.heard.add(sound.key); })
      .catch(() => {
        if (navigation !== request || !request.voice || activeWalkCue !== sound) return;
        request.voice = false;
        request.voiceError = true;
        renderWalkGuidance(request);
      })
      .finally(() => { if (activeWalkCue === sound) activeWalkCue = undefined; });
  }

  function renderWalkGuidance(request) {
    const panel = card.querySelector('.map-walk-guidance');
    const guidance = request?.guidance;
    const estimate = card.querySelector('.map-walk-estimate');
    if (!panel) return;
    panel.hidden = !guidance || guidance.cue.direction === 'arrive';
    estimate.hidden = !guidance?.minutes;
    if (panel.hidden) return;
    if (!estimate.hidden) estimate.textContent = '≈ ' + guidance.minutes + ' мин';
    const instruction = panel.querySelector('.map-walk-cue');
    const text = cueText(guidance.cue,Boolean(request.destination));
    if (instruction.textContent !== text) instruction.textContent = text;
    panel.dataset.direction = guidance.cue.direction;
    panel.querySelector('.map-walk-voice').setAttribute('aria-pressed',String(Boolean(request.voice)));
    panel.querySelector('.map-walk-voice-error').hidden = !request.voiceError;
    const list = panel.querySelector('details');
    list.hidden = !request.origin || !guidance.turns.length;
    if (!list.hidden && list.dataset.route !== request.plan.key) {
      list.dataset.route = request.plan.key;
      list.querySelector('ol').replaceChildren(...guidance.turns.map(turn => {
        const row = document.createElement('li');
        row.textContent = turnText(turn);
        return row;
      }));
    }
  }

  function updateDirections(focus = false) {
    syncHeadingLocation();
    const active = navigation?.place && placeKey(navigation.place) === placeKey(selectedPlace());
    const action = card.querySelector('.map-walk-button');
    const detail = card.querySelector('.map-walk-status');
    const manualStart = card.querySelector('.map-manual-start');
    const originLabel = card.querySelector('.map-walk-origin strong');
    const onward = card.querySelector('.map-walk-onward');
    const moved = card.querySelector('.map-walk-moved');
    if (originLabel) originLabel.textContent = routeOrigin?.name || 'Моё местоположение';
    const interrupted = active && navigation.interrupted;
    if (detail) {
      const message = interrupted ? 'Маршрут остановлен. ' + interrupted : active ? navigation.message : '';
      if (detail.textContent !== message) detail.textContent = message;
      detail.parentElement.hidden = !message;
    }
    const note = card.querySelector('.map-walk-note');
    if (note) note.hidden = Boolean(interrupted);
    if (action) {
      const crossZoneOnly = action.hasAttribute('data-cross-zone-only');
      const label = active && (navigation.route || interrupted) ? 'Завершить маршрут' :
        active && navigation.watch != null ? 'Отменить поиск' :
        crossZoneOnly ? 'Путь из другой зоны' : 'Маршрут';
      action.querySelector('span').textContent = label;
      action.setAttribute('aria-label', label === 'Маршрут' ? 'Проложить маршрут' : label);
      moved.hidden = !(active && navigation.relocated);
      manualStart.hidden = crossZoneOnly || !(active && navigation.manualStart);
      originLabel.parentElement.hidden = crossZoneOnly || action.hasAttribute('aria-expanded') || !manualStart.hidden;
    }
    renderWalkGuidance(active ? navigation : null);
    if (onward) {
      onward.hidden = !(active && navigation.destination && navigation.arrived);
      if (!onward.hidden) onward.href = '#map/' + state.zone + '/directions/to/' + navigation.destination.id +
        (navigation.animal ? '/animal/' + navigation.animal : '');
    }
    result.toggleAttribute('data-navigating',Boolean(active && navigation.route));
    updateHeadingControl();
    locateButton.setAttribute('aria-busy',String(Boolean(navigation && !navigation.place && navigation.watch != null)));
    updateStatus();
    const mode = !navigation && search.hidden && result.hidden ? state.transfer : '';
    const transfer = parkTransfer(mode,state.zone);
    transferView.update(state.zone,mode,state.transferTarget,state.transferAnimal);
    const route = transfer ? transfer.line?.map(terrainPosition) : navigation?.route;
    const ends = transfer ? transfer.points.map(terrainPosition)
      : route?.length && !navigation.arrived ? (navigation.origin ? [route[0],route.at(-1)] : [route.at(-1)]) : [];
    const badges = ends.map((_,index) => routeMarker(mode === 'bus' ? 'bus' :
      ends.length === 2 && index === 0 ? 'start' : 'finish', transfer?.places[index]));
    focus ||= Boolean(transfer && transferFramed !== mode);
    transferFramed = mode;
    if (landscape) {
      landscape.setNavigation(visitorLocation,route,focus,cameraPadding,{ends,badges,overview:Boolean(transfer)});
    } else if (map && navigationLayer) {
      const minZoom = calibration ? (transfer ? 13 : 14) : -4;
      if (map.getMinZoom() !== minZoom) map.setMinZoom(minZoom);
      navigationLayer.clearLayers();
      const style = {pane:'visitor-navigation',interactive:false,lineJoin:'round',lineCap:'round'};
      if (route?.length > 1) {
        L.polyline(route,{...style,color:'#fff',weight:8}).addTo(navigationLayer);
        L.polyline(route,{...style,color:'#215fce',weight:5}).addTo(navigationLayer);
      }
      for (const [index, point] of ends.entries()) {
        const badge = badges[index];
        const icon = L.divIcon({className:'route-marker-host',html:badge,
          iconSize:[48,48],iconAnchor:[24,badge.dataset.marker === 'start' && badge.tagName !== 'A' ? 24 : 42]});
        L.marker(point,{icon,pane:'visitor-services',interactive:badge.tagName === 'A',keyboard:false}).addTo(navigationLayer);
      }
      if (!ends.length && route?.length) L.circleMarker(route.at(-1),{...style,radius:5,weight:2,color:'#fff',fillColor:'#215fce',fillOpacity:1}).addTo(navigationLayer);
      if (visitorLocation) L.circleMarker(visitorLocation,{...style,radius:7,weight:3,color:'#fff',fillColor:'#2871e2',fillOpacity:1}).addTo(navigationLayer);
      if (focus && (visitorLocation || ends.length)) {
        if (route?.length || ends.length) {
          const pad = cameraPadding();
          const points = [...ends,...(route || [])];
          if (visitorLocation) points.push(visitorLocation);
          map.fitBounds(L.latLngBounds(points),{paddingTopLeft:[pad.left,pad.top],
            paddingBottomRight:[pad.right,pad.bottom],maxZoom:calibration ? 18.5 : 2,animate:false});
        } else framePlace(visitorLocation, Math.max(map.getZoom(),17));
      }
    }
  }

  function releaseLocation(request) {
    if (request?.watch == null) return;
    navigator.geolocation.clearWatch(request.watch);
    request.watch = null;
  }

  function endNavigation() {
    releaseLocation(navigation);
    pauseWalkVoice();
    navigation = null;
    visitorLocation = null;
    updateDirections();
  }

  function walkingAccess(point) {
    const key = placeKey(point);
    const saved = calibration.approaches?.[key];
    const target = saved ? L.latLng(saved) : position(point);
    return target && {
      point:rasterPoint(target), enclosure:saved ? undefined : boundaryData?.enclosures[key],
      saved:Boolean(saved), shuttle:Boolean(point.approach),
    };
  }

  function walkingPlan(place, origin, previous) {
    if (!place || !calibration) return null;
    const shuttle = place.approach ? place : origin?.approach ? origin : null;
    const tail = shuttle && [shuttle.approach.join,
      ...[...shuttle.approach.via,shuttle.geo].map(geo => rasterPoint(terrainPosition(geo)))];
    const finish = walkingAccess(place);
    const start = origin && walkingAccess(origin);
    const {centerX,centerY,scale,angle} = calibration;
    // Only data consumed by routing can invalidate the current walk.
    const key = JSON.stringify([centerX,centerY,scale,angle,
      openGuestPathsForZone(guestData,place.zone).map(path => path.points),tail,start,finish]);
    if (previous?.key === key) return previous;
    const metresPerPixel = planPoint([0,0]).distanceTo(planPoint([1,0]));
    const edges = guestNetwork(guestData,place.zone,tail);
    const join = access => {
      if (!access) return null;
      const match = guestApproach(edges,access,metresPerPixel);
      return match && (!access.shuttle || match.distance * metresPerPixel <= 1) ? match : null;
    };
    return {key,edges,metresPerPixel,finish:join(finish),start:join(start)};
  }

  function walkingProblem({origin,plan}) {
    if (!calibration) return 'Географическая карта ещё не загрузилась.';
    if (origin && !plan?.finish) return walkingMessage.unavailable();
    if (origin && !plan.start) return 'К начальной точке нет подтверждённой гостевой дорожки.';
    return '';
  }

  function showVisitorLocation(current) {
    visitorLocation = current && locationBounds?.contains(current) ? current : null;
  }

  function updateWalk(request, checkOtherZone = false) {
    const {place,origin,fix} = request;
    const crossZone = calibration && origin && !request.destination && origin.zone !== place.zone;
    const problem = crossZone ? '' : walkingProblem(request);
    if (problem) {
      request.route = null;
      request.guidance = null;
      request.arrived = false;
      request.message = problem;
      return false;
    }
    if (!origin && !fix) {
      request.message = 'Определяем ваше местоположение…';
      return false;
    }
    let {plan} = request;
    const pixel = fix && rasterPoint(fix);
    let walk = {status:'unavailable'};
    if (origin && !crossZone) walk = routeBetweenGuestPoints(plan.start,plan.finish,plan.metresPerPixel);
    else if (!origin && plan.finish) walk = guestDirections(plan.edges,pixel,plan.finish,plan.metresPerPixel);
    if (!request.destination && (crossZone || checkOtherZone && (!plan.finish || walk.status === 'outside-network'))) {
      const exitZone = origin?.zone ?? 3-place.zone;
      const exit = visitorPlaces.find(point => point.zone === exitZone && point.id === parkExitIds[exitZone]);
      const exitPlan = walkingPlan(exit,origin);
      const exitWalk = exitPlan?.finish && (origin
        ? exitPlan.start && routeBetweenGuestPoints(exitPlan.start,exitPlan.finish,exitPlan.metresPerPixel)
        : guestDirections(exitPlan.edges,pixel,exitPlan.finish,exitPlan.metresPerPixel));
      if (exitWalk?.points) {
        request.destination = place;
        request.place = exit;
        request.plan = plan = exitPlan;
        walk = exitWalk;
      }
    }
    const focus = Boolean(walk.points && !request.route);
    if (focus) request.interrupted = '';
    request.route = walk.points?.map(planPoint);
    const distanceToExit = request.destination && fix && plan.finish && fix.distanceTo(planPoint(plan.finish.xy));
    request.arrived = walk.status === 'nearby' && (!fix || !request.destination || distanceToExit <= 15);
    const remaining = request.destination ? Math.max(walk.metres,Math.round(distanceToExit || 0)) : walk.metres;
    request.guidance = walk.points && walkingGuidance(walk.points,plan.metresPerPixel,remaining,request.arrived);
    request.message = !request.destination ? walkingMessage[walk.status](walk.metres)
      : request.arrived ? 'Вы у выхода.'
      : walk.points ? 'До выхода · ' + remaining + ' м'
      : walkingMessage[walk.status](walk.metres);
    return focus;
  }

  function currentPlace(point) {
    return point && visitorPlaces.find(candidate => placeKey(candidate) === placeKey(point));
  }

  function animalForPlace(point) {
    if (state.animal || !point || point.service) return state.animal;
    const animals = animalResults(point);
    return animals.length === 1 ? animals[0].slug || '' : '';
  }

  function animalPlaces(slug) {
    return visitorPlaces.filter(point => guide.hasSpecies(point,slug));
  }

  function animalPlace(slug, preferred) {
    const candidates = animalPlaces(slug);
    const selected = candidates.find(point => point.zone === preferred.zone &&
      (point.id === preferred.id || point.legacyId === preferred.id));
    if (selected) return selected;
    const source = window.parkGuideData;
    const canFollow = source.live || (source.speciesLocationsStatus === 'confirmed' &&
      Object.hasOwn(source.speciesLocations ?? {},slug));
    if (!canFollow) return null;
    const positioned = candidates.filter(point => point.geo || position(point));
    const choices = positioned.length ? positioned : candidates;
    return choices.length === 1 ? choices[0] : null;
  }

  function followWalk(request) {
    const previous = request.place;
    const focus = updateWalk(request,Boolean(request.fix));
    if (request.place !== previous) navigate({zone:request.place.zone,id:request.place.id,kind:'all',service:''});
    updateDirections(focus);
    if (request.guidance) speakWalk(request);
    else pauseWalkVoice();
  }

  function refreshNavigation() {
    const request = navigation;
    if (!request) return;
    if (!request.place) {
      showVisitorLocation(request.fix);
      return;
    }
    const previousPlace = request.place;
    const previousTarget = request.destination || previousPlace;
    const target = request.animal ? animalPlace(request.animal,previousTarget) : currentPlace(previousTarget);
    const targetPosition = target && position(target);
    const origin = currentPlace(request.origin);
    if (!targetPosition || (request.origin && !origin)) {
      if (!targetPosition && request.animal) replaceMapHash(placeRoute(target || previousTarget,request.animal));
      endNavigation();
      return;
    }
    const exit = request.destination && target.zone !== previousPlace.zone ? currentPlace(previousPlace) : null;
    const place = exit || target;
    const destination = exit ? target : null;
    const plan = walkingPlan(place,origin,request.plan);
    const changed = plan !== request.plan || placeKey(place) !== placeKey(previousPlace) ||
      Boolean(destination) !== Boolean(request.destination);
    if (request.animal && placeKey(target) !== placeKey(previousTarget) &&
      !(target.zone === previousTarget.zone && target.legacyId === previousTarget.id)) request.relocated = true;
    Object.assign(request,{place,origin,destination,plan});
    showVisitorLocation(request.fix);
    if (changed && (origin || request.fix || request.watch != null)) {
      const hadRoute = Boolean(request.route);
      updateWalk(request,Boolean(request.fix));
      if (hadRoute && !request.route) {
        request.interrupted = request.message;
        pauseWalkVoice();
      }
    }
    if (placeKey(request.place) !== placeKey(previousPlace)) {
      replaceMapHash(placeRoute(request.place,request.destination ? '' : request.animal));
    }
  }

  function findVisitor(place, origin = null, destination = null, animal = '') {
    endNavigation();
    const request = {place,origin,destination,animal,plan:walkingPlan(place,origin),
      message:'Определяем ваше местоположение…',watch:null,fix:null,heard:new Set(),
      voice:Boolean(place && walkVoiceEnabled)};
    navigation = request;
    if (request.voice) routeVoice.unlock().catch(() => {});
    const fail = message => {
      releaseLocation(request);
      request.message = message;
      updateDirections();
    };
    const noLocation = message => {
      request.manualStart = true;
      fail(message);
    };
    if (origin && place) return followWalk(request);
    const problem = walkingProblem(request);
    if (problem) return fail(problem);
    if (!window.isSecureContext || !navigator.geolocation) return noLocation('Геолокация недоступна.');
    try {
      request.watch = navigator.geolocation.watchPosition(reading => {
        if (navigation !== request) return;
        const {coords} = reading;
        if (request.place) {
          request.lastReading = document.hidden ? null : reading;
          headingTracker.updatePosition(reading);
        }
        request.accuracy = coords.accuracy;
        if (coords.accuracy > 60) {
          request.manualStart = true;
          request.guidance = null;
          request.message = 'Сигнал GPS неточный.';
          pauseWalkVoice();
          updateDirections();
          return;
        }
        request.manualStart = false;
        request.fix = L.latLng(coords.latitude,coords.longitude);
        showVisitorLocation(request.fix);
        if (!request.place) {
          releaseLocation(request);
          request.message = visitorLocation ? '' : 'Вы за пределами карты парка.';
          updateDirections(Boolean(visitorLocation));
          return;
        }
        followWalk(request);
      }, error => {
        if (navigation !== request) return;
        if (request.place) {
          request.lastReading = null;
          headingTracker.invalidateLocation(error.code === 1 ? 'Разрешите доступ к геолокации.' : 'Ожидаем сигнал GPS…');
        }
        if (error.code === 1) {
          request.fix = null;
          request.route = null;
          request.guidance = null;
          pauseWalkVoice();
          request.arrived = false;
          visitorLocation = null;
          noLocation('Нет доступа к местоположению.');
        } else {
          request.manualStart = true;
          request.guidance = null;
          request.message = 'Ожидаем сигнал GPS…';
          pauseWalkVoice();
          updateDirections();
        }
      }, {enableHighAccuracy:true,timeout:12000,maximumAge:0});
      updateDirections();
    } catch {
      noLocation('Не удалось определить местоположение.');
    }
  }

  async function addTerrain(mounted) {
    mounted.createPane('visitor-land').style.zIndex = '250';
    const colors = {water:'#86c6c7',stream:'#86c6c7',wood:'#acc798',grass:'#d4e0b5',
      building:'#c99e75',road:'#fff2d8',walk:'#fff6df',fence:'#8e947a'};
    // Reference transform for the bundled terrain in plan coordinates.
    // It displays the background when geographic alignment is unavailable.
    const coordsToLatLng = calibration ? undefined : terrainPosition;
    try {
      const data = await loadMapTerrain();
      if (map !== mounted) return;
      L.geoJSON(data,{pane:'visitor-land',interactive:false,coordsToLatLng,
        filter:f=>Object.hasOwn(colors, f.properties.kind),
        style:f=>({color:colors[f.properties.kind],fillOpacity:1,weight:1.5}),
        attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(mounted);
    } catch {
      if (map !== mounted) return;
      terrainFailed = true;
      updateStatus();
    }
  }

  function mapSpeciesLink(point, slug, caption) {
    const link = document.createElement('a');
    link.href = placeRoute(point,slug);
    link.textContent = caption;
    link.onclick = event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      navigate({zone:point.zone,id:point.id,animal:slug,kind:'all',service:''});
      card.querySelector('h2')?.focus({preventScroll:true});
    };
    return link;
  }

  function renderCard(point) {
    const alternatives = !point && state.animal ? animalPlaces(state.animal) : [];
    const key = placeKey(point);
    if (card.dataset.place !== key) result.scrollTop = 0;
    card.dataset.place = key || '';
    card.replaceChildren();
    card.hidden = !point && !alternatives.length;
    updateSheets();
    if (card.hidden) return;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'map-sheet-close';
    close.innerHTML = '<svg class="p-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
    close.setAttribute('aria-label', 'Закрыть карточку места');
    close.onclick = closePlace;
    const title = document.createElement('h2');
    title.tabIndex = -1;
    if (!point) {
      title.textContent = 'Выберите вольер';
      const header = document.createElement('div');
      header.className = 'map-place-heading';
      header.append(title,close);
      const links = document.createElement('div');
      links.className = 'map-species-places';
      for (const candidate of alternatives) {
        let caption = guide.zones[candidate.zone].name + ' · ' + guide.locationLabel(candidate);
        const evidence = guide.locationEvidence(candidate,state.animal);
        if (evidence) caption += ' · ' + guide.evidenceLabels[evidence].toLocaleLowerCase('ru');
        if (!position(candidate)) caption += ' · Только зона';
        links.append(mapSpeciesLink(candidate,state.animal,caption));
      }
      card.append(header,links);
      return;
    }
    const animal = state.animal ? animalInfo(state.animal)
      : placeTrigger?.zone === point.zone && placeTrigger.id === point.id ? placeTrigger.animal : null;
    title.textContent = animal?.name || point.name;
    const detail = document.createElement('p');
    const zone = guide.zones[point.zone].name;
    const location = guide.locationLabel(point);
    const hasPosition = Boolean(position(point));
    const showLocation = (hasPosition && hasAnimals(point) && location !== title.textContent) ||
      (state.animal && animalPlaces(state.animal).length > 1) ||
      (!hasAnimals(point) && location !== point.name);
    detail.textContent = point.detail || (showLocation ? zone + ' · ' + location : zone);
    const publication = window.parkGuideData;
    if (state.animal) {
      const evidence = guide.locationEvidence(point,state.animal);
      const currentLocations = publication.speciesLocations;
      const published = Object.hasOwn(currentLocations ?? {},state.animal);
      if (evidence) detail.textContent += ' · ' + guide.evidenceLabels[evidence].toLocaleLowerCase('ru');
      else if (published && publication.speciesLocationsStatus === 'last-saved') detail.textContent += ' · сохранённое место';
      else if ((currentLocations && !published) || publication.speciesLocationsStatus === 'expired') detail.textContent += ' · по схеме парка';
    }
    const header = document.createElement('div');
    header.className = 'map-place-heading';
    const words = document.createElement('div');
    words.append(title, detail);
    const residents = animalResults(point);
    const individual = residents.length === 1 && residents[0].name === point.name;
    const portrait = animal?.photo || residents[0]?.photo;
    if (portrait) header.append(residentPortrait(portrait));
    header.append(words,close);
    card.append(header);
    if (!hasPosition) {
      const note = document.createElement('p');
      note.className = 'map-zone-note';
      note.textContent = 'Известна зона. Точное место пока не подтверждено.';
      card.append(note);
    }
    const actions = document.createElement('div');
    actions.className = 'guide-card-actions map-directions';
    const listenHost = document.createElement('div');
    listenHost.className = 'map-listen';
    listenHost.hidden = true;
    actions.append(listenHost);
    card.append(actions);
    const narration = document.createElement('div');
    narration.className = 'guide-card-transcript';
    const audioGuide = window.parkAudioGuide;
    if (audioGuide) {
      const story = animal?.slug && !point.audioStory ? animal.slug : audioGuide.keyForPlace(point);
      audioGuide.addToCard([story], narration, {listenHost});
      const transcript = narration.querySelector('details');
      const listen = listenHost.querySelector('button');
      if (transcript && listen) {
        listen.addEventListener('click', () => {
          if (!listen.hasAttribute('data-playing')) transcript.open = true;
        }, {capture:true});
      }
    }
    // A shared enclosure may have one eligible resident (e.g. caracal and serval).
    // An explicit choice always takes priority, including a species without AR.
    const selectedSlug = animalForPlace(point);
    const encounters = (selectedSlug ? [selectedSlug] : residents.map(resident => resident.slug))
      .map(guide.arEncounter).filter(Boolean);
    const arLink = encounters.length === 1 ? document.createElement('a') : null;
    if (arLink) {
      arLink.className = 'map-encounter';
      arLink.href = encounters[0].href;
      arLink.textContent = encounters[0].label;
      if (!hasPosition) actions.prepend(arLink);
    }
    const canWalkInZone = hasPosition && openGuestPathsForZone(guestData,point.zone).length > 0;
    const message = document.createElement('p');
    message.className = 'map-walk-status';
    message.setAttribute('role','status');
    const estimate = document.createElement('span');
    estimate.className = 'map-walk-estimate';
    estimate.hidden = true;
    const walkingSummary = document.createElement('div');
    walkingSummary.className = 'map-walk-summary';
    walkingSummary.hidden = true;
    walkingSummary.append(message,estimate);
    if (hasPosition && !canWalkInZone) {
      const note = document.createElement('p');
      note.className = 'map-walk-note';
      note.textContent = guestData
        ? 'Место показано на схеме. В этой зоне пока нет подтверждённых гостевых дорожек.'
        : 'Место показано на схеме. Данные о гостевых дорожках недоступны.';
      actions.append(note);
    }
    const canWalkToTransfer = hasPosition && openGuestPathsForZone(guestData,3 - point.zone).length > 0;
    if (canWalkInZone || canWalkToTransfer) {
      const action = document.createElement('button');
      action.className = 'map-walk-button';
      action.type = 'button';
      action.toggleAttribute('data-cross-zone-only',!canWalkInZone);
      action.innerHTML = '<svg class="p-icon" viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-route"/></svg><span></span>';
      const selectedAnimal = animalForPlace(point);
      action.onclick = () => {
        if (placeKey(navigation?.place) === placeKey(point) && (navigation.watch != null || navigation.route || navigation.interrupted)) endNavigation();
        else if (action.hasAttribute('data-cross-zone-only')) {
          // There is no guest footpath network in the destination zone yet.
          // Start with the current-zone transfer route instead of attempting a
          // walking search that can only end in the "no confirmed path" error.
          const originZone = 3 - point.zone;
          replaceMapHash('#map/' + originZone + '/directions/to/' + point.id +
            (selectedAnimal ? '/animal/' + selectedAnimal : ''));
        } else findVisitor(point,routeOrigin,null,selectedAnimal);
      };
      let animalChoices;
      const selectableAnimals = residents.filter(resident => resident.slug);
      if (!selectedAnimal && !point.service && selectableAnimals.length > 1) {
        animalChoices = document.createElement('div');
        animalChoices.id = 'map-route-animals';
        animalChoices.setAttribute('role','group');
        animalChoices.setAttribute('aria-label','Выберите животное');
        animalChoices.hidden = true;
        action.setAttribute('aria-controls',animalChoices.id);
        action.setAttribute('aria-expanded','false');
        action.onclick = () => {
          animalChoices.hidden = !animalChoices.hidden;
          action.setAttribute('aria-expanded',String(!animalChoices.hidden));
          if (!animalChoices.hidden) animalChoices.firstElementChild?.focus({preventScroll:true});
        };
        for (const {slug,name} of selectableAnimals) {
          const choice = document.createElement('button');
          choice.type = 'button';
          choice.textContent = name;
          choice.onclick = () => {
            navigate({zone:point.zone,id:point.id,animal:slug});
            card.querySelector('.map-walk-button')?.focus({preventScroll:true});
          };
          animalChoices.append(choice);
        }
      }
      const origin = document.createElement('button');
      origin.className = 'map-walk-origin';
      origin.type = 'button';
      origin.innerHTML = '<span>Откуда</span><strong></strong><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
      origin.onclick = openOriginPicker;
      const guidance = document.createElement('div');
      guidance.className = 'map-walk-guidance';
      guidance.hidden = true;
      guidance.innerHTML = `
        <div class="map-walk-instruction">
          <svg class="p-icon map-walk-arrow" viewBox="0 0 24 24" aria-hidden="true">
            <path class="map-turn-right" d="M5 19v-5a5 5 0 0 1 5-5h10m-5-5 5 5-5 5"/>
            <path class="map-turn-left" d="M19 19v-5a5 5 0 0 0-5-5H4m5-5L4 9l5 5"/>
            <path class="map-go-straight" d="M12 20V4m-6 6 6-6 6 6"/>
          </svg>
          <p class="map-walk-cue" aria-live="polite"></p>
        </div>
        <button type="button" class="map-walk-voice" aria-pressed="false">
          <svg class="p-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zm12 0a4 4 0 0 1 0 6m2-9a8 8 0 0 1 0 12"/></svg>
          Голос
        </button>
        <p class="map-walk-voice-error" role="status" hidden>Не удалось включить голос.</p>
        <details hidden><summary>Все повороты</summary><ol></ol></details>`;
      guidance.querySelector('.map-walk-voice').onclick = () => {
        const request = navigation;
        if (!request?.guidance) return;
        walkVoiceEnabled = request.voice = !request.voice;
        request.voiceError = false;
        renderWalkGuidance(request);
        if (request.voice) speakWalk(request,true);
        else pauseWalkVoice();
      };
      const moved = document.createElement('p');
      moved.className = 'map-walk-moved';
      moved.setAttribute('role','status');
      moved.textContent = 'Животное переместилось в другой вольер.';
      moved.hidden = true;
      const manualStart = document.createElement('button');
      manualStart.type = 'button';
      manualStart.className = 'map-manual-start';
      manualStart.textContent = 'Указать точку старта';
      manualStart.hidden = true;
      manualStart.onclick = openOriginPicker;
      const onward = document.createElement('a');
      onward.className = 'map-walk-onward';
      onward.textContent = 'Автобус или машина';
      onward.hidden = true;
      listenHost.before(action);
      actions.append(origin,walkingSummary,guidance,moved,manualStart,onward);
      if (animalChoices) actions.append(animalChoices);
    } else if (hasPosition) actions.append(walkingSummary);
    if (!hasPosition && listenHost.hidden && !arLink) actions.remove();
    if (narration.hasChildNodes()) card.append(narration);
    if (hasPosition && arLink) card.append(arLink);
    if (point.approximate) {
      const note = document.createElement('small');
      note.textContent = 'Примерное место по схеме парка.';
      card.append(note);
    }
    if (boundaryData?.schematic?.includes(key) || boundaryData?.segments?.[key]) {
      const note = document.createElement('small');
      note.textContent = boundaryData.enclosures[key] ? 'Примерная граница ограды.' : 'На карте показана часть ограды.';
      card.append(note);
    }

    function profileLink(slug, caption) {
      const link = document.createElement('a');
      link.href = 'index.html#' + (slug === 'kapibara' ? 'animal' : 'species/' + encodeURIComponent(slug));
      link.className = 'resident-profile';
      link.textContent = caption;
      return link;
    }
    const profile = animal ? !animal.mapOnly && animal.slug : individual && !residents[0].mapOnly && residents[0].slug;
    if (profile) card.append(profileLink(profile, 'Карточка животного →'));
    if (!animal && residents.length && !individual) {
      const list = document.createElement('div');
      list.className = 'map-residents';
      for (const {slug, name, photo, mapOnly} of residents) {
        const resident = document.createElement('div');
        resident.className = 'map-resident';
        if (photo) resident.append(residentPortrait(photo));
        if (slug && !mapOnly) resident.append(profileLink(slug, name + ' →'));
        else if (slug) {
          const link = mapSpeciesLink(point,slug,name + ' на карте →');
          link.className = 'resident-profile';
          resident.append(link);
        }
        else resident.append(document.createTextNode(name));
        list.append(resident);
      }
      card.append(list);
    }
  }

  function residentPortrait(src) {
    const image = new Image(46, 46);
    image.className = 'map-place-portrait';
    image.alt = '';
    image.decoding = 'async';
    image.onerror = () => image.remove();
    image.src = src;
    return image;
  }

  function saveView() {
    if (drawing || !mapReady || !document.getElementById('map').classList.contains('current')) return;
    const { lat, lng } = map.getCenter();
    const view = { zone: state.zone, id: state.id, geographic: Boolean(calibration), lat, lng, zoom: map.getZoom(), framing };
    views.set(state.zone, view);
    history.replaceState({ ...history.state, parkMapView: view }, '');
  }

  // The overlay, markers and camera use different units. Keep the calibration intact
  // and frame confirmed places in the part of the viewport available to the visitor.
  function frameZone() {
    framing = 'zone';
    const rim = 23; // Half of a 44 px touch target, including its border.
    const paths = zoneGeometry().paths;
    const walk = focusedWalk(paths);
    const extent = L.latLngBounds(walk ? [...walk.line,...walk.landmarks] :
      [...local().map(position).filter(Boolean), ...paths.flatMap(path => path.line)]);
    for (const item of walk ? [] : local()) {
      const ring = boundary(item);
      if (ring) extent.extend(L.latLngBounds(ring));
    }
    const pad = cameraPadding();
    map.fitBounds(extent, { paddingTopLeft: [pad.left + rim, pad.top + rim],
      paddingBottomRight: [pad.right + rim, pad.bottom + rim], maxZoom: calibration ? 17 : 2, animate: false });
  }

  function focusedWalk(paths) {
    if (state.id || state.kind !== 'all') return null;
    const id = new URLSearchParams(location.search).get('walk');
    const path = paths.find(path => path.id === id);
    if (!path) return null;
    const fromNightWorld = id === 'night-birds-otter';
    const continuation = fromNightWorld && paths.find(p=>p.id === 'bird-bank-connection' && p.status === 'open');
    const segments = continuation ? [path.id,continuation.id] : [path.id];
    const line = continuation ? path.line.concat(continuation.line.slice(1)) : path.line;
    const landmarksByWalk = {
      'night-birds-otter':['night-world','bird-row','38'],
      'bird-bank-connection':['cafe-13','38','36'],
      'island-west-bank-walk':['cafe-12','32']
    };
    const landmarkIds = landmarksByWalk[id] || [];
    return {id,line,segments,landmarkIds,landmarks:local().filter(item=>landmarkIds.includes(item.id)).map(position).filter(Boolean)};
  }

  function cameraPadding() {
    const box = surface.getBoundingClientRect();
    const head = toolbar.getBoundingClientRect();
    const dock = document.querySelector('.app-rail').getBoundingClientRect();
    const pad = {top: Math.max(16, head.bottom-box.top+10), bottom: Math.max(24,box.bottom-dock.top+10), left:22, right:22};
    const overlay = [result, summary, transferPanel].find(panel => !panel.hidden);
    if (overlay) {
      const panel = overlay.getBoundingClientRect();
      if (panel.width < box.width*.56 && panel.left < box.left+40) pad.left = panel.right-box.left+20;
      else pad.bottom = Math.max(pad.bottom, box.bottom-panel.top+12);
    }
    if (state.transfer) {
      pad.left = Math.max(84,pad.left);
      pad.right = Math.max(84,pad.right);
      pad.top += 52;
      pad.bottom += 18;
    }
    pad.bottom = Math.min(pad.bottom,Math.max(0,box.height-pad.top-62));
    return pad;
  }

  function frameCategory() {
    const points = local().filter(visible).map(position).filter(Boolean);
    if (!points.length) { frameZone(); return; }
    framing = 'category';
    const pad = cameraPadding();
    map.fitBounds(L.latLngBounds(points), {paddingTopLeft:[pad.left+15,pad.top+15],
      paddingBottomRight:[pad.right+15,pad.bottom+15],maxZoom:calibration ? 18 : 1,animate:false});
  }

  function framePlace(point, zoom, mode = 'place') {
    framing = mode;
    const rect = surface.getBoundingClientRect();
    const pad = cameraPadding();
    const anchor = L.point((pad.left + rect.width - pad.right)/2, (pad.top + rect.height - pad.bottom)/2);
    const center = map.unproject(map.project(point, zoom).add(map.getSize().divideBy(2)).subtract(anchor), zoom);
    map.setView(center, zoom, { animate: false });
  }

  function keepSelectedMarkerVisible() {
    if (result.hidden || navigation?.route) return;
    const place = selectedPlace();
    const point = place && position(place);
    if (!point) return;
    const pad = cameraPadding();
    if (landscape) {
      landscape.keepMarkerVisible(point, pad);
      return;
    }
    if (!mapReady) return;
    const pixel = map.latLngToContainerPoint(point);
    const size = map.getSize();
    if (pixel.x >= pad.left + markerRadius && pixel.x <= size.x - pad.right - markerRadius &&
        pixel.y >= pad.top + markerRadius && pixel.y <= size.y - pad.bottom - markerRadius) return;
    drawing = true;
    framePlace(point, map.getZoom());
    drawing = false;
    saveView();
  }

  function zoomSelectedPlace(event) {
    if (framing !== 'place' || result.hidden) return;
    const button = event.target.closest('.leaflet-control-zoom-in,.leaflet-control-zoom-out');
    const selected = selectedPlace();
    const point = selected && position(selected);
    if (!button || !point) return;

    // Capture the toolbar click before Leaflet can zoom about the viewport center.
    // A visitor who has panned the map keeps Leaflet's usual free camera instead.
    event.preventDefault();
    event.stopPropagation();
    if (button.getAttribute('aria-disabled') === 'true') return;
    const direction = button.classList.contains('leaflet-control-zoom-in') ? 1 : -1;
    const delta = direction * map.options.zoomDelta * (event.shiftKey ? 3 : 1);
    const zoom = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + delta));
    drawing = true;
    framePlace(point, zoom);
    drawing = false;
    saveView();
    if (event.screenX > 0 && event.screenY > 0) surface.focus({ preventScroll: true });
  }

  function restoreCamera(point) {
    const previous = history.state?.parkMapView;
    const saved = previous?.zone === state.zone ? previous : views.get(state.zone);
    if (saved?.geographic === Boolean(calibration) && [saved.lat, saved.lng, saved.zoom].every(Number.isFinite)) {
      if (point && (saved.id !== state.id || saved.framing === 'place')) {
        framePlace(point, saved.zoom);
      } else if (saved.framing === 'zone' || !point && saved.framing === 'entrance') {
        frameZone();
      } else {
        framing = 'free';
        const center = L.latLng(saved.lat, saved.lng);
        if (!mapReady || !map.getCenter().equals(center) || map.getZoom() !== saved.zoom)
          map.setView(center, saved.zoom, { animate: false });
      }
    } else if (point) {
      framePlace(point, calibration ? 17 : 0);
    } else {
      frameZone();
    }
  }

  function labelTarget(element, point, picked, activate) {
    element.dataset.placeId = point.id;
    const observation = guide.observationAt(point);
    element.setAttribute('aria-label', label(point) + (observation ? ' · ' + guide.evidenceLabels[observation] : ''));
    element.setAttribute('aria-pressed', String(picked));
    element.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      activate(event);
    });
  }

  function layoutServices() {
    layoutCafeGroups();
    const services = [];
    const otherTargets = [];
    const occupied = [];
    for (const [id, marker] of markers) {
      const element = marker.getElement();
      if (!element) continue;
      if (local().find(point => point.id === id)?.service === 'Кафе') {
        // Cafe markers stay on their published positions, including at close zoom.
        element.classList.remove('service-offset');
        element.style.removeProperty('--service-shift-x');
        element.style.removeProperty('--service-shift-y');
        if (element.style.display !== 'none') occupied.push(map.latLngToContainerPoint(marker.getLatLng()));
        continue;
      }
      const anchor = map.latLngToContainerPoint(marker.getLatLng());
      if (marker.options.pane === 'visitor-services') services.push({ id, anchor, element });
      else otherTargets.push(anchor);
    }
    // Fixed cafe/group targets reserve their real screen area before other services.
    // The selected movable service gets the closest available offset and a leader.
    services.sort((a, b) => Number(b.id === state.id) - Number(a.id === state.id));
    const size = map.getSize();
    const overlaps = (a, b, distance) => Math.abs(a.x - b.x) < distance && Math.abs(a.y - b.y) < distance;
    for (const { anchor, element } of services) {
      const shift = serviceOffsets.find(offset => {
        const center = anchor.add(offset);
        if (occupied.some(target => overlaps(target, center, serviceGap))) return false;
        if (!offset.x && !offset.y) return true;
        return center.x >= markerRadius && center.y >= markerRadius &&
          center.x <= size.x - markerRadius && center.y <= size.y - markerRadius &&
          !otherTargets.some(target => overlaps(target, center, markerRadius + 1));
      }) || serviceOffsets[0];
      occupied.push(anchor.add(shift));
      element.classList.toggle('service-offset', Boolean(shift.x || shift.y));
      element.style.setProperty('--service-shift-x', `${shift.x}px`);
      element.style.setProperty('--service-shift-y', `${shift.y}px`);
      element.style.setProperty('--service-line-length', `${Math.hypot(shift.x, shift.y)}px`);
      element.style.setProperty('--service-line-angle', `${Math.atan2(-shift.y, -shift.x)}rad`);
    }
  }

  function layoutCafeGroups() {
    cafeGroups.clear();
    // Leaflet emits zoom/move while setView is rebuilding marker elements. A final
    // layout after draw covers those not mounted yet; never style a detached pin.
    const cafes = local().filter(point => point.service === 'Кафе' && markers.get(point.id)?.getElement());
    const anchors = new Map(cafes.map(point => [point.id, map.latLngToContainerPoint(markers.get(point.id).getLatLng())]));
    for (const point of cafes) {
      const element = markers.get(point.id).getElement();
      element.style.display = '';
      element.replaceChildren(guide.markerFace(point));
      element.removeAttribute('data-cafe-group');
      element.setAttribute('aria-label', label(point));
      element.title = label(point);
    }
    if (!calibration || map.getZoom() >= 18.5) return;
    const pending = new Set(cafes);
    while (pending.size) {
      const first = pending.values().next().value;
      const group = [first];
      pending.delete(first);
      for (let i = 0; i < group.length; i++) {
        for (const candidate of pending) {
          if (anchors.get(group[i].id).distanceTo(anchors.get(candidate.id)) < markerSize) {
            group.push(candidate);
            pending.delete(candidate);
          }
        }
      }
      if (group.length < 2) continue;
      const representative = group.find(point => point.id === state.id) || first;
      for (const point of group) {
        if (point !== representative) markers.get(point.id).getElement().style.display = 'none';
      }
      const element = markers.get(representative.id).getElement();
      cafeGroups.set(representative.id, group);
      element.dataset.cafeGroup = group.map(point => point.id).join(' ');
      const name = `Точки питания рядом: ${group.length}. Выбрать кафе`;
      element.setAttribute('aria-label', name);
      element.title = name;
      const badge = element.firstElementChild;
      badge.style.position = 'relative';
      const count = document.createElement('small');
      count.textContent = String(group.length);
      count.setAttribute('aria-hidden', 'true');
      Object.assign(count.style, { position:'absolute', right:'-5px', bottom:'-4px', minWidth:'17px',
        height:'17px', borderRadius:'9px', background:'#354f3d', color:'#fff7e8',
        font:'700 11px/17px sans-serif', textAlign:'center' });
      badge.append(count);
    }
  }

  function activateMarker(point, event) {
    const group = cafeGroups.get(point.id);
    if (group) hitChooser.showGroup(group, markers.get(point.id).getElement());
    else hitChooser.activate(point, event);
  }

  function mapOutline(id, ring, options) {
    const outline = L.polygon(ring, options);
    mapOutlineLayers.set(state.zone + '/' + id, outline);
    return outline;
  }

  function draw() {
    const point = selectedPlace();
    const {paths,fenceSections,contours} = zoneGeometry();
    drawing = true;
    map.invalidateSize({ pan: false });
    hitChooser.dismiss();
    mapOutlineLayers.clear();
    layer.clearLayers();
    for (const path of paths) {
      const options = {interactive:false,lineCap:'round',lineJoin:'round',pane:'visitor-paths'};
      L.polyline(path.line,{...options,className:'guest-route-edge',color:'#fff7dc',weight:7}).addTo(layer);
      L.polyline(path.line,{...options,className:'guest-route-line',color:'#11605e',weight:4,dashArray:'8 5'}).addTo(layer);
    }
    markers.clear();
    const matches = local().filter(visible);
    const marked = new Set(matches.filter(position).map(item => item.id));
    for (const line of fenceSections) {
      L.polyline(line,{pane:'visitor-areas',color:'#816c50',weight:2,interactive:false}).addTo(layer);
    }
    for (const contour of contours) {
      if (!marked.has(contour.id)) {
        mapOutline(contour.id, contour.ring, {pane:'visitor-areas',className:'place-area',interactive:false}).addTo(layer);
      }
    }
    for (const roof of guide.surveyBuildings.filter(b=>b.zone===state.zone && !b.base)) {
      const destination = matches.find(item=>item.id===roof.place);
      const ring = roof.ring.map(([x,y])=>calibration
        ? projection.crs.pointToLatLng(projection.toWorld(calibration,x,y),16) : L.latLng(-y,x));
      const outline = L.polygon(ring,{pane:'visitor-areas',interactive:Boolean(destination),
        color:'#97664b',fillColor:'#cf926d',fillOpacity:0.8,weight:1});
      if (destination) outline.on('click',()=>openPlace(destination.id));
      outline.addTo(layer);
    }
    picker.replaceChildren(new Option('Выберите место', ''));
    const groups = new Map();
    for (const item of matches) {
      const ll = position(item);
      const groupLabel = item.service || 'Животные';
      if (!groups.has(groupLabel)) {
        const group = document.createElement('optgroup');
        group.label = groupLabel;
        groups.set(groupLabel, group);
        picker.append(group);
      }
      groups.get(groupLabel).append(new Option(label(item) + (ll ? '' : ' · без отметки'), item.id));
      if (!ll) continue;

      const picked = item === point;
      const ring = visualBoundary(item);
      if (ring) {
        if(!attached(item)){
          mapOutline(item.id, ring, {pane:'visitor-areas',className:'place-area',interactive:false}).addTo(layer);
        }else{
          const area = mapOutline(item.id, ring, {
            pane: 'visitor-areas', className: 'place-area' + (picked ? ' picked' : ''), smoothFactor: 0, bubblingMouseEvents: false
          });
          const open = () => openPlace(item.id);
          area.on('add', () => {
            const element = area.getElement();
            element.setAttribute('tabindex', '0');
            element.setAttribute('role', 'button');
            labelTarget(element, item, picked, open);
          }).on('click', open).on('dblclick', L.DomEvent.stopPropagation).addTo(layer);
        }
      }
      const face = guide.markerFace(item);
      const observation = guide.observationAt(item);
      const icon = L.divIcon({
        className: 'place-marker ' + (item.service ? 'service' : 'place-point') + (picked ? ' picked' : '') +
          (observation ? ' observed-' + observation : ''),
        html: face, iconSize: [markerSize, markerSize], iconAnchor: [markerRadius, markerRadius]
      });
      const marker = L.marker(ll, {
        icon, pane: item.service ? 'visitor-services' : 'markerPane',
        title: label(item), keyboard: true, autoPanOnFocus: false, zIndexOffset: picked ? 1000 : 0
      });
      marker.on('add', () => {
        labelTarget(marker.getElement(), item, picked, event => activateMarker(item, event));
      }).addTo(layer);
      marker.on('click', event => activateMarker(item, event.originalEvent));
      marker.on('dblclick', L.DomEvent.stopPropagation);
      markers.set(item.id, marker);
    }
    if (point && !visible(point)) picker.append(new Option(label(point), point.id));
    picker.value = point?.id || '';
    picker.disabled = picker.options.length === 1;
    picker.parentElement.hidden = true;
    filterHint.hidden = state.kind === 'all' || Boolean(point) || matches.some(item=>position(item));
    filterHint.textContent = filterHint.hidden ? '' : matches.length
      ? 'Для этих мест пока нет отметок на карте. Они доступны в списке.'
      : 'В списке этой зоны таких мест нет.';
    updateStatus();
    renderCard(point);
    if (!point && state.service) frameCategory();
    else if (!point && flatZoneFocus !== zoneFocus) frameZone();
    else restoreCamera(point && position(point));
    flatZoneFocus = zoneFocus;
    layoutServices();
    mapReady = true;
    drawing = false;
    saveView();
    renderHeading();
  }

  function mount() {
    map = L.map(surface, {
      crs: calibration ? L.CRS.EPSG3857 : L.CRS.Simple,
      minZoom: calibration ? 14 : -4, maxZoom: calibration ? 19 : 2,
      zoomSnap: 0.125, zoomDelta: calibration ? 1 : 0.5, trackResize: false,
      attributionControl: true, zoomControl: false, zoomAnimation: false
    });
    map.createPane('visitor-areas').style.zIndex = '620';
    map.createPane('visitor-paths').style.zIndex = '410';
    map.createPane('visitor-services').style.zIndex = '630';
    map.createPane('visitor-navigation').style.zIndex = '615';
    map.createPane('visitor-heading').style.zIndex = '625';
    map.attributionControl?.setPrefix(false).setPosition('bottomleft');
    const zoomControl = L.control.zoom({ position: 'bottomright', zoomInTitle: 'Увеличить', zoomOutTitle: 'Уменьшить' }).addTo(map);
    zoomControl.getContainer().addEventListener('click', zoomSelectedPlace, true);
    const mounted = map;
    requestAnimationFrame(() => { if (map === mounted) addTerrain(mounted); });
    layer = L.layerGroup().addTo(map);
    navigationLayer = L.layerGroup().addTo(map);
    hitChooser = guide.bindMarkerHitChooser({
      container: host, markers,
      pointFor: id => local().find(point => point.id === id),
      open: point => openPlace(point.id),
      onVisibilityChange: visible => { choosing = visible; updateSheets(); }
    });
    map.on('movestart', () => {
      if (!drawing) framing = 'free';
      hitChooser.dismiss();
    });
    map.on('moveend', saveView);
    map.on('moveend zoomend', layoutServices);
    map.on('click', () => hitChooser.dismiss());
  }

  function removeFlatMap() {
    if (!map) return;
    hitChooser?.destroy();
    map.remove();
    map = hitChooser = flatHeading = null;
    mapReady = terrainFailed = false;
  }

  function prepareLandscape() {
    if (!preferLandscape || landscape || landscapeFailed || !window.createParkLandscape) return;
    try {
      landscape = window.createParkLandscape(surface,openPlace,() => {
        landscape = null;
        landscapeFailed = true;
        show();
      },terrainUrl,showSurface);
    } catch {
      surface.replaceChildren();
      surface.classList.remove('maplibregl-map');
      landscapeFailed = true;
    }
  }

  function show() {
    if (!dataReady) return;
    if (!document.getElementById('map').classList.contains('current')) return;
    const next = parseRoute();
    const destinationChanged = state.zone !== next.zone || state.id !== next.id;
    const keepsDestination = placeKey(navigation?.place) === next.zone + '/' + next.id &&
      (!next.animal || navigation.animal === next.animal);
    if ((destinationChanged || state.animal !== next.animal) && !keepsDestination) routeOrigin = null;
    if (navigation?.place ? !keepsDestination : state.zone !== next.zone) endNavigation();
    if (searchOpen && (next.transfer || (destinationChanged && (next.id || originSearch)))) setSearch(false);
    Object.assign(state, next);
    if (searchOpen) searchAnimals();
    try { localStorage.setItem('park-map-zone', String(state.zone)); } catch {}
    zoneButtons.forEach(button => {
      button.setAttribute('aria-pressed', String(Number(button.dataset.zone) === state.zone));
    });
    searchToggle.toggleAttribute('data-filtered', Boolean(state.service) || state.kind === 'animals');
    if (calibration === undefined) {
      refreshAlignment();
      return;
    }
    headingButton.disabled = !calibration;
    const geometry = zoneGeometry();
    const {paths} = geometry;
    const walk = focusedWalk(paths);
    legend.querySelector('[data-all-walks]').hidden = !walk;
    legend.querySelector('[data-plan]').hidden = !paths.some(p => p.status === 'mapped');
    legend.querySelector('[data-all-walks]').href = '?view=3d#map/'+state.zone;
    legend.querySelector('[data-open]').hidden = !paths.some(p => p.status === 'open');
    legend.querySelector('[data-missing]').hidden = paths.length > 0;
    if (calibration) {
      prepareLandscape();
      if (landscape) {
        const items = local().filter(visible);
        picker.replaceChildren(new Option('Выберите место',''));
        items.forEach(item => picker.add(new Option(label(item),item.id)));
        picker.value = next.id;
        picker.disabled = !items.length;
        filterHint.hidden = !!items.length;
        filterHint.textContent = 'В этой зоне таких мест нет.';
        renderCard(selectedPlace());
        landscape.update({cameraPadding,items,geometry,walk,selected:next.id,zone:next.zone,zoneFocus,
          position,alignment:calibration,filter:next.kind+'/'+next.service,overview:Boolean(next.transfer)});
        updateDirections();
        renderHeading();
        return;
      }
    } else if (landscape) {
      landscape.destroy();
      landscape = null;
    }
    if (!map) mount();
    updateStatus();
    draw();
    if (surface.hasAttribute('aria-busy')) showSurface();
    updateDirections();
  }

  function refreshAlignment(publicationChanged = false) {
    if (!dataReady) return;
    const source = window.parkGuideData.current;
    const initial = calibration === undefined;
    if (!initial && !publicationChanged && (source !== null || (!map && !landscape))) return;
    if (refreshing) {
      if (publicationChanged) refreshing.then(() => refreshAlignment(true));
      return;
    }
    refreshing = loadMapData(source, {preferSaved:initial && !publicationChanged}).then(({alignment:next, boundaries, paths}) => {
      if (source !== window.parkGuideData.current) return;
      const recovered = next && !calibration;
      const alignmentChanged = next && (recovered || ['revision', 'centerX', 'centerY', 'scale', 'angle']
        .some(key => next[key] !== calibration[key]));
      const boundariesChanged = boundaries && boundaries.revision !== boundaryData?.revision;
      const pathsChanged = (paths?.revision ?? null) !== (guestData?.revision ?? null);
      if (!initial && !publicationChanged && !alignmentChanged && !boundariesChanged && !pathsChanged) return;
      if (publicationChanged) {
        visitorPlaces = mapPlaces(source);
        routeOrigin = currentPlace(routeOrigin) || null;
      }
      guestData = paths;
      if (initial || publicationChanged || alignmentChanged) {
        calibration = next;
        locationBounds = next && L.latLngBounds([[0,0],[width,0],[width,height],[0,height]].map(planPoint)).pad(0.35);
      }
      if (initial || publicationChanged || boundariesChanged) {
        if (boundaryData !== boundaries) {
          cancelOutlineRequest();
          visualOutlines = null;
        }
        boundaryData = boundaries;
        boundarySource = source;
      }
      geometryByZone.clear();
      refreshNavigation();
      if (recovered) removeFlatMap();
      show();
      refreshEnclosureOutlines();
    }).finally(() => { refreshing = null; });
  }

  new ResizeObserver(() => {
    if (!mapReady || !surface.clientWidth || !surface.clientHeight) return;
    const size = L.point(surface.clientWidth, surface.clientHeight);
    if (map.getSize().equals(size)) return;
    drawing = true;
    map.invalidateSize({ animate: false });
    if (framing === 'zone') frameZone();
    else if (framing === 'category') frameCategory();
    else if (framing === 'place') {
      const selected = selectedPlace();
      if (selected && position(selected)) framePlace(position(selected), map.getZoom());
    }
    drawing = false;
    saveView();
  }).observe(surface);

  const cardLayout = new ResizeObserver(keepSelectedMarkerVisible);
  cardLayout.observe(result);
  cardLayout.observe(toolbar);
  new ResizeObserver(() => {
    if (transferPanel.hidden) return;
    transferFramed = '';
    updateDirections();
  }).observe(transferPanel);

  document.addEventListener('conceptscreen', event => {
    if (event.detail === 'map') {
      if (map || landscape) refreshAlignment();
      show();
      refreshEnclosureOutlines();
    }
    else setSearch(false);
  });
  document.addEventListener('parkcatalogready', () => {
    if (searchOpen || state.id) show();
  });
  document.addEventListener('parkmapresidentsready',refreshPlaces);
  window.addEventListener('online',guide.loadMapResidents);
  guide.loadMapResidents();
  document.addEventListener('parkcataloguechanged', refreshEnclosureOutlines);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && navigation) navigation.lastReading = null;
    refreshEnclosureOutlines();
  });
  window.addEventListener('focus', () => {
    refreshAlignment();
    refreshEnclosureOutlines();
  });
  window.addEventListener('pagehide', () => {
    headingTracker.stop();
    endNavigation();
    cancelOutlineRequest();
  });
  window.addEventListener('online', () => {
    if (map) updateStatus();
    refreshAlignment();
    refreshEnclosureOutlines();
  });
  window.addEventListener('offline', () => {
    if (map) updateStatus();
    refreshEnclosureOutlines();
  });
  setInterval(refreshEnclosureOutlines, 60000);
  picker.replaceChildren(new Option('Загружаем места…', ''));
  picker.disabled = true;
  listButton.onclick = () => setSearch(true);
  locateButton.onclick = () => {
    if (navigation && !navigation.place && navigation.watch != null) endNavigation();
    else findVisitor();
  };
  headingButton.onclick = () => {
    syncHeadingLocation();
    headingTracker.toggle();
    headingTracker.updatePosition(navigation?.lastReading);
  };
  summary.querySelector('.category-clear').onclick = () => openDirectory('service');
  categoryBack.onclick = () => openDirectory('service');
  zoneButtons.forEach(button => {
    button.disabled = false;
    button.onclick = () => {
      const zone = Number(button.dataset.zone);
      if (zone === state.zone && navigation?.route) {
        updateDirections(true);
        return;
      }
      if (searchOpen) setSearch(false);
      zoneFocus += 1;
      navigate({zone,id:'',kind:'all',service:''});
    };
  });
  picker.onchange = () => {
    if (picker.value) openPlace(picker.value, 'picker');
    else navigate({ id: '' });
  };
  searchToggle.onclick = () => {
    if (searchOpen && !choosing && !isFilterView()) closeSearch();
    else if (!result.hidden && history.state?.mapFromSearch) history.back();
    else openDirectory('all');
  };
  filterToggle.onclick = () => searchOpen && isFilterView() ? closeSearch() : openDirectory('service');
  closeSearchButton.onclick = closeSearch;
  host.addEventListener('keydown', event => {
    if (event.key === 'Tab' && !search.hidden && isFilterView()) {
      const controls = [closeSearchButton, filterBulk, ...filterRows.querySelectorAll('.map-filter-row:not([hidden]) input'), moreFilters];
      const next = controls.indexOf(document.activeElement) + (event.shiftKey ? -1 : 1);
      if (next < 0 || next >= controls.length || !controls.includes(document.activeElement)) {
        event.preventDefault();
        (event.shiftKey ? controls.at(-1) : controls[0]).focus();
      }
      return;
    }
    if (event.key !== 'Escape') return;
    if (choosing) hitChooser.dismiss();
    else if (searchOpen) closeSearch();
    else if (!result.hidden) closePlace();
    else if (!transferPanel.hidden) {
      navigate({});
      transferView.focusTrigger();
    }
    else return;
    event.stopPropagation();
  });
  function startMap(source) {
    if (source === false) {
      landscape?.destroy();
      landscape = null;
      status.textContent = 'Данные карты временно недоступны.';
      status.hidden = false;
      return;
    }
    visitorPlaces = mapPlaces(source);
    dataReady = true;
    searchToggle.disabled = false;
    filterToggle.disabled = false;
    show();
    if (history.state?.mapSearch) restoreSearch();
    else if (!state.id && !state.service && state.kind !== 'all') setSearch(true);
  }
  function refreshPlaces() {
    if (!dataReady) return;
    visitorPlaces = mapPlaces(window.parkGuideData.current);
    routeOrigin = currentPlace(routeOrigin) || null;
    refreshNavigation();
    transferFramed = '';
    show();
  }
  watchTransport(refreshPlaces);
  document.addEventListener('parkspecieslocationschanged',refreshPlaces);
  prepareLandscape();
  window.parkGuideData.ready.then(startMap);
  window.parkGuideData.subscribe(source => {
    refreshEnclosureOutlines();
    if (!dataReady) startMap(source);
    else if (source !== false) refreshAlignment(true);
  });
})();
