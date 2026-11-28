# Aurora Watch

A mobile-first aurora forecast with a camera "where to look" guide.

- **Web app:** https://dytschgo.github.io/aurora-watch/
- **Camera demo (open on your phone):** https://dytschgo.github.io/aurora-watch/sdk/examples/
- **SDK download:** [Releases](https://github.com/Dytschgo/aurora-watch/releases)

## Install on your phone

The forecast and the camera guide come as one app. When the forecast shows a viewing window, tap **Aim with camera** in the "Where to look" card.

- **Android:** download `AuroraWatch-<version>.apk` from [Releases](https://github.com/Dytschgo/aurora-watch/releases) and open it. You may need to allow "Install unknown apps".
- **iPhone:** open https://dytschgo.github.io/aurora-watch/ in Safari, then tap Share → **Add to Home Screen**.

| Folder | What it is |
|---|---|
| [`sdk/`](sdk/) | **Aurora Lens SDK.** A zero-dependency JS library for the camera, compass and star overlay. Drop it into any HTTPS site, PWA or native WebView app. |
| [`site/`](site/) | The Aurora Watch web app: Simple, Weather and Pro views, the cloud map and the WebGPU sky. It is a single `index.html` plus a data snapshot in `site/data/`. |
| [`app/`](app/) | The Android app: a Capacitor shell around `site/` and the SDK, built into an APK by `.github/workflows/app.yml`. |
| [`tools/`](tools/) | Scripts that rebuild `site/data/` from NOAA SWPC and Open-Meteo, plus a local server. |
| [`prototypes/camera/`](prototypes/camera/) | The original single-file camera prototype, with its feasibility and testing notes. |

## Quick start

```sh
# SDK
npm --prefix sdk test && npm --prefix sdk run build

# Site, served locally with live forecast and routing requests
python tools/serve.py site 8080 0

# Chase forecast and road-window rules
node --test tools/test-chase.mjs
```

## Refreshing the site data

```sh
node tools/build-data.mjs site       # space weather, current weather, cities
node tools/build-weather.mjs site    # hourly forecasts, cloud map, coastlines
```

`build-weather.mjs` needs `tools/dl/land-50m.json` (Natural Earth 1:50m via world-atlas) to build coastlines. To skip that step, pass `--skip-grid` or `--grid-only`.

## Data sources

- NOAA SWPC: OVATION aurora, Kp, solar wind and alerts.
- Open-Meteo: forecasts from two models.
- Natural Earth: coastlines (public domain).
- Clear Sky Chase (Tromsø pilot): MET Norway's Nordic and MEPS forecasts and Statens vegvesen road times. Open the planner from Simple or visit `#chase`.

Chase is currently a local pilot. The routing integration uses the documented
open example endpoint for testing. Production routing requires registered access
to the [Statens vegvesen routing service](https://dataut.vegvesen.no/en/dataset/ruteplandata-bil)
and a server-side integration to keep those credentials private.

## Releases

Pushing a tag named `sdk-v*` runs `.github/workflows/release.yml`. The workflow tests the SDK, builds it and attaches the zip and the npm tarball to a GitHub Release.

## License

MIT
