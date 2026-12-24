(() => {
  const section = document.getElementById('animals');
  const grid = section.querySelector('.animalgrid');
  const search = document.getElementById('animalSearch');
  const searchPanel=document.getElementById('animalSearchPanel');
  const searchToggle=document.getElementById('catalog-search-toggle');
  const empty = document.getElementById('animalEmpty');
  const classes = document.getElementById('animalClasses');
  const speciesScreen = document.getElementById('species');
  const capybaraScreen = document.getElementById('animal');
  const capybaraFallback = {
    description:document.getElementById('capybara-description').textContent.trim(),
    habitat:document.getElementById('capybara-habitat').textContent.trim(),
  };
  const groupOrder = ['Млекопитающие','Птицы','Другие'];
  const groupLabels = {'Все':'Все виды','Другие':'Другие виды'};
  const featuredSlugs = ['evropeyskaya-lan','enot-poloskun','filin','kapibara','karakal','zubr','koshachiy-lemur','edipov-tamarin'];
  const raccoonName = 'Енот-полоскун';
  function setEncounterLink(id, slug) {
    const link = document.getElementById(id);
    const encounter = window.parkGuide.arEncounter(slug);
    link.hidden = !encounter;
    if (!encounter) return;
    link.href = encounter.href;
    link.querySelector('span').textContent = encounter.label;
  }
  setEncounterLink('capybara-ar', 'kapibara');
  const groupOfCategory = new Map([
    ...['Млекопитающие','Парнокопытные','Парнокопытное','Приматы','Грызуны','Хищные'].map(name=>[name,'Млекопитающие']),
    ...['Другие птицы','Хищные птицы','Экзотические птицы'].map(name=>[name,'Птицы'])
  ]);
  const normalize = text => text.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/g,' ').trim();
  const bySlug = new Map();
  const zonesBySpecies = new Map();
  const list = window.createParkCatalogWindow(grid, makeCard);
  let catalogRequest;
  let catalogueLoaded = false;
  let facts, factsRequest;
  let localAlignment, alignmentRequest;
  window.parkGuide.speciesName=slug=>bySlug.get(slug)?.name;
  window.parkGuide.speciesPhoto=slug=>bySlug.get(slug)?.thumbnail;
  let entries = [...grid.querySelectorAll('.animalcard')].map(fallbackCard => {
    const category = fallbackCard.querySelector('small')?.textContent || '';
    const group = groupOfCategory.get(category) || 'Другие';
    return {fallbackCard, group, route:fallbackCard.dataset.go, text:normalize(fallbackCard.textContent + ' ' + group)};
  });
  let matches = [];
  let selectedGroup = 'Все';
  let returnCard = '';
  let returnScroll;
  let focusPending = false;

  // Keep filters on the catalogue's own history entry. A new visit starts clean,
  // while Back (including after a detail/map reload) restores this exact visit.
  function saveSelection() {
    if (!section.classList.contains('current')) return;
    history.replaceState({...history.state,catalogState:{query:search.value,group:selectedGroup,card:returnCard,scrollTop:returnScroll}},'');
  }
  function restoreSelection() {
    const state=history.state?.catalogState;
    search.value=typeof state?.query==='string'?state.query:'';
    const routeGroup = groupOrder.find(group => location.hash === '#animals/' + encodeURIComponent(group));
    selectedGroup=state ? (groupOrder.includes(state.group) ? state.group : 'Все') : (routeGroup || 'Все');
    returnCard=typeof state?.card==='string'?state.card:'';
    returnScroll=returnCard && Number.isFinite(state?.scrollTop)?state.scrollTop:undefined;
    searchPanel.hidden=!search.value;
    searchToggle.setAttribute('aria-expanded',String(!searchPanel.hidden));
  }
  function restoreFocus() {
    if (!focusPending || !section.classList.contains('current')) return;
    const index = returnCard ? matches.findIndex(entry => entry.route === returnCard) : -1;
    if (returnCard && index < 0 && !catalogueLoaded && catalogRequest) return;
    focusPending=false;
    if (index >= 0) list.focus(index, returnScroll);
    else document.getElementById('catalog-title').focus({preventScroll:true});
  }

  function updateGroups() {
    const groups=groupOrder.filter(group=>entries.some(entry=>entry.group===group));
    if(bySlug.size && !groups.includes(selectedGroup)) selectedGroup='Все';
    classes.replaceChildren(...['Все',...groups].map(group=>{
      const control=document.createElement('button');
      control.type='button';control.textContent=groupLabels[group] || group;
      control.dataset.group=group;control.setAttribute('aria-controls',grid.id);
      return control;
    }));
    classes.hidden=groups.length<2;
  }
  function filter() {
    const words = normalize(search.value).split(' ').filter(Boolean);
    const filtered = Boolean(words.length) || selectedGroup !== 'Все';
    matches = entries.filter(({text, group}) =>
      (selectedGroup === 'Все' || group === selectedGroup) && words.every(word => text.includes(word)));
    for(const button of classes.children)button.setAttribute('aria-pressed',String(button.dataset.group===selectedGroup));
    empty.hidden = matches.length > 0;
    document.getElementById('catalog-count').textContent=(filtered?'Найдено: ':'В каталоге: ')+matches.length;
    section.classList.toggle('catalog-filtered',filtered);
    list.setItems(matches);
  }
  function applyFilter() {
    returnCard = '';
    returnScroll = undefined;
    focusPending = false;
    filter();
    saveSelection();
  }
  classes.addEventListener('click',event=>{
    const button=event.target.closest('button[data-group]');
    if(!button)return;
    selectedGroup=button.dataset.group;
    applyFilter();
  });
  grid.addEventListener('click',event=>{
    const card=event.target.closest('.animalcard[data-go]');
    if(card){
      returnCard=card.dataset.go;
      returnScroll=window.scrollY;
      saveSelection();
    }
  });
  const detailEntry = () => bySlug.get(location.hash.slice('#species/'.length));
  const cleanText = value => typeof value === 'string' ? value.trim() : '';

  function writeFacts(prefix, entry, fallback = {}) {
    const stored = entry && facts && Object.hasOwn(facts, entry.slug) ? facts[entry.slug] : {};
    const description = document.getElementById(prefix + '-description');
    description.textContent = cleanText(entry?.description) || cleanText(stored.description) || fallback.description || '';
    description.hidden = !description.textContent;
    let hasFacts = prefix === 'capybara'; // The capybara card always includes its local body-mass fact.
    for (const field of ['habitat','diet']) {
      const value = document.getElementById(prefix + '-' + field);
      value.textContent = cleanText(stored[field]) || fallback[field] || '';
      value.parentElement.hidden = !value.textContent;
      hasFacts ||= Boolean(value.textContent);
    }
    document.getElementById(prefix + '-facts').hidden = !hasFacts;
  }

  function showCapybaraFacts() {
    if (window.parkGuideData.live) return;
    writeFacts('capybara', bySlug.get('kapibara') || {slug:'kapibara'}, capybaraFallback);
    loadSpeciesFacts();
  }

  function loadSpeciesFacts() {
    if (facts || factsRequest || location.protocol === 'file:') return;
    factsRequest = fetch('species-facts.json').then(response => {
      if (!response.ok) throw Error('Species facts unavailable');
      return response.json();
    }).then(data => {
      if (!data || typeof data !== 'object' || Array.isArray(data) || !Object.keys(data).length ||
        !Object.values(data).every(row => cleanText(row?.description))) throw Error('Invalid species facts');
      facts = data;
      if (speciesScreen.classList.contains('current')) writeFacts('species', detailEntry());
      if (capybaraScreen.classList.contains('current')) showCapybaraFacts();
    }).catch(() => {}).finally(() => { factsRequest = null; });
  }

  function detail(loading = false) {
    const entry = detailEntry();
    const photo = document.getElementById('species-photo');
    setEncounterLink('species-ar', entry?.slug);
    document.getElementById('species-name').textContent = entry?.name || (loading ? 'Загружаем карточку…' : 'Карточка недоступна');
    if (entry) document.title = entry.name + ' · Парк животных';
    document.getElementById('species-group').textContent = entry?.category || '';
    document.getElementById('species-latin').textContent = entry?.scientific || '';
    document.getElementById('species-latin').hidden=!entry?.scientific;
    writeFacts('species', entry);
    if (entry) loadSpeciesFacts();
    const narration = document.getElementById('species-audio');
    const listenHost = document.getElementById('species-listen');
    narration.replaceChildren();
    listenHost.replaceChildren();
    listenHost.hidden = true;
    if (entry) window.parkAudioGuide?.addToCard([entry.slug], narration, {listenHost});
    renderLocations(entry);
    photo.hidden = !entry?.thumbnail;
    if(entry?.thumbnail){
      const portrait = photo.firstElementChild || new Image();
      portrait.onerror = () => { photo.hidden = true; portrait.remove(); };
      if(portrait.getAttribute('src') !== entry.thumbnail) portrait.src = entry.thumbnail;
      if(!portrait.parentElement){portrait.alt = ''; photo.append(portrait);}
    }
  }

  // The legacy x/y fields describe a different plan. Only promise a map point
  // when the current projection can actually render it.
  function hasMapPoint(place) {
    if (place.plan || place.raster) return true;
    const source = window.parkGuideData;
    const alignment = source.live ? source.current.mapAlignment : localAlignment;
    if (!alignment && !source.live && !alignmentRequest && location.protocol !== 'file:') {
      alignmentRequest = source.load('map-alignment.json').then(data => {
        localAlignment = data;
        if (speciesScreen.classList.contains('current')) renderLocations(detailEntry());
      }).catch(() => { alignmentRequest = null; });
    }
    const corrected = alignment?.animalPositions?.[place.zone + '/' + place.id];
    return Boolean(alignment && place.geo)
      || (Array.isArray(corrected) && corrected.length === 2 && corrected.every(Number.isFinite));
  }

  function renderLocations(entry) {
    const mapLink=document.getElementById('species-place');
    const guide = window.parkGuide;
    const locations=guide.places.filter(p=>entry && p.species?.includes(entry.slug));
    const singlePlace = locations.length === 1 ? locations[0] : null;
    const placeNote=document.getElementById('species-location');
    const source = window.parkGuideData;
    const published = source.speciesLocations;
    const partial = entry && Object.hasOwn(source.observedSpeciesLocations ?? {},entry.slug);
    const fromParkPlan = entry && !partial && ((published && !Object.hasOwn(published,entry.slug)) || source.speciesLocationsStatus === 'expired');
    const lastSaved = entry && Object.hasOwn(published ?? {},entry.slug) && source.speciesLocationsStatus === 'last-saved';
    const noPosition = entry && Array.isArray(published?.[entry.slug]) && !published[entry.slug].length;
    if (singlePlace) {
      const evidence = guide.locationEvidence(singlePlace,entry.slug);
      placeNote.textContent = guide.zones[singlePlace.zone].name;
      if (evidence) placeNote.textContent += ' · ' + guide.evidenceLabels[evidence].toLocaleLowerCase('ru');
      else if (fromParkPlan) placeNote.textContent += ' · по схеме парка';
      else if (lastSaved) placeNote.textContent += ' · сохранённое место';
      const positioned = hasMapPoint(singlePlace);
      if (!positioned) placeNote.textContent += ' · точное место уточняется';
      mapLink.querySelector('span').textContent = positioned ? 'На карте' : 'Показать зону';
    } else placeNote.textContent = locations.length
      ? (fromParkPlan ? 'Места по схеме парка' : lastSaved ? 'Последние сохранённые места' : 'Места на карте парка')
      : noPosition ? 'Место на карте уточняется.' : '';
    placeNote.hidden=!placeNote.textContent;
    const group=document.getElementById('other-enclosures');
    const focused = document.activeElement;
    const focusedRoute = (focused === mapLink || group?.contains(focused)) && focused.dataset.go;
    group?.remove();
    mapLink.hidden = !singlePlace;
    const actions = [];
    if (singlePlace) {
      mapLink.dataset.go = `map/${singlePlace.zone}/${singlePlace.id}/animal/${entry.slug}`;
      actions.push(mapLink);
    } else delete mapLink.dataset.go;
    if(locations.length>1){
      const list=document.createElement('div');list.id='other-enclosures';
      for(const p of locations){
        const link=document.createElement('button');link.className='p-link';link.type='button';
        const zone = guide.zones[p.zone].name;
        const landmark = p.name !== entry.name ? p.name : guide.locationLabel(p);
        link.textContent=zone+' · '+landmark+'\u00a0→';
        const evidence = guide.locationEvidence(p,entry.slug);
        if (evidence) {
          const caption = document.createElement('small');
          caption.dataset.locationEvidence = evidence;
          caption.textContent = guide.evidenceLabels[evidence];
          link.append(caption);
        }
        link.dataset.go=`map/${p.zone}/${p.id}/animal/${entry.slug}`;list.append(link);
        actions.push(link);
      }
      mapLink.parentElement.after(list);
    }
    if (focusedRoute) {
      const replacement = actions.find(action => action.dataset.go === focusedRoute);
      (replacement || document.getElementById('species-name')).focus({preventScroll:true});
    }
  }
  function indexAnimal(animal) {
    const {category, name, slug, scientific, description} = animal;
    const group = groupOfCategory.get(category) || 'Другие';
    const label = category === 'Парнокопытное' ? 'Парнокопытные' : category;
    const summary = typeof description === 'string' ? description.split(/(?<=[.!?])\s/)[0] : '';
    const route = slug === 'kapibara' && !window.parkGuideData.live ? 'animal' : 'species/' + slug;
    const text = normalize([label,name,summary,category,group,scientific].join(' '));
    return {animal, group, route, text};
  }

  function makeCard({fallbackCard, animal, route}) {
    if (fallbackCard) return fallbackCard;
    const button = document.createElement('button');
    button.type='button';button.className='animalcard';
    button.dataset.go=route;
    const photoFrame = document.createElement('span');
    photoFrame.className = 'catalog-card-photo';
    if(animal.thumbnail){
      const photo=document.createElement('img');photo.loading='lazy';photo.decoding='async';photo.alt='';
      photo.onerror = () => photo.remove();
      photo.src=animal.thumbnail;
      photoFrame.append(photo);
    }
    const copy=document.createElement('span');copy.className='catalog-card-copy';
    const name=document.createElement('b');
    name.textContent=animal.name;
    copy.append(name);
    const zones = zonesBySpecies.get(animal.slug);
    if (zones?.size) {
      const location = document.createElement('small');
      location.textContent = zones.size > 1 ? 'Обе зоны' : [...zones][0];
      copy.append(location);
    }
    button.append(photoFrame, copy);
    return button;
  }
  search.addEventListener('input',applyFilter);
  searchToggle.addEventListener('click',()=>{
    searchPanel.hidden=!searchPanel.hidden;
    searchToggle.setAttribute('aria-expanded',String(!searchPanel.hidden));
    if(!searchPanel.hidden)search.focus();
  });
  document.getElementById('animalReset').onclick=()=>{
    search.value='';selectedGroup='Все';applyFilter();
    searchPanel.hidden=false;searchToggle.setAttribute('aria-expanded','true');search.focus();
  };
  if(location.hash==='#animals')restoreSelection();
  updateGroups();
  filter();
  function indexLocations() {
    zonesBySpecies.clear();
    const guide = window.parkGuide;
    for (const place of guide.places) {
      if (!place.geo && !place.plan && !Number.isFinite(place.x)) continue;
      for (const slug of place.species || []) {
        if (!zonesBySpecies.has(slug)) zonesBySpecies.set(slug,new Set());
        zonesBySpecies.get(slug).add(guide.zones[place.zone].name);
      }
    }
  }

  function applyCatalogue(data) {
    bySlug.clear();
    indexLocations();
    for (const entry of data) {
      // Some park exports title-case the second half of a hyphenated species.
      const sameSpecies = entry.slug === 'enot-poloskun' && normalize(entry.name) === normalize(raccoonName);
      bySlug.set(entry.slug, sameSpecies ? {...entry, name:raccoonName} : entry);
    }
    const rest = [...bySlug.values()].filter(entry => !featuredSlugs.includes(entry.slug))
      .sort((a,b) => a.name.localeCompare(b.name,'ru'));
    entries = [...featuredSlugs.map(slug => bySlug.get(slug)).filter(Boolean), ...rest].map(indexAnimal);
    catalogueLoaded = true;
    document.getElementById('catalog-source-error').hidden = Boolean(data.length);
    updateGroups();
    filter();
    restoreFocus();
    if (speciesScreen.classList.contains('current')) detail();
    if (capybaraScreen.classList.contains('current')) showCapybaraFacts();
    document.dispatchEvent(new CustomEvent('parkcatalogready',{detail:[...bySlug.values()]}));
  }
  async function loadCatalog() {
    try {
      const published = window.parkGuideData;
      const loaded = await published.load('catalogue.json');
      const data = published.current === false ? [] : published.current?.animals ?? loaded;
      if (!Array.isArray(data) || !data.length) throw Error('Empty catalogue');
      applyCatalogue(data);
    } catch {
      if (window.parkGuideData.current === false) applyCatalogue([]);
      else if (speciesScreen.classList.contains('current')) detail();
      catalogRequest = null;
    }
    if (section.classList.contains('current')) restoreFocus();
  }
  window.parkGuideData.subscribe(source => {
    if (source) applyCatalogue(source.animals);
    else if (source === false) applyCatalogue([]);
    else catalogRequest = loadCatalog();
  });
  document.addEventListener('parkcataloguechanged', () => { catalogRequest = loadCatalog(); });
  document.addEventListener('parkspecieslocationschanged', () => {
    if (!catalogueLoaded) return;
    indexLocations();
    if (section.classList.contains('current')) filter();
    if (speciesScreen.classList.contains('current')) renderLocations(detailEntry());
  });
  window.addEventListener('online', () => {
    if (speciesScreen.classList.contains('current') && detailEntry()) {
      loadSpeciesFacts();
      renderLocations(detailEntry());
    }
    if (capybaraScreen.classList.contains('current')) showCapybaraFacts();
  });
  document.addEventListener('conceptscreen', event => {
    const screen = event.detail;
    if (screen !== 'animals') {
      focusPending = false;
      list.hide();
    }
    if (!['park','animals','species','animal','map','feed'].includes(screen)) return;
    const canLoad = location.protocol !== 'file:';
    if (screen === 'species') {
      detail(canLoad && !bySlug.size);
      requestAnimationFrame(()=>{
        if(speciesScreen.classList.contains('current'))document.getElementById('species-name').focus({preventScroll:true});
      });
    }
    if (screen === 'animal') showCapybaraFacts();
    if (screen === 'animals') {
      restoreSelection();
      filter();
      list.show();
      focusPending=true;
      requestAnimationFrame(restoreFocus);
    }
    if (canLoad && !catalogRequest) catalogRequest = loadCatalog();
  });
})();
