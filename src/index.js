import { AppError, MIN, json, readJson, secretReady } from "./util.js";
import { ensureSchema } from "./db.js";
import { handleAuth, isLoggedIn } from "./auth.js";
import { addSource, editSource, getSource, listSources, refreshSource, removeSource } from "./sources.js";
import { addDisplay, displayByToken, editDisplay, listDisplays, newDisplayLink, removeDisplay } from "./displays.js";
import { handleNightscout } from "./nightscout.js";

const SECURITY = {
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "strict-transport-security": "max-age=31536000",
};

/** Everything the display needs in one answer. ESP32 and LED clocks can use it too. */
async function displayData(env, display) {
  const { name, settings, source_id: activeId } = display;
  let source = activeId && (await getSource(env.DB, activeId));
  if (!source) return { now: Date.now(), name, settings, reading: null, history: [], error: "no_source" };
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
    now, name, settings, reading,
    history: settings.showGraph ? results.map((r) => [r.ts, r.mgdl]) : [],
    error: source?.last_error || (last ? null : "no_data"),
  };
}

/** Lets a phone install one display as an app that opens without any browser bar. */
const manifest = (path) => ({
  id: path, start_url: path, scope: path, name: "CGM Display", short_name: "Glykemie",
  display: "fullscreen", background_color: "#000000", theme_color: "#000000",
  icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" })),
});

async function handleAdmin(request, env, url, parts) {
  const [area, id, action] = parts;
  const { method } = request;
  if (area === "state" && method === "GET")
    return json({
      secretReady: secretReady(env),
      displays: (await listDisplays(env.DB)).map((d) => ({
        id: d.id, name: d.name, sourceId: d.source_id, settings: d.settings, url: `${url.origin}/d/${d.token}`,
      })),
      origin: url.origin,
      now: Date.now(),
      sources: await listSources(env),
    });
  if (area === "displays") {
    if (!id && method === "POST") return json({ id: await addDisplay(env.DB, await readJson(request, 5000)) });
    if (id && action === "link" && method === "POST") return await newDisplayLink(env.DB, id), json({ ok: true });
    if (id && !action && method === "PUT") return await editDisplay(env.DB, id, await readJson(request, 5000)), json({ ok: true });
    if (id && !action && method === "DELETE") return await removeDisplay(env.DB, id), json({ ok: true });
  }
  if (area === "sources") {
    if (!id && method === "POST") return json({ id: await addSource(env, await readJson(request, 5000)) });
    if (id && !action && method === "PUT") return await editSource(env, id, await readJson(request, 5000)), json({ ok: true });
    if (id && !action && method === "DELETE") return await removeSource(env, id), json({ ok: true });
  }
  throw new AppError("not_found", 404);
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (!path.startsWith("/api/")) {
    const page = path.match(/^(\/d\/[\w-]+)\/manifest\.json$/)?.[1];
    if (page) return json(manifest(page), 200, { "content-type": "application/manifest+json" });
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
    const display = await displayByToken(env.DB, rest[0]);
    if (!display) throw new AppError("bad_link", 404);
    return json(await displayData(env, display), 200, { "access-control-allow-origin": "*" });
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
