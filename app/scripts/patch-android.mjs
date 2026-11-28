// After `cap add android`: camera permission, portrait-friendly defaults and the app icon.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const res = path.join(app, 'android', 'app', 'src', 'main', 'res');
const manifestPath = path.join(app, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');

let m = fs.readFileSync(manifestPath, 'utf8');
const perms = [
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
  '<uses-feature android:name="android.hardware.sensor.compass" android:required="false" />',
  '<uses-feature android:name="android.hardware.sensor.accelerometer" android:required="false" />',
];
for (const p of perms) if (!m.includes(p)) m = m.replace('</manifest>', `    ${p}\n</manifest>`);
fs.writeFileSync(manifestPath, m);

// Icon: plain PNG launcher icons (drop the adaptive XML so the PNG is used everywhere).
const icon = path.join(app, '..', 'site', 'pwa', 'icon-512.png');
fs.rmSync(path.join(res, 'mipmap-anydpi-v26'), { recursive: true, force: true });
for (const dir of fs.readdirSync(res).filter((d) => d.startsWith('mipmap-'))) {
  for (const name of ['ic_launcher.png', 'ic_launcher_round.png', 'ic_launcher_foreground.png']) {
    const f = path.join(res, dir, name);
    if (fs.existsSync(f)) fs.copyFileSync(icon, f);
  }
}
console.log('patched android project');
