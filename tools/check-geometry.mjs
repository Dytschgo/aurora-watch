// Drift guard: the app keeps an inline copy of the aurora elevation geometry (it must also run on the
// claude.ai artifact host, where the SDK module is never loaded). This check fails CI if that copy and
// the SDK's ovalElevation() ever disagree. Run: node tools/check-geometry.mjs
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ovalElevation } from '../sdk/src/aurora-lens.js';

const html = fs.readFileSync(fileURLToPath(new URL('../site/index.html', import.meta.url)), 'utf8');
const src = html.slice(html.indexOf('function lookGuide('));
const elevLine = src.match(/elev = (deg\(Math\.atan2\([^;]+\));/);
const kmLine = src.match(/km = h\.aur\.near\.dl \* (\d+(?:\.\d+)?);/);
if (!elevLine || !kmLine) {
  console.error('check-geometry: could not find the elevation formula in lookGuide(); update this check with it.');
  process.exit(1);
}
const deg = (r) => r * 180 / Math.PI;
const appElevation = new Function('km', 'deg', `return ${elevLine[1]};`);
let worst = 0;
for (let gap = 0.5; gap <= 20; gap += 0.5) {
  const km = gap * Number(kmLine[1]);
  worst = Math.max(worst, Math.abs(appElevation(km, deg) - ovalElevation(gap)));
}
if (worst > 1e-9) {
  console.error(`check-geometry: app and SDK elevation differ by up to ${worst.toFixed(4)}°`);
  process.exit(1);
}
console.log('check-geometry: app and SDK elevation agree for latitude gaps 0.5–20°');
