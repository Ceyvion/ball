import { paths } from "./icons.js";
import { wrap, vector, distance, named, search, simplify } from "./places.js";
import { aim, sensors, delta } from "./instrument.js";

const $ = (s) => document.querySelector(s);
const icon = (name) =>
  '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths[name] + "</svg>";
document
  .querySelectorAll("[data-icon]")
  .forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));
const modal = $("dialog"),
  content = $("#content"),
  input = $("#ask input"),
  instrument = $("#instrument");
const key = "orbCompass.v2";
let prefs = {
  saved: [],
  home: null,
  sound: false,
  vibration: true,
  imperial: false,
};
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(key)));
} catch {}
let origin,
  heading = null,
  places = [],
  index = 0,
  controller,
  watch,
  geoRequest = 0,
  noticeTimer,
  headingTimer,
  aligned = false,
  nearStage = 0,
  audio;
const current = () => places[index];
const same = (a, b) => a && b && a.lat === b.lat && a.lon === b.lon;
const saved = (p) => prefs.saved.some((v) => same(p, v));
function store() {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    message("Storage unavailable. Changes last until you reload.");
  }
}
function message(text, delay = 3700) {
  clearTimeout(noticeTimer);
  $("#notice").textContent = text;
  if (delay)
    noticeTimer = setTimeout(() => ($("#notice").textContent = ""), delay);
}
function button(name, action, cls = "") {
  const b = document.createElement("button");
  b.textContent = name;
  b.className = cls;
  b.onclick = action;
  return b;
}
function paragraph(text) {
  const p = document.createElement("p");
  p.textContent = text;
  content.append(p);
  return p;
}
function row(name, action, symbol, detail) {
  const row = document.createElement("div");
  row.className = "row";
  const b = button("", action),
    span = document.createElement("span");
  span.textContent = name;
  if (symbol) b.innerHTML = icon(symbol);
  if (detail) {
    const sub = document.createElement("small");
    sub.textContent = detail;
    span.append(sub);
  }
  b.append(span);
  row.append(b);
  content.append(row);
  return { b, row };
}
function removeButton(row, label, action) {
  const b = button("", action, "round");
  b.setAttribute("aria-label", label);
  b.innerHTML = icon("trash-2");
  row.append(b);
}
function cancel() {
  controller?.abort();
  controller = null;
  geoRequest++;
  message("");
}
function sheet(title) {
  cancel();
  $("#title").textContent = title;
  content.replaceChildren();
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}
function close() {
  cancel();
  modal.close();
}
$("#close").onclick = close;
modal.oncancel = cancel;
modal.onclick = (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      close();
  }
};
function credit() {
  const p = paragraph("Place data © "),
    a = document.createElement("a");
  a.href = "https://www.openstreetmap.org/copyright";
  a.textContent = "OpenStreetMap contributors";
  a.target = "_blank";
  a.rel = "noopener";
  p.append(a);
}
function originLabel() {
  $("#where").textContent = !origin
    ? "Set your location"
    : origin.paused
      ? "Last location · GPS paused"
      : origin.live
        ? "Live location · ±" + distance(origin.accuracy, prefs.imperial)
        : origin.name;
}
function stopGPS() {
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = null;
}
function setOrigin(point) {
  stopGPS();
  origin = point;
  originLabel();
  if (current()) pick(index);
  if (point.live) {
    watch = navigator.geolocation.watchPosition(
      ({ coords: c }) => {
        if (!origin?.live) return;
        origin = {
          ...origin,
          paused: false,
          lat: c.latitude,
          lon: c.longitude,
          accuracy: c.accuracy,
        };
        originLabel();
        render();
      },
      (error) => {
        if (!origin?.live) return;
        const denied = error.code === 1;
        if (denied) stopGPS();
        origin = { ...origin, live: !denied, paused: true };
        originLabel();
        render();
        if (denied) message("GPS blocked. Tap your location to reconnect.");
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 },
    );
  }
  render();
}
function locate(preview, select) {
  if (!navigator.geolocation) {
    preview.textContent = "GPS is unavailable. Enter a place below.";
    return;
  }
  const token = ++geoRequest;
  preview.textContent = "Waiting for your location…";
  navigator.geolocation.getCurrentPosition(
    ({ coords: c }) => {
      if (token !== geoRequest) return;
      select({
        lat: c.latitude,
        lon: c.longitude,
        accuracy: c.accuracy,
        name: "Current location",
        live: true,
      });
    },
    (e) => {
      if (token === geoRequest)
        preview.textContent =
          e.code === 1
            ? "Location is blocked. Enter a starting point below or allow location in browser settings."
            : "No GPS fix. Try again or enter a place below.";
    },
    { enableHighAccuracy: true, maximumAge: 10000, timeout: 12000 },
  );
}
function chooseLocation(done, home = false, reason = "") {
  sheet(home ? "Set Home" : "Set your location");
  const select = (p) => {
    close();
    if (home) {
      prefs.home = {
        lat: p.lat,
        lon: p.lon,
        name: "Home",
        address: p.live
          ? p.lat.toFixed(5) + ", " + p.lon.toFixed(5)
          : [p.name, p.address].filter(Boolean).join(", "),
      };
      store();
      message("Home saved on this device.");
    } else {
      setOrigin(p);
      done?.();
    }
  };
  if (reason) paragraph(reason);
  if (home) paragraph("Save a place on this device for your Home shortcut.");
  const gps = button(
    home ? "Save current location" : "Use current location",
    () => {
      controller?.abort();
      locate(status, select);
    },
    "mint",
  );
  gps.insertAdjacentHTML("afterbegin", icon("locate"));
  content.append(gps);
  const status = paragraph(
    home
      ? "Or look up an address."
      : "Or set a fixed starting point. Distances will be measured from there.",
  );
  status.setAttribute("role", "status");
  const form = document.createElement("form");
  form.className = "glass";
  form.innerHTML =
    '<input type="search" required aria-label="Place or address" autocomplete="off" placeholder="City, address or coordinates" maxlength="160"><button class="mint round" aria-label="Look up place">' +
    icon("arrow-right") +
    "</button>";
  content.append(form);
  const list = document.createElement("div");
  content.append(list);
  if (!home && prefs.home)
    row(
      "Start from Home",
      () => select(prefs.home),
      "house",
      prefs.home.address,
    );
  if (!home && origin)
    row(
      "Clear starting point",
      () => {
        close();
        stopGPS();
        origin = null;
        reset();
        originLabel();
      },
      "x",
    );
  paragraph(
    "Searches send the query or approximate area to Photon or Overpass. GPS stays off until you ask for it.",
  );
  credit();
  form.onsubmit = async (e) => {
    e.preventDefault();
    form.querySelector("input").blur();
    const q = form.querySelector("input").value.trim();
    if (!q) return;
    cancel();
    const c = (controller = new AbortController());
    status.textContent = "Searching…";
    list.replaceChildren();
    try {
      const results = await named(q, origin, c.signal);
      if (c.signal.aborted) return;
      const hits = results.filter(
        (v, i) =>
          results.findIndex(
            (p) => p.name === v.name && p.address === v.address,
          ) === i,
      );
      status.textContent = hits.length
        ? "Choose a place"
        : "No match. Try adding a city or postcode.";
      for (const p of hits)
        list.append(row(p.name, () => select(p), "map-pin", p.address).row);
    } catch {
      if (!c.signal.aborted)
        status.textContent =
          "Place lookup unavailable. Try latitude, longitude or use GPS.";
    }
  };
}
function reset() {
  cancel();
  places = [];
  index = 0;
  input.value = "";
  syncInput();
  render();
}
$("#brand").onclick = $("#back").onclick = reset;
$("#origin").onclick = () => chooseLocation();
function show(list) {
  if (!origin) {
    chooseLocation(() => show(list));
    return;
  }
  places = list;
  pick(0);
}
function pick(i) {
  index = (i + places.length) % places.length;
  aligned = false;
  nearStage = 0;
  const p = current();
  $("#place").textContent = p.name;
  $("#place").title = p.name;
  $("#address").textContent =
    (places.length > 1 ? index + 1 + " / " + places.length + " · " : "") +
    (p.address || "Saved point");
  $("#address").title = p.address || p.name;
  $("#maps").href =
    "https://www.google.com/maps/dir/?api=1&travelmode=walking&destination=" +
    p.lat +
    "," +
    p.lon +
    (origin.live ? "" : "&origin=" + origin.lat + "," + origin.lon);
  for (const el of [$("#prev"), $("#next")])
    el.style.visibility = places.length > 1 ? "visible" : "hidden";
  saveLabel();
  render();
  $("#place").setAttribute("aria-live", "polite");
}
function syncInput() {
  const has = !!input.value.trim();
  $("#speak").hidden = has;
  $("#go").hidden = !has;
}
input.oninput = () => {
  cancel();
  syncInput();
};
$("#ask").onsubmit = (e) => {
  e.preventDefault();
  run(input.value);
};
$("#shortcuts").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) run(b.textContent);
};
async function run(raw) {
  const q = raw.trim();
  if (!q) return;
  input.blur();
  cancel();
  if (simplify(q) === "home")
    return prefs.home ? show([prefs.home]) : chooseLocation(null, true);
  if (!origin)
    return chooseLocation(
      () => run(q),
      false,
      "Choose where to look for “" + q + "”.",
    );
  const c = (controller = new AbortController());
  input.value = q;
  syncInput();
  message("Looking for " + q + "…", 0);
  try {
    const list = await search(q, origin, c.signal);
    if (c.signal.aborted) return;
    message("");
    if (list.length) show(list);
    else
      message(
        "No matches nearby. Try a different search or starting point.",
        5500,
      );
  } catch {
    if (!c.signal.aborted)
      message("Search unavailable. Try again or open a saved place.", 5500);
  }
}
$("#prev").onclick = () => pick(index - 1);
$("#next").onclick = () => pick(index + 1);
$("#details").onclick = () => {
  const p = current();
  sheet("Place details");
  const name = paragraph(p.name);
  name.className = "fullName";
  paragraph(p.address || "Saved point");
  paragraph($("#readout").textContent);
  paragraph(
    "The needle points directly to the map pin. Walking time is a rough estimate. Open Maps for a route around obstacles.",
  );
  row(
    "Set as Home",
    () => {
      prefs.home = {
        lat: p.lat,
        lon: p.lon,
        name: "Home",
        address: [p.name, p.address].filter(Boolean).join(", "),
      };
      close();
      store();
      message("Home saved on this device.");
    },
    "house",
  );
  credit();
};
function saveLabel() {
  const on = !!saved(current());
  $("#save").innerHTML = icon("bookmark") + (on ? "Saved" : "Save");
  $("#save").setAttribute("aria-pressed", on);
}
$("#save").onclick = () => {
  const p = current();
  if (saved(p)) prefs.saved = prefs.saved.filter((v) => !same(p, v));
  else prefs.saved.unshift({ ...p });
  store();
  saveLabel();
};
function library() {
  sheet("Saved places");
  if (prefs.home) {
    const entry = row(
      "Home",
      () => {
        close();
        show([prefs.home]);
      },
      "house",
      prefs.home.address,
    );
    removeButton(entry.row, "Remove Home", () => {
      prefs.home = null;
      store();
      library();
    });
  } else row("Set Home", () => chooseLocation(null, true), "house");
  if (!prefs.saved.length)
    paragraph(
      "Tap Save while following a place to keep it here on this device.",
    );
  for (const p of prefs.saved) {
    const entry = row(
      p.name,
      () => {
        close();
        show([p]);
      },
      "bookmark",
      p.address,
    );
    removeButton(entry.row, "Remove " + p.name, () => {
      prefs.saved = prefs.saved.filter((v) => !same(v, p));
      store();
      library();
      saveLabel();
    });
  }
}
$("#saved").onclick = library;
function sound() {
  if (!prefs.sound || !audio) return;
  const o = audio.createOscillator(),
    g = audio.createGain(),
    t = audio.currentTime;
  o.frequency.value = 523.25;
  o.frequency.setValueAtTime(784, t + 0.23);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.055, t + 0.12);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.95);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(t + 1);
}
function unlock() {
  if (!prefs.sound || !window.AudioContext) return;
  audio ??= new AudioContext();
  audio.resume().catch(() => {});
}
document.addEventListener("click", unlock, true);
function buzz(pattern) {
  if (
    prefs.vibration &&
    navigator.vibrate &&
    document.visibilityState === "visible"
  )
    navigator.vibrate(pattern);
}
function settings() {
  sheet("Settings");
  function toggle(name, key) {
    const { b } = row(name, () => {
      prefs[key] = !prefs[key];
      store();
      b.setAttribute("aria-pressed", prefs[key]);
      if (key === "sound") {
        unlock();
        sound();
      }
      if (key === "vibration") buzz(50);
      originLabel();
      render();
    });
    b.className = "toggle";
    b.setAttribute("aria-pressed", prefs[key]);
  }
  toggle("Use miles and feet", "imperial");
  if (window.AudioContext) toggle("Chime when aligned", "sound");
  if (navigator.vibrate) toggle("Vibrate as you approach", "vibration");
  row(
    heading === null ? "Enable device compass" : "Compass active",
    () => {
      close();
      enable();
    },
    "compass",
  );
  row(
    prefs.home ? "Change Home" : "Set Home",
    () => chooseLocation(null, true),
    "house",
  );
  paragraph(
    "Hold your phone flat. Turn until the white needle points up and the orb glows. Without a heading, north stays at the top.",
  );
  paragraph(
    "Distances are straight lines. Open Maps for walking directions. Try “quiet spot”, “restroom” or a street address.",
  );
  paragraph(
    "Saved places and settings stay in this browser. Voice search may use your browser’s speech service.",
  );
  credit();
}
$("#settings").onclick = settings;
function render() {
  const p = current();
  $("#start").hidden = !!p;
  $("#guide").hidden = !p;
  instrument.classList.toggle("tracking", !!p);
  if (!p || !origin) {
    instrument.classList.remove("aligned");
    aim(heading, null);
    return;
  }
  const { angle, meters, cardinal } = vector(origin, p),
    bearing = Math.round(angle) % 360;
  const turn = delta(angle, heading || 0),
    diff = Math.abs(turn);
  const closeBy =
    meters < 35 && !origin.paused && origin.live && origin.accuracy <= 50;
  const next = heading !== null && diff < (aligned ? 14 : 9);
  if (next && !aligned && !closeBy) {
    sound();
    buzz(28);
  }
  aligned = next;
  instrument.classList.toggle("aligned", aligned || closeBy);
  if (origin.live && !origin.paused) {
    const stage = closeBy ? 3 : meters < 80 ? 2 : meters < 180 ? 1 : 0;
    if (stage > nearStage) {
      nearStage = stage;
      buzz(
        stage === 3 ? [80, 50, 80, 50, 100] : stage === 2 ? [50, 60, 50] : 40,
      );
    }
  }
  aim(heading, angle);
  $("#readout").textContent =
    distance(meters, prefs.imperial) +
    " direct" +
    (meters > 1 ? " · " + bearing + "° " + cardinal : "") +
    (meters >= 80 && meters < 8000
      ? " · ~" + Math.ceil(meters / 80) + " min on foot"
      : "");
  $("#hint").textContent = closeBy
    ? "You’re close · Look around"
    : meters < 1
      ? "At your starting point"
      : heading === null
        ? "North up · Tap to enable compass"
        : aligned
          ? "On bearing · Keep the glow ahead"
          : "Turn " +
            (turn > 0 ? "right" : "left") +
            " " +
            Math.round(diff) +
            "°";
}
const request = sensors((h) => {
  const first = heading === null;
  heading = h;
  clearTimeout(headingTimer);
  if (first && h !== null) message("Compass active · Hold your phone flat");
  render();
});
async function enable() {
  const fallback = () =>
    message(
      "No compass heading. North stays up. Try a phone with motion access.",
      4800,
    );
  try {
    if (!(await request())) return fallback();
    if (heading === null) {
      message("Hold your phone flat…");
      clearTimeout(headingTimer);
      headingTimer = setTimeout(fallback, 3500);
    } else message("Compass active · Hold your phone flat");
  } catch {
    fallback();
  }
}
let drag;
$("#sphere").addEventListener("pointerdown", (e) => {
  drag = e.clientX;
});
$("#sphere").onclick = (e) => {
  if (e.detail && drag != null && Math.abs(e.clientX - drag) > 24) {
    if (places.length > 1) pick(index + (e.clientX < drag ? 1 : -1));
    return;
  }
  enable();
};
$("#hint").onclick = enable;
const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
$("#speak").onclick = () => {
  if (!Speech) {
    message(
      "Voice search is unavailable here. Type a place or use keyboard dictation.",
    );
    input.focus();
    return;
  }
  const rec = new Speech();
  sheet("Listening…");
  const hint = paragraph("Say a place or a need, like “find coffee near me”.");
  const c = (controller = new AbortController());
  c.signal.onabort = () => rec.abort();
  rec.lang = navigator.language || "en-US";
  rec.onresult = (e) => {
    if (c.signal.aborted) return;
    const q = e.results[0][0].transcript;
    close();
    input.value = q;
    syncInput();
    run(q);
  };
  rec.onerror = (e) => {
    if (c.signal.aborted) return;
    $("#title").textContent = "Voice search";
    hint.textContent =
      e.error === "not-allowed"
        ? "Microphone blocked. Allow access in browser settings or type your search."
        : "Couldn’t hear a search. Try again or type a place.";
  };
  rec.onend = () => {
    if (!c.signal.aborted && $("#title").textContent === "Listening…") {
      close();
      message("No speech detected. Tap the microphone to retry.");
    }
  };
  try {
    rec.start();
  } catch {
    close();
    message("Voice unavailable. Type a place instead.");
  }
};
