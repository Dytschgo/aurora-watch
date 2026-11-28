import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auroraBearing, ovalElevation, auroraTarget, compassWord, starPosition,
  poseFromOrientation, projectToScreen, guidance,
} from '../src/aurora-lens.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} expected ${b}±${tol}, got ${a}`);

test('Tromsø faces NNW toward the geomagnetic pole', () => {
  const b = auroraBearing(69.65, 18.96, 'north');
  near(b, 335, 3);
  assert.equal(compassWord(b), 'NNW');
});

test('south flips the bearing; overhead has none', () => {
  const n = auroraBearing(69.65, 18.96, 'north');
  near(auroraBearing(69.65, 18.96, 'south'), (n + 180) % 360, 1e-9);
  assert.equal(auroraBearing(69.65, 18.96, 'overhead'), null);
});

test('a 3° latitude gap puts the lower edge about 16° up', () => {
  near(ovalElevation(3), 16, 1);
  assert.equal(ovalElevation(0), 90);
  assert.ok(ovalElevation(12) < 0, 'far oval is below the horizon');
  assert.equal(ovalElevation(-1), null);
});

test('auroraTarget text', () => {
  assert.equal(auroraTarget({ lat: 69.65, lon: 18.96, latGap: 3 }).text, 'Face NNW, look about 16° above the horizon');
  assert.equal(auroraTarget({ lat: 69.65, lon: 18.96, direction: 'overhead' }).text, 'Look overhead');
});

test('Polaris sits near due north at the observer latitude', () => {
  const p = starPosition(2.53, 89.26, 69.65, 18.96, Date.parse('2026-11-27T15:00:00Z'));
  near(p.altitude, 69.65, 1.2);
  // Polaris is 0.74° off the pole, which spreads to ~2.1° of azimuth at 70° altitude.
  assert.ok(p.azimuth < 2.5 || p.azimuth > 357.5);
});

test('phone upright facing north reads heading 0, pitch 0', () => {
  const p = poseFromOrientation({ alpha: 0, beta: 90, gamma: 0 });
  near(p.heading, 0, 1e-6); near(p.pitch, 0, 1e-6); near(p.roll, 0, 1e-6);
});

test('phone upright facing east (alpha 270) reads heading 90', () => {
  near(poseFromOrientation({ alpha: 270, beta: 90, gamma: 0 }).heading, 90, 1e-6);
});

test('tilted back 30° looks 30° up; flat has no heading', () => {
  near(poseFromOrientation({ alpha: 0, beta: 120, gamma: 0 }).pitch, 30, 1e-6);
  assert.equal(poseFromOrientation({ alpha: 0, beta: 0, gamma: 0 }).heading, null);
});

test('projection puts the aim point at the centre', () => {
  const pose = { heading: 330, pitch: 16, roll: 0 };
  const c = projectToScreen(330, 16, pose, 400, 300);
  near(c.x, 200, 1e-6); near(c.y, 150, 1e-6);
  assert.ok(projectToScreen(330 + 30, 16, pose, 400, 300).x > 200, 'east of aim is to the right');
  assert.equal(projectToScreen(150, 0, pose, 400, 300), null, 'behind camera');
});

test('guidance', () => {
  const t = { bearing: 335, elevation: 16 };
  assert.equal(guidance(t, { heading: 335, pitch: 15 }).text, 'Aim steady');
  assert.equal(guidance(t, { heading: 300, pitch: 16 }).text, 'Turn right → 35°');
  assert.equal(guidance(t, { heading: 10, pitch: 40 }).text, '← Turn left 35° · ↓ Tilt down 24°');
});

test('unknown heading never guesses north', () => {
  const g = guidance({ bearing: 335, elevation: 16 }, { heading: null, pitch: 10 });
  assert.equal(g.onTarget, false);
  assert.equal(g.turn, null);
  assert.match(g.text, /^Lift the phone/);
  assert.equal(projectToScreen(335, 16, { heading: null, pitch: 10, roll: 0 }, 400, 300), null);
  // Overhead needs no heading: tilt guidance still works.
  assert.equal(guidance({ bearing: null, elevation: 90 }, { heading: null, pitch: 60 }).text, '↑ Tilt up 30°');
});

test('spoken cue has words, not arrows', () => {
  const g = guidance({ bearing: 335, elevation: 16 }, { heading: 10, pitch: 40 });
  assert.equal(g.speech, 'Turn left 35 degrees, tilt down 24 degrees.');
});
