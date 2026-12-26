// The small part of the Nightscout API that xDrip+ and xDrip4iOS need to upload.
import { json, digestHex, readJson } from "./util.js";
import { saveReadings } from "./db.js";

const DIRECTIONS = ["DoubleUp", "SingleUp", "FortyFiveUp", "Flat", "FortyFiveDown", "SingleDown", "DoubleDown"];
const direction = (value) => {
  const plain = String(value || "").replace(/[\s_-]/g, "").toLowerCase();
  return DIRECTIONS.find((d) => d.toLowerCase() === plain) || null;
};

async function sourceFor(request, env, url) {
  const given = (request.headers.get("api-secret") || url.searchParams.get("secret") || "").trim();
  if (!given) return null;
  // Apps send the SHA-1 of the secret. Some send the secret itself.
  const hash = /^[0-9a-f]{40}$/i.test(given) ? given.toLowerCase() : await digestHex("SHA-1", given);
  return env.DB.prepare("SELECT id FROM sources WHERE upload_hash = ?").bind(hash).first();
}

export async function handleNightscout(request, env, url) {
  const source = await sourceFor(request, env, url);
  if (!source) return json({ status: 401, message: "Unauthorized" }, 401);
  const path = url.pathname.replace(/^\/api\/v1\//, "").replace(/\.json$/, "").replace(/\/$/, "");

  if (path === "experiments/test") return json({ status: 200, message: "OK" });
  if (path === "status")
    return json({ status: "ok", name: "cgm-display", version: "15.0.0", apiEnabled: true, careportalEnabled: false, settings: { units: "mmol" } });

  if ((path === "entries" || path === "entries/sgv") && request.method === "POST") {
    const body = await readJson(request);
    const entries = (Array.isArray(body) ? body : [body]).filter((e) => e && typeof e === "object");
    await saveReadings(
      env.DB,
      source.id,
      entries
        .filter((e) => (e.type ?? "sgv") === "sgv")
        .map((e) => ({ ts: Number(e.date), mgdl: Number(e.sgv), trend: direction(e.direction) }))
        .sort((a, b) => b.ts - a.ts),
    );
    return json(entries);
  }
  if ((path === "entries" || path === "entries/sgv") && request.method === "GET") {
    const count = Math.min(Math.max(Number(url.searchParams.get("count")) || 10, 1), 288);
    const since = Number(url.searchParams.get("find[date][$gte]")) || 0;
    const { results } = await env.DB.prepare(
      "SELECT ts, mgdl, trend FROM readings WHERE source_id = ? AND ts >= ? ORDER BY ts DESC LIMIT ?",
    ).bind(source.id, since, count).all();
    return json(
      results.map((r) => ({
        _id: String(r.ts), type: "sgv", device: "xDrip", date: r.ts,
        dateString: new Date(r.ts).toISOString(), sgv: r.mgdl, direction: r.trend || "NONE",
      })),
    );
  }
  // Treatments, device status, heart rate and the like are accepted and dropped,
  // because an error would make xDrip hold back glucose too.
  return json([]);
}
