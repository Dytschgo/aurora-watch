**Aurora Watch for Android** combines the aurora forecast and the camera "where to look" guide in one installable app.

**New in 0.3.3**

GPS keeps your actual location. If Open-Meteo is unavailable in the Nordic region, the aurora outlook can use MET Norway’s local cloud forecast. The forecast shows when cloud data is unavailable.

**Fixed in 0.3.2**

Fixed **Use my location** on Android. Tap it and allow location while using the app, or choose a city manually. The app can use GPS when you allow precise location.

**Added in 0.3.0**

Clear Sky Chase compares forecast clear-sky windows at public viewing spots around Tromsø. Open a spot in Google Maps to check the drive time and see directions. Chase shows when to be at the viewing spot to get 45 minutes under the forecast clear sky.

**Install on Android**
1. On your phone, download `AuroraWatch-<version>.apk` below.
2. Open it. If Android asks, allow "Install unknown apps" for your browser or Files app.
3. Open Aurora Watch. When the forecast shows a viewing window, tap **Aim with camera** in the "Where to look" card and allow camera access.

**iPhone:** Apple doesn't allow installing apps outside the App Store. Instead, open https://dytschgo.github.io/aurora-watch/ in Safari and tap Share → **Add to Home Screen**. It's the same app, with the same camera button.

**Notes**
- The app fetches live NOAA aurora data and Open-Meteo weather. If those fail, it uses the snapshot GitHub refreshes every few hours, and with no connection at all it uses the copy built into the app.
- Signed with the project's release key, so later versions install as updates. (Version 0.1.0 was debug-signed: uninstall it once before installing 0.2.0 or later.) It isn't on the Play Store.
- The camera guide is a rough aid, and hasn't been tested on many physical phones yet. Please report what you see.
