const statusText = document.getElementById("status-text");
const voiceButton = document.getElementById("voice-button");
const searchButton = document.getElementById("search-button");
const queryInput = document.getElementById("query-input");
const pointerEl = document.getElementById("orb-pointer");
const markerEl = document.getElementById("orb-marker");
const destinationNameEl = document.getElementById("destination-name");
const destinationDistanceEl = document.getElementById("destination-distance");

const state = {
  position: null,
  destination: null,
  heading: null,
  listening: false,
  recognition: null,
  orientationPermission: false,
  vibrated: false,
};

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org/search";
const CLOSE_DISTANCE_METERS = 35;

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

function updatePointer() {
  if (!pointerEl) {
    return;
  }

  if (!state.destination || !state.position) {
    pointerEl.style.transform = "translate(-50%, -90%) rotate(0deg)";
    markerEl.classList.toggle("visible", Boolean(state.destination));
    destinationDistanceEl.textContent = "";
    return;
  }

  const bearing = computeBearing(state.position, state.destination);
  const distance = computeDistance(state.position, state.destination);
  const pointerRotation =
    state.heading == null ? bearing : ((bearing - state.heading) % 360 + 360) % 360;

  pointerEl.style.transform = `translate(-50%, -90%) rotate(${pointerRotation}deg)`;

  markerEl.classList.add("visible");
  destinationDistanceEl.textContent = formatDistance(distance);

  if (distance < CLOSE_DISTANCE_METERS && !state.vibrated) {
    if (navigator.vibrate) {
      navigator.vibrate([30, 30, 30]);
    }
    state.vibrated = true;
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
    window.addEventListener("deviceorientationabsolute", handleOrientation);
    window.addEventListener("deviceorientation", handleOrientation);
  } else {
    setStatus("Motion access denied. Pointer will not align.", "warn");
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
      updatePointer();
    },
    (error) => {
      console.warn("Geolocation error", error);
      if (error.code === error.PERMISSION_DENIED) {
        setStatus("Location permission denied.", "error");
      } else {
        setStatus("Unable to fetch location.", "error");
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
    return;
  }

  setStatus("Looking for the best match…");

  const destination = await fetchDestination(trimmed);
  if (!destination) {
    setStatus("Nothing close. Try refining the ask.", "warn");
    return;
  }

  state.destination = destination;
  destinationNameEl.textContent = destination.name;
  setStatus(`Guiding you to ${destination.name}.`, "success");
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
  });

  recognition.addEventListener("end", () => {
    state.listening = false;
    voiceButton.classList.remove("listening");
    voiceButton.textContent = "Hold to Speak";
    setStatus("Processing…");
  });

  recognition.addEventListener("result", (event) => {
    const transcript = Array.from(event.results)
      .map((result) => result[0].transcript)
      .join(" ");
    queryInput.value = transcript;
    handleSearch(transcript);
  });

  recognition.addEventListener("error", (event) => {
    console.warn("Voice error", event.error);
    setStatus("Didn't catch that. Try again.", "error");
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
    handleSearch(queryInput.value);
  };

  searchButton.addEventListener("click", initiateSearch);
  queryInput.addEventListener("keydown", async (event) => {
    if (event.key === "Enter") {
      await ensureOrientationPermission();
      handleSearch(queryInput.value);
    }
  });
}

function init() {
  setStatus("Pulling in your location…");
  setupVoice();
  setupManualSearch();
  startGeolocation();
  ensureOrientationPermission();
}

document.addEventListener("DOMContentLoaded", init);
