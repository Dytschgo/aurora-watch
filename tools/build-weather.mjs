// Builds the extra weather files for the Weather page.
// Usage: node build-weather.mjs <outDir> [--skip-grid]
//   data/forecast.json  hourly weather per gazetteer city (Open-Meteo best_match), 7 days
//   data/cloudmap.json  3-hourly total cloud on a 2.5° grid over aurora latitudes, 7 days
//   data/land.json      land outlines (Natural Earth 1:50m via world-atlas), simplified, |lat| >= 30
import fs from 'node:fs';
import path from 'node:path';

const OUT = process.argv[2];
const skipGrid = process.argv.includes('--skip-grid');
const landOnly = process.argv.includes('--land-only');
const gridOnly = process.argv.includes('--grid-only');
const DLAT = 1.25, DLON = 3.75; // roughly square cells at aurora latitudes
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJSON(url, tries = 12) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'aurora-watch-snapshot/1.0' } });
      if (r.status === 429) { console.log('rate limited, waiting'); await sleep(i < 2 ? 65000 : 300000); continue; }
      if (!r.ok) throw new Error(r.status + ' ' + (await r.text()).slice(0, 200));
      return await r.json();
    } catch (e) {
      if (i === tries - 1) throw e;
      await sleep(3000);
    }
  }
}
const builtAt = Date.now();
const cities = JSON.parse(fs.readFileSync(path.join(OUT, 'data', 'cities.json'), 'utf8'));

// ---- 1. Hourly forecast per city ----
// Each variable is a comma-joined integer list; empty = missing.
// t, f: temperature / feels-like °C (rounded). p: precipitation probability %. r: precipitation mm x10.
// s: snowfall cm x10. c: WMO weather code. w, g: wind / gusts km/h. d: wind direction /10 (0..36).
const VARS = { t: 'temperature_2m', f: 'apparent_temperature', p: 'precipitation_probability', r: 'precipitation', s: 'snowfall',
  c: 'weather_code', w: 'wind_speed_10m', g: 'wind_gusts_10m', d: 'wind_direction_10m' };
const SCALE = { r: 10, s: 10, d: 0.1 };
const fc = { builtAt, source: 'https://open-meteo.com/en/docs', model: 'best_match', units: { t: '°C', w: 'km/h', r: 'mm', s: 'cm' }, start: null, step: 3600, cities: {} };
for (let i = landOnly || gridOnly ? cities.length : 0; i < cities.length; i += 50) {
  const b = cities.slice(i, i + 50);
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${b.map(c => c.lat).join(',')}&longitude=${b.map(c => c.lon).join(',')}` +
    `&hourly=${Object.values(VARS).join(',')}&timezone=GMT&timeformat=unixtime&past_hours=3&forecast_days=7`;
  const res = await getJSON(u);
  (Array.isArray(res) ? res : [res]).forEach((r, j) => {
    const h = r.hourly; if (!h) return;
    if (fc.start == null) fc.start = h.time[0] * 1000;
    const rec = { off: Math.round((h.time[0] * 1000 - fc.start) / 3600e3) };
    for (const [k, v] of Object.entries(VARS)) rec[k] = (h[v] || []).map(x => (x == null ? '' : Math.round(x * (SCALE[k] || 1)))).join(',');
    fc.cities[b[j].id] = rec;
  });
  await sleep(1500);
}
if (!landOnly && !gridOnly) {
fs.writeFileSync(path.join(OUT, 'data', 'forecast.json'), JSON.stringify(fc));
console.log('forecast.json', fs.statSync(path.join(OUT, 'data', 'forecast.json')).size);
{ const { execFileSync } = await import('node:child_process'); execFileSync(process.execPath, [path.join(HERE, 'split-fc.mjs'), OUT], { stdio: 'inherit' }); }
}

// ---- 2. Cloud grid ----
// Rows: 42.5..80 N and 37.5..55 S every 2.5°, columns -180..177.5 every 2.5°.
// One char per 3-hour step: 'a'+round(v/5), '-' missing. Row-major string per step.
if (!skipGrid && !landOnly) {
  const lats = [];
  for (let la = 80; la >= 42.5 - 1e-9; la -= DLAT) lats.push(+la.toFixed(2));
  for (let la = -37.5; la >= -55 - 1e-9; la -= DLAT) lats.push(+la.toFixed(2));
  const lons = []; for (let lo = -180; lo < 180 - 1e-9; lo += DLON) lons.push(+lo.toFixed(2));
  const pts = []; for (const la of lats) for (const lo of lons) pts.push([la, lo]);
  let start = null, steps = null;
  const vals = new Array(pts.length);
  for (let i = 0; i < pts.length; i += 100) {
    const b = pts.slice(i, i + 100);
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${b.map(p => p[0]).join(',')}&longitude=${b.map(p => p[1]).join(',')}` +
      `&hourly=cloud_cover&timezone=GMT&timeformat=unixtime&forecast_days=7`;
    const res = await getJSON(u);
    (Array.isArray(res) ? res : [res]).forEach((r, j) => {
      const h = r.hourly; if (!h) return;
      if (start == null) start = h.time[0] * 1000;
      const three = []; for (let k = 0; k < h.time.length; k += 3) three.push(h.cloud_cover[k]);
      steps = three.length; vals[i + j] = three;
    });
    process.stdout.write(`grid ${Math.min(i + 100, pts.length)}/${pts.length}\r`);
    await sleep(11000); // stay under the per-minute location limit
  }
  const enc = v => (v == null ? '-' : String.fromCharCode(97 + Math.round(Math.max(0, Math.min(100, v)) / 5)));
  const frames = [];
  for (let s = 0; s < steps; s++) frames.push(vals.map(v => enc(v ? v[s] : null)).join(''));
  const cm = { builtAt, source: 'https://open-meteo.com/en/docs', model: 'best_match', start, step: 3 * 3600e3, lats, dlat: DLAT, lon0: -180, dlon: DLON, ncol: lons.length, frames };
  fs.writeFileSync(path.join(OUT, 'data', 'cloudmap.json'), JSON.stringify(cm));
  console.log('\ncloudmap.json', fs.statSync(path.join(OUT, 'data', 'cloudmap.json')).size);
}

// ---- 3. Land outlines ----
// Decode TopoJSON land rings, simplify (Douglas-Peucker, 0.04°), keep rings reaching |lat| >= 30.
// Output: rings as flat arrays of integer hundredths of a degree, delta-encoded after the first point.
if (!fs.existsSync(path.join(HERE, 'dl', 'land-50m.json'))) console.log('land: tools/dl/land-50m.json missing, keeping the existing land.json');
else {
  const topo = JSON.parse(fs.readFileSync(path.join(HERE, 'dl', 'land-50m.json'), 'utf8'));
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  const arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
  const arc = i => (i >= 0 ? arcs[i] : arcs[~i].slice().reverse());
  const rings = [];
  const geoms = topo.objects.land.geometries || [topo.objects.land];
  for (const g of geoms) {
    const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
    for (const poly of polys) for (const ring of poly) {
      const pts = []; for (const ai of ring) { const a = arc(ai); pts.push(...(pts.length ? a.slice(1) : a)); }
      rings.push(pts);
    }
  }
  const dp = (pts, tol) => {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let md = 0, mi = -1;
      const [x1, y1] = pts[a], [x2, y2] = pts[b], dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1e-9;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (pts[i][0] - x1) - dx * (pts[i][1] - y1)) / L; if (d > md) { md = d; mi = i; } }
      if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  };
  const out = [];
  for (const r of rings) {
    if (!r.some(p => Math.abs(p[1]) >= 30)) continue;
    if (r.every(p => p[1] < -60)) continue; // Antarctica is never in view
    // Rings that cross the antimeridian jump by 360°; unwrap them so each ring is continuous.
    for (let i = 1; i < r.length; i++) { const d = r[i][0] - r[i - 1][0]; if (d > 180) r[i] = [r[i][0] - 360, r[i][1]]; else if (d < -180) r[i] = [r[i][0] + 360, r[i][1]]; }
    // Closed ring: split at the point farthest from the start, or DP sees a zero-length baseline.
    let m = 0, md = -1; r.forEach((q, i) => { const d = Math.hypot(q[0] - r[0][0], q[1] - r[0][1]); if (d > md) { md = d; m = i; } });
    const s = dp(r.slice(0, m + 1), 0.04).concat(dp(r.slice(m), 0.04).slice(1)); if (s.length < 4) continue;
    const q = []; let px = 0, py = 0;
    s.forEach(([x, y], i) => { const X = Math.round(x * 100), Y = Math.round(y * 100); q.push(i ? X - px : X, i ? Y - py : Y); px = X; py = Y; });
    out.push(q);
  }
  fs.writeFileSync(path.join(OUT, 'data', 'land.json'), JSON.stringify({ source: 'Natural Earth 1:50m (public domain) via world-atlas', rings: out }));
  console.log('land.json', fs.statSync(path.join(OUT, 'data', 'land.json')).size, out.length, 'rings');
}
