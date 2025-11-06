# Orb Compass Prototype

Experimental web prototype for a tactile, voice-driven compass orb that guides you toward what you ask for (e.g., "water", "coffee"). It fuses live geolocation, device orientation, and a minimal atmospheric UI to hint at the nearest relevant destination.

## Features
- Voice or manual query entry triggers a nearby place lookup (powered by OpenStreetMap's Nominatim API).
- Immersive WebGL orb with shader-driven lighting, subtle swirl, and tilt-responsive parallax. The orb is the single focal point, with a minimal HUD whispering guidance.
- Direction pointer rides above the orb, updating with compass heading; distance and haptic feedback react as you approach the target.
- Graceful fallback when motion permissions are denied: the orb freezes in a flat state but heading + distance still display.

## Getting Started
1. Serve the project (any static file server works). Example: `python -m http.server 8080`.
2. Visit the site on a mobile device, preferably over HTTPS so geolocation and orientation can activate without friction.
3. Grant location, motion/compass, and microphone permissions when prompted.
4. Hold the **Hold to Speak** button and say what you are after, or type it and tap **Go**.

### Smart replies
- Instead of a feed of cards, the HUD surfaces one concise response at a time—estimated walking minutes, compass headings, and contextual nudges derived from your intent (“water”, “coffee”, “quiet spot”).

## Configuration Notes
- The default search radius biases to roughly a 6 km square around the user's current position. Adjust `delta` in `main.js` (`fetchDestination`) for broader or tighter hunts.
- Voice recognition relies on the Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`), which works in Chromium-based browsers and some Samsung devices. Safari currently lacks support; the button disables itself when the API is absent.
- Nominatim requests must respect their usage policy:
  - Host the app behind a domain with a meaningful `Referer`.
  - Consider running your own proxy or geocoder for production use and caching frequent intents (water, washroom, etc.).
- Device tilt drives the orb shader; on platforms that mask motion sensors the orb stays flat and the HUD calls this out.
- WebGL is required for the live orb. If the context fails, the CSS fallback still renders a static sphere and the app remains usable.

## Roadmap Ideas
1. **Saved crystals:** A swipeable row of intent "orbs" that store user-defined shortcuts (water, home, coffee) with contextual color palettes.
2. **Intent blending:** Let users string multiple desires ("quiet coffee") and weight results with semantic search or custom scoring.
3. **Ambient cues:** Add subtle audio swells as you align with the destination, along with progressive haptic patterns as you get closer.
4. **Offline hints:** Cache last known intents with their bearings so the orb still points somewhere meaningful even without network.
5. **3D depth:** Replace the CSS orb with a lightweight WebGL shader (Three.js or raw WebGL) for parallax and depth-shift when tilting the phone.

## File Overview
- `index.html` – UI shell.
- `style.css` – Orb styling, glow gradients, and HUD layout.
- `main.js` – Geolocation, orientation handling, speech recognition, and destination lookup logic.
