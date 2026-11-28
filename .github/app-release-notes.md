**Aurora Watch for Android** combines the aurora forecast and the camera "where to look" guide in one installable app.

**New in 0.2.2**

The Weather tab opens directly to the local forecast. Hourly weather loads while NOAA readings and the cloud map are still fetching. The Weather tab labels saved forecasts, offers a retry when local weather is missing, and shows when the cloud map is unavailable.

**Install on Android**
1. On your phone, download `AuroraWatch-<version>.apk` below.
2. Open it. If Android asks, allow "Install unknown apps" for your browser or Files app.
3. Open Aurora Watch. When the forecast shows a viewing window, tap **Aim with camera** in the "Where to look" card and allow camera access.

**iPhone:** Apple doesn't allow installing apps outside the App Store. Instead, open https://dytschgo.github.io/aurora-watch/ in Safari and tap Share → **Add to Home Screen**. It's the same app, with the same camera button.

**Notes**
- The app fetches live NOAA aurora data and Open-Meteo weather. If those fail, it uses the snapshot GitHub refreshes every few hours, and with no connection at all it uses the copy built into the app.
- Signed with the project's release key, so later versions install as updates. (Version 0.1.0 was debug-signed: uninstall it once before installing 0.2.0 or later.) It isn't on the Play Store.
- The camera guide is a rough aid, and hasn't been tested on many physical phones yet. Please report what you see.
