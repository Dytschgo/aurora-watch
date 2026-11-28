# Test note

Verified in desktop Chrome on Windows at 1,000 px, 360 px and 320 px viewport widths. The sample produced a true bearing of about 335° (NNW) and an estimated elevation of 16°. Visually checked the static compass and the simulated Big Dipper overlay. Also checked star placement for Cassiopeia’s W and Orion’s Belt, the visibility toggle, and overhead, southern, below-horizon and invalid-input states.

Synthetic orientation events and a canvas video stream exercised the iOS-style flat calibration and Android-style absolute orientation. Checked permission denial, missing-sensor timeout and camera release. Physical iOS and Android devices remain untested.

Open `index.html` locally and append `?lat=69.65&lon=18.96&dl=3&dir=north&heading=330&pitch=10` to run the requested simulation. For a repeatable view of the Big Dipper, use `?lat=69.65&lon=18.96&dl=3&dir=north&heading=330&pitch=41&stars=1&time=2026-11-27T15:00:00Z`.
