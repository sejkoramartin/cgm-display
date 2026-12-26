// The browser turns the password into a 256-bit key (PBKDF2, 600 000 rounds) and
// sends only that key. The Worker stores its SHA-256. The slow part runs in the
// browser because the free Workers plan allows only 10 ms of CPU per request.
import { AppError, MIN, digestHex, json, randomToken, readJson, safeEqual } from "./util.js";
import { getSetting, setSetting } from "./db.js";

const COOKIE = "cgm_session";
const SESSION_MS = 30 * 24 * 60 * MIN;
const isHex = (v, len) => typeof v === "string" && v.length === len && /^[0-9a-f]+$/.test(v);

const cookieOf = (request) =>
  (request.headers.get("cookie") || "").match(new RegExp(`(?:^|; )${COOKIE}=([a-z0-9]+)`))?.[1];

const cookie = (request, value, maxAge) =>
  `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}` +
  (new URL(request.url).protocol === "https:" ? "; Secure" : "");

export async function isLoggedIn(request, env) {
  const token = cookieOf(request);
  if (!token) return false;
  const row = await env.DB.prepare("SELECT expires FROM sessions WHERE hash = ?")
    .bind(await digestHex("SHA-256", token))
    .first();
  return !!row && row.expires > Date.now();
}

async function startSession(request, env, body = {}) {
  const token = randomToken(40);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(Date.now()),
    env.DB.prepare("INSERT INTO sessions (hash, expires) VALUES (?, ?)").bind(
      await digestHex("SHA-256", token),
      Date.now() + SESSION_MS,
    ),
  ]);
  return json({ ok: true, ...body }, 200, { "set-cookie": cookie(request, token, SESSION_MS / 1000) });
}

function clientIp(request) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  // One IPv6 customer owns a whole /64, so count it as one address.
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
}

async function verify(request, env, key) {
  const ip = clientIp(request);
  const now = Date.now();
  const seen = await env.DB.prepare("SELECT until FROM attempts WHERE ip = ?").bind(ip).first();
  if (seen && seen.until > now) throw new AppError("too_many", 429);
  // Counted before the check, so parallel guesses can't slip through.
  const { count } = await env.DB.prepare(
    `INSERT INTO attempts (ip, count, until, at) VALUES (?1, 1, 0, ?2)
     ON CONFLICT (ip) DO UPDATE SET count = CASE WHEN at < ?2 - 86400000 THEN 1 ELSE count + 1 END, at = ?2
     RETURNING count`,
  ).bind(ip, now).first();
  if (count >= 5) {
    const wait = Math.min(15 * MIN, 30_000 * 2 ** Math.min(count - 5, 10));
    await env.DB.prepare("UPDATE attempts SET until = ? WHERE ip = ?").bind(now + wait, ip).run();
  }
  const auth = await getSetting(env.DB, "auth");
  if (!auth || !isHex(key, 64) || !safeEqual(auth.hash, await digestHex("SHA-256", key)))
    throw new AppError("wrong_password", 401);
  await env.DB.prepare("DELETE FROM attempts WHERE ip = ?").bind(ip).run();
}

async function makeAuth({ salt, key }) {
  if (!isHex(salt, 32) || !isHex(key, 64)) throw new AppError("bad_request");
  return { salt, hash: await digestHex("SHA-256", key) };
}

export async function handleAuth(request, env, action) {
  if (action === "status" && request.method === "GET") {
    const auth = await getSetting(env.DB, "auth");
    return json({ setup: !auth, salt: auth?.salt ?? null, loggedIn: !!auth && (await isLoggedIn(request, env)) });
  }
  if (request.method !== "POST") throw new AppError("not_found", 404);

  if (action === "setup") {
    const auth = await makeAuth(await readJson(request, 2000));
    // First one wins. Once a password exists, this can never replace it.
    const res = await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('auth', ?) ON CONFLICT (key) DO NOTHING")
      .bind(JSON.stringify(auth))
      .run();
    if (!res.meta.changes) throw new AppError("already_set_up", 409);
    return startSession(request, env);
  }
  if (action === "login") {
    await verify(request, env, (await readJson(request, 2000)).key);
    return startSession(request, env);
  }
  if (action === "logout") {
    const token = cookieOf(request);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await digestHex("SHA-256", token)).run();
    return json({ ok: true }, 200, { "set-cookie": cookie(request, "", 0) });
  }
  if (action === "password") {
    if (!(await isLoggedIn(request, env))) throw new AppError("login", 401);
    const body = await readJson(request, 2000);
    const next = await makeAuth(body);
    await verify(request, env, body.oldKey);
    await setSetting(env.DB, "auth", next);
    await env.DB.prepare("DELETE FROM sessions").run(); // signs out every other device
    return startSession(request, env);
  }
  throw new AppError("not_found", 404);
}
