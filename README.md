# Aurora Watch

A mobile-first aurora forecast with a camera "where to look" guide.

- **Web app:** https://dytschgo.github.io/aurora-watch/
- **Camera demo (open on your phone):** https://dytschgo.github.io/aurora-watch/sdk/examples/
- **SDK download:** [Releases](https://github.com/Dytschgo/aurora-watch/releases)

| Folder | What it is |
|---|---|
| [`sdk/`](sdk/) | **Aurora Lens SDK.** A zero-dependency JS library for the camera, compass and star overlay. Drop it into any HTTPS site, PWA or native WebView app. |
| [`site/`](site/) | The Aurora Watch web app: Simple, Weather and Pro views, the cloud map and the WebGPU sky. It is a single `index.html` plus a data snapshot in `site/data/`. |
| [`tools/`](tools/) | Scripts that rebuild `site/data/` from NOAA SWPC and Open-Meteo, plus a local server. |
| [`prototypes/camera/`](prototypes/camera/) | The original single-file camera prototype, with its feasibility and testing notes. |

## Quick start

```sh
# SDK
cd sdk && npm test && npm run build

# Site, served locally
python tools/serve.py site 8080 1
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

## Releases

Pushing a tag named `sdk-v*` runs `.github/workflows/release.yml`. The workflow tests the SDK, builds it and attaches the zip and the npm tarball to a GitHub Release.

## License

MIT
