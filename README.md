# Orb Compass

A mobile web compass for finding places by voice, typed query or shortcut. Serve this directory from HTTPS or run `python3 -m http.server 5281 --bind 127.0.0.1` and open http://127.0.0.1:5281. No build, key or package installation required.

Set your location or choose a need first. Select live GPS or enter a fixed starting point such as a station, city, address or latitude, longitude pair. Tap the orb and hold your phone flat to enable available absolute heading sensors. Without a reliable heading the compass stays north up. With a destination selected, the bright half of the needle points to it. You can browse results with arrows, tap the place for details and open Maps for walking directions.

- `instrument.js` handles absolute orientation, needle motion, touch and WebGL. `optics.js` renders a shared moving backdrop and refracting lenses aligned to the measured controls. Reduced motion and a static WebGL fallback are supported.
- `places.js` parses common needs and ranks results by great-circle distance. Named searches and reverse tag lookups use Photon. Category searches can fall back to Overpass. Requests are submitted on demand and cached in memory for five minutes. The public endpoints can throttle or omit places. For higher traffic, provision dedicated geocoding and POI services.
- `main.js` manages permissions, location updates, voice, settings, saved places and cues. Browser speech services may process audio remotely. Submitted queries and approximate coordinates go to Photon through the Vercel function in `api/places.js` (directly on localhost). Fallback Overpass requests run directly from the browser. GPS tracking happens locally. Saved places, Home and preferences use local storage. Maps links share route endpoints with Google when opened.
- Bearings and distance are direct to map features, which can be building or park centers. Time assumes 80 metres per minute along a straight line. Paths, access, opening hours and water quality are unverified.
- Place data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). DM Sans and Lucide license files are in assets.

Before releasing, check manual origin → Coffee → next → save → reload → saved, GPS denied → manual origin, Home, fixed coordinates, heading fallback and live bearing on a phone. Test portrait and landscape.
