// Splits data/forecast.json into data/fc/<cityId>.json so the page loads one city at a time.
import fs from 'node:fs'; import path from 'node:path';
const OUT = process.argv[2], src = path.join(OUT, 'data', 'forecast.json');
const fc = JSON.parse(fs.readFileSync(src, 'utf8'));
fs.rmSync(path.join(OUT, 'data', 'fc'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'data', 'fc'), { recursive: true });
let n = 0, max = 0;
const HOURS = 7 * 24 + 3; // the API sometimes returns 16 days; keep what the page shows
for (const [id, rec] of Object.entries(fc.cities)) {
  for (const k of Object.keys(rec)) if (k !== 'off') rec[k] = String(rec[k]).split(',').slice(0, HOURS).join(',');
  const f = path.join(OUT, 'data', 'fc', id + '.json');
  fs.writeFileSync(f, JSON.stringify({ builtAt: fc.builtAt, source: fc.source, model: fc.model, start: fc.start, step: fc.step, rec }));
  n++; max = Math.max(max, fs.statSync(f).size);
}
fs.rmSync(src);
console.log('fc files', n, 'max bytes', max);
