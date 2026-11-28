import { SPOTS, PILOT, inPilot, distanceKm, loadSky, loadRoad, MAX_WEATHER_AGE, MAX_ROUTE_AGE } from './chase-data.mjs';

export { PILOT, SPOTS, inPilot, ROAD_STATUS, directionsUrl } from './chase-data.mjs';
const H = 3600e3;
const M = 60e3;
export const CHASE_HOURS = 6;
export const MIN_VIEW = 45 * M;
const CLEAR = 0.35;
const FOG = 0.15;
const WET = 0.1;
const DARK = -12;
const MAX_FOG_AGE = 4 * H;
const norwayMonth = new Intl.DateTimeFormat('en', { month: 'numeric', timeZone: PILOT.tz });

function accessRestricted(spot, time) {
  const month = Number(norwayMonth.format(time));
  return spot.unplowed && (month >= 11 || month <= 4);
}
function fresh(time, stamp, age) {
  return Number.isFinite(stamp) && stamp <= time + 5 * M && time - stamp <= age;
}

export async function loadChase(loc, { refresh = false, onProgress, clockNow = Date.now, altitude } = {}) {
  if (!inPilot(loc)) return null;
  const requestedAt = Date.now();
  const restricted = new Set(SPOTS.filter(spot => accessRestricted(spot, requestedAt)).map(spot => spot.id));
  const total = 1 + SPOTS.length - restricted.size;
  let checked = 0;
  const progress = value => {
    onProgress?.(++checked, total);
    return value;
  };
  const read = async promise => {
    try { return await promise; } catch { return null; }
  };
  const [home, spots] = await Promise.all([
    read(loadSky(loc, refresh)).then(progress),
    Promise.all(SPOTS.map(async spot => {
      if (restricted.has(spot.id)) return { spot, sky: null, road: null };
      const [sky, current] = await Promise.all([
        read(loadSky(spot, refresh)),
        read(loadRoad(loc, spot, { refresh }))
      ]);
      let road = current;
      if (current && !current.reason && !current.fallback && altitude) {
        const now = clockNow();
        const travel = (current.minutes + spot.walkMinutes) * M;
        const { window } = planWindow(skyIntervals(sky, spot, now, altitude), now, travel);
        if (window && window.depart > now) {
          const departAt = Math.ceil(window.depart / M) * M;
          road = await read(loadRoad(loc, spot, { refresh, departAt }));
          if (!road || road.reason === 'no-route' || road.fallback) road = { reason: 'future-route' };
        }
      }
      return progress({ spot, sky, road });
    }))
  ]);
  return { loc, home, spots };
}

function skyIntervals(sky, point, now, altitude) {
  const start = Math.floor(now / H) * H;
  const primary = sky?.nordic, secondary = sky?.meps;
  const usable = fresh(now, primary?.issued, MAX_WEATHER_AGE) && !primary?.fallback;
  const layersUsable = fresh(now, secondary?.issued, MAX_FOG_AGE) && !secondary?.fallback;
  const n = new Map(primary?.hours.map(hour => [hour.t, hour]));
  const m = new Map((layersUsable ? secondary.hours : []).map(hour => [hour.t, hour]));
  return Array.from({ length: CHASE_HOURS + 1 }, (_, i) => {
    const t = start + i * H;
    const a = n.get(t), b = n.get(t + H), am = m.get(t), bm = m.get(t + H);
    const dark = [Math.max(now, t), t + H / 2, t + H].every(at => altitude(at, point.lat, point.lon) <= DARK);
    let state = 'unknown';
    if (!dark) state = 'light';
    else if (usable && a?.cloud != null && b?.cloud != null && b.precip != null) {
      const cloudy = Math.max(a.cloud, b.cloud) > CLEAR;
      const layersKnown = [am?.cloud, bm?.cloud, am?.fog, bm?.fog].every(value => value != null);
      const conflicting = layersKnown && ((Math.max(am.cloud, bm.cloud) > CLEAR && Math.max(a.cloud, b.cloud) <= CLEAR)
        || Math.max(Math.abs(a.cloud - am.cloud), Math.abs(b.cloud - bm.cloud)) >= 0.3);
      if (cloudy || b.precip >= WET || (layersKnown && Math.max(am.fog, bm.fog) >= FOG)) state = 'obscured';
      else if (conflicting) state = 'uncertain';
      else if (!layersKnown) state = 'single';
      else state = 'clear';
    }
    return {
      t, state, cloud: a?.cloud ?? null, layers: am ?? null, precip: b?.precip ?? null
    };
  });
}

function clearWindows(hours) {
  const windows = [];
  for (const h of hours) {
    if (h.state !== 'clear') continue;
    const last = windows.at(-1);
    if (last?.end === h.t) last.end += H;
    else windows.push({ start: h.t, end: h.t + H });
  }
  return windows;
}

function planWindow(hours, now, travel, checkedDeparture = null) {
  const start = Math.max(now, checkedDeparture ?? now);
  const earliest = start + travel;
  const windows = clearWindows(hours).map(w => ({ ...w, end: Math.min(w.end, now + CHASE_HOURS * H) }));
  const next = windows.find(w => w.end - Math.max(w.start, earliest) >= MIN_VIEW);
  if (!next) return { window: null, short: windows.find(w => w.end > now) || null };
  const arrival = Math.max(next.start, earliest);
  return {
    window: { ...next, arrival, depart: checkedDeparture == null ? arrival - travel : start, leaveBy: next.end - MIN_VIEW - travel,
      viewingMinutes: Math.floor((next.end - arrival) / M) },
    short: null
  };
}

function weatherReason(hours) {
  if (hours.every(h => h.state === 'light')) return 'light';
  if (hours.some(h => ['unknown', 'single', 'uncertain'].includes(h.state))) return 'unknown-sky';
  return 'cloudy';
}

function option(id, point, sky, now, altitude, travel, checkedDeparture = null) {
  const hours = skyIntervals(sky, point, now, altitude);
  const { window, short } = planWindow(hours, now, travel, checkedDeparture);
  const footing = hours.find(h => h.t === Math.floor((window?.arrival ?? now) / H) * H) || hours[0];
  return {
    id, point, hours, window, short, footing, cloudIssued: sky?.nordic?.issued ?? null,
    layersIssued: sky?.meps?.issued ?? null, cloudChecked: sky?.nordic?.checked ?? null,
    forecastFallback: Boolean(sky?.nordic?.fallback),
    reason: window ? 'ready' : short ? 'short-window' : weatherReason(hours)
  };
}

export function planChase(data, { now = Date.now(), budget = 60, altitude, offline = false }) {
  if (!data) return null;
  const home = option('home', data.loc, data.home, now, altitude, 0);
  const alternatives = data.spots.map(({ spot, sky, road }) => {
    const drive = road?.minutes ?? null;
    const travel = drive == null ? null : (drive + spot.walkMinutes) * M;
    const row = { ...option(spot.id, spot, sky, now, altitude, travel ?? 0, road?.departAt), spot, road, drive };
    let reason = row.reason;
    if (distanceKm(data.loc, spot) < 0.3) reason = 'already-here';
    else if (accessRestricted(spot, row.window?.arrival ?? now)) reason = 'unplowed';
    else if (offline || !road || road.fallback) reason = 'route-unknown';
    else if (road.reason === 'future-route') reason = 'future-route';
    else if (!fresh(now, road.checked, MAX_ROUTE_AGE)) reason = 'route-unknown';
    else if (road.reason) reason = road.reason;
    else if (drive > budget) reason = 'over-budget';
    else if (road.departAt != null && now >= road.departAt + M) reason = 'past-departure';
    else if (row.window && road.departAt == null && row.window.depart > now) reason = 'future-route';
    else if (row.window && home.hours.some(hour => hour.t < row.window.arrival + MIN_VIEW &&
      hour.t + H > row.window.arrival && !['clear', 'obscured', 'light'].includes(hour.state))) reason = 'start-unknown';
    return { ...row, reason, window: reason === 'ready' ? row.window : null };
  });
  const ranked = alternatives.filter(row => row.window).sort((a, b) =>
    a.window.arrival - b.window.arrival || b.window.viewingMinutes - a.window.viewingMinutes || a.drive - b.drive
  );
  const best = ranked[0];
  const better = best && (!home.window || (
    best.window.arrival <= home.window.arrival && best.window.viewingMinutes >= home.window.viewingMinutes + 30
  ) || (
    best.window.arrival + 30 * M <= home.window.arrival && best.window.viewingMinutes >= home.window.viewingMinutes
  ));
  const recommendation = better ? best : home.window ? home : null;
  return { home, ranked, ruledOut: alternatives.filter(row => !row.window), recommendation, now, budget };
}
