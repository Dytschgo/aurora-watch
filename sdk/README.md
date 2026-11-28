# Aurora Lens SDK

Point a phone camera toward where a forecast says the aurora's lower edge should appear. Aurora Lens opens the rear camera, reads the compass and tilt sensors, and draws a horizon line, a target dot and "Turn right → 12° · ↑ Tilt up 5°" cues on top of the video. The same cues are read out to screen readers in words. Without a camera or sensors it falls back to a static compass with an arrow.

- Zero dependencies, about 32 KB unminified.
- Built for iPhone Safari and Android Chrome. No minimum browser version is claimed yet. It needs `getUserMedia` with a rear camera, plus `DeviceOrientationEvent` with either `webkitCompassHeading` (iOS) or `deviceorientationabsolute` (Android). Automated tests use a fake camera and synthetic sensor events; it hasn't been verified across many physical phones yet.
- Ships as an ES module, a classic `<script>` build and TypeScript types.

It needs a **secure, top-level page**: HTTPS, or `localhost` while developing. It can also run inside a native app's WebView that allows camera and motion access (see [Native apps](#native-apps)). It does **not** work inside sandboxed iframes such as the claude.ai artifact viewer.

**Try it on your phone:** https://dytschgo.github.io/aurora-watch/sdk/examples/ ([simulated view](https://dytschgo.github.io/aurora-watch/sdk/examples/?lat=69.65&lon=18.96&dl=3&heading=330&pitch=41&stars=1&time=2026-11-27T15:00:00Z) for desktop).

## Install

**Download.** Get `aurora-lens-<version>.zip` from the repo's [Releases](../../releases). Copy `aurora-lens.mjs` (ES module) or `aurora-lens.iife.js` (classic script) into your project.

**npm, from the release tarball.**

```sh
gh release download sdk-v0.2.0 -R Dytschgo/aurora-watch -p "aurora-lens-*.tgz"
npm install ./aurora-lens-0.2.0.tgz
```

**From source.**

```sh
cd sdk && npm test && npm pack   # builds dist/ and aurora-lens-0.2.0.tgz
```

## Quick start

```html
<div id="lens" style="height:70svh"></div>
<p id="hint"></p> <!-- visual only: the lens already announces cues to screen readers -->
<button id="go">Start camera</button>

<script type="module">
  import { createAuroraLens } from './aurora-lens.mjs';

  const lens = createAuroraLens(document.getElementById('lens'), {
    lat: 69.65, lon: 18.96,   // viewer position
    latGap: 3,                // degrees of latitude to the visible oval edge
    direction: 'north',       // 'north' | 'south' | 'overhead'
    declination: 6.5,         // optional: magnetic declination, east positive
  });

  lens.on('change', (s) => {
    document.getElementById('hint').textContent = s.guidance?.text ?? s.target.text;
  });

  // Must be called from a tap: iOS only grants motion access inside a user gesture.
  document.getElementById('go').onclick = () => lens.start();
</script>
```

With the classic build, call `AuroraLens.createAuroraLens(...)` instead (see `examples/script-tag.html`).

## Where do `latGap` and `direction` come from?

They describe the forecast oval relative to the viewer:

- **direction**: `'north'` when the visible oval edge is poleward of you (the usual case in Europe and North America), `'south'` when you are poleward of the oval, and `'overhead'` when you are under it.
- **latGap**: how many degrees of latitude lie between you and that edge. Aurora Watch takes this from the NOAA OVATION grid. A 3° gap puts the lower edge about 16° above the horizon.

The bearing points toward the geomagnetic pole (80.8° N, 72.7° W), or away from it for `'south'`.

## API

### `createAuroraLens(container, options) → lens`

| Option | Default | Notes |
|---|---|---|
| `lat`, `lon` | required | Viewer position in degrees. |
| `direction` | `'north'` | `'north'`, `'south'` or `'overhead'`. |
| `latGap` | `null` | Degrees of latitude to the oval edge. |
| `declination` | `null` | Magnetic declination, east positive. Without it, live mode aims at magnetic N/S and star patterns stay hidden. |
| `stars` | `false` | Draw the Big Dipper, Cassiopeia's W and Orion's Belt. |
| `fov` | `60` | Horizontal camera field of view in degrees. |
| `altitudeKm` | `105` | Assumed height of the aurora's lower edge. |
| `showCue` | `true` | Show the turn/tilt pill on the video. |
| `theme` | `DEFAULT_THEME` | `{ ink, muted, accent, star, shadow, font }`. |
| `timeoutMs` | `15000` | After the camera opens, give up and release it if no usable compass reading arrives in this time. |
| `staleMs` | `10000` | Set status `stale` when no reading has arrived for this long. The last pose is kept, because browsers send nothing while a phone rests perfectly still. |
| `announce` | `true` | Read cue changes to screen readers through a polite live region, at most every 2.5 s. |

| Lens method | |
|---|---|
| `start()` | Ask for motion and camera access. Call it from a tap. Resolves `true` once the camera and sensors are running (`state.session` is `'aiming'`). Guidance starts when the first usable compass reading arrives (`'live'`). Resolves `false` on denial or failure. |
| `stop()` | Release the camera and sensors, and cancel a start still waiting on permissions. Returns to the static compass. |
| `set(partialOptions)` | Change any option, for example when a new forecast arrives. |
| `simulate({ heading, pitch, roll?, time? })` | Drive the overlay without sensors, for demos and tests. Pass `null` to end the simulation. |
| `recalibrate()` | iPhone: forget the compass anchor. The next time the phone is held flat sets it again. |
| `on('change', fn)` / `on('status', fn)` | Subscribe to changes. Returns an unsubscribe function. |
| `destroy()` | Stop everything and remove the elements. |

The `change` state has these fields:

```ts
{
  mode: 'static' | 'live' | 'simulated',      // what is drawn
  session: 'idle' | 'starting' | 'aiming' | 'live', // camera ownership and readiness
  active: boolean,                            // session !== 'idle': show a Stop control
  target: { bearing, elevation, direction, text, magneticBearing, magneticEstimate },
  pose: { heading, pitch, roll } | null,
  guidance: { turn, tilt, onTarget, text } | null,
  visibleStars: string[] | null,
  status: { code, message },
}
```

`status.code` is one of `static`, `requesting`, `calibrate-flat`, `lift`, `waiting`, `live`, `stale`, `simulated`, `rotate-portrait`, `unsupported`, `insecure`, `denied`, `front-only`, `timeout`, `stopped` or `ended`.

When the phone has no compass heading (lying flat, or pointing straight up or down), the cue asks the user to lift the phone, and bearing-dependent marks are hidden rather than drawn against a guessed north.

### Building blocks (for your own UI)

| Function | |
|---|---|
| `createOrientationTracker({ onPose, onStatus, timeoutMs })` | Compass and tilt only. iOS uses a flat-hold calibration to `webkitCompassHeading`; Android uses `deviceorientationabsolute`. |
| `openRearCamera(video?)` | Rear camera stream. Rejects with `err.code` set to `insecure`, `unsupported`, `denied` or `front-only`. |
| `auroraTarget({ lat, lon, direction, latGap })` | `{ bearing, elevation, text }`. |
| `auroraBearing`, `ovalElevation`, `compassWord` | The underlying geometry. |
| `poseFromOrientation({ alpha, beta, gamma }, yawOffset)` | Converts device angles into the rear camera's heading, pitch and roll. |
| `projectToScreen(az, alt, pose, w, h, fov)` | Converts a sky point into screen pixels. |
| `guidance(target, pose)` | Turn and tilt instructions. |
| `starPosition(ra, dec, lat, lon, time)` | Star azimuth and altitude. |
| `drawCompass`, `drawOverlay` | Canvas renderers used by the lens. |

## Native apps

Aurora Lens is web code. To use it in an app store app, load it in a WebView or a Capacitor/Cordova shell:

- **iOS (WKWebView).** Add `NSCameraUsageDescription` and `NSMotionUsageDescription` to Info.plist. Set `allowsInlineMediaPlayback = true`, and load the page over HTTPS or from app-bound files. iOS 15+ asks the user for camera access in the WebView.
- **Android (WebView).** Declare `android.permission.CAMERA` and request it at runtime. Grant `RESOURCE_VIDEO_CAPTURE` in `WebChromeClient.onPermissionRequest`, and set `mediaPlaybackRequiresUserGesture = false`.
- **Capacitor.** Serve the app from `https://localhost` (the default) and add the same plist and manifest entries.

## Accuracy

Treat the arrow and the horizon as rough guides.

- The elevation is an estimate. It assumes the aurora's lower edge is 105 km up (`altitudeKm`) and uses your `latGap` from the forecast.
- Phone compasses can be off by 10° or more near metal or a magnetic case, and the error grows at very high latitudes (Svalbard).
- The 60° field of view is nominal, and browsers crop video differently.
- Star positions are rounded J2000 coordinates and need your local declination.
- Physical iOS and Android devices have only had limited testing. Sensor handling, permission order, timeouts and camera release are covered by synthetic events in `test/` and a real-browser test in `test/browser/`.

## Develop

```sh
npm test         # unit tests (geometry, sensors, script build)
npm run test:browser   # lens session in headless Chrome (fake camera; set CHROME= if needed)
npm run build    # writes dist/
python -m http.server 8080   # then open http://localhost:8080/examples/
```

To use real sensors while developing, open the example on a phone over HTTPS, for example with a tunnel such as `cloudflared tunnel --url http://localhost:8080`.

## License

MIT
