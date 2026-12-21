export const wrap = (degrees) => ((degrees % 360) + 360) % 360;
const rad = Math.PI / 180;
export function vector(from, to) {
  const x = from.lat * rad,
    y = to.lat * rad,
    d = (to.lon - from.lon) * rad;
  const a =
    Math.sin((y - x) / 2) ** 2 +
    Math.cos(x) * Math.cos(y) * Math.sin(d / 2) ** 2;
  const meters = 12742000 * Math.asin(Math.sqrt(Math.min(1, a)));
  const angle = wrap(
    Math.atan2(
      Math.sin(d) * Math.cos(y),
      Math.cos(x) * Math.sin(y) - Math.sin(x) * Math.cos(y) * Math.cos(d),
    ) / rad,
  );
  return {
    meters,
    angle,
    cardinal: ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][
      Math.round(angle / 45) % 8
    ],
  };
}
export function distance(m, imperial) {
  if (imperial)
    return m < 160.934
      ? Math.round(m * 3.28084) + " ft"
      : (m / 1609.344).toFixed(m < 16093 ? 1 : 0) + " mi";
  return m < 1000
    ? Math.round(m) + " m"
    : (m / 1000).toFixed(m < 10000 ? 1 : 0) + " km";
}
const needs = [
  [
    /^(coffee|cafe|cafés?|coffee shop|coffee shops|cafes|espresso|latte|quiet coffee|caffeine)$/,
    "amenity",
    "cafe",
    "Café",
  ],
  [
    /^(drinking water|water|water fountains?|drinking fountains?|thirsty|hydration|water refill)$/,
    "amenity",
    "drinking_water",
    "Drinking water",
  ],
  [
    /^(parks?|quiet|quiet (place|spot|park)|nature|green space|somewhere quiet)$/,
    "leisure",
    "park",
    "Park",
  ],
  [
    /^(toilets?|bathrooms?|restrooms?|washrooms?|public toilets?)$/,
    "amenity",
    "toilets",
    "Restroom",
  ],
  [
    /^(food|restaurant[s]?|hungry|lunch|dinner|eat|something to eat)$/,
    "amenity",
    "restaurant",
    "Restaurant",
  ],
  [/^(pharmacy|pharmacies|drugstore)$/, "amenity", "pharmacy", "Pharmacy"],
  [
    /^(groceries|grocery store|supermarkets?)$/,
    "shop",
    "supermarket",
    "Supermarket",
  ],
  [/^(atm|cash)$/, "amenity", "atm", "ATM"],
  [/^(gas|fuel|gas station)$/, "amenity", "fuel", "Gas station"],
  [/^(library|libraries)$/, "amenity", "library", "Library"],
  [/^(pubs?|bars?|drinks?)$/, "amenity", "bar", "Bar"],
  [/^(bus|bus stop)$/, "highway", "bus_stop", "Bus stop"],
  [/^(bench|somewhere to sit)$/, "amenity", "bench", "Bench"],
  [/^(pizza|sushi|burger|burgers)$/, "cuisine", null, "Restaurant"],
];
export function simplify(s) {
  return s
    .toLowerCase()
    .trim()
    .replace(/[.?!]+$/, "")
    .replace(
      /^(hey orb[, ]+)?(please )?(take me (to )?|show me |find (me )?|i need |i want |i'm |i am |where('s| is) |can you find (me )?|directions to )?/,
      "",
    )
    .replace(/^(the )?(closest |nearest |nearby )?(a |an |some |the )?/, "")
    .replace(/ (near me|nearby|around me|please)$/, "")
    .trim();
}
const join = (items) => [...new Set(items.filter(Boolean))].join(", ");
const cache = new Map();
async function json(url, signal) {
  const cached = cache.get(url);
  if (cached && Date.now() - cached.time < 300000) return cached.value;
  const abort = new AbortController(),
    cancel = () => abort.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort", cancel);
  const timer = setTimeout(cancel, 10500);
  try {
    const endpoint = new URL(url);
    const useServer =
      endpoint.hostname === "photon.komoot.io" &&
      !["localhost", "127.0.0.1"].includes(location.hostname);
    const r = useServer
      ? await fetch("/api/places", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.fromEntries(endpoint.searchParams)),
          signal: abort.signal,
        })
      : await fetch(url, { signal: abort.signal });
    if (!r.ok) throw Error("Lookup unavailable");
    const value = await r.json();
    if (cache.size > 50) cache.delete(cache.keys().next().value);
    cache.set(url, { time: Date.now(), value });
    return value;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
  }
}
export async function named(q, origin, signal) {
  const coords = q.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (coords)
    return Math.abs(+coords[1]) <= 90 && Math.abs(+coords[2]) <= 180
      ? [{ name: q, lat: +coords[1], lon: +coords[2], address: "Coordinates" }]
      : [];
  const params = new URLSearchParams({ q, limit: origin ? 12 : 6, lang: "en" });
  if (origin) {
    params.set("lat", origin.lat.toFixed(3));
    params.set("lon", origin.lon.toFixed(3));
  }
  const data = await json("https://photon.komoot.io/api/?" + params, signal);
  return data.features.map(placeFromFeature);
}
function placeFromFeature({ properties: p, geometry: g }) {
  const street = [p.housenumber, p.street].filter(Boolean).join(" ");
  const name =
    p.name ||
    street ||
    p.city ||
    p.osm_value?.replaceAll("_", " ") ||
    "Map point";
  return {
    lat: g.coordinates[1],
    lon: g.coordinates[0],
    name,
    address: join(
      [street, p.district, p.city, p.state, p.country].filter(
        (v) => v !== name,
      ),
    ),
  };
}
async function nearby(need, q, origin, signal) {
  const [, key, value, label] = need;
  if (value) {
    const parameters = new URLSearchParams({
      lat: origin.lat.toFixed(3),
      lon: origin.lon.toFixed(3),
      radius: 5,
      limit: 24,
      osm_tag: key + ":" + value,
      lang: "en",
    });
    try {
      const data = await json(
        "https://photon.komoot.io/reverse?" + parameters,
        signal,
      );
      const matches = data.features
        .filter(
          (f) =>
            f.properties.osm_key === key && f.properties.osm_value === value,
        )
        .map(placeFromFeature);
      if (matches.length) return matches;
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  const loc = origin.lat.toFixed(3) + "," + origin.lon.toFixed(3);
  for (const radius of [1250, 5500]) {
    const query =
      '[out:json][timeout:8];nwr["' +
      key +
      '"="' +
      (value || q.replace("burgers", "burger")) +
      '"]["access"!~"^(private|no)$"](around:' +
      radius +
      "," +
      loc +
      ");out center 350;";
    const url =
      "https://overpass.private.coffee/api/interpreter?data=" +
      encodeURIComponent(query);
    let data;
    try {
      data = await json(url, signal);
    } catch (e) {
      if (signal.aborted) throw e;
      data = await json(
        url.replace("overpass.private.coffee", "overpass-api.de"),
        signal,
      );
    }
    if (data.remark && !data.elements?.length) throw Error("Provider busy");
    const hits = data.elements
      .filter((p) => p.tags && p.tags.drinking_water !== "no")
      .map((p) => {
        const { lat, lon } = p.center || p,
          t = p.tags;
        const street = [t["addr:housenumber"], t["addr:street"]]
          .filter(Boolean)
          .join(" ");
        return {
          lat,
          lon,
          name: t.name || t.brand || label,
          address:
            join([street, t["addr:city"]]) ||
            t.description ||
            [lat.toFixed(5), lon.toFixed(5)].join(", "),
        };
      });
    if (hits.length) return hits;
  }
  return [];
}
export async function search(query, from, signal) {
  const q = simplify(query),
    need = needs.find(([re]) => re.test(q));
  const results = need
    ? await nearby(need, q, from, signal)
    : await named(q || query, from, signal);
  return results
    .sort((a, b) => vector(from, a).meters - vector(from, b).meters)
    .filter(
      (v, i, list) =>
        list.findIndex((p) => p.name === v.name && vector(v, p).meters < 25) ===
        i,
    )
    .slice(0, 12);
}
