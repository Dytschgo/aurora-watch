import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrientationTracker } from '../src/aurora-lens.js';

function fakeWindow(extra = {}) {
  const w = new EventTarget();
  w.DeviceOrientationEvent = class {};
  w.matchMedia = () => ({ matches: true });
  return Object.assign(w, extra);
}
const orient = (props, type = 'deviceorientationabsolute') => Object.assign(new Event(type), props);

test('Android absolute events become poses', async () => {
  const win = fakeWindow(), poses = [], codes = [];
  const t = createOrientationTracker({ target: win, timeoutMs: 0, onPose: (p) => poses.push(p), onStatus: (s) => codes.push(s.code) });
  assert.equal(await t.start(), true);
  win.dispatchEvent(orient({ alpha: 270, beta: 90, gamma: 0, absolute: true }));
  assert.equal(poses.length, 1);
  assert.ok(Math.abs(poses[0].heading - 90) < 1e-6);
  assert.equal(poses[0].source, 'absolute');
  win.dispatchEvent(orient({ alpha: 0, beta: 90, gamma: 0, absolute: false }, 'deviceorientation'));
  assert.equal(poses.length, 1, 'relative events without a compass are ignored');
  t.stop();
  assert.deepEqual(codes, ['waiting', 'live', 'stopped']);
});

test('iOS needs a flat hold, then anchors to webkitCompassHeading', async () => {
  let asked = 0;
  const win = fakeWindow();
  win.DeviceOrientationEvent = { requestPermission: async () => { asked++; return 'granted'; } };
  const poses = [], codes = [];
  const t = createOrientationTracker({ target: win, timeoutMs: 0, onPose: (p) => poses.push(p), onStatus: (s) => codes.push(s.code) });
  await t.start();
  assert.equal(asked, 1);
  win.dispatchEvent(orient({ alpha: 10, beta: 90, gamma: 0, webkitCompassHeading: 40 }, 'deviceorientation'));
  assert.equal(poses.length, 0); assert.ok(codes.includes('calibrate-flat'));
  // Flat: compass 40 with relative alpha 10 → offset 50.
  win.dispatchEvent(orient({ alpha: 10, beta: 0, gamma: 0, webkitCompassHeading: 40 }, 'deviceorientation'));
  // Lift upright, still facing the same way: relative alpha unchanged, heading should be ~40.
  win.dispatchEvent(orient({ alpha: 10, beta: 90, gamma: 0, webkitCompassHeading: 40 }, 'deviceorientation'));
  const last = poses.at(-1);
  assert.ok(Math.abs(last.heading - 40) < 1e-6, `heading ${last.heading}`);
  assert.equal(last.source, 'ios');
  t.stop();
});

test('denied permission and timeout', async () => {
  const win = fakeWindow();
  win.DeviceOrientationEvent = { requestPermission: async () => 'denied' };
  const codes = [];
  const t = createOrientationTracker({ target: win, onStatus: (s) => codes.push(s.code) });
  assert.equal(await t.start(), false);
  assert.ok(codes.includes('denied'));

  const win2 = fakeWindow(), codes2 = [];
  const t2 = createOrientationTracker({ target: win2, timeoutMs: 20, onStatus: (s) => codes2.push(s.code) });
  await t2.start();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(codes2.includes('timeout')); assert.equal(t2.running, false);
});
