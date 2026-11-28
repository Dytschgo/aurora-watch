// Real-browser tests for the lens session (fake camera stream + synthetic orientation events).
// Needs Chrome/Chromium: set CHROME=/path/to/chrome if it isn't at a standard location.
// Run: npm run test:browser
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const sdk = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CANDIDATES = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
const chromePath = CANDIDATES.find((p) => fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('lens session in a real browser', { skip: !chromePath && 'Chrome not found (set CHROME)' }, async (t) => {
  const server = http.createServer((req, res) => {
    const f = path.join(sdk, decodeURIComponent(req.url.split('?')[0]));
    if (!f.startsWith(sdk) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': f.endsWith('.js') ? 'text/javascript' : 'text/html' });
    fs.createReadStream(f).pipe(res);
  }).listen(0);
  const port = server.address().port;
  const prof = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TEMP || '/tmp'), 'lens-'));
  const chrome = spawn(chromePath, ['--headless=new', '--disable-gpu', '--no-sandbox', '--remote-debugging-port=0',
    `--user-data-dir=${prof}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = ''; chrome.stderr.on('data', (d) => { buf += d; const m = buf.match(/ws:\/\/[^\s]+/); if (m) resolve(m[0]); });
    setTimeout(() => reject(new Error('Chrome did not start')), 15000);
  });
  const browser = new WebSocket(wsUrl);
  await new Promise((r) => browser.addEventListener('open', r));
  let id = 0; const pending = new Map();
  browser.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pending.set(i, r); browser.send(JSON.stringify({ id: i, method, params, sessionId })); });
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || 'eval failed');
    return r.result?.result?.value;
  };
  t.after(() => { browser.close(); chrome.kill(); server.close(); });

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
  await send('Page.navigate', { url: `http://localhost:${port}/test/browser/harness.html` }, sessionId);
  for (let i = 0; i < 50 && !(await ev('window.ready === true')); i++) await sleep(100);
  const st = () => ev('JSON.stringify({ s: L.state.session, m: L.state.mode, c: L.state.status.code, g: L.state.guidance && L.state.guidance.text, sp: L.elements.speech.textContent })').then(JSON.parse);

  await t.test('a camera granted after the timeout window is still watched, then released', async () => {
    await ev('T.make({ timeoutMs: 500 }); T.setDelay(900); true');
    assert.equal(await ev('L.start()'), true);
    assert.equal((await st()).s, 'aiming');
    await sleep(700);
    const s = await st();
    assert.equal(s.s, 'idle'); assert.equal(s.c, 'timeout');
    assert.equal(await ev('T.tracksLive()'), 0, 'camera track stopped');
  });

  await t.test('stop() during a pending camera request releases the late stream', async () => {
    await ev('T.make({}); T.setDelay(400); window.p = L.start(); true');
    await sleep(50);
    await ev('L.stop(); true');
    assert.equal(await ev('window.p'), false);
    await sleep(100);
    assert.equal(await ev('T.tracksLive()'), 0);
    assert.equal((await st()).s, 'idle');
  });

  await t.test('flat calibration sample is not live; upright pose is', async () => {
    await ev('T.make({ timeoutMs: 0 }); T.setDelay(0); true');
    await ev('L.start()');
    await ev('T.orient(0, 0, 0); T.sleep(80)');
    let s = await st();
    assert.equal(s.s, 'aiming'); assert.equal(s.c, 'lift'); assert.match(s.g, /^Lift the phone/);
    await ev('T.orient(0, 100, 0); T.sleep(80)');
    s = await st();
    assert.equal(s.s, 'live'); assert.equal(s.m, 'live'); assert.match(s.g, /Turn|Tilt|Aim/);
  });

  await t.test('a still phone keeps its pose but is flagged stale, then recovers', async () => {
    await ev('T.make({ timeoutMs: 0, staleMs: 300 }); true');
    await ev('L.start()');
    await ev('T.orient(0, 100, 0); T.sleep(80)');
    assert.equal((await st()).s, 'live');
    await sleep(1400);
    let s = await st();
    assert.equal(s.s, 'live'); assert.equal(s.c, 'stale'); assert.equal(s.m, 'live'); assert.ok(s.g, 'guidance kept');
    assert.equal(await ev('L.state.active'), true);
    await ev('T.orient(1, 100, 0); T.sleep(80)');
    s = await st();
    assert.equal(s.c, 'live');
  });

  await t.test('simulation sets its own status and clears it', async () => {
    await ev('T.make({}); L.simulate({ heading: 330, pitch: 14 }); T.sleep(60)');
    let s = await st();
    assert.equal(s.m, 'simulated'); assert.equal(s.c, 'simulated');
    await ev('L.simulate(null); T.sleep(60)');
    s = await st();
    assert.equal(s.m, 'static'); assert.equal(s.c, 'static');
    assert.equal(await ev('L.elements.video.tabIndex'), -1, 'video is not a tab stop');
  });

  await t.test('a queued spoken cue is dropped when guidance ends', async () => {
    await ev('T.make({}); L.simulate({ heading: 330, pitch: 16 }); T.sleep(60)');
    const first = (await st()).sp;
    assert.match(first, /^Turn right 5 degrees/);
    await ev('L.simulate({ heading: 290, pitch: 16 }); T.sleep(60)'); // queued behind the 2.5 s throttle
    await ev('L.simulate(null); T.sleep(2800)');
    assert.equal((await st()).sp, '', 'nothing announced after returning to the static compass');
  });

  await t.test('Stop then Start with out-of-order grants keeps the new feed', async () => {
    await ev('T.make({ timeoutMs: 0 }); T.setDelay(600); window.p1 = L.start(); true');
    await sleep(50);
    await ev('L.stop(); T.setDelay(100); window.p2 = L.start(); true');
    assert.equal(await ev('window.p2'), true);
    await sleep(800); // the first, cancelled grant resolves now
    assert.equal(await ev('window.p1'), false);
    assert.equal(await ev('!!L.elements.video.srcObject && L.elements.video.srcObject.active'), true, 'new feed still attached');
    assert.equal(await ev('T.tracksLive()'), 1, 'only the current stream is live');
    await ev('L.stop(); true');
    assert.equal(await ev('T.tracksLive()'), 0);
  });

  await t.test('openRearCamera: an older call failing late leaves the newer stream attached', async () => {
    const r = await ev(`(async () => {
      T.setDelay(0);
      const v = document.createElement('video'); let n = 0;
      v.play = () => (++n === 1 ? new Promise((_, rej) => setTimeout(() => rej(new Error('blocked')), 200)) : Promise.resolve());
      const p1 = T.AL.openRearCamera(v).then(() => 'ok', (e) => e.code);
      await T.sleep(30);
      const second = await T.AL.openRearCamera(v);
      const first = await p1;
      const kept = v.srcObject === second.stream;
      second.stop();
      return { first, kept, cleared: v.srcObject === null };
    })()`);
    assert.equal(r.first, 'denied');
    assert.equal(r.kept, true, 'newer stream still attached after the older play() rejected');
    assert.equal(r.cleared, true);
  });

  await t.test('screen readers get the cue as words', async () => {
    await ev('T.make({ timeoutMs: 0 }); true');
    await ev('L.start()');
    await ev('T.orient(40, 100, 0); T.sleep(150)');
    const s = await st();
    assert.match(s.sp, /^(Turn|Tilt|On target)/);
    assert.doesNotMatch(s.sp, /[←→↑↓]/);
    await ev('L.destroy(); true');
    assert.equal(await ev('document.querySelector(".aurora-lens")'), null);
    assert.equal(await ev('T.tracksLive()'), 0);
  });
});
