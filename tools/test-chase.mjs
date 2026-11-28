import test from 'node:test';
import assert from 'node:assert/strict';
import { planChase, PILOT, SPOTS } from '../site/chase.mjs';
import { parseRoute } from '../site/chase-data.mjs';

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
const withSpot = (spot, sky, minutes = 50, extra = {}) => ({ spot, sky, road: { minutes, checked: hour, ...extra } });
const run = (home, spots, opts = {}) => planChase({ loc: origin, home, spots },
  { now: hour, altitude: () => -20, ...opts });

test('counts time after road travel and walk, and calculates a conservative deadline', () => {
  const model = run(cloudy, [withSpot(beach, short)]);
  assert.equal(model.recommendation.id, beach.id);
  const w = model.recommendation.window;
  assert.equal(w.arrival, hour + 55 * M);
  assert.equal(w.leaveBy, hour + 20 * M);
  assert.equal(w.viewingMinutes, 65);
  const later = run(cloudy, [withSpot(beach, short, 50, { checked: hour + 21 * M })], { now: hour + 21 * M });
  assert.equal(later.recommendation, null);
  assert.equal(later.ruledOut[0].reason, 'short-window');
});

test('rejects the unverified side of an hourly boundary and missing precipitation', () => {
  assert.equal(run(cloudy, [withSpot(beach, forecast([.1, .9, .1]), 0)]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { wet: null }), 0)]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { wet: .3 }), 0)]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { fog: .4 }), 0)]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, forecast(Array(8).fill(.1), { meps: Array(8).fill(.8) }), 0)]).recommendation, null);
});

test('requires fresh weather and road evidence and a budget that includes delays', () => {
  const old = forecast(Array(8).fill(.12), { issued: hour - 3 * H });
  assert.equal(run(cloudy, [withSpot(beach, old)]).recommendation, null);
  const oldFog = forecast(Array(8).fill(.12), { mepsIssued: hour - 7 * H });
  assert.equal(run(cloudy, [withSpot(beach, oldFog)]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, clear, 50, { checked: hour - 16 * M })]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(beach, clear, 50, { fallback: true })]).recommendation, null);
  assert.equal(run(cloudy, [withSpot(otertun, clear, 99)], { budget: 90 }).ruledOut[0].reason, 'over-budget');
  assert.equal(run(cloudy, [withSpot(hella, clear, 30)]).ruledOut[0].reason, 'unplowed');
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

test('uses a departure-specific road time for a future window and expires it after departure', () => {
  const later = forecast([.9, .9, .1, .1, .1, .9]);
  const departAt = hour + 65 * M;
  const pending = run(cloudy, [withSpot(beach, later, 50)]);
  assert.equal(pending.ruledOut[0].reason, 'future-route');
  assert.deepEqual(pending.ranked, []);
  const confirmed = run(cloudy, [withSpot(beach, later, 55, { departAt })]);
  assert.equal(confirmed.recommendation.window.depart, departAt);
  assert.equal(confirmed.recommendation.window.arrival, hour + 125 * M);
  const missed = run(cloudy, [withSpot(beach, later, 55, { departAt, checked: departAt })], { now: departAt + M });
  assert.equal(missed.ruledOut[0].reason, 'past-departure');
  assert.equal(missed.recommendation, null);
});

test('refuses an obstructed, ferry, or implausibly snapped road route', () => {
  const coords = [[origin.lon, origin.lat], [beach.lon, beach.lat]];
  const route = (extra = {}, statistic = {}, coordinates = coords) => JSON.stringify({
    externalApiStatus: null, routes: [{
      isObstructed: false, statistic: { totalTime: 89.1, totalLength: 3000, ferryCount: '0', ...statistic },
      features: [{ geometry: { type: 'LineString', coordinates }, properties: { isOutsideOfNorway: false, maneuverText: '{E6} Continue on the E6' } }],
      ...extra
    }]
  });
  assert.equal(parseRoute(route(), origin, beach).minutes, 90);
  assert.deepEqual(parseRoute(route(), origin, beach).steps, ['Continue on the E6']);
  assert.equal(parseRoute(route({ isObstructed: true }), origin, beach).reason, 'restricted');
  assert.equal(parseRoute(route({}, { ferryCount: 1 }), origin, beach).reason, 'restricted');
  assert.equal(parseRoute(route({}, {}, [[1, 1], coords[1]]), origin, beach).reason, 'no-route');
  assert.throws(() => parseRoute('{"routes":[],"externalApiStatus":"Unavailable"}', origin, beach));
  const departAt = hour + H;
  const actualArrival = new Date(departAt + 89.1 * M).toISOString();
  assert.equal(parseRoute(route({}, { arrivalTimeWithDelays: actualArrival }), origin, beach, departAt).departAt, departAt);
  assert.equal(parseRoute(route({}, { arrivalTimeWithDelays: actualArrival }), origin, beach, departAt + H).reason, 'no-route');
  assert.equal(parseRoute(route({ features: [{ geometry: { type: 'LineString', coordinates: coords }, properties: {} }] }), origin, beach).reason, 'no-route');
});
