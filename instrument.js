import { wrap } from "./places.js";

const dial = document.querySelector("#dial"),
  needle = document.querySelector("#needle");
for (let n = 0; n < 72; n++) {
  const cardinal = n % 18 === 0;
  dial.insertAdjacentHTML(
    "beforeend",
    '<path transform="rotate(' +
      n * 5 +
      ' 250 250)" d="M250 ' +
      (cardinal ? 36 : 43) +
      "v" +
      (cardinal ? 19 : n % 3 ? 8 : 12) +
      '" stroke-width="' +
      (cardinal ? 2 : 1.2) +
      '"/>',
  );
}
for (const [i, name] of ["N", "E", "S", "W"].entries()) {
  dial.insertAdjacentHTML(
    "beforeend",
    '<text x="' +
      [250, 486, 250, 14][i] +
      '" y="' +
      [14, 250, 486, 250][i] +
      '">' +
      name +
      "</text>",
  );
}
const letters = [...dial.querySelectorAll("text")];
const motion = matchMedia("(prefers-reduced-motion: reduce)");
let targetHeading = 0,
  targetBearing = 0,
  rotation = 0,
  pointer = 0,
  tiltX = 0,
  tiltY = 0;
let frame;
export const delta = (a, b) => wrap(a - b + 180) - 180;
export function aim(heading, bearing) {
  targetHeading = heading || 0;
  targetBearing = bearing ?? 0;
  tick();
}
function tick() {
  cancelAnimationFrame(frame);
  const speed = motion.matches ? 1 : 0.19;
  const step = (a, b) =>
    Math.abs(delta(a, b)) < 0.1 ? a : a - delta(a, b) * (1 - speed);
  rotation = step(targetHeading, rotation);
  pointer = step(targetBearing, pointer);
  dial.style.transform = "rotate(" + -rotation + "deg)";
  letters.forEach((t) => {
    t.style.transformOrigin =
      t.getAttribute("x") + "px " + t.getAttribute("y") + "px";
    t.style.transform = "rotate(" + rotation + "deg)";
  });
  needle.style.transform = "rotate(" + (pointer - rotation) + "deg)";
  if (
    Math.abs(delta(targetHeading, rotation)) > 0.05 ||
    Math.abs(delta(targetBearing, pointer)) > 0.05
  )
    frame = requestAnimationFrame(tick);
}
export function sensors(update) {
  const D = window.DeviceOrientationEvent;
  let started = false,
    stale,
    absolute = false;
  function orient(e) {
    if (e.type === "deviceorientationabsolute" && e.alpha !== null)
      absolute = true;
    else if (absolute) return;
    let h =
      Number.isFinite(e.webkitCompassHeading) && e.webkitCompassHeading >= 0
        ? e.webkitCompassHeading
        : (e.absolute || e.type === "deviceorientationabsolute") &&
            e.alpha != null
          ? 360 - e.alpha
          : null;
    if (h === null || !Number.isFinite(h)) return;
    tiltX = Math.min(1, Math.max(-1, e.gamma / 35));
    tiltY = Math.min(1, Math.max(-1, e.beta / 60));
    update(wrap(h + (screen.orientation?.angle ?? window.orientation ?? 0)));
    clearTimeout(stale);
    stale = setTimeout(() => {
      absolute = false;
      update(null);
    }, 12000);
  }
  return async function enable() {
    if (!D) return false;
    if (D.requestPermission && (await D.requestPermission()) !== "granted")
      return false;
    if (!started) {
      started = true;
      window.addEventListener("deviceorientationabsolute", orient);
      window.addEventListener("deviceorientation", orient);
    }
    return true;
  };
}
import { vertex, fragment, program } from "./optics.js";
const canvas = document.querySelector("#scene"),
  main = document.querySelector("main");
const art = new Image();
art.src = "assets/flow.webp";
function lenses() {
  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    powerPreference: "low-power",
  });
  if (!gl) return;
  const uniform = program(gl, vertex, fragment);
  const u = Object.fromEntries(
    "time light size box orb press lit shade rounding"
      .split(" ")
      .map((k) => [k, uniform(k)]),
  );
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  gl.enable(gl.SCISSOR_TEST);
  let x = 0,
    y = 0,
    touch = 0,
    held = 0,
    last = -100,
    dirty = true,
    boxes = [],
    width,
    height,
    dpr;
  const elements = [...main.querySelectorAll(".glass,#glow")];
  function measure() {
    const rect = main.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    dpr = Math.min(
      devicePixelRatio,
      2.5,
      Math.sqrt(2350000 / (width * height)),
    );
    if (
      canvas.width !== Math.round(width * dpr) ||
      canvas.height !== Math.round(height * dpr)
    ) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    }
    boxes = [];
    for (const el of elements) {
      const b = el.getBoundingClientRect();
      if (!b.width || getComputedStyle(el).visibility === "hidden") continue;
      const orb = el.id === "glow";
      const radius = Math.min(
        b.width / 2,
        b.height / 2,
        orb ? Infinity : parseFloat(getComputedStyle(el).borderTopLeftRadius),
      );
      boxes.push({
        left: b.left - rect.left,
        top: b.top - rect.top,
        w: b.width,
        h: b.height,
        orb,
        radius,
      });
    }
    dirty = false;
  }
  const invalidate = () => {
    dirty = true;
  };
  const resize = new ResizeObserver(invalidate);
  for (const el of [main, ...elements]) resize.observe(el);
  new MutationObserver(invalidate).observe(main, {
    subtree: true,
    attributes: true,
    attributeFilter: ["hidden", "class"],
  });
  window.addEventListener("resize", invalidate);
  function move(e) {
    if (motion.matches) return;
    tiltX = (e.clientX / innerWidth) * 2 - 1;
    tiltY = (e.clientY / innerHeight) * 2 - 1;
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerdown", (e) => {
    move(e);
    held = 1;
  });
  for (const name of ["pointerup", "pointercancel", "blur"])
    window.addEventListener(name, () => {
      held = 0;
      if (matchMedia("(pointer:coarse)").matches) tiltX = tiltY = 0;
    });
  function frame(now) {
    if (gl.isContextLost()) return;
    requestAnimationFrame(frame);
    if (!dirty && (motion.matches || now - last < 32 || document.hidden))
      return;
    if (dirty) measure();
    last = now;
    x += (tiltX - x) * 0.11;
    y += (tiltY - y) * 0.11;
    touch += (held - touch) * 0.24;
    gl.uniform1f(u.time, motion.matches ? 0 : (now * 0.001) % 3600);
    gl.uniform2f(u.light, 0.5 + x * 0.5, 0.5 + y * 0.5);
    gl.uniform2f(u.size, width, height);
    gl.uniform1f(u.press, touch);
    gl.uniform1f(
      u.lit,
      document.querySelector("#instrument").classList.contains("aligned")
        ? 1
        : 0,
    );
    gl.uniform4f(u.box, 0, 0, 0, 0);
    gl.scissor(0, 0, canvas.width, canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    for (const b of boxes) {
      const { left, top, w, h, orb, radius } = b;
      gl.scissor(
        Math.floor(left * dpr) - 2,
        Math.floor((height - top - h) * dpr) - 2,
        Math.ceil(w * dpr) + 4,
        Math.ceil(h * dpr) + 4,
      );
      gl.uniform4f(u.box, left + w / 2, top + h / 2, w / 2, h / 2);
      gl.uniform1f(u.orb, +orb);
      gl.uniform1f(u.shade, 0.23);
      gl.uniform1f(u.rounding, radius);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  }
  canvas.hidden = false;
  main.classList.add("liquid");
  canvas.addEventListener("webglcontextlost", () => {
    canvas.hidden = true;
    main.classList.remove("liquid");
  });
  frame(performance.now());
}
art
  .decode()
  .then(lenses)
  .catch((e) => console.warn("Static glass mode", e));
