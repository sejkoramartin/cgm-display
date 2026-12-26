import { AppError, MIN, json, randomToken, readJson, secretReady } from "./util.js";
import { cleanDisplaySettings, ensureSchema, getDisplaySettings, getSetting, setSetting } from "./db.js";
import { handleAuth, isLoggedIn } from "./auth.js";
import { activateSource, addSource, editSource, getSource, listSources, refreshSource, removeSource } from "./sources.js";
import { handleNightscout } from "./nightscout.js";

const SECURITY = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "strict-transport-security": "max-age=31536000",
};

async function displayToken(db) {
  const token = await getSetting(db, "display_token");
  if (token) return token;
  await db.prepare("INSERT INTO settings (key, value) VALUES ('display_token', ?) ON CONFLICT (key) DO NOTHING")
    .bind(JSON.stringify(randomToken(24)))
    .run();
  return getSetting(db, "display_token");
}

/** Everything the display needs in one answer. ESP32 and LED clocks can use it too. */
async function displayData(env) {
  const settings = await getDisplaySettings(env.DB);
  const activeId = await getSetting(env.DB, "active");
  let source = activeId && (await getSource(env.DB, activeId));
  if (!source) return { now: Date.now(), settings, reading: null, history: [], error: "no_source" };
  await refreshSource(env, source);
  source = await getSource(env.DB, activeId);

  const now = Date.now();
  const hours = settings.showGraph ? settings.graphHours : 1;
  const { results } = await env.DB.prepare("SELECT ts, mgdl, trend FROM readings WHERE source_id = ? AND ts > ? ORDER BY ts")
    .bind(activeId, now - hours * 60 * MIN)
    .all();
  const last =
    results.at(-1) ||
    (await env.DB.prepare("SELECT ts, mgdl, trend FROM readings WHERE source_id = ? ORDER BY ts DESC LIMIT 1").bind(activeId).first());
  let reading = null;
  if (last) {
    // Change against the value about 5 minutes earlier. Without one, no change is shown.
    const before = results.findLast((r) => last.ts - r.ts >= 4 * MIN && last.ts - r.ts <= 7 * MIN);
    reading = {
      ts: last.ts, mgdl: last.mgdl, mmol: Math.round((last.mgdl / 18.0182) * 10) / 10,
      trend: last.trend, delta: before ? last.mgdl - before.mgdl : null,
    };
  }
  return {
    now, settings, reading,
    history: settings.showGraph ? results.map((r) => [r.ts, r.mgdl]) : [],
    error: source?.last_error || (last ? null : "no_data"),
  };
}

async function handleAdmin(request, env, url, parts) {
  const [area, id, action] = parts;
  const { method } = request;
  if (area === "state" && method === "GET")
    return json({
      secretReady: secretReady(env),
      settings: await getDisplaySettings(env.DB),
      displayUrl: `${url.origin}/d/${await displayToken(env.DB)}`,
      origin: url.origin,
      now: Date.now(),
      sources: await listSources(env),
    });
  if (area === "settings" && method === "PUT") {
    const next = cleanDisplaySettings(await readJson(request, 5000), await getDisplaySettings(env.DB));
    if (next.low >= next.high) throw new AppError("bad_limits");
    await setSetting(env.DB, "display", next);
    return json(next);
  }
  if (area === "display-link" && method === "POST") {
    await setSetting(env.DB, "display_token", randomToken(24));
    return json({ ok: true });
  }
  if (area === "sources") {
    if (!id && method === "POST") return json({ id: await addSource(env, await readJson(request, 5000)) });
    if (id && action === "activate" && method === "POST") return await activateSource(env, id), json({ ok: true });
    if (id && !action && method === "PUT") return await editSource(env, id, await readJson(request, 5000)), json({ ok: true });
    if (id && !action && method === "DELETE") return await removeSource(env, id), json({ ok: true });
  }
  throw new AppError("not_found", 404);
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (!path.startsWith("/api/")) {
    if (path.startsWith("/d/")) return env.ASSETS.fetch(new Request(new URL("/display", url)));
    return env.ASSETS.fetch(request);
  }
  if (!env.DB) throw new AppError("no_database", 503);
  await ensureSchema(env.DB);
  if (path.startsWith("/api/v1/")) return handleNightscout(request, env, url);

  // Browsers always send Origin with a change, so other sites can't act for you.
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("origin") !== url.origin)
    throw new AppError("forbidden", 403);

  const [, , area, ...rest] = path.split("/");
  if (area === "auth") return handleAuth(request, env, rest[0]);
  if (area === "display" && request.method === "GET") {
    if (!rest[0] || rest[0] !== (await getSetting(env.DB, "display_token"))) throw new AppError("bad_link", 404);
    return json(await displayData(env), 200, { "access-control-allow-origin": "*" });
  }
  if (area === "admin") {
    if (!(await isLoggedIn(request, env))) throw new AppError("login", 401);
    return handleAdmin(request, env, url, rest);
  }
  throw new AppError("not_found", 404);
}

export default {
  async fetch(request, env) {
    let response;
    try {
      // A secret bound from the Secrets Store is an object, not text.
      if (typeof env.APP_SECRET?.get === "function") env = { ...env, APP_SECRET: await env.APP_SECRET.get() };
      response = await route(request, env);
    } catch (err) {
      if (!(err instanceof AppError)) console.error(err);
      response = json({ error: err.code && err.status ? err.code : "server" }, err.status || 500);
    }
    response = new Response(response.body, response);
    for (const [name, value] of Object.entries(SECURITY)) response.headers.set(name, value);
    return response;
  },
};
