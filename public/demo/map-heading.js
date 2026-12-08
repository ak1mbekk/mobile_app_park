const radians = Math.PI / 180;
const wrap = angle => (angle + 360) % 360;
const compassLifetime = 4500;
const movementLifetime = 8000;

export function phoneHeading(event, screenAngle = 0) {
  const {webkitCompassHeading,webkitCompassAccuracy,alpha,beta,gamma} = event;
  if (Number.isFinite(webkitCompassHeading) && webkitCompassHeading >= 0 &&
      (!Number.isFinite(webkitCompassAccuracy) || webkitCompassAccuracy >= 0 && webkitCompassAccuracy <= 35)) {
    return wrap(webkitCompassHeading + screenAngle);
  }
  if (!(event.absolute || event.type === 'deviceorientationabsolute') ||
      ![alpha,beta,gamma].every(Number.isFinite)) return null;

  // Project the top edge of the displayed screen onto the east–north plane.
  const a = alpha*radians, b = beta*radians, g = gamma*radians, s = screenAngle*radians;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  const cg = Math.cos(g), sg = Math.sin(g);
  const x = Math.sin(s), y = Math.cos(s);
  let east = (ca*cg-sa*sb*sg)*x - sa*cb*y;
  let north = (sa*cg+ca*sb*sg)*x + ca*cb*y;
  // When the top edge points almost straight up, use the back camera's direction.
  if (Math.hypot(east,north) < .35) {
    east = -(ca*sg+sa*sb*cg);
    north = -(sa*sg-ca*sb*cg);
  }
  return Math.hypot(east,north) < .3 ? null : wrap(Math.atan2(east,north)/radians);
}

export function movementHeading(first, second) {
  const dt = (second.timestamp - first.timestamp) / 1000;
  if (dt <= 0 || dt > 30) return null;
  const a = first.coords, b = second.coords;
  const north = (b.latitude - a.latitude) * 111195;
  const east = (b.longitude - a.longitude) * 111195 * Math.cos((a.latitude+b.latitude)*radians/2);
  const distance = Math.hypot(east,north);
  if (distance < Math.max(7,.8*(a.accuracy+b.accuracy)) || distance/dt > 12) return null;
  return wrap(Math.atan2(east,north)/radians);
}

export function headingMarker() {
  const marker = document.createElement('span');
  marker.className = 'map-heading-marker';
  marker.setAttribute('aria-hidden','true');
  marker.innerHTML = '<svg viewBox="0 0 42 42"><path d="M21 5 31 30l-10-5-10 5Z"/><circle cx="21" cy="21" r="6"/></svg>';
  return marker;
}

export function trackMapHeading({change,contains}) {
  let active = false, watchingRoute = false, watch, watchGeneration = 0, frame;
  let permissionGeneration = 0, position, compass, movement, baseline, error, orientationEvent;
  let focused = false, sessionStart = 0;
  let lastSnapshot;
  const screenAngle = () => window.screen.orientation?.angle ?? window.orientation ?? 0;
  const notify = () => {
    if (frame == null) frame = requestAnimationFrame(publish);
  };
  function publish() {
    frame = undefined;
    const now = performance.now();
    const hasCompass = compass && now - compass.time < compassLifetime;
    const hasMovement = movement && now - movement.time < movementLifetime;
    const valid = active && !document.hidden && position && contains(position);
    const source = valid && (hasCompass ? 'compass' : hasMovement ? 'gps' : '');
    const heading = source ? Math.round((hasCompass ? compass : movement).degrees) % 360 : null;
    const point = valid ? position : null;
    const focus = Boolean(point && !focused);
    if (focus) focused = true;
    const message = !active ? '' : error || (!position ? 'Определяем ваше местоположение…'
      : !valid ? 'Вы за пределами карты парка.'
      : source === 'gps' ? 'Направление движения по GPS.'
      : !hasCompass && now - sessionStart >= 1800 ? 'Сделайте несколько шагов для определения направления по GPS.' : '');
    const snapshot = {active,point,heading,source:source || '',message};
    if (!lastSnapshot || Object.keys(snapshot).some(key=>snapshot[key] !== lastSnapshot[key])) {
      lastSnapshot = snapshot;
      change({...snapshot,focus});
    }
  }
  const tick = () => { if (active && !document.hidden) notify(); };
  let timer;

  function orientation(event) {
    if (!active || document.hidden) return;
    // Safari only reports its absolute compass on deviceorientation.
    const degrees = phoneHeading(event,screenAngle());
    if (degrees === null) return;
    orientationEvent = event;
    compass = {degrees,time:performance.now()};
    notify();
  }
  function screenTurn() {
    if (orientationEvent && compass && performance.now()-compass.time < compassLifetime) {
      compass.degrees = phoneHeading(orientationEvent,screenAngle());
      if (compass.degrees === null) compass = null;
      notify();
    }
  }

  function updatePosition(fix) {
    if (!active || document.hidden || !fix) return;
    const {coords,timestamp} = fix;
    if (![coords.latitude,coords.longitude,coords.accuracy].every(Number.isFinite) || coords.accuracy > 60) {
      invalidateLocation('Сигнал GPS неточный.');
      return;
    }
    // A stationary visitor can keep turning without a new GPS callback.
    position = {lat:coords.latitude,lng:coords.longitude};
    error = '';
    if (Number.isFinite(coords.speed) && coords.speed < .25) {
      movement = null;
      baseline = fix;
    } else if (coords.accuracy <= 25) {
      const bearing = Number.isFinite(coords.heading) && coords.heading >= 0 &&
        (!Number.isFinite(coords.speed) || coords.speed >= .6) ? wrap(coords.heading) : null;
      const measured = baseline && Number.isFinite(timestamp) ? movementHeading(baseline,fix) : null;
      const course = bearing ?? measured;
      if (course !== null) {
        movement = {degrees:course,time:performance.now()};
        baseline = fix;
      } else if (!baseline || timestamp-baseline.timestamp > 30000) baseline = fix;
    }
    notify();
  }

  function stopWatch() {
    ++watchGeneration;
    if (watch != null) navigator.geolocation.clearWatch(watch);
    watch = null;
  }

  function syncWatch() {
    if (!active || document.hidden || watchingRoute || error === 'Разрешите доступ к геолокации.') {
      if (watch != null) stopWatch();
      return;
    }
    if (watch != null) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      error = 'Геолокация недоступна.';
      notify();
      return;
    }
    const generation = ++watchGeneration;
    try {
      watch = navigator.geolocation.watchPosition(fix => {
        if (generation === watchGeneration) updatePosition(fix);
      }, failure => {
        if (generation !== watchGeneration || !active) return;
        invalidateLocation(failure.code === 1 ? 'Разрешите доступ к геолокации.' : 'Ожидаем сигнал GPS…');
        if (failure.code === 1) stopWatch();
      },{enableHighAccuracy:true,maximumAge:2000,timeout:12000});
    } catch {
      error = 'Геолокация недоступна.';
      notify();
    }
  }

  function invalidateLocation(message = '') {
    position = movement = baseline = null;
    error = message;
    notify();
  }
  function clearDirection() {
    compass = orientationEvent = null;
    position = movement = baseline = null;
  }
  function useRouteLocation(value, fix) {
    if (watchingRoute === value) return;
    watchingRoute = value;
    if (active && value && fix) updatePosition(fix);
    syncWatch();
  }
  function toggle() {
    if (active) {
      stop();
      return;
    }
    active = true;
    focused = false;
    position = null;
    error = '';
    sessionStart = performance.now();
    const generation = ++permissionGeneration;
    const listen = () => {
      if (active && generation === permissionGeneration) {
        window.addEventListener('deviceorientation',orientation);
        window.addEventListener('deviceorientationabsolute',orientation);
      }
    };
    const permission = window.DeviceOrientationEvent?.requestPermission;
    if (permission) {
      try {
        permission.call(window.DeviceOrientationEvent,true).then(value => {
          if (value === 'granted') listen();
        }).catch(() => {});
      } catch {}
    } else listen();
    window.screen.orientation?.addEventListener('change',screenTurn);
    timer = setInterval(tick,1000);
    syncWatch();
    notify();
  }
  function stop() {
    active = false;
    ++permissionGeneration;
    stopWatch();
    clearDirection();
    clearInterval(timer);
    window.removeEventListener('deviceorientation',orientation);
    window.removeEventListener('deviceorientationabsolute',orientation);
    window.screen.orientation?.removeEventListener('change',screenTurn);
    notify();
  }
  document.addEventListener('visibilitychange',() => {
    if (!active) return;
    if (document.hidden) clearDirection();
    syncWatch();
    notify();
  });
  return {toggle,stop,useRouteLocation,updatePosition,invalidateLocation};
}
