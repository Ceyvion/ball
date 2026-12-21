// Only submitted searches. Keep typed addresses out of request URLs and edge caches.
const allowed = new Set([
  "amenity:cafe",
  "amenity:drinking_water",
  "leisure:park",
  "amenity:toilets",
  "amenity:restaurant",
  "amenity:pharmacy",
  "shop:supermarket",
  "amenity:atm",
  "amenity:fuel",
  "amenity:library",
  "amenity:bar",
  "highway:bus_stop",
  "amenity:bench",
]);
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "POST") return res.status(405).end();
  if (
    !req.headers["content-type"]?.startsWith("application/json") ||
    Number(req.headers["content-length"]) > 2048
  )
    return res.status(400).end();
  const { q, lat, lon, osm_tag: tag } = req.body || {};
  const params = new URLSearchParams({ lang: "en" });
  if (lat !== undefined || lon !== undefined || tag) {
    if (
      typeof lat !== "string" ||
      typeof lon !== "string" ||
      !Number.isFinite(+lat) ||
      !Number.isFinite(+lon) ||
      Math.abs(+lat) > 90 ||
      Math.abs(+lon) > 180
    )
      return res.status(400).end();
    params.set("lat", (+lat).toFixed(3));
    params.set("lon", (+lon).toFixed(3));
  }
  if (tag) {
    if (!allowed.has(tag)) return res.status(400).end();
    params.set("osm_tag", tag);
    params.set("radius", "5");
    params.set("limit", "24");
  } else {
    if (typeof q !== "string" || !q.trim() || q.length > 160)
      return res.status(400).end();
    params.set("q", q);
    params.set("limit", lat ? "12" : "6");
  }
  try {
    const reply = await fetch(
      "https://photon.komoot.io/" + (tag ? "reverse" : "api/") + "?" + params,
      {
        headers: {
          "User-Agent":
            "OrbCompass/2.0 (+https://ball-plum.vercel.app/; https://github.com/Ceyvion/ball)",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(7000),
      },
    );
    if (!reply.ok) return res.status(reply.status === 429 ? 429 : 502).end();
    const data = await reply.json();
    if (!Array.isArray(data.features)) return res.status(502).end();
    return res.json({ features: data.features });
  } catch {
    return res.status(503).end();
  }
};
