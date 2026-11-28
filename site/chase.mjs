import { SPOTS, PILOT, inPilot, distanceKm, loadSky, MAX_WEATHER_AGE } from './chase-data.mjs';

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

export async function loadChase(loc, { refresh = false, onProgress } = {}) {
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
      if (restricted.has(spot.id)) return { spot, sky: null };
      return progress({ spot, sky: await read(loadSky(spot, refresh)) });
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

function planWindow(hours, now) {
  const windows = clearWindows(hours).map(w => ({
    start: Math.max(now, w.start), end: Math.min(w.end, now + CHASE_HOURS * H)
  }));
  const next = windows.find(w => w.end - w.start >= MIN_VIEW);
  if (!next) return { window: null, short: windows.some(w => w.end > w.start) };
  return { window: { ...next, readyBy: next.end - MIN_VIEW, viewingMinutes: Math.floor((next.end - next.start) / M) }, short: false };
}

function weatherReason(hours) {
  if (hours.every(h => h.state === 'light')) return 'light';
  if (hours.some(h => ['unknown', 'single', 'uncertain'].includes(h.state))) return 'unknown-sky';
  return 'cloudy';
}

function option(id, point, sky, now, altitude) {
  const hours = skyIntervals(sky, point, now, altitude);
  const { window, short } = planWindow(hours, now);
  const footing = hours.find(h => h.t === Math.floor((window?.start ?? now) / H) * H) || hours[0];
  return {
    id, point, hours, window, footing, cloudIssued: sky?.nordic?.issued ?? null,
    layersIssued: sky?.meps?.issued ?? null,
    forecastFallback: Boolean(sky?.nordic?.fallback),
    reason: window ? 'ready' : short ? 'short-window' : weatherReason(hours)
  };
}

export function planChase(data, { now = Date.now(), altitude, offline = false }) {
  if (!data) return null;
  const home = option('home', data.loc, data.home, now, altitude);
  const alternatives = data.spots.map(({ spot, sky }) => {
    const row = { ...option(spot.id, spot, sky, now, altitude), spot };
    let reason = row.reason;
    if (distanceKm(data.loc, spot) < 0.3) reason = 'already-here';
    else if (accessRestricted(spot, row.window?.start ?? now)) reason = 'unplowed';
    else if (offline) reason = 'offline';
    else if (row.window && home.hours.some(hour => hour.t < row.window.start + MIN_VIEW &&
      hour.t + H > row.window.start && !['clear', 'obscured', 'light'].includes(hour.state))) reason = 'start-unknown';
    return { ...row, reason, window: reason === 'ready' ? row.window : null };
  });
  const ranked = alternatives.filter(row => row.window).sort((a, b) =>
    a.window.start - b.window.start || b.window.viewingMinutes - a.window.viewingMinutes
  );
  const best = ranked[0];
  const better = best && (!home.window || (
    best.window.start <= home.window.start && best.window.viewingMinutes >= home.window.viewingMinutes + 30
  ) || (
    best.window.start + 30 * M <= home.window.start && best.window.viewingMinutes >= home.window.viewingMinutes
  ));
  const recommendation = better ? best : home.window ? home : null;
  return { home, ranked, ruledOut: alternatives.filter(row => !row.window), recommendation, now };
}
