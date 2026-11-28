// Run with Playwright installed: node --test tools/test-weather.mjs
// PLAYWRIGHT_MODULE and CHROME can point to an existing installation.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const site = new URL('../site/', import.meta.url);
const app = '<!doctype html><meta name="viewport" content="width=device-width">' +
  await readFile(new URL('index.html', site), 'utf8');
const H = 3600e3;
const date = Date.UTC(2026, 10, 28, 17);
const start = date - 3 * H;
const hourly = {
  builtAt: start, start, rec: { t: '2,'.repeat(95) + '2', c: '3,'.repeat(95) + '3' }
};
const map = JSON.parse(await readFile(new URL('data/cloudmap.json', site)));
map.start = map.builtAt = start;
const live = {
  timezone: 'Europe/Oslo',
  hourly: {
    time: Array.from({ length: 96 }, (_, i) => (start + i * H) / 1000),
    temperature_2m_best_match: Array(96).fill(8),
    weather_code_best_match: Array(96).fill(0),
    cloud_cover_best_match: Array(96).fill(20),
    cloud_cover_ecmwf_ifs025: Array(96).fill(25)
  }
};

test('weather loads independently and recovers from failed requests', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 320, height: 760 }, isMobile: true, reducedMotion: 'reduce'
  });
  page.setDefaultTimeout(4000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let releaseSpace;
  const space = new Promise(resolve => { releaseSpace = resolve; });
  let releaseWeather;
  const initialWeather = new Promise(resolve => { releaseWeather = resolve; });
  let weatherCalls = 0, mapCalls = 0, forecastCalls = 0;
  let providerAvailable = false, mapAvailable = false, savedAvailable = true;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === 'api.open-meteo.com') {
      weatherCalls++;
      return providerAvailable ? route.fulfill({ json: live }) : route.fulfill({ status: 429 });
    }
    if (url.hostname !== 'polar.test') return route.abort();
    if (url.pathname === '/') return route.fulfill({ body: app, contentType: 'text/html; charset=utf-8' });
    if (url.pathname === '/data/space.json') {
      await space;
      return route.fulfill({ status: 503 });
    }
    if (url.pathname === '/data/cloudmap.json') {
      mapCalls++;
      return mapAvailable ? route.fulfill({ json: map }) : route.fulfill({ status: 503 });
    }
    if (url.pathname.startsWith('/data/fc/')) {
      forecastCalls++;
      await initialWeather;
      return savedAvailable ? route.fulfill({ json: hourly }) : route.fulfill({ status: 503 });
    }
    try {
      const data = await readFile(new URL(url.pathname.slice(1), site));
      return route.fulfill({ body: data, contentType: 'application/json' });
    } catch { return route.fulfill({ status: 404 }); }
  });
  await page.goto(`http://polar.test/?geo=deny&now=${new Date(date).toISOString()}#weather`, {
    waitUntil: 'domcontentloaded'
  });
  await page.locator('#wx-status').getByText('Getting your forecast').waitFor({ timeout: 2000 });
  assert.equal(await page.locator('#simple-view').isHidden(), true);
  assert.equal(await page.locator('#pro-view').isHidden(), true);
  releaseWeather();
  await page.locator('#wx-now .wx-temp').waitFor({ timeout: 2000 });
  await page.locator('#wx-status').getByText(/limiting requests/).waitFor();
  assert.match(await page.locator('#wx-status').innerText(), /Showing the saved forecast/);
  assert.equal(forecastCalls, 1);
  await page.waitForFunction(() => document.querySelector('#map-time').textContent === 'Map unavailable');
  assert.equal(await page.locator('#map-play').isDisabled(), true);
  releaseSpace();

  await page.locator('#geo-btn').click();
  await page.locator('#loc-status').getByText(/Location access was blocked/).waitFor();
  savedAvailable = false;
  await page.locator('#city-search').fill('Fairbanks');
  await page.locator('#city-list').getByRole('option', { name: /Fairbanks/ }).waitFor();
  await page.locator('#city-search').press('Enter');
  await page.locator('#wx-status').getByText('Weather forecast unavailable').waitFor();
  assert.match(await page.locator('#place-name').innerText(), /Fairbanks/);
  assert.match(await page.locator('#place-tz').innerText(), /GMT-9/);
  assert.equal(weatherCalls, 1, 'city search honors the rate-limit cooldown');
  assert.equal(await page.locator('#wx-hourly').isHidden(), true);

  providerAvailable = mapAvailable = true;
  await page.getByRole('button', { name: 'Retry weather' }).click();
  await page.locator('#wx-now .wx-temp').getByText('8°', { exact: true }).waitFor();
  assert.equal(weatherCalls, 2);
  assert.match(await page.locator('#wx-foot').innerText(), /Open-Meteo forecast fetched/);
  assert.equal(await page.locator('#unit-btn').evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator('#map-time').innerText(), 'Map unavailable');
  await page.locator('#refresh-btn').click();
  await page.waitForFunction(() => !document.querySelector('#map-play').disabled);
  assert.equal(mapCalls, 2);
  assert.equal(weatherCalls, 3);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
});
