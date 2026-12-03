(() => {
  const entryParam = 'tab-entry';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  function clearEntry() {
    root.style.removeProperty('--tab-from');
  }

  const url = new URL(location.href);
  const entry = url.searchParams.get(entryParam);
  if (entry !== null) {
    url.searchParams.delete(entryParam);
    history.replaceState(history.state, '', url);
    if (!reduce.matches && /^[0-3]{2}$/.test(entry) && entry[0] !== entry[1]) {
      root.style.setProperty('--tab-from', entry[0]);
      window.parkGuideStartTabMotion = () => {
        // Let the new document paint the dock before releasing its transition.
        requestAnimationFrame(() => requestAnimationFrame(clearEntry));
      };
    }
  }

  document.addEventListener('click', event => {
    if (reduce.matches || event.defaultPrevented || event.button !== 0 ||
        event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = event.target.closest('.slide-tabs > a[href]');
    if (!link || link.target || link.hasAttribute('download')) return;
    const target = new URL(link.href);
    if (target.origin !== location.origin ||
        (target.pathname === location.pathname && target.search === location.search)) return;
    const tabs = [...link.parentElement.querySelectorAll(':scope > :is(a,button)')];
    const from = tabs.findIndex(tab => tab.getAttribute('aria-current') === 'page');
    const to = tabs.indexOf(link);
    if (from < 0 || from === to) return;
    event.preventDefault();
    target.searchParams.set(entryParam, String(from) + to);
    location.assign(target.href);
  });
  window.addEventListener('pageshow', event => { if (event.persisted) clearEntry(); });
})();
