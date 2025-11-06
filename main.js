const statusText = document.getElementById("status-text");
const voiceButton = document.getElementById("voice-button");
const searchButton = document.getElementById("search-button");
const queryInput = document.getElementById("query-input");
const pointerEl = document.getElementById("orb-pointer");
const markerEl = document.getElementById("orb-marker");
const destinationNameEl = document.getElementById("destination-name");
const destinationDistanceEl = document.getElementById("destination-distance");
const suggestionChipsEl = document.getElementById("suggestion-chips");
const smartFeedEl = document.getElementById("smart-feed");
const orbEl = document.getElementById("orb");

const state = {
  position: null,
  destination: null,
  heading: null,
  listening: false,
  recognition: null,
  orientationPermission: false,
  vibrated: false,
  tilt: { x: 0, y: 0 },
  locationAcknowledged: false,
  orientationAcknowledged: false,
  locationPendingNotified: false,
};

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org/search";
const CLOSE_DISTANCE_METERS = 35;
const MAX_FEED_ITEMS = 5;
const WALKING_METERS_PER_MIN = 80;

const baseIntents = [
  { label: "Water", query: "water" },
  { label: "Coffee", query: "coffee shop" },
  { label: "Comfort food", query: "comfort food" },
  { label: "Recharge", query: "charging station" },
  { label: "Transit", query: "train station" },
  { label: "Quiet spot", query: "quiet park" },
];

const compassPoints = [
  "N",
  "NNE",
  "NE",
  "ENE",
  "E",
  "ESE",
  "SE",
  "SSE",
  "S",
  "SSW",
  "SW",
  "WSW",
  "W",
  "WNW",
  "NW",
  "NNW",
];

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function pushSmartMessage(message, tone = "insight") {
  if (!smartFeedEl || !message) {
    return;
  }

  const item = document.createElement("li");
  item.className = "feed-item";
  const finalTone = tone ?? "insight";
  if (finalTone) {
    item.dataset.tone = finalTone;
  }
  item.textContent = message;
  smartFeedEl.prepend(item);

  while (smartFeedEl.children.length > MAX_FEED_ITEMS) {
    smartFeedEl.removeChild(smartFeedEl.lastChild);
  }
}

function renderSuggestionChips() {
  if (!suggestionChipsEl) {
    return;
  }

  suggestionChipsEl.innerHTML = "";
  baseIntents.forEach(({ label, query }) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "chip";
    button.textContent = label;
    button.addEventListener("click", async () => {
      queryInput.value = query;
      await ensureOrientationPermission();
      await handleSearch(query);
    });
    suggestionChipsEl.appendChild(button);
  });
}

function setStatus(message, tone = "neutral") {
  statusText.textContent = message;
  statusText.dataset.tone = tone;
}

function formatDistance(meters) {
  if (meters == null) {
    return "";
  }

  if (meters < 1000) {
    return `${Math.round(meters)} m away`;
  }

  const km = meters / 1000;
  return `${km.toFixed(km < 10 ? 1 : 0)} km away`;
}

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad) {
  return (rad * 180) / Math.PI;
}

function computeBearing(from, to) {
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);
  const dLon = toRadians(to.longitude - from.longitude);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const bearing = toDegrees(Math.atan2(y, x));
  return (bearing + 360) % 360;
}

function bearingToCompass(bearing) {
  const index = Math.round(bearing / 22.5) % compassPoints.length;
  return compassPoints[index];
}

function computeDistance(from, to) {
  const R = 6371e3;
  const lat1 = toRadians(from.latitude);
  const lat2 = toRadians(to.latitude);
  const dLat = lat2 - lat1;
  const dLon = toRadians(to.longitude - from.longitude);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

function estimateWalkMinutes(distanceMeters) {
  if (distanceMeters == null) {
    return null;
  }

  return Math.max(1, Math.round(distanceMeters / WALKING_METERS_PER_MIN));
}

function updateProximity(distanceMeters) {
  if (!orbEl) {
    return;
  }

  if (distanceMeters == null) {
    orbEl.style.setProperty("--proximity", "0");
    return;
  }

  const normalized = clamp(1 - Math.min(distanceMeters, 1200) / 1200, 0, 1);
  orbEl.style.setProperty("--proximity", normalized.toFixed(3));
}

function updateOrbTilt(beta, gamma) {
  if (!orbEl) {
    return;
  }

  if (typeof beta !== "number" || typeof gamma !== "number") {
    return;
  }

  const clampedBeta = clamp(beta, -45, 45);
  const clampedGamma = clamp(gamma, -45, 45);
  const ratioX = clampedBeta / 45;
  const ratioY = clampedGamma / 45;

  const tiltX = ratioX * 18;
  const tiltY = -ratioY * 18;
  const shiftX = ratioY * 18;
  const shiftY = ratioX * 14;

  state.tilt = { x: tiltX, y: tiltY };
  orbEl.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
  orbEl.style.setProperty("--tilt-y", `${tiltY.toFixed(2)}deg`);
  orbEl.style.setProperty("--tilt-x-ratio", ratioX.toFixed(3));
  orbEl.style.setProperty("--tilt-y-ratio", ratioY.toFixed(3));
  orbEl.style.setProperty("--tilt-shift-x", `${shiftX.toFixed(2)}px`);
  orbEl.style.setProperty("--tilt-shift-y", `${shiftY.toFixed(2)}px`);
}

function craftSmartReply({ query, destination, distance, bearing }) {
  if (!destination || distance == null || bearing == null) {
    return "";
  }

  const direction = bearingToCompass(bearing);
  const minutes = estimateWalkMinutes(distance);
  const lowerQuery = (query ?? "").toLowerCase();
  let response;

  if (distance < 60) {
    response = `${destination.name} should be right around you. Spin slowly and feel for the haptic buzz.`;
  } else if (distance < 300) {
    response = `${destination.name} is a ${minutes}-minute drift ${direction}. Keep the orb lined up until it pulses.`;
  } else if (distance < 1500) {
    response = `Aim ${direction} and expect roughly ${minutes} minutes on foot to reach ${destination.name}.`;
  } else {
    response = `${destination.name} sits ${formatDistance(distance)} ${direction}. Might be worth hopping on wheels.`;
  }

  if (lowerQuery.includes("water") || lowerQuery.includes("hydration")) {
    response += " Scout for fountains or corner stores en route.";
  } else if (lowerQuery.includes("coffee")) {
    response += " Bonus: morning roasters often hide along side streets; keep your senses open.";
  } else if (lowerQuery.includes("home")) {
    response += " Say the word if you want this pinned as a favorite intent.";
  } else if (lowerQuery.includes("charging")) {
    response += " Charging bays usually tuck near parking garages or big box stores.";
  } else if (lowerQuery.includes("park") || lowerQuery.includes("quiet")) {
    response += " Let the orb tilt with you to feel the terrain as you close in.";
  }

  return response;
}

function updatePointer() {
  if (!pointerEl) {
    return;
  }

  if (!state.destination || !state.position) {
    pointerEl.style.transform = "translate(-50%, -90%) rotate(0deg)";
    markerEl.classList.toggle("visible", Boolean(state.destination));
    destinationDistanceEl.textContent = "";
    updateProximity(null);
    return;
  }

  const bearing = computeBearing(state.position, state.destination);
  const distance = computeDistance(state.position, state.destination);
  const pointerRotation =
    state.heading == null ? bearing : ((bearing - state.heading) % 360 + 360) % 360;

  pointerEl.style.transform = `translate(-50%, -90%) rotate(${pointerRotation}deg)`;

  markerEl.classList.add("visible");
  destinationDistanceEl.textContent = formatDistance(distance);
  updateProximity(distance);

  if (distance < CLOSE_DISTANCE_METERS && !state.vibrated) {
    if (navigator.vibrate) {
      navigator.vibrate([30, 30, 30]);
    }
    state.vibrated = true;
    if (state.destination) {
      pushSmartMessage(`${state.destination.name} is within reach. Sweep slowly and let the haptics guide you.`, "success");
    }
  } else if (distance >= CLOSE_DISTANCE_METERS) {
    state.vibrated = false;
  }
}

function handleOrientation(event) {
  if (event.absolute === false && event.webkitCompassHeading != null) {
    state.heading = event.webkitCompassHeading;
  } else if (event.alpha != null) {
    const heading = 360 - event.alpha;
    state.heading = heading < 0 ? heading + 360 : heading;
  }

  if (typeof event.beta === "number" || typeof event.gamma === "number") {
    updateOrbTilt(event.beta, event.gamma);
    if (!state.orientationAcknowledged) {
      pushSmartMessage("Motion sensors synced. Tilt the orb to feel its depth.", "success");
      state.orientationAcknowledged = true;
    }
  }

  updatePointer();
}

async function ensureOrientationPermission() {
  if (state.orientationPermission) {
    return;
  }

  if (
    typeof DeviceOrientationEvent !== "undefined" &&
    typeof DeviceOrientationEvent.requestPermission === "function"
  ) {
    try {
      const response = await DeviceOrientationEvent.requestPermission();
      state.orientationPermission = response === "granted";
    } catch (error) {
      console.warn("Orientation permission error", error);
      state.orientationPermission = false;
    }
  } else {
    // Assume non iOS Safari environments can handle orientation without explicit permission.
    state.orientationPermission = true;
  }

  if (state.orientationPermission) {
    if (!state.orientationAcknowledged) {
      pushSmartMessage("Compass unlocked. Tilt to paint parallax into the orb.", "insight");
    }
    window.addEventListener("deviceorientationabsolute", handleOrientation);
    window.addEventListener("deviceorientation", handleOrientation);
  } else {
    setStatus("Motion access denied. Pointer will not align.", "warn");
    pushSmartMessage("Motion access declined. The orb will stay in flat mode.", "warn");
  }
}

function startGeolocation() {
  if (!("geolocation" in navigator)) {
    setStatus("Location not supported on this device.", "error");
    return;
  }

  navigator.geolocation.watchPosition(
    (position) => {
      state.position = {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
      setStatus("Location locked in.", "success");
      state.locationPendingNotified = false;
      if (!state.locationAcknowledged) {
        const lat = position.coords.latitude.toFixed(3);
        const lon = position.coords.longitude.toFixed(3);
        pushSmartMessage(`Locked onto you near ${lat}°, ${lon}°. The orb now knows your footing.`, "success");
        state.locationAcknowledged = true;
      }
      updatePointer();
    },
    (error) => {
      console.warn("Geolocation error", error);
      if (error.code === error.PERMISSION_DENIED) {
        setStatus("Location permission denied.", "error");
        pushSmartMessage("Location access denied. The orb can't guide without a fix.", "error");
      } else {
        setStatus("Unable to fetch location.", "error");
        pushSmartMessage("Struggling to read your position. Step into clearer sky or try again.", "warn");
      }
    },
    {
      enableHighAccuracy: true,
      maximumAge: 10_000,
      timeout: 15_000,
    }
  );
}

async function fetchDestination(query) {
  if (!query || !state.position) {
    return null;
  }

  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "5",
    addressdetails: "1",
    extratags: "1",
  });

  // Bias towards current location by providing viewbox (small square around user)
  const lat = state.position.latitude;
  const lon = state.position.longitude;
  const delta = 0.06; // roughly ~6km window
  params.set("viewbox", `${lon - delta},${lat + delta},${lon + delta},${lat - delta}`);
  params.set("bounded", "1");

  const url = `${NOMINATIM_BASE}?${params.toString()}`;

  try {
    const response = await fetch(url, {
      headers: {
        "Accept-Language": "en",
      },
    });

    if (!response.ok) {
      throw new Error(`Search failed: ${response.status}`);
    }

    const results = await response.json();
    if (!Array.isArray(results) || results.length === 0) {
      return null;
    }

    // Nominatim returns strings; convert to floats.
    const best = results[0];
    return {
      name: best.display_name?.split(",")[0] ?? query,
      latitude: parseFloat(best.lat),
      longitude: parseFloat(best.lon),
    };
  } catch (error) {
    console.warn("Destination lookup failed", error);
    setStatus("Lookup failed. Try again in a moment.", "error");
    return null;
  }
}

async function handleSearch(query) {
  const trimmed = (query ?? "").trim();
  if (!trimmed) {
    setStatus("Say or type something to find.", "warn");
    return;
  }

  if (!state.position) {
    setStatus("Waiting on your location.", "warn");
    if (!state.locationPendingNotified) {
      pushSmartMessage("Hold on, locking your position before charting the path.", "warn");
      state.locationPendingNotified = true;
    }
    return;
  }

  setStatus("Looking for the best match…");

  const destination = await fetchDestination(trimmed);
  if (!destination) {
    setStatus("Nothing close. Try refining the ask.", "warn");
    state.destination = null;
    destinationNameEl.textContent = "No signal found";
    destinationDistanceEl.textContent = "";
    updatePointer();
    pushSmartMessage("No obvious match nearby. Try a more specific vibe or broaden the radius.", "warn");
    return;
  }

  state.destination = destination;
  destinationNameEl.textContent = destination.name;
  setStatus(`Guiding you to ${destination.name}.`, "success");
  if (state.position) {
    const bearing = computeBearing(state.position, destination);
    const distance = computeDistance(state.position, destination);
    const reply = craftSmartReply({
      query: trimmed,
      destination,
      distance,
      bearing,
    });
    pushSmartMessage(reply, distance < CLOSE_DISTANCE_METERS ? "success" : "insight");
  }
  updatePointer();
}

function setupVoice() {
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!Recognition) {
    voiceButton.disabled = true;
    voiceButton.textContent = "Voice unavailable";
    return;
  }

  const recognition = new Recognition();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = false;

  recognition.addEventListener("start", () => {
    state.listening = true;
    voiceButton.classList.add("listening");
    voiceButton.textContent = "Listening…";
    setStatus("Speak your intent.");
    pushSmartMessage("I'm listening. Whisper what you need and I'll orient you.", "insight");
  });

  recognition.addEventListener("end", () => {
    state.listening = false;
    voiceButton.classList.remove("listening");
    voiceButton.textContent = "Hold to Speak";
    setStatus("Processing…");
  });

  recognition.addEventListener("result", async (event) => {
    const transcript = Array.from(event.results)
      .map((result) => result[0].transcript)
      .join(" ");
    queryInput.value = transcript;
    pushSmartMessage(`Heard "${transcript.trim()}". Mapping the clearest route.`, "insight");
    await handleSearch(transcript);
  });

  recognition.addEventListener("error", (event) => {
    console.warn("Voice error", event.error);
    setStatus("Didn't catch that. Try again.", "error");
    pushSmartMessage("The mic fizzled. Try again or tap an intent.", "warn");
  });

  state.recognition = recognition;

  const startListening = async (event) => {
    event.preventDefault();
    if (state.listening) {
      return;
    }
    await ensureOrientationPermission();
    try {
      recognition.start();
    } catch (error) {
      console.warn("Recognition start failed", error);
    }
  };

  voiceButton.addEventListener("mousedown", startListening);
  voiceButton.addEventListener("touchstart", startListening);

  const stopListening = (event) => {
    if (event) {
      event.preventDefault();
    }
    if (state.listening) {
      recognition.stop();
    }
  };

  voiceButton.addEventListener("mouseup", stopListening);
  voiceButton.addEventListener("mouseleave", stopListening);
  voiceButton.addEventListener("touchend", stopListening);
}

function setupManualSearch() {
  const initiateSearch = async () => {
    await ensureOrientationPermission();
    const query = queryInput.value;
    const trimmed = (query ?? "").trim();
    if (trimmed) {
      pushSmartMessage(`Scanning for ${trimmed}.`, "insight");
    }
    await handleSearch(query);
  };

  searchButton.addEventListener("click", initiateSearch);
  queryInput.addEventListener("keydown", async (event) => {
    if (event.key === "Enter") {
      await ensureOrientationPermission();
      const query = queryInput.value;
      const trimmed = (query ?? "").trim();
      if (trimmed) {
        pushSmartMessage(`Scanning for ${trimmed}.`, "insight");
      }
      await handleSearch(query);
    }
  });
}

function init() {
  setStatus("Pulling in your location…");
  renderSuggestionChips();
  pushSmartMessage("Ask for what you need: water, coffee, sanctuary. Quick intents are standing by.", "insight");
  setupVoice();
  setupManualSearch();
  startGeolocation();
  ensureOrientationPermission();
}

document.addEventListener("DOMContentLoaded", init);
