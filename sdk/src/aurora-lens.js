/*!
 * Aurora Lens SDK — point a phone camera at where the aurora should be.
 * Zero dependencies. Works in any secure (HTTPS) top-level page, PWA, or a
 * WebView / Capacitor shell that grants camera + motion sensors.
 * MIT License.
 */

export const VERSION = '0.2.0';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const RAD = Math.PI / 180;
const radians = (v) => v * RAD;
const degrees = (v) => v / RAD;
const wrap = (v) => ((v % 360) + 360) % 360;
const signed = (v) => wrap(v + 180) - 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const isNum = Number.isFinite;

const DIRECTIONS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** 16-point compass word for a bearing in degrees, e.g. 335 → "NNW". */
export function compassWord(bearing) {
  return DIRECTIONS[Math.round(wrap(bearing) / 22.5) % 16];
}

// ---------------------------------------------------------------------------
// Geometry: where the aurora is
// ---------------------------------------------------------------------------

/** Approximate geomagnetic north pole (NOAA, epoch 2025). */
export const GEOMAGNETIC_POLE = Object.freeze({ lat: 80.8, lon: -72.7 });
const EARTH_RADIUS_KM = 6371;
const KM_PER_DEG = 111;

/**
 * True bearing (degrees from true north) toward the auroral oval.
 * `direction` is 'north' (oval is poleward of you), 'south' (you are inside
 * or poleward of the oval, so look the other way) or 'overhead'.
 * Returns null for 'overhead' or when you stand on the pole itself.
 */
export function auroraBearing(lat, lon, direction = 'north', pole = GEOMAGNETIC_POLE) {
  if (direction !== 'north' && direction !== 'south') return null;
  const from = radians(lat);
  const to = radians(pole.lat);
  const dLon = radians(pole.lon - lon);
  const east = Math.sin(dLon) * Math.cos(to);
  const north = Math.cos(from) * Math.sin(to) - Math.sin(from) * Math.cos(to) * Math.cos(dLon);
  if (Math.hypot(east, north) < 1e-8) return null;
  return wrap(degrees(Math.atan2(east, north)) + (direction === 'south' ? 180 : 0));
}

/**
 * Elevation (degrees above the horizon) of the lower edge of an aurora at
 * `altitudeKm`, `latGap` degrees of latitude away. Uses the spherical
 * curvature approximation. Negative means it is below your horizon.
 */
export function ovalElevation(latGap, altitudeKm = 105) {
  if (!isNum(latGap) || latGap < 0) return null;
  if (latGap === 0) return 90;
  const d = latGap * KM_PER_DEG;
  return degrees(Math.atan2(altitudeKm - (d * d) / (2 * EARTH_RADIUS_KM), d));
}

/**
 * Full target for a viewer. `latGap` is how many degrees of latitude lie
 * between you and the visible edge of the oval (e.g. from NOAA OVATION).
 */
export function auroraTarget({ lat, lon, direction = 'north', latGap = null, altitudeKm = 105 }) {
  const bearing = auroraBearing(lat, lon, direction);
  const elevation = direction === 'overhead' ? 90 : bearing !== null ? ovalElevation(latGap, altitudeKm) : null;
  return { bearing, elevation, direction, text: targetText(direction, bearing, elevation) };
}

function targetText(direction, bearing, elevation) {
  if (direction === 'overhead') return 'Look overhead';
  if (direction !== 'north' && direction !== 'south') return 'No aurora direction supplied';
  const face = bearing === null ? 'Bearing unavailable' : `Face ${compassWord(bearing)}`;
  const up = elevation === null ? 'height above the horizon unknown'
    : elevation < 0 ? 'estimated lower edge below the horizon'
      : `look about ${Math.round(elevation)}° above the horizon`;
  return `${face}, ${up}`;
}

// ---------------------------------------------------------------------------
// Stars
// ---------------------------------------------------------------------------

/** Rounded J2000 positions: [RA hours, Dec degrees]. */
export const STAR_PATTERNS = Object.freeze([
  { name: 'Big Dipper', points: [[12.257, 57.03], [11.897, 53.69], [11.031, 56.38],
    [11.062, 61.75], [12.257, 57.03], [12.900, 55.96], [13.399, 54.93], [13.793, 49.31]] },
  { name: 'Cassiopeia’s W', points: [[0.153, 59.15], [0.675, 56.54], [0.945, 60.72], [1.430, 60.24], [1.907, 63.67]] },
  { name: 'Orion’s Belt', points: [[5.533, -0.30], [5.603, -1.20], [5.679, -1.94]] },
]);

/** Local azimuth/altitude (degrees) of a star at `time` (ms since epoch). */
export function starPosition(raHours, decDeg, lat, lon, time = Date.now()) {
  const days = time / 86400000 - 10957.5; // days since J2000 noon UTC
  const hour = radians(wrap(280.46061837 + 360.98564736629 * days + lon - raHours * 15));
  const dec = radians(decDeg);
  const obs = radians(lat);
  const east = -Math.cos(dec) * Math.sin(hour);
  const north = Math.sin(dec) * Math.cos(obs) - Math.cos(dec) * Math.cos(hour) * Math.sin(obs);
  const up = Math.sin(dec) * Math.sin(obs) + Math.cos(dec) * Math.cos(hour) * Math.cos(obs);
  return { azimuth: wrap(degrees(Math.atan2(east, north))), altitude: degrees(Math.atan2(up, Math.hypot(east, north))) };
}

// ---------------------------------------------------------------------------
// Device pose and screen projection
// ---------------------------------------------------------------------------

/**
 * Converts DeviceOrientation angles into where the REAR camera points.
 * Returns { heading, pitch, roll } in degrees. heading is null when the
 * camera points (almost) straight up or down. `yawOffset` is added to the
 * heading (used on iOS, where alpha is relative).
 */
export function poseFromOrientation({ alpha, beta, gamma }, yawOffset = 0) {
  const a = radians(alpha), b = radians(beta), g = radians(gamma);
  // Rear camera axis [0, 0, -1] rotated from device frame into east/north/up.
  const east = -Math.cos(a) * Math.sin(g) - Math.sin(a) * Math.sin(b) * Math.cos(g);
  const north = -Math.sin(a) * Math.sin(g) + Math.cos(a) * Math.sin(b) * Math.cos(g);
  const horizontal = Math.hypot(east, north);
  return {
    heading: horizontal < 0.05 ? null : wrap(degrees(Math.atan2(east, north)) + yawOffset),
    pitch: degrees(Math.atan2(-Math.cos(b) * Math.cos(g), horizontal)),
    roll: degrees(Math.atan2(-Math.cos(b) * Math.sin(g), Math.sin(b))),
  };
}

/**
 * Projects a sky point onto a camera image of `width`×`height` CSS px with a
 * horizontal field of view of `fov` degrees. Returns {x, y} or null when the
 * point is behind the camera.
 */
export function projectToScreen(azimuth, altitude, pose, width, height, fov = 60) {
  const cx = width / 2, cy = height / 2;
  const focal = cx / Math.tan(radians(fov / 2));
  const pitch = radians(pose.pitch), roll = radians(pose.roll || 0);
  if (pose.heading == null && altitude < 89.5) return null; // no heading: only the zenith has a known place
  const angle = radians(signed(azimuth - (pose.heading ?? 0)));
  const alt = radians(altitude);
  const side = Math.sin(angle) * Math.cos(alt);
  const forward = Math.cos(angle) * Math.cos(alt);
  const up = Math.sin(alt);
  const depth = forward * Math.cos(pitch) + up * Math.sin(pitch);
  if (depth < 0.05) return null;
  const lift = up * Math.cos(pitch) - forward * Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  return {
    x: cx + focal * (side * cr + lift * sr) / depth,
    y: cy - focal * (lift * cr - side * sr) / depth,
  };
}

/**
 * Turn/tilt instructions from a pose to a target. `tolerance` degrees counts
 * as on target. Returns { turn, tilt, onTarget, text }.
 */
export function guidance(target, pose, tolerance = 4) {
  const tiltBy = target.elevation == null || target.elevation < 0 ? null : target.elevation - pose.pitch;
  // A target with a bearing can't be aimed at without a heading: say so instead of guessing north.
  if (target.bearing != null && pose.heading == null) {
    return { turn: null, tilt: tiltBy, onTarget: false, text: 'Lift the phone upright to get a compass heading',
      speech: 'Lift the phone upright to get a compass heading.' };
  }
  const offset = target.bearing == null ? null : signed(target.bearing - pose.heading);
  const turn = offset === null || Math.abs(offset) <= tolerance ? 0 : offset;
  const tilt = tiltBy === null || Math.abs(tiltBy) <= tolerance ? 0 : tiltBy;
  const parts = [], said = [];
  if (turn) {
    parts.push(turn < 0 ? `← Turn left ${Math.round(-turn)}°` : `Turn right → ${Math.round(turn)}°`);
    said.push(`turn ${turn < 0 ? 'left' : 'right'} ${Math.round(Math.abs(turn))} degrees`);
  }
  if (tilt) {
    parts.push(tilt > 0 ? `↑ Tilt up ${Math.round(tilt)}°` : `↓ Tilt down ${Math.round(-tilt)}°`);
    said.push(`tilt ${tilt > 0 ? 'up' : 'down'} ${Math.round(Math.abs(tilt))} degrees`);
  }
  const onTarget = !parts.length && tiltBy !== null;
  const idle = onTarget ? 'Aim steady' : 'Scan the sky';
  const speech = said.length ? said.join(', ').replace(/^./, (c) => c.toUpperCase()) + '.' : onTarget ? 'On target. Hold steady.' : 'Scan the sky.';
  return { turn: offset, tilt: tiltBy, onTarget, text: parts.join(' · ') || idle, speech };
}

// ---------------------------------------------------------------------------
// Sensors
// ---------------------------------------------------------------------------

const portrait = (win) => !win.matchMedia || win.matchMedia('(orientation: portrait)').matches;

/**
 * Compass + tilt tracking for the rear camera.
 *
 *   const t = createOrientationTracker({ onPose, onStatus });
 *   button.onclick = () => t.start();   // must run inside a user tap
 *
 * Status codes: 'requesting', 'calibrate-flat', 'lift', 'waiting', 'live',
 * 'rotate-portrait', 'unsupported', 'denied', 'timeout', 'stopped'.
 * Poses are { heading (magnetic), pitch, roll, source: 'ios'|'absolute' }.
 */
export function createOrientationTracker({ onPose = () => {}, onStatus = () => {}, timeoutMs = 15000, requirePortrait = true, target } = {}) {
  const win = target || globalThis;
  let running = false, yawOffset = null, timer = 0, lastStatus = '';
  const status = (code, message) => {
    if (code === lastStatus) return;
    lastStatus = code; onStatus({ code, message });
  };

  function onEvent(event) {
    if (!running) return;
    if (requirePortrait && !portrait(win)) { status('rotate-portrait', 'Hold the phone in portrait.'); return; }
    const { alpha, beta, gamma, webkitCompassHeading: compass, webkitCompassAccuracy: accuracy } = event;
    if (![alpha, beta, gamma].every(isNum)) return;
    const ios = isNum(compass);
    if (!ios && event.absolute !== true) return;
    if (ios && yawOffset === null) {
      if (compass < 0 || (isNum(accuracy) && accuracy < 0)) return;
      if (Math.abs(beta) > 20 || Math.abs(gamma) > 20) {
        status('calibrate-flat', 'Hold the phone flat, screen up, to set the compass. Then lift it to aim.');
        return;
      }
      yawOffset = wrap(compass + alpha);
    }
    const p = poseFromOrientation({ alpha, beta, gamma }, ios ? yawOffset : 0);
    if (p.heading !== null) { clearTimeout(timer); status('live', 'Live'); }
    else status('lift', 'Compass set. Lift the phone upright to aim.');
    onPose({ ...p, source: ios ? 'ios' : 'absolute' });
  }

  async function start() {
    if (running) return true;
    const DOE = win.DeviceOrientationEvent;
    if (!DOE) { status('unsupported', 'This device has no orientation sensors.'); return false; }
    if (typeof DOE.requestPermission === 'function') {
      status('requesting', 'Waiting for motion permission…');
      try {
        if (await DOE.requestPermission(true) !== 'granted') { status('denied', 'Motion access declined.'); return false; }
      } catch {
        status('denied', 'Motion access unavailable.'); return false;
      }
    }
    running = true; yawOffset = null;
    win.addEventListener('deviceorientationabsolute', onEvent);
    win.addEventListener('deviceorientation', onEvent);
    status('waiting', 'Waiting for compass and tilt. On iPhone, start with the screen flat and facing up.');
    if (timeoutMs > 0) timer = setTimeout(() => { stop(); status('timeout', 'Compass or tilt unavailable.'); }, timeoutMs);
    return true;
  }

  function stop() {
    if (!running) return;
    running = false; clearTimeout(timer);
    win.removeEventListener('deviceorientationabsolute', onEvent);
    win.removeEventListener('deviceorientation', onEvent);
    status('stopped', 'Stopped.');
  }

  /** Forget the iOS compass anchor; the next flat hold sets it again. */
  function recalibrate() { yawOffset = null; lastStatus = ''; }

  return { start, stop, recalibrate, get running() { return running; } };
}

/**
 * Opens the rear camera into `video` (optional). Resolves to
 * { stream, stop() }. Rejects with an Error whose `code` is 'insecure',
 * 'unsupported', 'denied' or 'front-only'.
 */
export async function openRearCamera(video) {
  const fail = (code, msg) => Object.assign(new Error(msg), { code });
  if (globalThis.isSecureContext === false) throw fail('insecure', 'The camera needs an HTTPS page.');
  const md = globalThis.navigator?.mediaDevices;
  if (!md?.getUserMedia) throw fail('unsupported', 'This browser has no camera access.');
  let stream;
  try {
    stream = await md.getUserMedia({ audio: false, video: { facingMode: { exact: 'environment' } } });
  } catch (e) {
    throw fail('denied', e?.message || 'Rear camera denied or unavailable.');
  }
  const stopAll = () => stream.getTracks().forEach((t) => t.stop());
  const track = stream.getVideoTracks()[0];
  if (!track || track.getSettings?.().facingMode === 'user') { stopAll(); throw fail('front-only', 'Rear camera unavailable.'); }
  if (video) {
    video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
    video.srcObject = stream;
    try { await video.play(); } catch (e) { stopAll(); if (video.srcObject === stream) video.srcObject = null; throw fail('denied', e?.message || 'Camera playback blocked.'); }
  }
  return { stream, track, stop() { stopAll(); if (video && video.srcObject === stream) video.srcObject = null; } };
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export const DEFAULT_THEME = Object.freeze({
  ink: '#f1faff', muted: '#a0b7c9', accent: '#9af2c9', star: '#b8dbff', shadow: '#0b1623',
  font: '600 13px system-ui, sans-serif',
});

function painter(ctx, theme) {
  const text = (label, x, y, color = theme.ink) => {
    ctx.fillStyle = color; ctx.strokeStyle = theme.shadow; ctx.lineWidth = 3; ctx.font = theme.font;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.strokeText(label, x, y); ctx.fillText(label, x, y);
  };
  const line = (x1, y1, x2, y2, color, width = 1) => {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
  };
  const dot = (x, y, r, color) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = color; ctx.fill(); };
  return { text, line, dot };
}

/** Static compass with an arrow toward `target.bearing`. */
export function drawCompass(ctx, width, height, target, theme = DEFAULT_THEME) {
  const { text, line, dot } = painter(ctx, theme);
  const x = width / 2, y = height / 2, r = Math.min(x, y) * 0.62;
  ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); ctx.strokeStyle = theme.muted; ctx.lineWidth = 1; ctx.stroke();
  for (let s = 0; s < 16; s++) {
    const a = radians(s * 22.5), u = Math.sin(a), v = -Math.cos(a);
    line(x + u * (r - 6), y + v * (r - 6), x + u * r, y + v * r, theme.muted);
    if (s % 4 === 0) text(DIRECTIONS[s], x + u * (r + 17), y + v * (r + 17));
  }
  dot(x, y, 3, theme.ink);
  if (target.bearing == null) {
    if (target.direction === 'overhead') text('↑  Zenith', x, y - 24, theme.accent);
    return;
  }
  const a = radians(target.bearing), tx = x + Math.sin(a) * (r - 10), ty = y - Math.cos(a) * (r - 10);
  line(x, y, tx, ty, theme.accent, 3);
  for (const w of [-0.6, 0.6]) line(tx, ty, tx - 13 * Math.sin(a + w), ty + 13 * Math.cos(a + w), theme.accent, 3);
}

/**
 * Live overlay: horizon line, target marker and (optionally) star patterns.
 * `pose.heading` must be TRUE north here. Returns the names of star
 * patterns in frame (or null when stars were not drawn).
 */
export function drawOverlay(ctx, width, height, { pose, target, stars = null, fov = 60, theme = DEFAULT_THEME, horizon = true }) {
  const { text, line, dot } = painter(ctx, theme);
  const x = width / 2, y = height / 2, len = Math.hypot(x, y);
  const focal = x / Math.tan(radians(fov / 2));
  const pitch = radians(pose.pitch), roll = radians(pose.roll || 0), cr = Math.cos(roll), sr = Math.sin(roll);
  const h = focal * Math.tan(pitch), hx = x - h * sr, hy = y + h * cr;
  if (horizon && Math.abs(h) < len) {
    line(hx - len * cr, hy - len * sr, hx + len * cr, hy + len * sr, theme.shadow, 4);
    line(hx - len * cr, hy - len * sr, hx + len * cr, hy + len * sr, theme.ink, 1);
    if (hy > 18 && hy < height - 22) text('Horizon', hx, hy + 14);
  }
  const inFrame = (p) => p && p.x > 8 && p.x < width - 8 && p.y > 8 && p.y < height - 8;
  const project = (az, alt) => projectToScreen(az, alt, pose, width, height, fov);

  let visible = null;
  if (stars && pose.heading !== null) {
    visible = [];
    for (const pattern of STAR_PATTERNS) {
      const pts = pattern.points.map(([ra, dec]) => {
        const s = starPosition(ra, dec, stars.lat, stars.lon, stars.time ?? Date.now());
        return s.altitude > 0 ? project(s.azimuth, s.altitude) : null;
      });
      pts.forEach((p, i) => {
        const prev = pts[i - 1];
        if (p && prev) line(prev.x, prev.y, p.x, p.y, theme.star);
        if (inFrame(p)) dot(p.x, p.y, 2.5, theme.star);
      });
      const anchor = pts.find(inFrame);
      if (anchor) {
        visible.push(pattern.name);
        text(pattern.name, clamp(anchor.x, 58, width - 58), clamp(anchor.y - 12, 16, height - 15), theme.star);
      }
    }
  }
  if (target.elevation != null && target.elevation >= 0 && (pose.heading !== null || target.direction === 'overhead')) {
    const p = project(target.bearing ?? 0, target.elevation);
    if (inFrame(p)) { dot(p.x, p.y, 7, theme.shadow); dot(p.x, p.y, 4, theme.accent); }
  }
  return visible;
}

// ---------------------------------------------------------------------------
// The lens: camera + sensors + overlay in one element
// ---------------------------------------------------------------------------

/**
 * Mounts a camera view into `container` and guides the user toward the aurora.
 *
 *   const lens = createAuroraLens(el, { lat: 69.65, lon: 18.96, latGap: 3 });
 *   button.onclick = () => lens.start();
 *   lens.on('change', (s) => label.textContent = s.target.text);
 *
 * Options: lat, lon, direction ('north'|'south'|'overhead'), latGap,
 * declination (degrees, east positive; needed for true-north stars and an
 * exact bearing in live mode), stars (bool), fov (60), altitudeKm (105),
 * theme, showCue (true), announce (true: screen-reader cue), timeoutMs (15000),
 * staleMs (10000: after this long without a reading, status 'stale'; the last pose is kept).
 */
export function createAuroraLens(container, options = {}) {
  if (!container) throw new Error('createAuroraLens: container element is required');
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  let opts = { direction: 'north', latGap: null, declination: null, stars: false, fov: 60, altitudeKm: 105,
    theme: DEFAULT_THEME, showCue: true, announce: true, timeoutMs: 15000, staleMs: 10000, ...options };

  const root = doc.createElement('div');
  root.className = 'aurora-lens';
  root.style.cssText = 'position:relative;display:grid;width:100%;height:100%;overflow:hidden;';
  const video = doc.createElement('video');
  video.muted = true; video.playsInline = true; video.autoplay = true;
  video.setAttribute('playsinline', ''); video.setAttribute('aria-hidden', 'true'); video.hidden = true; video.tabIndex = -1;
  const canvas = doc.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true'); canvas.tabIndex = -1;
  const cue = doc.createElement('p');
  cue.className = 'aurora-lens-cue'; cue.setAttribute('aria-hidden', 'true'); cue.hidden = true;
  cue.style.cssText = 'align-self:start;justify-self:center;z-index:1;margin:.75rem;padding:.3rem .7rem;border-radius:.5rem;'
    + 'background:rgba(11,22,35,.85);color:#9af2c9;font:650 1rem system-ui,sans-serif;text-align:center;';
  // Screen-reader equivalent of the visual cue, throttled so sensor jitter can't flood it.
  const speech = doc.createElement('p');
  speech.className = 'aurora-lens-speech'; speech.setAttribute('role', 'status'); speech.setAttribute('aria-live', 'polite');
  speech.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
  for (const el of [video, canvas, cue]) { el.style.gridArea = '1 / 1'; el.style.minWidth = '0'; el.style.minHeight = '0'; }
  video.style.cssText += ';width:100%;height:100%;object-fit:cover;';
  canvas.style.cssText += ';width:100%;height:100%;';
  root.append(video, canvas, cue, speech);
  container.append(root);
  const ctx = canvas.getContext('2d');

  const listeners = new Map();
  const emit = (type, payload) => (listeners.get(type) || []).forEach((fn) => fn(payload));
  // session: 'idle' → 'starting' (permissions) → 'aiming' (camera on, no usable compass yet) → 'live'.
  let session = 'idle', camera = null, pose = null, lastPoseAt = 0, sim = null, frame = 0, startToken = 0;
  let watchdog = 0, staleTimer = 0, spokenText = '', spokenAt = 0, speakTimer = 0;
  let statusMsg = { code: 'static', message: 'Static compass. Start the camera for live guidance.' };

  const needsHeading = () => opts.direction !== 'overhead';
  const usable = (p) => p && (p.heading !== null || !needsHeading());

  const tracker = createOrientationTracker({
    target: win, timeoutMs: 0, // the lens runs its own watchdog, armed once the camera is on
    onPose: (p) => {
      pose = p; lastPoseAt = Date.now();
      if (usable(p)) { clearTimeout(watchdog); watchdog = 0; }
      updateSession(); schedule();
    },
    onStatus: (s) => {
      if (s.code === 'rotate-portrait' || s.code === 'calibrate-flat') setStatus(s.code, s.message);
    },
  });

  function setStatus(code, message) {
    if (statusMsg.code === code && statusMsg.message === message) return;
    statusMsg = { code, message }; emit('status', statusMsg); schedule();
  }

  function armWatchdog() {
    clearTimeout(watchdog);
    if (opts.timeoutMs > 0) watchdog = setTimeout(() => {
      halt('timeout', 'No compass reading arrived. Showing the static compass.');
    }, opts.timeoutMs);
  }

  // Derives session + status from what we actually have: camera, a fresh pose, and whether it can aim.
  function updateSession() {
    if (session === 'idle' || session === 'starting' || !camera) return;
    if (!portrait(win)) { setStatus('rotate-portrait', 'Turn the phone upright (portrait) to aim.'); return; }
    // Browsers skip unchanged readings, so a phone resting still sends nothing: keep the last pose,
    // but say it may be out of date once no reading has arrived for staleMs.
    const quiet = pose && Date.now() - lastPoseAt > opts.staleMs;
    if (usable(pose)) {
      session = 'live';
      if (quiet) setStatus('stale', 'No new compass readings. If the phone moved, move it a little to refresh.');
      else setStatus('live', 'Live camera · Approximate guide');
      return;
    }
    session = 'aiming';
    if (pose && pose.heading === null) setStatus('lift', 'Compass set. Lift the phone upright to aim.');
    else if (statusMsg.code !== 'calibrate-flat') setStatus('waiting', 'Waiting for compass and tilt…');
  }

  function schedule() { if (!frame) frame = win.requestAnimationFrame(render); }

  function speak(guide, mode) {
    if (!opts.announce) return;
    const text = mode === 'static' || !guide ? '' : guide.speech;
    clearTimeout(speakTimer); speakTimer = 0; // any queued cue is now out of date
    if (!text) { if (spokenText) { spokenText = ''; speech.textContent = ''; } return; }
    if (text === spokenText) return;
    const wait = 2500 - (Date.now() - spokenAt);
    const say = () => { spokenText = text; spokenAt = Date.now(); speech.textContent = text; };
    if (wait <= 0 || guide.onTarget) say(); else speakTimer = setTimeout(say, wait);
  }

  let last = null;
  function render() {
    frame = 0;
    const w = root.clientWidth, h = root.clientHeight;
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const target = auroraTarget(opts);
    const activePose = sim || (camera && pose && portrait(win) ? pose : null);
    const mode = sim ? 'simulated' : activePose ? 'live' : 'static';
    const magnetic = mode === 'live';
    // In live mode the device reports MAGNETIC heading. Convert the target to
    // magnetic when declination is known; otherwise fall back to magnetic N/S.
    let aim = target;
    if (magnetic && target.bearing !== null) {
      aim = { ...target, bearing: opts.declination == null ? (opts.direction === 'north' ? 0 : 180) : wrap(target.bearing - opts.declination) };
    }
    video.hidden = !camera;
    let visible = null, guide = null;
    if (activePose) {
      const trueHeading = !magnetic ? activePose.heading
        : opts.declination == null || activePose.heading === null ? null : wrap(activePose.heading + opts.declination);
      // Horizon + target in the device's own frame (aim and pose share a north).
      drawOverlay(ctx, w, h, { pose: activePose, target: aim, fov: opts.fov, theme: opts.theme });
      // Stars need TRUE north, so they are skipped in live mode without declination.
      if (opts.stars && trueHeading !== null) {
        visible = drawOverlay(ctx, w, h, { pose: { ...activePose, heading: trueHeading }, target: { elevation: null }, fov: opts.fov,
          theme: opts.theme, horizon: false, stars: { lat: opts.lat, lon: opts.lon, time: sim?.time } });
      }
      guide = guidance(aim, activePose);
    } else if (!camera) {
      drawCompass(ctx, w, h, target, opts.theme);
    }
    cue.hidden = !opts.showCue || !guide;
    if (guide && cue.textContent !== guide.text) cue.textContent = guide.text;
    speak(guide, mode);

    const state = {
      mode, session, active: session !== 'idle',
      target: { ...target, magneticBearing: magnetic ? aim.bearing : null, magneticEstimate: magnetic && opts.declination == null },
      pose: activePose, guidance: guide, visibleStars: visible, status: statusMsg,
    };
    const key = JSON.stringify([mode, session, target.text, guide?.text, visible, statusMsg.code, statusMsg.message,
      activePose && Math.round(activePose.heading ?? -1), activePose && Math.round(activePose.pitch)]);
    if (key !== last) { last = key; emit('change', state); }
    lens.state = state;
  }

  // Ends any session (pending or running) and releases camera + sensors.
  function halt(code, message) {
    startToken++;
    const had = session !== 'idle';
    session = 'idle';
    clearTimeout(watchdog); clearInterval(staleTimer); clearTimeout(speakTimer); watchdog = 0; staleTimer = 0;
    tracker.stop();
    camera?.stop(); camera = null; pose = null; video.hidden = true;
    spokenText = ''; speech.textContent = '';
    if (had || code !== 'stopped') setStatus(code, message);
    schedule();
  }

  const lens = {
    state: null,
    /**
     * Start camera + sensors. Call from a user gesture (tap/click).
     * Resolves true once the camera and sensors are running (state.session 'aiming');
     * guidance starts when the first usable compass reading arrives (state.session 'live').
     */
    async start() {
      if (session !== 'idle') return true;
      if (!portrait(win)) { setStatus('rotate-portrait', 'Hold the phone in portrait before starting the camera.'); return false; }
      const token = ++startToken;
      session = 'starting';
      setStatus('requesting', 'Waiting for device permissions…');
      // iOS: motion permission must be asked first, inside the tap.
      const ok = await tracker.start();
      if (token !== startToken) { tracker.stop(); return false; }
      if (!ok) {
        const why = statusMsg.code === 'unsupported' ? 'This device has no compass or tilt sensor.' : 'Motion access was not allowed.';
        session = 'idle'; tracker.stop(); setStatus(statusMsg.code === 'unsupported' ? 'unsupported' : 'denied', `${why} Showing the static compass.`);
        return false;
      }
      let cam;
      const fail = (e) => {
        session = 'idle'; tracker.stop();
        setStatus(e.code || 'denied', `${e.message} Showing the static compass.`);
        return false;
      };
      try {
        cam = await openRearCamera(); // no element yet: a late grant from a cancelled attempt can't touch the video
      } catch (e) {
        return token === startToken ? fail(e) : false;
      }
      if (token !== startToken) { cam.stop(); return false; }
      video.srcObject = cam.stream;
      try { await video.play(); } catch (e) {
        if (video.srcObject === cam.stream) video.srcObject = null;
        cam.stop();
        return token === startToken ? fail(Object.assign(new Error('Camera playback was blocked.'), { code: 'denied' })) : false;
      }
      if (token !== startToken) { if (video.srcObject === cam.stream) video.srcObject = null; cam.stop(); return false; }
      const release = cam.stop;
      cam.stop = () => { if (video.srcObject === cam.stream) video.srcObject = null; release(); };
      camera = cam;
      session = 'aiming';
      cam.track.addEventListener('ended', () => { if (camera === cam) halt('ended', 'Camera disconnected. Showing the static compass.'); });
      if (!usable(pose)) armWatchdog();
      clearInterval(staleTimer);
      staleTimer = setInterval(() => {
        if (session === 'live') updateSession();
      }, 1000);
      updateSession(); schedule();
      return true;
    },
    /** Stop the camera and sensors (also cancels a start in progress); falls back to the static compass. */
    stop() { halt('stopped', 'Camera stopped. Showing the static compass.'); },
    /** Update any option (lat, lon, latGap, direction, declination, stars, fov…). */
    set(next) { opts = { ...opts, ...next }; updateSession(); schedule(); },
    /** Drive the overlay without sensors: { heading (true), pitch, roll?, time? }. Pass null to end. */
    simulate(p) {
      sim = p ? { heading: p.heading == null ? null : wrap(p.heading), pitch: p.pitch, roll: p.roll || 0, time: p.time } : null;
      if (sim) setStatus('simulated', 'Simulated heading and tilt · Approximate guide');
      else if (statusMsg.code === 'simulated') { setStatus('static', 'Static compass. Start the camera for live guidance.'); updateSession(); }
      schedule();
    },
    /** Forget the iPhone compass anchor (hold flat again to re-set). */
    recalibrate() { tracker.recalibrate(); pose = null; updateSession(); schedule(); },
    on(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); return () => lens.off(type, fn); },
    off(type, fn) { const a = listeners.get(type); if (a) listeners.set(type, a.filter((f) => f !== fn)); },
    /** Stop everything and remove the elements and listeners. */
    destroy() {
      halt('stopped', 'Camera stopped.');
      ro?.disconnect(); win.removeEventListener('pagehide', onHide); mql?.removeEventListener?.('change', onRotate);
      if (frame) win.cancelAnimationFrame(frame); frame = 0; root.remove(); listeners.clear();
    },
    elements: { root, video, canvas, cue, speech },
  };

  const onHide = () => lens.stop();
  const onRotate = () => { updateSession(); schedule(); };
  win.addEventListener('pagehide', onHide);
  const ro = win.ResizeObserver ? new win.ResizeObserver(schedule) : null;
  ro?.observe(root);
  const mql = win.matchMedia ? win.matchMedia('(orientation: portrait)') : null;
  mql?.addEventListener?.('change', onRotate);
  schedule();
  return lens;
}

export default {
  VERSION, createAuroraLens, createOrientationTracker, openRearCamera, auroraTarget, auroraBearing, ovalElevation,
  starPosition, poseFromOrientation, projectToScreen, guidance, compassWord, drawCompass, drawOverlay,
  STAR_PATTERNS, GEOMAGNETIC_POLE, DEFAULT_THEME,
};
