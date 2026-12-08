(() => {
  const screens = [...document.querySelectorAll('main > .screen')];
  const dock = document.querySelector('.z-dock');
  const tabs = [...dock.querySelectorAll('a')];
  function syncDockHeight() {
    document.documentElement.style.setProperty('--guide-dock-rendered-height', `${dock.getBoundingClientRect().height}px`);
  }
  syncDockHeight();
  if ('ResizeObserver' in window) new ResizeObserver(syncDockHeight).observe(dock, {box:'border-box'});
  const tabByScreen = {species:'animals', animal:'animals', audio:'park',
    visit:'park', tours:'park', feed:'park', visitor:'park', 'sign-in':'profile', tickets:'profile'};
  const visitor = document.getElementById('visitor');
  const visitorHeading = visitor.querySelector('h1');
  const visitorOverview = visitor.querySelector('.visit-guide-list');
  const visitorTopic = visitor.querySelector('.visit-topic');
  const overviewTitle = visitorHeading.textContent;
  const visitTopics = new Map([...visitor.querySelectorAll('details[data-visit-topic]')].map(detail => {
    const summary = detail.querySelector('summary');
    return [detail.dataset.visitTopic, {detail, content:summary.nextElementSibling, title:summary.textContent.trim()}];
  }));
  let activeTopic;

  function showVisitorTopic(topic) {
    const next = visitTopics.get(topic);
    if (next === activeTopic) return;
    if (activeTopic) activeTopic.detail.append(activeTopic.content);
    if (next) visitorTopic.append(next.content);
    visitorOverview.hidden = Boolean(next);
    visitorTopic.hidden = !next;
    visitorHeading.textContent = next?.title ?? overviewTitle;
    activeTopic = next;
  }

  window.showGuideScreen = (route, subsection) => {
    const active = screens.find(screen => screen.id === route) || screens[0];
    if (active === visitor) showVisitorTopic(subsection);
    for (const screen of screens) screen.classList.toggle('current',screen === active);
    document.body.classList.toggle('guide-home-current',active.id === 'park');
    document.body.classList.toggle('guide-header-hidden',active.id === 'visit' || active.id === 'profile');
    const hash = '#' + (tabByScreen[active.id] || active.id);
    const next = tabs.find(link => link.hash === hash);
    const previous = dock.querySelector('[aria-current="page"]');
    if (previous !== next) {
      previous?.removeAttribute('aria-current');
      next?.setAttribute('aria-current','page');
      dock.style.setProperty('--tabs-target',tabs.indexOf(next));
    }
    return active;
  };
  const [route, subsection] = location.hash.slice(1).split('/');
  if (route !== 'map' && route !== 'directions') {
    window.showGuideScreen(route, subsection);
    window.parkGuideStartTabMotion?.();
  }
})();
