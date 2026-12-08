(() => {
  const parkMonth = new Intl.DateTimeFormat('en', {timeZone:'Europe/Minsk', month:'numeric'});
  const hourMs = 60 * 60 * 1000;
  let timer;
  function updateSeason() {
    clearTimeout(timer);
    const now = Date.now();
    const month = Number(parkMonth.format(now));
    const winter = month === 12 || month <= 2;
    document.documentElement.classList.toggle('winter-mascots', winter);
    for (const source of document.querySelectorAll('source[data-winter-mascot]')) {
      source.media = winter ? 'all' : 'not all';
    }
    // Recheck on the hour so an open screen also changes at Minsk midnight.
    if (!document.hidden) timer = setTimeout(updateSeason, hourMs - now % hourMs);
  }
  updateSeason();
  document.addEventListener('DOMContentLoaded', updateSeason, {once:true});
  window.addEventListener('pageshow', updateSeason);
  document.addEventListener('visibilitychange', updateSeason);
})();
if (/^#map(?:\/|$)/.test(location.hash) || new URLSearchParams(location.search).get('layout') === 'map') {
  window.parkGuideHistory.replaceDocument('map.html' + location.search + (location.hash || '#map/1'));
}
if (location.hash === '#directions') window.parkGuideHistory.replaceDocument('map.html#map/1/directions');
