(() => {
  const viewport = document.getElementById('home-animal-gallery');
  const section = viewport.closest('section');
  const track = viewport.firstElementChild;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const pixelsPerSecond = 24;
  const photoPreloadDistance = 600;
  const shortCaptions = new Map([
    ['Карликовая домашняя свинья (минипиг)', 'Минипиг'],
    ['Водяной Буйвол (Азиатский)', 'Водяной буйвол'],
    ['Дикая смеющаяся горлица', 'Смеющаяся горлица'],
    ['Синий Ушастый Фазан', 'Ушастый фазан'],
    ['Розовощекие неразлучники', 'Розовощёкий неразлучник'],
    ['Ожереловый попугай Кра́мера', 'Попугай Кра́мера'],
    ['Вьетнамская веслобрюхая свинья', 'Вьетнамская свинья'],
    ['Гигантская летучая лисица (Калонг)', 'Калонг'],
    ['Большой рыжий кенгуру', 'Рыжий кенгуру'],
    ['Двухцветная белка (двухцветная ратуфа)', 'Двухцветная белка'],
    ['Бельгийская голубая порода (Блан-Блю-Бельж)', 'Бельгийская голубая'],
  ]);
  // Warm photos well before they enter the clipped, moving strip.
  const nearbyPhotos = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting) preloadPhoto(target);
    }
  }, {root:viewport, rootMargin:`0px ${photoPreloadDistance}px`}) : null;
  const seed = [...track.children];
  const featuredSlugs = seed.map(card => card.hash === '#animal' ? 'kapibara' : card.hash.slice(9));
  const photoClasses = new Map(seed.map((card, index) => [featuredSlugs[index],card.className]));
  let cards = seed;
  let copies = [];
  let animation;
  let distance = 0;
  let startAt = 0;
  let browsingWithKeyboard = false;
  let inView = !('IntersectionObserver' in window);
  let rendered;

  function preloadPhoto(image) {
    image.loading = 'eager';
    nearbyPhotos?.unobserve(image);
  }

  function watchPhoto(card) {
    const image = card.querySelector('img');
    if (nearbyPhotos) nearbyPhotos.observe(image);
    else preloadPhoto(image);
  }

  function makeCard(animal) {
    const card = document.createElement('a');
    const image = new Image();
    const caption = document.createElement('strong');
    card.href = animal.slug === 'kapibara' && !window.parkGuideData.live
      ? '#animal' : '#species/' + encodeURIComponent(animal.slug);
    card.className = photoClasses.get(animal.slug) || '';
    card.title = animal.name;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.src = animal.thumbnail;
    caption.textContent = shortCaptions.get(animal.name) ?? animal.name;
    if (caption.textContent !== animal.name) {
      const nameIncludesCaption = animal.name.toLowerCase().includes(caption.textContent.toLowerCase());
      const accessibleName = nameIncludesCaption ? animal.name : `${caption.textContent} — ${animal.name}`;
      card.setAttribute('aria-label', accessibleName);
    }
    card.append(image, caption);
    return card;
  }

  function visibleCard(preferOriginal = false) {
    const {left, right} = viewport.getBoundingClientRect();
    const visible = [...track.children].filter(card => {
      const bounds = card.getBoundingClientRect();
      return bounds.left < right && bounds.right > left + bounds.width / 2;
    });
    return (preferOriginal && visible.find(card => !copies.includes(card))) || visible[0];
  }

  function syncPlayback() {
    if (!animation) return;
    if (inView && !document.hidden) animation.play();
    else animation.pause();
  }

  function resizeMarquee() {
    if (!copies.length || !viewport.clientWidth) return;
    const stride = cards[1].getBoundingClientRect().left - cards[0].getBoundingClientRect().left;
    if (stride <= 0) return;
    const length = stride * cards.length;
    if (animation && Math.abs(length - distance) < .1) return;
    // At the wrap the visible copies are replaced by originals on the far end of the track.
    // Warm their preceding cards too, because those enter before the observer can look ahead.
    const tailCount = copies.length + Math.ceil(photoPreloadDistance / stride);
    for (const card of cards.slice(-tailCount)) preloadPhoto(card.querySelector('img'));
    const phase = animation?.effect.getComputedTiming().progress ??
      (1 - ((copies.length * stride + startAt) % length) / length);
    animation?.cancel();
    distance = length;
    const duration = distance / pixelsPerSecond * 1000;
    animation = track.animate([{transform:`translateX(${-distance}px)`},{transform:'translateX(0)'}], {
      duration, iterations:Infinity, easing:'linear',
    });
    animation.pause();
    animation.currentTime = duration * (phase % 1);
    syncPlayback();
  }

  function stopMarquee() {
    animation?.cancel();
    animation = undefined;
    for (const copy of copies) {
      nearbyPhotos?.unobserve(copy.querySelector('img'));
      copy.remove();
    }
    copies = [];
    viewport.classList.remove('is-playing');
  }

  function updateMode(preferred) {
    const playing = !reducedMotion.matches && !browsingWithKeyboard &&
      cards.length >= 4 && typeof track.animate === 'function';
    if (playing && !copies.length) {
      startAt = preferred?.offsetLeft ?? viewport.scrollLeft;
      viewport.scrollLeft = 0;
      // Only a viewport-sized tail is repeated at the start of the loop.
      copies = cards.slice(-5).map(card => {
        const copy = card.cloneNode(true);
        copy.tabIndex = -1;
        copy.setAttribute('aria-hidden','true');
        return copy;
      });
      track.prepend(...copies);
      copies.forEach(watchPhoto);
      viewport.classList.add('is-playing');
    } else if (!playing && copies.length) {
      const selected = preferred || visibleCard(true);
      const offset = selected && !preferred
        ? selected.getBoundingClientRect().left - viewport.getBoundingClientRect().left - viewport.clientLeft : 0;
      stopMarquee();
      const original = cards.find(card => card.hash === selected?.hash);
      viewport.scrollLeft = (original?.offsetLeft || 0) - offset;
    }
    if (playing) resizeMarquee();
  }

  function renderCatalogue(event) {
    const animals = event.detail;
    if (!Array.isArray(animals)) return;
    const bySlug = new Map(animals.filter(animal => animal.slug && animal.name && animal.thumbnail)
      .map(animal => [animal.slug, animal]));
    const ordered = [...new Set([...featuredSlugs, ...bySlug.keys()])].map(slug => bySlug.get(slug)).filter(Boolean);
    const signature = JSON.stringify([window.parkGuideData.live, ordered.map(({slug,name,thumbnail}) => [slug,name,thumbnail])]);
    if (signature === rendered) return;
    rendered = signature;
    const focused = cards.includes(document.activeElement) ? document.activeElement.hash : undefined;
    const hadKeyboardFocus = browsingWithKeyboard && focused;
    const href = focused || visibleCard()?.hash;
    stopMarquee();
    nearbyPhotos?.disconnect();
    cards = ordered.map(makeCard);
    cards.forEach((card, index) => card.classList.toggle('z-gallery-tilt',index % 2 === 1));
    track.replaceChildren(...cards);
    cards.forEach(watchPhoto);
    section.hidden = !cards.length;
    const previous = cards.find(card => card.hash === href);
    browsingWithKeyboard = Boolean(hadKeyboardFocus && previous);
    viewport.scrollLeft = previous?.offsetLeft || 0;
    updateMode(previous);
    if (focused && previous) previous.focus({preventScroll:true});
  }

  section.querySelector('.z-gallery-skip')?.addEventListener('click', event => {
    const homeTab = document.querySelector('.z-dock a[href="#park"]');
    if (!homeTab) return;
    event.preventDefault();
    homeTab.focus();
  });
  viewport.addEventListener('focusin', event => {
    if (!copies.length || !event.target.matches('a:focus-visible')) return;
    browsingWithKeyboard = true;
    updateMode(event.target);
  });
  viewport.addEventListener('focusout', event => {
    if (!browsingWithKeyboard || viewport.contains(event.relatedTarget)) return;
    browsingWithKeyboard = false;
    updateMode();
  });
  viewport.addEventListener('error', event => {
    if (event.target instanceof HTMLImageElement) event.target.classList.add('is-unavailable');
  }, true);
  viewport.addEventListener('load', event => {
    if (event.target instanceof HTMLImageElement) event.target.classList.remove('is-unavailable');
  }, true);
  seed.forEach(watchPhoto);
  reducedMotion.addEventListener('change', () => updateMode());
  document.addEventListener('visibilitychange', syncPlayback);
  document.addEventListener('parkcatalogready', renderCatalogue);
  if ('ResizeObserver' in window) new ResizeObserver(resizeMarquee).observe(viewport);
  else window.addEventListener('resize',resizeMarquee);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => { inView = entry.isIntersecting; syncPlayback(); }).observe(viewport);
  }
})();
