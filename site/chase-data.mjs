// MET Norway publishes these Lambert-conformal grids through THREDDS/OPeNDAP.
// Source and projection: https://docs.api.met.no/doc/thredds
const DAP = 'https://thredds.met.no/thredds/dodsC/';
const CATALOG = 'https://thredds.met.no/thredds/catalog/mepslatest/catalog.xml';
const NORDIC = {
  file: 'metpplatest/met_forecast_1_0km_nordic_latest.nc',
  parallel: 63, x: -897442.2, y: -1104322, nx: 1796, ny: 2321, step: 1000,
  fields: { cloud: 'cloud_area_fraction', precip: 'precipitation_amount' }
};
const MEPS = {
  parallel: 63.3, x: -1060084, y: -1332517.9, nx: 949, ny: 1069, step: 2500,
  fields: {
    cloud: 'cloud_area_fraction', low: 'low_type_cloud_area_fraction',
    mid: 'medium_type_cloud_area_fraction', high: 'high_type_cloud_area_fraction',
    fog: 'fog_area_fraction'
  }
};
const ROUTING = 'https://www.vegvesen.no/ws/no/vegvesen/ruteplan/routingservice_v3_0/open/routingservice/api/Route/best';
const HOUR = 3600e3;
const MINUTE = 60e3;
const rad = x => x * Math.PI / 180;

export const PILOT = { lat: 69.649, lon: 18.955, radius: 75, tz: 'Europe/Oslo' };
export const ROAD_STATUS = 'https://www.vegvesen.no/trafikk';
export const SPOTS = [
  {
    id: 'telegrafbukta', name: 'Telegrafbukta', lat: 69.6326, lon: 18.9067,
    walkMinutes: 5,
    access: 'Public parking at Telegrafbukta. Follow the park path to the shoreline.',
    source: 'https://www.visittromso.no/telegrafbukta-telegraph-bay'
  },
  {
    id: 'hella', name: 'Hella, Kvaløya', lat: 69.55857, lon: 18.72503,
    walkMinutes: 5, unplowed: true,
    access: 'Public parking at Hella. Tromsø municipality says the lot is unplowed in winter.',
    source: 'https://www.tromso.kommune.no/hella'
  },
  {
    id: 'otertun', name: 'Otertun, Oteren', lat: 69.24954, lon: 19.86558,
    walkMinutes: 10,
    access: 'Use the parking area at Folkets Hus Otertun and follow the signed trail. Obey signs at the lot.',
    source: 'https://www.visit-lyngenfjord.com/no/aktiviteter/vandring/p%C3%A5-hjul-vennlige-turer',
    camera: { label: 'Skibotn sky camera · regional view', url: 'https://fox.phys.uit.no/ASC/' }
  }
];

export function distanceKm(a, b) {
  const d = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, d)));
}
export const inPilot = loc => Boolean(loc && distanceKm(loc, PILOT) <= PILOT.radius);

export function directionsUrl(spot, origin) {
  const q = new URLSearchParams({
    api: '1', travelmode: 'driving', origin: `${origin.lat},${origin.lon}`,
    destination: `${spot.lat},${spot.lon}`
  });
  return `https://www.google.com/maps/dir/?${q}`;
}

function gridCell(grid, loc) {
  const phi = rad(grid.parallel), n = Math.sin(phi);
  const f = 6371000 * Math.cos(phi) * Math.tan(Math.PI / 4 + phi / 2) ** n / n;
  const rho = latitude => f / Math.tan(Math.PI / 4 + latitude / 2) ** n;
  const angle = n * rad(loc.lon - 15);
  const x = Math.round((rho(rad(loc.lat)) * Math.sin(angle) - grid.x) / grid.step);
  const y = Math.round((rho(phi) - rho(rad(loc.lat)) * Math.cos(angle) - grid.y) / grid.step);
  if (x < 0 || y < 0 || x >= grid.nx || y >= grid.ny) throw new Error('Outside weather grid');
  return { x, y };
}

function asciiPayload(body) {
  const at = body.indexOf('---------------------------------------------');
  if (at < 0) throw new Error('Missing OPeNDAP data');
  return body.slice(at).split(/\r?\n/).map(line => line.trim());
}
function asciiScalar(lines, key) {
  const value = lines.find(line => line.startsWith(key + ','))?.split(',')[1];
  return value === undefined ? NaN : Number(value);
}
function asciiSeries(lines, name) {
  const at = lines.findIndex(line => line.startsWith(`${name}.${name}[`));
  if (at < 0) return [];
  const out = [];
  for (const line of lines.slice(at + 1)) {
    if (!line.startsWith('[')) break;
    const [index, value] = line.split(',');
    const i = Number(index.match(/^\[(\d+)\]/)?.[1]);
    if (Number.isInteger(i) && i < 30) out[i] = value?.trim() ? Number(value) : NaN;
  }
  return out;
}
export function parseForecast(body, grid, loc) {
  const lines = asciiPayload(body);
  const at = lines.findIndex(line => /^time\[\d+\]$/.test(line));
  const issued = asciiScalar(lines, 'forecast_reference_time') * 1000;
  const position = ['latitude', 'longitude'].map(name => {
    const i = lines.findIndex(line => line.startsWith(`${name}.${name}[`) || line.startsWith(`${name}[`));
    return Number((lines[i + 1] || '').split(',')[1]);
  });
  if (!Number.isFinite(issued) || at < 0 || !position.every(Number.isFinite)
    || distanceKm(loc, { lat: position[0], lon: position[1] }) > grid.step / 1000) {
    throw new Error('Invalid forecast run or grid cell');
  }
  const times = lines[at + 1].split(',').map(value => Number(value) * 1000);
  const series = Object.fromEntries(Object.entries(grid.fields).map(([key, name]) => [key, asciiSeries(lines, name)]));
  const valid = (value, max) => Number.isFinite(value) && value >= 0 && value <= max ? value : null;
  if (times.length < 2 || times.some((time, i) => !Number.isFinite(time) || (i > 0 && time <= times[i - 1]))) {
    throw new Error('Invalid forecast timestamps');
  }
  const hours = times.map((t, i) => ({
    t, ...Object.fromEntries(Object.entries(series).map(([name, values]) => [name, valid(values[i], name === 'precip' ? 100 : 1)]))
  }));
  if (!hours.some(hour => hour.cloud !== null)) throw new Error('Missing cloud coverage');
  return { issued, hours };
}

function pointUrl(grid, cell, file) {
  const yx = `[${cell.y}][${cell.x}]`;
  const time = '[0:20]';
  const fields = Object.values(grid.fields).map(name => name + time + (grid === MEPS ? '[0]' : '') + yx);
  const query = ['forecast_reference_time', 'time' + time, 'latitude' + yx, 'longitude' + yx, ...fields].join(',');
  return DAP + file + '.ascii?' + encodeURIComponent(query);
}

async function fetchResponse(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7500);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

// A session cache retains the last comparison across reloads. Failed requests
// can show what was last checked, with the original observation/check times.
const memory = new Map();
const requests = new Map();
let forecastQueue = Promise.resolve();
let forecastRetryAfter = 0;

function fetchForecast(url) {
  // THREDDS is a shared service. Request only point subsets, sequentially.
  const pending = forecastQueue.then(async () => {
    if (Date.now() < forecastRetryAfter) throw new Error('Forecast provider unavailable');
    try { return await fetchResponse(url); } catch (error) {
      forecastRetryAfter = Date.now() + 30e3;
      throw error;
    }
  });
  forecastQueue = pending.catch(() => {});
  return pending;
}
function readCache(key) {
  if (memory.has(key)) return memory.get(key);
  try { return JSON.parse(sessionStorage.getItem('aw.chase.' + key)); } catch { return null; }
}
function saveCache(key, data) {
  if (memory.size >= 40) memory.delete(memory.keys().next().value);
  memory.set(key, data);
  try { sessionStorage.setItem('aw.chase.' + key, JSON.stringify(data)); } catch { /* Storage is optional. */ }
}
async function cached(key, get, ttl, refresh) {
  const prior = readCache(key);
  const offline = globalThis.navigator?.onLine === false;
  if (offline) return prior ? { ...prior, fallback: true } : null;
  if (!refresh && prior && Date.now() - prior.checked < ttl) return prior;
  if (requests.has(key)) return requests.get(key);
  const pending = (async () => {
    try {
      const data = { ...await get(), checked: Date.now() };
      saveCache(key, data);
      return data;
    } catch {
      return prior ? { ...prior, fallback: true } : null;
    } finally {
      requests.delete(key);
    }
  })();
  requests.set(key, pending);
  return pending;
}

function loadForecast(grid, loc, file, refresh) {
  const cell = gridCell(grid, loc);
  const name = grid === NORDIC ? 'nordic' : file;
  return cached(`v1.${name}.${cell.x},${cell.y}`, async () => (
    parseForecast(await fetchForecast(pointUrl(grid, cell, file)), grid, loc)
  ), 10 * MINUTE, refresh);
}
function loadCatalog(refresh) {
  return cached('v1.catalog', async () => {
    const xml = await fetchResponse(CATALOG);
    const paths = [...xml.matchAll(/urlPath="(mepslatest\/meps_det_2_5km_\d{8}T\d{2}Z\.ncml)"/g)];
    const file = paths.map(match => match[1]).sort().pop();
    if (!file) throw new Error('Missing MEPS run');
    return { file };
  }, 20 * MINUTE, refresh);
}

export async function loadSky(loc, refresh = false) {
  const [nordic, meps] = await Promise.all([
    loadForecast(NORDIC, loc, NORDIC.file, refresh),
    loadCatalog(refresh).then(catalog => catalog && loadForecast(MEPS, loc, catalog.file, refresh))
  ]);
  return { nordic, meps };
}

export function parseRoute(body, origin, spot, departAt = null) {
  const data = JSON.parse(body);
  if (!Array.isArray(data.routes) || data.externalApiStatus) throw new Error('Invalid road response');
  const candidates = data.routes.flatMap(route => {
    const stats = route.statistic;
    if (!stats || !Number.isFinite(stats.totalTime) || stats.totalTime < 0 || route.isObstructed !== false
      || !Number.isFinite(stats.totalLength) || stats.totalLength < 0 || stats.ferryCount == null
      || Number(stats.ferryCount) !== 0 || !Array.isArray(route.features) || route.features.some(f => f.properties?.isOutsideOfNorway)) return [];
    const segments = route.features.filter(f => f.geometry?.type === 'LineString' && f.geometry.coordinates?.length);
    const first = segments[0]?.geometry.coordinates[0];
    const last = segments.at(-1)?.geometry.coordinates.at(-1);
    const near = (point, target) => Array.isArray(point) && distanceKm({ lon: point[0], lat: point[1] }, target) < 0.25;
    const tooClose = distanceKm(origin, spot) < 0.15 && stats.totalLength < 150;
    if (!tooClose && (!near(first, origin) || !near(last, spot))) return [];
    // A successful response alone does not mean the service honored StartTime.
    const reportedStart = Date.parse(stats.arrivalTimeWithDelays) - stats.totalTime * MINUTE;
    if (departAt != null && !(Math.abs(reportedStart - departAt) < MINUTE)) return [];
    const steps = route.features.map(feature => {
      const text = feature.properties?.maneuverText;
      return typeof text === 'string' ? text.replace(/\{[^}]*\}/g, '').trim() : '';
    }).filter(Boolean);
    if (!steps.length) return [];
    return [{ minutes: Math.max(1, Math.ceil(stats.totalTime)), km: stats.totalLength / 1000, steps, departAt }];
  }).sort((a, b) => a.minutes - b.minutes);
  return candidates[0] || {
    reason: data.routes.some(route => route.isObstructed || Number(route.statistic?.ferryCount) > 0) ? 'restricted' : 'no-route'
  };
}

const osloDateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: PILOT.tz, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

export function loadRoad(origin, spot, { refresh = false, departAt = null } = {}) {
  const coords = point => `${Number(point.lon.toFixed(4))},${Number(point.lat.toFixed(4))}`;
  const q = new URLSearchParams({
    InputSRS: 'EPSG_4326', OutputSRS: 'EPSG_4326', Stops: `${coords(origin)};${coords(spot)}`,
    IncludeObstructedRoutes: 'false', ReturnFields: 'Geometry', Lang: 'English'
  });
  if (departAt != null) {
    const parts = Object.fromEntries(osloDateTime.formatToParts(departAt).map(part => [part.type, part.value]));
    q.set('StartTime', `${parts.year}${parts.month}${parts.day}${parts.hour}${parts.minute}${parts.second}`);
  }
  return cached(`v2.road.${coords(origin)}.${spot.id}.${departAt ?? 'now'}`, async () => (
    parseRoute(await fetchResponse(`${ROUTING}?${q}`), origin, spot, departAt)
  ), 5 * MINUTE, refresh);
}

export const MAX_WEATHER_AGE = 2 * HOUR;
export const MAX_ROUTE_AGE = 15 * MINUTE;
