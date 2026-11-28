Aurora Lens SDK: the camera "where to look" guide from Aurora Watch, packaged as a library.

**Downloads**
- `aurora-lens-<version>.zip` contains `dist/` (ES module, classic script, TypeScript types), examples and the README.
- `aurora-lens-<version>.tgz` installs with `npm install ./aurora-lens-<version>.tgz`.

**Features**
- Opens the rear camera and draws a horizon line, a target dot and turn/tilt cues.
- Reads the compass and tilt on iPhone (flat-hold calibration) and Android (absolute orientation).
- Optional star overlay: the Big Dipper, Cassiopeia's W and Orion's Belt.
- Falls back to a static compass when the camera or sensors are unavailable.
- Simulation mode for demos and tests.

Needs HTTPS or localhost, or a native WebView that allows camera and motion access. Physical devices are not tested yet; see the README's Accuracy section.
