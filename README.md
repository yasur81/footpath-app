# Footpath Problems

A mobile web app. No accounts, no server code; everything stays on the phone until you email it.

## Put it online (once)
Phones only allow location and offline use over **https**, so opening index.html directly will not work.
Upload the contents of this folder to any static web host, for example:
- Netlify Drop (app.netlify.com/drop): drag the folder onto the page, then claim the site to keep it.
- GitHub Pages: put the files in a repository and enable Pages in its settings.

## Install on a phone
Open the address once with a good signal, then:
- iPhone (Safari): Share > Add to Home Screen.
- Android (Chrome): menu > Add to Home screen / Install app.

Install **before** recording anything and always use the home-screen icon: on iPhone it keeps its data
separately from the Safari tab. Allow location when asked, and turn on Precise Location.

## Emailing
- iPhone: Copy address > Share zip > Mail > paste into To.
- Android: Save zip > Open email draft (address filled in) > attach the zip from Downloads.

## Better grid accuracy (optional)
By default the grid conversion is typically within about 5 m. For Ordnance Survey's definitive
OSTN15 transformation, download the "OSTN15 NTv2" files from the Ordnance Survey website and put
`OSTN15_NTv2_OSGBtoETRS.gsb` (that exact name) next to index.html. Then change VERSION in sw.js
and open the app twice with a signal. Location details will then show "OSTN15".
If you record a problem away from the spot, type its grid reference under Location instead.
Phone GPS error (often 3-10 m, worse under trees) still applies.

## Notes
- Great Britain only (Northern Ireland uses the Irish Grid).
- Data lives only on the phone. Clearing browser data or removing the app can lose it, so export regularly.
- After changing any file, change VERSION in sw.js so phones pick it up.
