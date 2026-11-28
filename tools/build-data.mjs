// Builds the published data snapshot for Aurora Watch.
// Usage: node build-data.mjs <outDir>
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2];
// Keep in sync with TERRITORY in site/index.html (the app falls back to it for older snapshots).
const TERRITORY = { SJ: 'Svalbard', GL: 'Greenland', FO: 'Faroe Islands', FK: 'Falkland Islands', HK: 'Hong Kong', AX: 'Åland', IM: 'Isle of Man' };
fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
const SWPC = 'https://services.swpc.noaa.gov';

async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'aurora-watch-snapshot/1.0' } });
      if (!r.ok) throw new Error(r.status + ' ' + url);
      return await r.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await new Promise(r => setTimeout(r, 1500));
    }
  }
}
// NOAA time tags are UTC but often lack a zone designator.
function utc(t) {
  if (t == null) return null;
  let s = String(t).trim().replace(' ', 'T');
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(s)) s += 'Z';
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}
// Kp products have shipped both as array-of-arrays (header row) and array-of-objects.
function rows(arr) {
  if (!Array.isArray(arr) || !arr.length) return [];
  if (Array.isArray(arr[0])) {
    const head = arr[0].map(String);
    return arr.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
  }
  return arr;
}
const ok = v => typeof v === 'number' && Number.isFinite(v) && v > -999;

const fetchedAt = Date.now();
const space = { builtAt: fetchedAt, sources: {} };

// ---- Solar wind (RTSW 1-minute, newest first) ----
async function rtsw(file, fields) {
  const url = `${SWPC}/json/rtsw/${file}`;
  const raw = await getJSON(url);
  const pts = raw
    .filter(r => r.active === true && (r.overall_quality == null || r.overall_quality === 0))
    .map(r => ({ t: utc(r.time_tag), ...Object.fromEntries(fields.map(f => [f, ok(r[f]) ? r[f] : null])) }))
    .filter(p => p.t && fields.some(f => p[f] != null))
    .sort((a, b) => a.t - b.t);
  const latest = pts.length ? pts[pts.length - 1].t : null;
  const cut = latest - 3 * 3600e3;
  const recent = pts.filter(p => p.t >= cut);
  // 1-min for last 60 min, 5-min medians before that
  const out = { t: [] }; fields.forEach(f => (out[f] = []));
  const med = a => { const b = a.filter(v => v != null).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
  const older = recent.filter(p => p.t < latest - 3600e3), newer = recent.filter(p => p.t >= latest - 3600e3);
  const buckets = new Map();
  for (const p of older) { const k = Math.floor(p.t / 300e3) * 300e3; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(p); }
  for (const [k, ps] of [...buckets].sort((a, b) => a[0] - b[0])) {
    out.t.push(k + 150e3); fields.forEach(f => out[f].push(med(ps.map(p => p[f]))));
  }
  for (const p of newer) { out.t.push(p.t); fields.forEach(f => out[f].push(p[f])); }
  return { url, latest, series: out };
}
try { space.mag = await rtsw('rtsw_mag_1m.json', ['bt', 'bz_gsm']); } catch (e) { console.error('mag', e.message); }
try { space.wind = await rtsw('rtsw_wind_1m.json', ['proton_speed', 'proton_density']); } catch (e) { console.error('wind', e.message); }

// ---- Kp observed + forecast ----
try {
  const url = `${SWPC}/products/noaa-planetary-k-index.json`;
  const r = rows(await getJSON(url)).map(o => ({ t: utc(o.time_tag), kp: Number(o.Kp ?? o.kp) })).filter(o => o.t && Number.isFinite(o.kp));
  space.kpObserved = { url, rows: r.slice(-16) };
} catch (e) { console.error('kp', e.message); }
try {
  const url = `${SWPC}/products/noaa-planetary-k-index-forecast.json`;
  const r = rows(await getJSON(url)).map(o => ({ t: utc(o.time_tag), kp: Number(o.kp ?? o.Kp), type: String(o.observed || '').toLowerCase(), g: o.noaa_scale ?? null }))
    .filter(o => o.t && Number.isFinite(o.kp));
  space.kpForecast = { url, rows: r };
} catch (e) { console.error('kpf', e.message); }

// ---- Real-time estimated Kp (1-minute) ----
try {
  const url = `${SWPC}/json/planetary_k_index_1m.json`;
  const r = (await getJSON(url)).map(o => ({ t: utc(o.time_tag), kp: Number(o.estimated_kp) })).filter(o => o.t && Number.isFinite(o.kp));
  const last = r.length ? r[r.length - 1].t : 0;
  space.kpNow = { url, rows: r.filter(o => o.t > last - 3 * 3600e3 && (o.t % 600e3 === 0 || o.t === last)) };
} catch (e) { console.error('kp1m', e.message); }

// ---- Alerts (last 72 h) ----
try {
  const url = `${SWPC}/products/alerts.json`;
  const r = (await getJSON(url)).map(a => ({ t: utc(a.issue_datetime), msg: String(a.message || '').replace(/\r/g, '') }))
    .filter(a => a.t && a.t > fetchedAt - 96 * 3600e3);
  space.alerts = { url, rows: r.map(a => ({ t: a.t, code: (a.msg.match(/Message Code:\s*([A-Z0-9]+)/) || [])[1] || '', msg: a.msg.slice(0, 1200) })) };
} catch (e) { console.error('alerts', e.message); }

// ---- NOAA scales (current G) ----
try {
  const url = `${SWPC}/products/noaa-scales.json`;
  const s = await getJSON(url);
  space.scales = { url, now: s['0'] ? { t: utc(`${s['0'].DateStamp}T${s['0'].TimeStamp}`), g: s['0'].G } : null, day1: s['1']?.G ?? null };
} catch (e) { console.error('scales', e.message); }

// ---- OVATION nowcast ----
try {
  const url = `${SWPC}/json/ovation_aurora_latest.json`;
  const o = await getJSON(url);
  // keep |lat|>=35; cells not listed inside these bounds are 0
  const grid = {}; // lat -> 360-length string of base36-ish? use array of [lon,val] pairs flattened
  for (const [lon, lat, v] of o.coordinates) {
    if (Math.abs(lat) < 35 || v < 1) continue;
    (grid[lat] ||= []).push(lon, v);
  }
  space.ovation = { url, observed: utc(o['Observation Time']), forecast: utc(o['Forecast Time']), minAbsLat: 35, grid };
} catch (e) { console.error('ovation', e.message); }

fs.writeFileSync(path.join(OUT, 'data', 'space.json'), JSON.stringify(space));
console.log('space.json', fs.statSync(path.join(OUT, 'data', 'space.json')).size);

// ---- Gazetteer + weather ----
const CITIES = JSON.parse(fs.readFileSync(new URL('./city-names.json', import.meta.url)));
let cities;
const cachePath = new URL('./cities-cache.json', import.meta.url);
if (fs.existsSync(cachePath)) cities = JSON.parse(fs.readFileSync(cachePath));
else {
  cities = [];
  for (const [name, cc, region] of CITIES) {
    const u = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=en&format=json`;
    try {
      const g = await getJSON(u);
      let hits = (g.results || []).filter(h => h.country_code === cc);
      if (region) hits = hits.filter(h => (h.admin1 || '').includes(region)).concat(hits);
      const h = hits[0];
      if (!h) { console.error('no match', name, cc); continue; }
      cities.push({ id: h.id, name: h.name, admin: h.admin1 || '', country: h.country || TERRITORY[cc] || '', cc, lat: +h.latitude.toFixed(3), lon: +h.longitude.toFixed(3), tz: h.timezone, pop: h.population || 0 });
    } catch (e) { console.error('geo', name, e.message); }
    await new Promise(r => setTimeout(r, 120));
  }
  fs.writeFileSync(cachePath, JSON.stringify(cities));
}
fs.writeFileSync(path.join(OUT, 'data', 'cities.json'), JSON.stringify(cities));
console.log('cities', cities.length);

// Weather: 7 days hourly total cloud from two models, unix time, batches of 50.
// Encoding: one char per hour, 'a'+round(v/5) (a=0% .. u=100%), '-' = missing.
const wx = { builtAt: fetchedAt, source: 'https://open-meteo.com/en/docs', models: ['best_match', 'ecmwf_ifs025'], start: null, step: 3600, cities: {} };
const enc = a => a.map(v => (v == null ? '-' : String.fromCharCode(97 + Math.round(Math.max(0, Math.min(100, v)) / 5)))).join('');
for (let i = 0; i < cities.length; i += 50) {
  const b = cities.slice(i, i + 50);
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${b.map(c => c.lat).join(',')}&longitude=${b.map(c => c.lon).join(',')}` +
    `&hourly=cloud_cover&models=best_match,ecmwf_ifs025&timezone=GMT&timeformat=unixtime&past_hours=3&forecast_days=7`;
  const res = await getJSON(u);
  const list = Array.isArray(res) ? res : [res];
  list.forEach((r, j) => {
    const h = r.hourly; if (!h) return;
    if (wx.start == null) wx.start = h.time[0] * 1000;
    const off = Math.round((h.time[0] * 1000 - wx.start) / 3600e3);
    wx.cities[b[j].id] = { off, a: enc(h.cloud_cover_best_match || h.cloud_cover || []), b: enc(h.cloud_cover_ecmwf_ifs025 || []) };
  });
  await new Promise(r => setTimeout(r, 400));
}
fs.writeFileSync(path.join(OUT, 'data', 'weather.json'), JSON.stringify(wx));
console.log('weather.json', fs.statSync(path.join(OUT, 'data', 'weather.json')).size);
