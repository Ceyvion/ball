const statusText = document.getElementById("status-text");
const voiceButton = document.getElementById("voice-button");
const searchButton = document.getElementById("search-button");
const queryInput = document.getElementById("query-input");
const pointerEl = document.getElementById("orb-pointer");
const markerEl = document.getElementById("orb-marker");
const destinationNameEl = document.getElementById("destination-name");
const destinationDistanceEl = document.getElementById("destination-distance");
const hudMessageEl = document.getElementById("hud-message");
const orbEl = document.getElementById("orb");
const orbCanvas = document.getElementById("orb-canvas");

const NOMINATIM_BASE = "https://nominatim.openstreetmap.org/search";
const CLOSE_DISTANCE_METERS = 35;
const WALKING_METERS_PER_MIN = 80;

const state = {
  position: null,
  destination: null,
  heading: null,
  listening: false,
  recognition: null,
  orientationPermission: false,
  vibrated: false,
  tilt: { x: 0, y: 0 }, // degrees
  locationAcknowledged: false,
  orientationAcknowledged: false,
  locationPendingNotified: false,
  orbRenderer: null,
};

function setStatus(message, tone = "neutral") {
  statusText.textContent = message;
  statusText.dataset.tone = tone;
}

function setHudMessage(message) {
  if (message) {
    hudMessageEl.textContent = message;
  }
}

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function toDegrees(rad) {
  return (rad * 180) / Math.PI;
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

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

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

function bearingToCompass(bearing) {
  const index = Math.round(bearing / 22.5) % compassPoints.length;
  return compassPoints[index];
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

  const normalized =
    distanceMeters == null
      ? 0
      : clamp(1 - Math.min(distanceMeters, 1200) / 1200, 0, 1);
  orbEl.style.setProperty("--proximity", normalized.toFixed(3));

  if (state.orbRenderer) {
    state.orbRenderer.proximity = normalized;
  }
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
      setHudMessage(`${state.destination.name} is within reach. Slow down and let the orb settle.`);
    }
  } else if (distance >= CLOSE_DISTANCE_METERS) {
    state.vibrated = false;
  }
}

function craftHudReply({ query, destination, distance, bearing }) {
  if (!destination || distance == null || bearing == null) {
    return "";
  }

  const direction = bearingToCompass(bearing);
  const minutes = estimateWalkMinutes(distance);
  const lowerQuery = (query ?? "").toLowerCase();

  if (distance < 60) {
    return `${destination.name} should be right around you. Scan slowly for the haptic buzz.`;
  }
  if (distance < 300) {
    return `${destination.name} is a ${minutes}-minute walk ${direction}. Keep the glow lined up until it pulses.`;
  }
  if (distance < 1500) {
    return `Aim ${direction}; expect roughly ${minutes} minutes on foot to reach ${destination.name}.`;
  }

  let message = `${destination.name} is ${formatDistance(distance)} ${direction}. Consider wheels if you're tired.`;

  if (lowerQuery.includes("water")) {
    message += " Corner stores and fountains are common along the way.";
  } else if (lowerQuery.includes("coffee")) {
    message += " Follow the aroma once you get close.";
  } else if (lowerQuery.includes("quiet") || lowerQuery.includes("park")) {
    message += " Let the orb tilt with you to feel the terrain as you near it.";
  }

  return message;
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

  const tiltX = clampedBeta;
  const tiltY = clampedGamma;

  state.tilt = { x: tiltX, y: tiltY };

  orbEl.style.setProperty("--tilt-x", `${tiltX.toFixed(2)}deg`);
  orbEl.style.setProperty("--tilt-y", `${-tiltY.toFixed(2)}deg`);

  if (state.orbRenderer) {
    state.orbRenderer.tiltX = toRadians(tiltX);
    state.orbRenderer.tiltY = toRadians(tiltY);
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
      setHudMessage("Compass aligned. Tilt your phone to feel depth in the orb.");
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
    state.orientationPermission = true;
  }

  if (state.orientationPermission) {
    window.addEventListener("deviceorientationabsolute", handleOrientation);
    window.addEventListener("deviceorientation", handleOrientation);
    if (!state.orientationAcknowledged) {
      setHudMessage("Compass unlocked. Tilt and spin to feel the orb breathe.");
    }
  } else {
    setStatus("Motion access denied. Pointer will not align.", "warn");
    setHudMessage("Motion access denied. The orb will stay flat, but heading still works.");
  }
}

function startGeolocation() {
  if (!("geolocation" in navigator)) {
    setStatus("Location not supported on this device.", "error");
    setHudMessage("Location unavailable. The orb needs a fix to guide you.");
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
        setHudMessage(`Locked near ${lat}°, ${lon}°. Ask for what you need.`);
        state.locationAcknowledged = true;
      }
      updatePointer();
    },
    (error) => {
      console.warn("Geolocation error", error);
      if (error.code === error.PERMISSION_DENIED) {
        setStatus("Location permission denied.", "error");
        setHudMessage("Location access denied. Enable it for precise guidance.");
      } else {
        setStatus("Unable to fetch location.", "error");
        setHudMessage("Still looking for your position. Step outside or retry.");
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

  const lat = state.position.latitude;
  const lon = state.position.longitude;
  const delta = 0.06;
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
    const best = results[0];
    return {
      name: best.display_name?.split(",")[0] ?? query,
      latitude: parseFloat(best.lat),
      longitude: parseFloat(best.lon),
    };
  } catch (error) {
    console.warn("Destination lookup failed", error);
    setStatus("Lookup failed. Try again soon.", "error");
    setHudMessage("The search timed out. Give it a beat and try again.");
    return null;
  }
}

async function handleSearch(query) {
  const trimmed = (query ?? "").trim();
  if (!trimmed) {
    setStatus("Say or type something to find.", "warn");
    setHudMessage("Try asking for water, coffee, or anything you need.");
    return;
  }

  if (!state.position) {
    setStatus("Waiting on your location.", "warn");
    if (!state.locationPendingNotified) {
      setHudMessage("Hold on—still locking your position before plotting the way.");
      state.locationPendingNotified = true;
    }
    return;
  }

  setStatus("Looking for the best match…");
  setHudMessage(`Listening for a signal: ${trimmed}.`);

  const destination = await fetchDestination(trimmed);
  if (!destination) {
    setStatus("Nothing close. Try refining the ask.", "warn");
    state.destination = null;
    destinationNameEl.textContent = "No signal found";
    destinationDistanceEl.textContent = "";
    updatePointer();
    setHudMessage("No obvious match nearby. Try a different hint or broaden the intent.");
    return;
  }

  state.destination = destination;
  destinationNameEl.textContent = destination.name;
  setStatus(`Guiding you to ${destination.name}.`, "success");

  if (state.position) {
    const bearing = computeBearing(state.position, destination);
    const distance = computeDistance(state.position, destination);
    const reply = craftHudReply({
      query: trimmed,
      destination,
      distance,
      bearing,
    });
    setHudMessage(reply);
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
    setHudMessage("I'm listening. Tell me what you're after.");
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
    setHudMessage(`Heard "${transcript.trim()}". Mapping the clearest path.`);
    await handleSearch(transcript);
  });

  recognition.addEventListener("error", (event) => {
    console.warn("Voice error", event.error);
    setStatus("Didn't catch that. Try again.", "error");
    setHudMessage("The mic fizzled—press and try again.");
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

  const stopListening = (event) => {
    if (event) {
      event.preventDefault();
    }
    if (state.listening) {
      recognition.stop();
    }
  };

  voiceButton.addEventListener("mousedown", startListening);
  voiceButton.addEventListener("touchstart", startListening);
  voiceButton.addEventListener("mouseup", stopListening);
  voiceButton.addEventListener("mouseleave", stopListening);
  voiceButton.addEventListener("touchend", stopListening);
}

function setupManualSearch() {
  const initiateSearch = async () => {
    await ensureOrientationPermission();
    await handleSearch(queryInput.value);
  };

  searchButton.addEventListener("click", initiateSearch);
  queryInput.addEventListener("keydown", async (event) => {
    if (event.key === "Enter") {
      await ensureOrientationPermission();
      await handleSearch(queryInput.value);
    }
  });
}

function createShader(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader compile failed: ${info}`);
  }
  return shader;
}

function createProgram(gl, vertexSource, fragmentSource) {
  const program = gl.createProgram();
  const vertexShader = createShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(program);
    throw new Error(`Program link failed: ${info}`);
  }
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);
  return program;
}

function initOrbRenderer() {
  if (!orbCanvas) {
    return null;
  }

  const gl = orbCanvas.getContext("webgl", { alpha: true, antialias: true });
  if (!gl) {
    console.warn("WebGL unavailable; falling back to CSS orb.");
    return null;
  }

  const vertexSource = `
    attribute vec2 a_position;
    varying vec2 v_uv;
    void main() {
      v_uv = a_position * 0.5 + 0.5;
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `;

  const fragmentSource = `
    precision highp float;
    varying vec2 v_uv;
    uniform vec2 u_resolution;
    uniform float u_time;
    uniform float u_proximity;
    uniform vec2 u_tilt;

    mat2 rotate(float a) {
      float c = cos(a);
      float s = sin(a);
      return mat2(c, -s, s, c);
    }

    void main() {
      vec2 uv = v_uv * 2.0 - 1.0;
      uv.x *= u_resolution.x / u_resolution.y;

      float radius = length(uv);
      if (radius > 1.0) {
        discard;
      }

      float z = sqrt(max(0.0, 1.0 - dot(uv, uv)));
      vec3 normal = vec3(uv, z);

      // Apply tilt
      normal.yz = rotate(u_tilt.x) * normal.yz;
      normal.xz = rotate(u_tilt.y) * normal.xz;

      vec3 lightDir = normalize(vec3(0.4, 0.6, 1.0));
      float diffuse = max(dot(normal, lightDir), 0.0);
      float fresnel = pow(1.0 - max(dot(normal, vec3(0.0, 0.0, 1.0)), 0.0), 2.4);

      float pulse = 0.2 * sin(u_time * 0.6 + radius * 3.5);
      float swirl = 0.15 * sin(u_time * 1.1 + normal.x * 6.0 + normal.y * 4.0);

      vec3 baseColor = mix(vec3(0.04, 0.09, 0.22), vec3(0.1, 0.22, 0.45), diffuse + pulse);
      baseColor += vec3(0.0, 0.24, 0.45) * swirl;
      baseColor += vec3(0.05, 0.36, 0.55) * (0.4 * fresnel + 0.35 * u_proximity);
      baseColor += vec3(0.02, 0.1, 0.22) * (u_proximity * 0.6);

      float alpha = smoothstep(1.0, 0.94, radius);
      gl_FragColor = vec4(baseColor, alpha);
    }
  `;

  const program = createProgram(gl, vertexSource, fragmentSource);
  const positionLocation = gl.getAttribLocation(program, "a_position");

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([
      -1, -1,
      1, -1,
      -1, 1,
      -1, 1,
      1, -1,
      1, 1,
    ]),
    gl.STATIC_DRAW
  );

  const uniforms = {
    resolution: gl.getUniformLocation(program, "u_resolution"),
    time: gl.getUniformLocation(program, "u_time"),
    proximity: gl.getUniformLocation(program, "u_proximity"),
    tilt: gl.getUniformLocation(program, "u_tilt"),
  };

  const renderer = {
    gl,
    program,
    buffer,
    uniforms,
    start: performance.now(),
    width: 0,
    height: 0,
    proximity: 0,
    tiltX: 0,
    tiltY: 0,
  };

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = orbCanvas.getBoundingClientRect();
    const width = Math.floor(rect.width * dpr);
    const height = Math.floor(rect.height * dpr);
    if (width !== renderer.width || height !== renderer.height) {
      renderer.width = width;
      renderer.height = height;
      orbCanvas.width = width;
      orbCanvas.height = height;
      gl.viewport(0, 0, width, height);
    }
  }

  function draw(now) {
    resize();
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    gl.uniform2f(uniforms.resolution, renderer.width, renderer.height);
    gl.uniform1f(uniforms.time, (now - renderer.start) / 1000);
    gl.uniform1f(uniforms.proximity, renderer.proximity);
    gl.uniform2f(uniforms.tilt, renderer.tiltX, renderer.tiltY);

    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    requestAnimationFrame(draw);
  }

  requestAnimationFrame(draw);
  window.addEventListener("resize", resize);
  resize();

  return renderer;
}

function init() {
  setStatus("Pulling in your location…");
  setHudMessage("Hold to speak or type what you need. The orb will align once it finds you.");
  state.orbRenderer = initOrbRenderer();
  setupVoice();
  setupManualSearch();
  startGeolocation();
  ensureOrientationPermission();
}

document.addEventListener("DOMContentLoaded", init);
