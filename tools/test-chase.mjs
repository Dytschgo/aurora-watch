import test from 'node:test';
import assert from 'node:assert/strict';
import { directionsUrl, planChase, PILOT, SPOTS } from '../site/chase.mjs';

const H = 3600e3;
const M = 60e3;
const hour = Date.UTC(2026, 10, 28, 20);
const origin = { ...PILOT, label: 'Tromsø, Norway' };
const [beach, hella, otertun] = SPOTS;
const forecast = (cloud, { fog = 0, wet = 0, meps = cloud, issued = hour - H / 4, mepsIssued = issued, fallback = false } = {}) => ({
  nordic: { issued, fallback, hours: cloud.map((value, i) => ({ t: hour + i * H, cloud: value, precip: i ? wet : null })) },
  meps: { issued: mepsIssued, hours: meps.map((value, i) => ({ t: hour + i * H, cloud: value, fog })) }
});
const cloudy = forecast(Array(8).fill(.95));
const clear = forecast(Array(8).fill(.12));
const short = forecast([.12, .12, .12, .95, .95]);
const withSpot = (spot, sky) => ({ spot, sky });
const run = (home, spots, opts = {}) => planChase({ loc: origin, home, spots },
  { now: hour, altitude: () => -20, ...opts });

test('shows when to be at a spot to catch 45 minutes of forecast clear sky', () => {
  const model = run(cloudy, [withSpot(beach, short)]);
  assert.equal(model.recommendation.id, beach.id);
  const w = model.recommendation.window;
  assert.equal(w.start, hour);
  assert.equal(w.readyBy, hour + 75 * M);
  assert.equal(w.viewingMinutes, 120);
  const later = run(cloudy, [withSpot(beach, short)], { now: hour + 76 * M });
  assert.equal(later.recommendation, null);
  assert.equal(later.ruledOut[0].reason, 'short-window');
});

test('rejects the unverified side of an hourly boundary and missing precipitation', () => {
  assert.equal(run(cloudy, [withSpot(beach, forecast([.1, .9, .1]))]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { wet: null }))]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { wet: .3 }))]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { fog: .4 }))]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { meps: Array(8).fill(.8) }))]).recommendation, null);
});

test('requires fresh forecasts and excludes unplowed and uncertain spots', () => {
  const old = forecast(Array(8).fill(.12), { issued: hour - 3 * H });
  assert.equal(run(cloudy, [withSpot(beach, old)]).recommendation, null);
  const oldFog = forecast(Array(8).fill(.12), { mepsIssued: hour - 7 * H });
  assert.equal(run(cloudy, [withSpot(beach, oldFog)]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.12), { fallback: true }))]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(hella, clear)]).ruledOut[0].reason, 'unplowed');
  const missingHome = run(null, [withSpot(beach, clear)]);
  assert.equal(missingHome.recommendation, null);
  assert.deepEqual(missingHome.ranked, []);
  assert.equal(missingHome.ruledOut[0].reason, 'start-unknown');
  assert.equal(run(cloudy, [withSpot(beach, clear)], { offline: true }).recommendation, null);
  assert.equal(run(forecast([.95, null, .95, .95]), [withSpot(beach, short)]).recommendation, null);
});

test('keeps a viable start as the recommendation when a drive offers no gain', () => {
  assert.equal(run(clear, [withSpot(beach, clear)]).recommendation.id, 'home');
  assert.equal(run(cloudy, [withSpot(beach, clear)], { altitude: () => -8 }).recommendation, null);
});

test('ranks later windows by sky conditions alone and expires a window before it closes', () => {
  const later = forecast([.9, .9, .1, .1, .1, .9]);
  const plan = run(cloudy, [withSpot(otertun, later), withSpot(beach, short)]);
  assert.deepEqual(plan.ranked.map(row => row.id), [beach.id, otertun.id]);
  assert.equal(plan.ranked[1].window.start, hour + 2 * H);
  assert.equal(plan.ranked[1].window.readyBy, hour + 195 * M);
});

test('opens a driving route from the selected origin to the access coordinates without a key', () => {
  const url = new URL(directionsUrl(beach, origin));
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps/dir/');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    api: '1', travelmode: 'driving', avoid: 'ferries',
    origin: `${origin.lat},${origin.lon}`, destination: `${beach.lat},${beach.lon}`
  });
});
