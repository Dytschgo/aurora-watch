// Run with Playwright installed: node --test tools/test-chase-browser.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { PILOT, SPOTS } from '../site/chase.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const site = new URL('../site/', import.meta.url);
const html = '<!doctype html><meta name="viewport" content="width=device-width">' +
  await readFile(new URL('index.html', site), 'utf8');
const H = 3600e3;
const instant = Date.UTC(2026, 10, 28, 20);
const routes = SPOTS.filter(spot => !spot.unplowed);
const points = [PILOT, ...routes];

function coverage(query, point, meps) {
  const fields = query.split(',').filter(field => field.includes('[0:20]')).map(field => field.split('[')[0]);
  const rows = ['---------------------------------------------', `forecast_reference_time, ${instant / 1000}`,
    'time[21]', Array.from({ length: 21 }, (_, i) => (instant + i * H) / 1000).join(','),
    'latitude.latitude[1][1]', `[0], ${point.lat}`, 'longitude.longitude[1][1]', `[0], ${point.lon}`];
  for (const field of fields) {
    if (field === 'time') continue;
    rows.push(`${field}.${field}[21][1][1]`);
    for (let i = 0; i < 21; i++) {
      const obscured = point === PILOT || (point.id === 'otertun' ? i < 2 || i >= 5 : i >= 3);
      const v = field === 'precipitation_amount' || field === 'fog_area_fraction' ? 0 : obscured ? .96 : .05;
      rows.push(`[${i}][0]${meps ? '[0]' : ''}, ${v}`);
    }
  }
  return rows.join('\n');
}

test('a chase compares arrival windows on a narrow screen and withdraws estimates offline', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 320, height: 780 }, isMobile: true, reducedMotion: 'reduce', colorScheme: 'light' });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(time => {
    const OriginalDate = Date;
    const delta = time - OriginalDate.now();
    window.Date = class extends OriginalDate {
      constructor(...args) { super(...(args.length ? args : [OriginalDate.now() + delta])); }
      static now() { return OriginalDate.now() + delta; }
    };
  }, instant);

  const forecastPoints = { nordic: 0, meps: 0 };
  let roadChecks = 0, offline = false;
  const scheduled = [];
  let finishOtertun;
  const otertunPending = new Promise(resolve => { finishOtertun = resolve; });
  await page.route('**/*', async request => {
    const u = new URL(request.request().url());
    if (u.hostname === 'thredds.met.no') {
      if (offline) return request.abort();
      if (u.pathname.endsWith('.xml')) return request.fulfill({ body: '<dataset urlPath="mepslatest/meps_det_2_5km_20261128T18Z.ncml"/>' });
      const meps = u.pathname.includes('mepslatest');
      const point = points[forecastPoints[meps ? 'meps' : 'nordic']++];
      return request.fulfill({ body: coverage(decodeURIComponent(u.search.slice(1)), point, meps) });
    }
    if (u.hostname === 'www.vegvesen.no') {
      if (offline) return request.abort();
      roadChecks++;
      const [a, b] = u.searchParams.get('Stops').split(';').map(s => s.split(',').map(Number));
      const spot = routes.find(s => Math.abs(s.lat - b[1]) < .001);
      if (spot.id === 'otertun') await otertunPending;
      const start = u.searchParams.get('StartTime');
      if (start) scheduled.push(start);
      const totalTime = spot.id === 'telegrafbukta' ? 36 : start ? 89 : 75;
      return request.fulfill({ json: {
        externalApiStatus: null, routes: [{
          statistic: { totalTime, totalLength: 3000, ferryCount: '0',
            arrivalTimeWithDelays: start ? new Date(instant + (35 + totalTime) * 60e3).toISOString() : undefined },
          isObstructed: false, features: [{
            geometry: { type: 'LineString', coordinates: [a, b] },
            properties: { maneuverText: spot.id === 'telegrafbukta' ? '{Kv} Follow Kvaløyvegen' : '{E8} Continue on the E8' }
          }]
        }]
      } });
    }
    if (u.hostname !== 'polar.test') return request.abort();
    if (u.pathname === '/') return request.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
    try {
      const body = await readFile(new URL(u.pathname.slice(1), site));
      const contentType = u.pathname.endsWith('.mjs') ? 'text/javascript' : u.pathname.endsWith('.css') ? 'text/css' : 'application/json';
      return request.fulfill({ body, contentType });
    } catch { return request.fulfill({ status: 404 }); }
  });

  await page.goto('http://polar.test/?geo=deny#chase');
  await page.locator('#cs-sub').getByText(/Checked [12] of 3 locations/).waitFor();
  finishOtertun();
  await page.locator('#cs-word').getByText('Clearer skies at Telegrafbukta').waitFor();
  const beach = page.locator('[data-spot="telegrafbukta"]');
  assert.match(await beach.innerText(), /Estimated latest departure 21:34/);
  assert.match(await page.locator('#cs-sub').innerText(), /Leave now to be ready to look around 21:41\. Estimated latest departure 21:34/);
  await page.getByRole('button', { name: 'Show checked directions' }).click();
  await beach.getByText('Follow Kvaløyvegen', { exact: true }).waitFor();
  const maps = new URL(await beach.getByRole('link', { name: 'Compare in Google Maps' }).getAttribute('href'));
  assert.equal(maps.hostname, 'www.google.com');
  assert.equal(maps.searchParams.get('origin'), `${PILOT.lat},${PILOT.lon}`);
  assert.equal(maps.searchParams.get('destination'), `${SPOTS[0].lat},${SPOTS[0].lon}`);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    assert.equal(await page.locator('#cs-go').evaluate(el => {
      const label = getComputedStyle(el);
      const radio = getComputedStyle(document.querySelector('#cs-check'));
      return label.backgroundColor !== radio.backgroundColor && label.backgroundColor !== label.color;
    }), true, `Directions is legible in ${colorScheme} mode`);
  }
  assert.equal(roadChecks, 3);
  assert.deepEqual(scheduled, ['20261128213500']);
  assert.equal(await page.locator('#chase').evaluate(el => el.scrollWidth <= el.clientWidth), true);
  await page.getByText('Ruled out (2)', { exact: true }).click();
  await page.getByText(/Winter parking is unplowed/).waitFor();
  await page.getByText(/89 min by road exceeds/).waitFor();
  await page.getByRole('radio', { name: '30 min' }).check();
  await page.locator('#cs-word').getByText('No worthwhile chase').waitFor();
  assert.equal(roadChecks, 3);
  await page.getByRole('radio', { name: '90 min' }).check();
  const otertun = page.locator('[data-spot="otertun"]');
  assert.match(await otertun.innerText(), /Leave around 21:35 to be ready to look around 23:14/);
  await otertun.getByText('Checked directions', { exact: true }).click();
  await otertun.getByText(/Road time checked for 21:35/).waitFor();
  await page.getByRole('radio', { name: '60 min' }).check();
  await page.locator('#cs-word').getByText('Clearer skies at Telegrafbukta').waitFor();
  if (process.env.CHASE_SCREENSHOT) await page.screenshot({ path: process.env.CHASE_SCREENSHOT });

  offline = true;
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  await page.reload();
  await page.locator('#cs-word').getByText('You’re offline').waitFor();
  assert.equal(await page.getByText('Checked directions', { exact: true }).count(), 0);
  assert.equal(roadChecks, 3);

  await page.locator('#geo-btn').click();
  await page.locator('#loc-status').getByText(/Location access was blocked/).waitFor();
  await page.locator('#cs-origin').click();
  assert.equal(await page.locator('#city-search').evaluate(el => el === document.activeElement), true);
  await page.locator('#city-search').fill('Fairbanks');
  await page.locator('#city-list').getByRole('option', { name: /Fairbanks/ }).waitFor();
  await page.locator('#city-search').press('Enter');
  assert.equal(await page.locator('#chase').isHidden(), true);
  assert.deepEqual(errors, []);
});
