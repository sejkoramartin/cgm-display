// CGM Display, https://github.com/sejkoramartin/cgm-display (MIT)
// Generated file: change src/ and public/, then run "npm run build".

// src/util.js
var MIN = 6e4;
var AppError = class extends Error {
  constructor(code, status = 400, detail = "") {
    super(detail || code);
    this.code = code;
    this.status = status;
  }
};
var json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
async function readJson(request, limit = 1e6) {
  if (Number(request.headers.get("content-length") || 0) > limit) throw new AppError("too_large", 413);
  const text2 = await request.text();
  if (text2.length > limit) throw new AppError("too_large", 413);
  try {
    return JSON.parse(text2);
  } catch {
    throw new AppError("bad_request", 400);
  }
}
var enc = new TextEncoder();
var toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
var digestHex = async (algo, text2) => toHex(await crypto.subtle.digest(algo, enc.encode(text2)));
function randomToken(length = 24) {
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint8Array(length))].map((b) => abc[b % 32]).join("");
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
var secretReady = (env) => typeof env.APP_SECRET === "string" && env.APP_SECRET.trim().length >= 32;
async function aesKey(env) {
  if (!secretReady(env)) throw new AppError("no_app_secret", 503);
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("cgm-display:" + env.APP_SECRET.trim()));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(JSON.stringify(value)));
  return toHex(iv) + toHex(data);
}
async function unseal(env, hex) {
  const key = await aesKey(env);
  const bytes = new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw new AppError("reenter_login", 409);
  }
}
async function fetchJson(url, init) {
  let resp, text2;
  try {
    resp = await fetch(url, { ...init, signal: AbortSignal.timeout(1e4) });
    text2 = await resp.text();
  } catch {
    throw new AppError("unreachable", 502);
  }
  try {
    return { status: resp.status, data: JSON.parse(text2) };
  } catch {
    throw new AppError("unreachable", 502, `HTTP ${resp.status}, not JSON`);
  }
}

// src/db.js
var SCHEMA = [
  "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
  `CREATE TABLE IF NOT EXISTS sources (
     id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL,
     login TEXT NOT NULL,            -- encrypted JSON
     upload_hash TEXT UNIQUE,        -- xDrip only: SHA-1 of its API secret
     next_poll INTEGER NOT NULL DEFAULT 0,
     last_error TEXT, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS readings (
     source_id TEXT NOT NULL, ts INTEGER NOT NULL, mgdl INTEGER NOT NULL, trend TEXT,
     PRIMARY KEY (source_id, ts)) WITHOUT ROWID`,
  "CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS attempts (ip TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL, at INTEGER NOT NULL)",
  `CREATE TABLE IF NOT EXISTS displays (
     id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
     settings TEXT NOT NULL, source_id TEXT, created INTEGER NOT NULL)`,
  // Versions before 1.1 had one display, kept in "settings". It moves here with its
  // address, so phones that already show it go on working.
  `INSERT OR IGNORE INTO displays (id, token, name, settings, source_id, created)
     SELECT 'main', json_extract(t.value, '$'), '',
       COALESCE((SELECT value FROM settings WHERE key = 'display'), '{}'),
       (SELECT json_extract(value, '$') FROM settings WHERE key = 'active'), 0
     FROM settings t WHERE t.key = 'display_token'`,
  "DELETE FROM settings WHERE key IN ('display', 'display_token') OR (key = 'active' AND EXISTS (SELECT 1 FROM displays))"
];
var ready;
function ensureSchema(db) {
  ready ??= db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((err) => {
    ready = void 0;
    throw err;
  });
  return ready;
}
async function getSetting(db, key) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? JSON.parse(row.value) : null;
}
var setSetting = (db, key, value) => db.prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2").bind(key, JSON.stringify(value)).run();
var KEEP_MS = 72 * 60 * MIN;
async function saveReadings(db, sourceId, readings) {
  const now = Date.now();
  const valid = readings.filter(
    (r) => Number.isFinite(r.mgdl) && r.mgdl >= 20 && r.mgdl <= 600 && Number.isFinite(r.ts) && r.ts > now - KEEP_MS && r.ts < now + 5 * MIN
  );
  if (!valid.length) return 0;
  const sql = db.prepare("INSERT OR IGNORE INTO readings (source_id, ts, mgdl, trend) VALUES (?, ?, ?, ?)");
  const batch = valid.slice(0, 300).map((r) => sql.bind(sourceId, Math.round(r.ts), Math.round(r.mgdl), r.trend || null));
  if (Math.random() < 0.02) batch.push(db.prepare("DELETE FROM readings WHERE ts < ?").bind(now - KEEP_MS));
  await db.batch(batch);
  return valid.length;
}
var DEFAULTS = {
  units: "mmol",
  low: 70,
  high: 180,
  staleMinutes: 15,
  showTrend: true,
  showDelta: true,
  showAge: true,
  showClock: false,
  showGraph: false,
  showName: false,
  graphHours: 3,
  colorLow: "#ff4d4d",
  colorOk: "#3ddc84",
  colorHigh: "#ffb020",
  language: "cs"
};
function cleanDisplaySettings(input, current) {
  const out = { ...current };
  const num = (key, min, max) => {
    const n = Number(input[key]);
    if (input[key] !== void 0 && Number.isFinite(n) && n >= min && n <= max) out[key] = n;
  };
  num("low", 40, 150);
  num("high", 100, 400);
  num("staleMinutes", 6, 60);
  if (["mmol", "mgdl"].includes(input.units)) out.units = input.units;
  if (["cs", "en"].includes(input.language)) out.language = input.language;
  if ([3, 6, 12].includes(Number(input.graphHours))) out.graphHours = Number(input.graphHours);
  for (const k of ["showTrend", "showDelta", "showAge", "showClock", "showGraph", "showName"])
    if (typeof input[k] === "boolean") out[k] = input[k];
  for (const k of ["colorLow", "colorOk", "colorHigh"])
    if (/^#[0-9a-f]{6}$/i.test(input[k] || "")) out[k] = input[k];
  return out;
}

// src/auth.js
var COOKIE = "cgm_session";
var SESSION_MS = 30 * 24 * 60 * MIN;
var isHex = (v, len) => typeof v === "string" && v.length === len && /^[0-9a-f]+$/.test(v);
var cookieOf = (request) => (request.headers.get("cookie") || "").match(new RegExp(`(?:^|; )${COOKIE}=([a-z0-9]+)`))?.[1];
var cookie = (request, value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}` + (new URL(request.url).protocol === "https:" ? "; Secure" : "");
async function isLoggedIn(request, env) {
  const token = cookieOf(request);
  if (!token) return false;
  const row = await env.DB.prepare("SELECT expires FROM sessions WHERE hash = ?").bind(await digestHex("SHA-256", token)).first();
  return !!row && row.expires > Date.now();
}
async function startSession(request, env, body = {}) {
  const token = randomToken(40);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires < ?").bind(Date.now()),
    env.DB.prepare("INSERT INTO sessions (hash, expires) VALUES (?, ?)").bind(
      await digestHex("SHA-256", token),
      Date.now() + SESSION_MS
    )
  ]);
  return json({ ok: true, ...body }, 200, { "set-cookie": cookie(request, token, SESSION_MS / 1e3) });
}
function clientIp(request) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  return ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
}
async function verify(request, env, key) {
  const ip = clientIp(request);
  const now = Date.now();
  const seen = await env.DB.prepare("SELECT until FROM attempts WHERE ip = ?").bind(ip).first();
  if (seen && seen.until > now) throw new AppError("too_many", 429);
  const { count } = await env.DB.prepare(
    `INSERT INTO attempts (ip, count, until, at) VALUES (?1, 1, 0, ?2)
     ON CONFLICT (ip) DO UPDATE SET count = CASE WHEN at < ?2 - 86400000 THEN 1 ELSE count + 1 END, at = ?2
     RETURNING count`
  ).bind(ip, now).first();
  if (count >= 5) {
    const wait = Math.min(15 * MIN, 3e4 * 2 ** Math.min(count - 5, 10));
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
async function handleAuth(request, env, action) {
  if (action === "status" && request.method === "GET") {
    const auth = await getSetting(env.DB, "auth");
    return json({ setup: !auth, salt: auth?.salt ?? null, loggedIn: !!auth && await isLoggedIn(request, env) });
  }
  if (request.method !== "POST") throw new AppError("not_found", 404);
  if (action === "setup") {
    const auth = await makeAuth(await readJson(request, 2e3));
    const res = await env.DB.prepare("INSERT INTO settings (key, value) VALUES ('auth', ?) ON CONFLICT (key) DO NOTHING").bind(JSON.stringify(auth)).run();
    if (!res.meta.changes) throw new AppError("already_set_up", 409);
    return startSession(request, env);
  }
  if (action === "login") {
    await verify(request, env, (await readJson(request, 2e3)).key);
    return startSession(request, env);
  }
  if (action === "logout") {
    const token = cookieOf(request);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE hash = ?").bind(await digestHex("SHA-256", token)).run();
    return json({ ok: true }, 200, { "set-cookie": cookie(request, "", 0) });
  }
  if (action === "password") {
    if (!await isLoggedIn(request, env)) throw new AppError("login", 401);
    const body = await readJson(request, 2e3);
    const next = await makeAuth(body);
    await verify(request, env, body.oldKey);
    await setSetting(env.DB, "auth", next);
    await env.DB.prepare("DELETE FROM sessions").run();
    return startSession(request, env);
  }
  throw new AppError("not_found", 404);
}

// src/displays.js
var MAX = 20;
var unpack = (row) => row && { ...row, settings: { ...DEFAULTS, ...JSON.parse(row.settings) } };
var insert = (db, id, { name = "", settings = {}, sourceId = null }, created) => db.prepare("INSERT OR IGNORE INTO displays (id, token, name, settings, source_id, created) VALUES (?, ?, ?, ?, ?, ?)").bind(id, randomToken(24), name, JSON.stringify(settings), sourceId, created).run();
async function listDisplays(db) {
  const read2 = async () => (await db.prepare("SELECT * FROM displays ORDER BY created, id").all()).results.map(unpack);
  const list = await read2();
  if (list.length) return list;
  const { results } = await db.prepare("SELECT id FROM sources LIMIT 2").all();
  await insert(db, "main", { sourceId: results.length === 1 ? results[0].id : null }, 0);
  return read2();
}
var displayByToken = async (db, token) => unpack(await db.prepare("SELECT * FROM displays WHERE token = ?").bind(token || "").first());
async function getDisplay(db, id) {
  const display = unpack(await db.prepare("SELECT * FROM displays WHERE id = ?").bind(id).first());
  if (!display) throw new AppError("not_found", 404);
  return display;
}
var cleanName = (value, old) => typeof value === "string" ? value.trim().slice(0, 40) : old;
async function addDisplay(db, input) {
  const list = await listDisplays(db);
  if (list.length >= MAX) throw new AppError("too_many_displays");
  const from = list.find((d) => d.id === input.copyFrom) || list[0];
  const id = randomToken(12);
  await insert(db, id, { name: cleanName(input.name, ""), settings: from.settings, sourceId: from.source_id }, Date.now());
  return id;
}
async function editDisplay(db, id, input) {
  const old = await getDisplay(db, id);
  const settings = cleanDisplaySettings(input, old.settings);
  if (settings.low >= settings.high) throw new AppError("bad_limits");
  let sourceId = old.source_id;
  if (input.sourceId !== void 0) {
    sourceId = input.sourceId || null;
    if (sourceId && !await db.prepare("SELECT 1 FROM sources WHERE id = ?").bind(sourceId).first()) throw new AppError("not_found", 404);
  }
  await db.prepare("UPDATE displays SET name = ?, settings = ?, source_id = ? WHERE id = ?").bind(cleanName(input.name, old.name), JSON.stringify(settings), sourceId, id).run();
}
async function newDisplayLink(db, id) {
  await getDisplay(db, id);
  await db.prepare("UPDATE displays SET token = ? WHERE id = ?").bind(randomToken(24), id).run();
}
async function removeDisplay(db, id) {
  await getDisplay(db, id);
  const res = await db.prepare("DELETE FROM displays WHERE id = ? AND (SELECT COUNT(*) FROM displays) > 1").bind(id).run();
  if (!res.meta.changes) throw new AppError("last_display");
}

// src/dexcom.js
var APP_ID = "d89443d2-327c-4a6f-89e5-496bbb0317db";
var REGIONS = {
  ous: { url: "https://shareous1.dexcom.com", app: APP_ID },
  us: { url: "https://share2.dexcom.com", app: APP_ID },
  jp: { url: "https://share.dexcom.jp", app: "d8665ade-9673-4e27-9ff6-92db4ce13d13" }
};
var NULL_ID = "00000000-0000-0000-0000-000000000000";
var isId = (v) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v || "");
var EXPIRED = ["SessionIdNotFound", "SessionNotValid"];
async function call(login, endpoint, params, body = {}) {
  const region = REGIONS[login.region] || REGIONS.ous;
  const { status, data } = await fetchJson(
    `${region.url}/ShareWebServices/Services/${endpoint}?${new URLSearchParams(params)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "Dexcom Share/3.0.2.11" },
      body: JSON.stringify(body)
    }
  );
  if (status < 400) return data;
  const code = data?.Code || "";
  if (EXPIRED.includes(code)) throw new AppError("session_expired", 401);
  if (code === "SSO_AuthenticateMaxAttemptsExceeded") throw new AppError("account_locked", 422);
  if (code === "AccountPasswordInvalid" || code === "InvalidArgument" || /Cannot Authenticate/.test(data?.Message || ""))
    throw new AppError("bad_login", 422);
  throw new AppError("unreachable", 502, code);
}
async function signIn(login) {
  const { username, password } = login;
  const applicationId = (REGIONS[login.region] || REGIONS.ous).app;
  const accountId = isId(username) ? username : await call(login, "General/AuthenticatePublisherAccount", {}, { accountName: username, password, applicationId });
  if (!isId(accountId) || accountId === NULL_ID) throw new AppError("bad_login", 422);
  const session = await call(login, "General/LoginPublisherAccountById", {}, { accountId, password, applicationId });
  if (!isId(session) || session === NULL_ID) throw new AppError("bad_login", 422);
  return { ...login, session };
}
var read = (login) => call(login, "Publisher/ReadPublisherLatestGlucoseValues", { sessionId: login.session, minutes: 1440, maxCount: 150 });
async function pollDexcom(login) {
  let rows;
  try {
    if (!login.session) login = await signIn(login);
    rows = await read(login);
  } catch (err) {
    if (err.code !== "session_expired") throw err;
    login = await signIn(login);
    rows = await read(login);
  }
  const readings = (Array.isArray(rows) ? rows : []).map((r) => ({
    // WT is "Date(1691455258000)": the time of the reading in UTC.
    ts: Number(/\d{12,}/.exec(r.WT || r.ST || "")?.[0]),
    mgdl: Number(r.Value),
    trend: r.Trend
  }));
  return { login, readings };
}
var nextDexcomPoll = (latestTs2, now) => Math.max(now + MIN, (latestTs2 || 0) + 5 * MIN + 1e4);

// src/libre.js
var DEFAULT_VERSION = "4.16.0";
var TRENDS = { 1: "SingleDown", 2: "FortyFiveDown", 3: "Flat", 4: "FortyFiveUp", 5: "SingleUp" };
async function call2(login, path, body) {
  const version = login.version || DEFAULT_VERSION;
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    "cache-control": "no-cache",
    product: "llu.android",
    version,
    // Without a user agent Abbott's firewall answers 403 with an HTML page.
    "user-agent": `LibreLinkUp/${version} (Android)`
  };
  if (login.session) {
    headers.authorization = `Bearer ${login.session.token}`;
    headers["account-id"] = login.session.accountHash;
  }
  const host = login.host ? `api-${login.host}` : "api";
  const { status, data } = await fetchJson(`https://${host}.libreview.io/llu/${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body && JSON.stringify(body)
  });
  const wanted = data?.data?.minimumVersion;
  if (data?.status === 920 && /^\d+\.\d+\.\d+$/.test(wanted || "") && wanted !== version) {
    login.version = wanted;
    return call2(login, path, body);
  }
  if (login.session && status === 401) throw new AppError("session_expired", 401);
  if (status === 429 || data?.status === 429) throw new AppError("account_locked", 422);
  return data;
}
async function signIn2(login, hops = 0) {
  login.session = null;
  const res = await call2(login, "auth/login", { email: login.username, password: login.password });
  if (res?.data?.redirect && /^[a-z0-9]{2,4}$/.test(res.data.region || "") && hops < 2) {
    login.host = res.data.region;
    return signIn2(login, hops + 1);
  }
  if (res?.status === 2) throw new AppError("bad_login", 422);
  if (res?.status === 4 || res?.data?.step) throw new AppError("libre_terms", 422);
  const token = res?.data?.authTicket?.token;
  const userId = res?.data?.user?.id;
  if (!token || !userId) throw new AppError("unreachable", 502, `status ${res?.status}`);
  login.session = { token, accountHash: await digestHex("SHA-256", userId) };
}
async function readAll(login) {
  if (!login.session) await signIn2(login);
  if (!login.patientId) {
    const list = (await call2(login, "connections"))?.data;
    if (!Array.isArray(list)) throw new AppError("unreachable", 502);
    if (!list.length) throw new AppError("libre_no_patient", 422);
    login.patients = list.map((p) => ({ id: p.patientId, name: `${p.firstName || ""} ${p.lastName || ""}`.trim() }));
    login.patientId = login.patients[0].id;
  }
  return (await call2(login, `connections/${encodeURIComponent(login.patientId)}/graph`))?.data;
}
async function pollLibre(input) {
  const login = structuredClone(input);
  let data;
  try {
    data = await readAll(login);
  } catch (err) {
    if (err.code !== "session_expired") throw err;
    login.session = null;
    data = await readAll(login);
  }
  if (!data?.connection) throw new AppError("libre_no_patient", 422);
  const items = [...data.graphData || [], data.connection.glucoseMeasurement].filter(Boolean);
  const readings = items.map((r) => ({
    // FactoryTimestamp is UTC, for example "8/9/2026 8:04:39 PM".
    ts: Date.parse(`${r.FactoryTimestamp} UTC`),
    mgdl: Number(r.ValueInMgPerDl),
    trend: TRENDS[r.TrendArrow]
  }));
  return { login, readings };
}
var nextLibrePoll = (_latestTs, now) => now + MIN;

// src/sources.js
var CLOUD = {
  dexcom: { poll: pollDexcom, next: nextDexcomPoll },
  libre: { poll: pollLibre, next: nextLibrePoll }
};
var NEEDS_USER = ["bad_login", "account_locked", "libre_terms", "libre_no_patient", "reenter_login"];
var latestTs = async (db, id) => (await db.prepare("SELECT MAX(ts) AS ts FROM readings WHERE source_id = ?").bind(id).first())?.ts || 0;
async function refreshSource(env, source) {
  const cloud = CLOUD[source.type];
  const now = Date.now();
  if (!cloud || source.next_poll > now) return;
  const lease = await env.DB.prepare("UPDATE sources SET next_poll = ? WHERE id = ? AND next_poll = ?").bind(now + MIN, source.id, source.next_poll).run();
  if (!lease.meta.changes) return;
  try {
    const old = await unseal(env, source.login);
    const { login, readings } = await cloud.poll(old);
    await saveReadings(env.DB, source.id, readings);
    const blob = JSON.stringify(login) === JSON.stringify(old) ? source.login : await seal(env, login);
    await env.DB.prepare("UPDATE sources SET login = ?, next_poll = ?, last_error = NULL WHERE id = ? AND login = ?").bind(blob, cloud.next(await latestTs(env.DB, source.id), now), source.id, source.login).run();
  } catch (err) {
    const code = err.code || "server";
    if (!err.code) console.error("poll failed", source.type, err);
    await env.DB.prepare("UPDATE sources SET next_poll = ?, last_error = ? WHERE id = ? AND login = ?").bind(now + (NEEDS_USER.includes(code) ? 30 * MIN : MIN), code, source.id, source.login).run();
  }
}
var getSource = (db, id) => db.prepare("SELECT * FROM sources WHERE id = ?").bind(id).first();
async function listSources(env) {
  const { results } = await env.DB.prepare(
    `SELECT s.*, r.ts, r.mgdl FROM sources s
     LEFT JOIN readings r ON r.source_id = s.id AND r.ts = (SELECT MAX(ts) FROM readings WHERE source_id = s.id)
     ORDER BY s.created`
  ).all();
  return Promise.all(
    results.map(async (s) => {
      const out = { id: s.id, type: s.type, name: s.name, error: s.last_error, ts: s.ts, mgdl: s.mgdl };
      try {
        const login = await unseal(env, s.login);
        if (s.type === "xdrip") out.secret = login.secret;
        else Object.assign(out, { username: login.username, region: login.region, patientId: login.patientId, patients: login.patients });
      } catch (err) {
        out.error = err.code || "server";
      }
      return out;
    })
  );
}
var text = (value, max) => typeof value === "string" ? value.trim().slice(0, max) : "";
function readLogin(type, input, old) {
  const username = text(input.username, 200) || old?.username;
  const password = typeof input.password === "string" && input.password.slice(0, 200) || old?.password;
  if (!username || !password) throw new AppError("missing_login");
  if (type === "dexcom") return { username, password, region: ["ous", "us", "jp"].includes(input.region) ? input.region : old?.region || "ous" };
  const sameUser = username === old?.username;
  return { username, password, patientId: text(input.patientId, 80) || (sameUser ? old?.patientId : void 0), patients: sameUser ? old?.patients : void 0 };
}
var newUpload = async () => {
  const secret = randomToken(24);
  return { secret, hash: await digestHex("SHA-1", secret) };
};
var names = { dexcom: "Dexcom", libre: "LibreLinkUp", xdrip: "xDrip" };
async function addSource(env, input) {
  const { type } = input;
  if (!names[type]) throw new AppError("bad_request");
  const id = randomToken(12);
  const name = text(input.name, 40) || names[type];
  const insert2 = (login, hash, nextPoll) => env.DB.prepare("INSERT INTO sources (id, type, name, login, upload_hash, next_poll, created) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, type, name, login, hash, nextPoll, Date.now()).run();
  if (type === "xdrip") {
    const { secret, hash } = await newUpload();
    await insert2(await seal(env, { secret }), hash, 0);
  } else {
    const wanted = readLogin(type, input);
    await seal(env, {});
    const { login, readings } = await CLOUD[type].poll(wanted);
    await insert2(await seal(env, login), null, Date.now() + MIN);
    await saveReadings(env.DB, id, readings);
  }
  await listDisplays(env.DB);
  await env.DB.prepare("UPDATE displays SET source_id = ? WHERE source_id IS NULL AND (SELECT COUNT(*) FROM sources) = 1").bind(id).run();
  return id;
}
async function editSource(env, id, input) {
  const source = await getSource(env.DB, id);
  if (!source) throw new AppError("not_found", 404);
  const name = text(input.name, 40) || source.name;
  if (source.type === "xdrip") {
    if (!input.newSecret) return env.DB.prepare("UPDATE sources SET name = ? WHERE id = ?").bind(name, id).run();
    const { secret, hash } = await newUpload();
    return env.DB.prepare("UPDATE sources SET name = ?, login = ?, upload_hash = ?, last_error = NULL WHERE id = ?").bind(name, await seal(env, { secret }), hash, id).run();
  }
  const old = await unseal(env, source.login).catch(() => void 0);
  const wanted = readLogin(source.type, input, old);
  const { login, readings } = await CLOUD[source.type].poll(wanted);
  const samePerson = old && old.username === login.username && old.patientId === login.patientId && old.region === login.region;
  if (!samePerson) await env.DB.prepare("DELETE FROM readings WHERE source_id = ?").bind(id).run();
  await env.DB.prepare("UPDATE sources SET name = ?, login = ?, last_error = NULL, next_poll = ? WHERE id = ?").bind(name, await seal(env, login), Date.now() + MIN, id).run();
  await saveReadings(env.DB, id, readings);
}
async function removeSource(env, id) {
  await env.DB.batch([
    env.DB.prepare("UPDATE displays SET source_id = NULL WHERE source_id = ?").bind(id),
    env.DB.prepare("DELETE FROM readings WHERE source_id = ?").bind(id),
    env.DB.prepare("DELETE FROM sources WHERE id = ?").bind(id)
  ]);
}

// src/nightscout.js
var DIRECTIONS = ["DoubleUp", "SingleUp", "FortyFiveUp", "Flat", "FortyFiveDown", "SingleDown", "DoubleDown"];
var direction = (value) => {
  const plain = String(value || "").replace(/[\s_-]/g, "").toLowerCase();
  return DIRECTIONS.find((d) => d.toLowerCase() === plain) || null;
};
async function sourceFor(request, env, url) {
  const given = (request.headers.get("api-secret") || url.searchParams.get("secret") || "").trim();
  if (!given) return null;
  const hash = /^[0-9a-f]{40}$/i.test(given) ? given.toLowerCase() : await digestHex("SHA-1", given);
  return env.DB.prepare("SELECT id FROM sources WHERE upload_hash = ?").bind(hash).first();
}
async function handleNightscout(request, env, url) {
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
      entries.filter((e) => (e.type ?? "sgv") === "sgv").map((e) => ({ ts: Number(e.date), mgdl: Number(e.sgv), trend: direction(e.direction) })).sort((a, b) => b.ts - a.ts)
    );
    return json(entries);
  }
  if ((path === "entries" || path === "entries/sgv") && request.method === "GET") {
    const count = Math.min(Math.max(Number(url.searchParams.get("count")) || 10, 1), 288);
    const since = Number(url.searchParams.get("find[date][$gte]")) || 0;
    const { results } = await env.DB.prepare(
      "SELECT ts, mgdl, trend FROM readings WHERE source_id = ? AND ts >= ? ORDER BY ts DESC LIMIT ?"
    ).bind(source.id, since, count).all();
    return json(
      results.map((r) => ({
        _id: String(r.ts),
        type: "sgv",
        device: "xDrip",
        date: r.ts,
        dateString: new Date(r.ts).toISOString(),
        sgv: r.mgdl,
        direction: r.trend || "NONE"
      }))
    );
  }
  return json([]);
}

// src/index.js
var SECURITY = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-robots-tag": "noindex, nofollow",
  "strict-transport-security": "max-age=31536000"
};
async function displayData(env, display) {
  const { name, settings, source_id: activeId } = display;
  let source = activeId && await getSource(env.DB, activeId);
  if (!source) return { now: Date.now(), name, settings, reading: null, history: [], error: "no_source" };
  await refreshSource(env, source);
  source = await getSource(env.DB, activeId);
  const now = Date.now();
  const hours = settings.showGraph ? settings.graphHours : 1;
  const { results } = await env.DB.prepare("SELECT ts, mgdl, trend FROM readings WHERE source_id = ? AND ts > ? ORDER BY ts").bind(activeId, now - hours * 60 * MIN).all();
  const last = results.at(-1) || await env.DB.prepare("SELECT ts, mgdl, trend FROM readings WHERE source_id = ? ORDER BY ts DESC LIMIT 1").bind(activeId).first();
  let reading = null;
  if (last) {
    const before = results.findLast((r) => last.ts - r.ts >= 4 * MIN && last.ts - r.ts <= 7 * MIN);
    reading = {
      ts: last.ts,
      mgdl: last.mgdl,
      mmol: Math.round(last.mgdl / 18.0182 * 10) / 10,
      trend: last.trend,
      delta: before ? last.mgdl - before.mgdl : null
    };
  }
  return {
    now,
    name,
    settings,
    reading,
    history: settings.showGraph ? results.map((r) => [r.ts, r.mgdl]) : [],
    error: source?.last_error || (last ? null : "no_data")
  };
}
var manifest = (path) => ({
  id: path,
  start_url: path,
  scope: path,
  name: "CGM Display",
  short_name: "Glykemie",
  display: "fullscreen",
  background_color: "#000000",
  theme_color: "#000000",
  icons: [192, 512].map((n) => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png" }))
});
async function handleAdmin(request, env, url, parts) {
  const [area, id, action] = parts;
  const { method } = request;
  if (area === "state" && method === "GET")
    return json({
      secretReady: secretReady(env),
      displays: (await listDisplays(env.DB)).map((d) => ({
        id: d.id,
        name: d.name,
        sourceId: d.source_id,
        settings: d.settings,
        url: `${url.origin}/d/${d.token}`
      })),
      origin: url.origin,
      now: Date.now(),
      sources: await listSources(env)
    });
  if (area === "displays") {
    if (!id && method === "POST") return json({ id: await addDisplay(env.DB, await readJson(request, 5e3)) });
    if (id && action === "link" && method === "POST") return await newDisplayLink(env.DB, id), json({ ok: true });
    if (id && !action && method === "PUT") return await editDisplay(env.DB, id, await readJson(request, 5e3)), json({ ok: true });
    if (id && !action && method === "DELETE") return await removeDisplay(env.DB, id), json({ ok: true });
  }
  if (area === "sources") {
    if (!id && method === "POST") return json({ id: await addSource(env, await readJson(request, 5e3)) });
    if (id && !action && method === "PUT") return await editSource(env, id, await readJson(request, 5e3)), json({ ok: true });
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
    if (!await isLoggedIn(request, env)) throw new AppError("login", 401);
    return handleAdmin(request, env, url, rest);
  }
  throw new AppError("not_found", 404);
}
var src_default = {
  async fetch(request, env) {
    let response;
    try {
      if (typeof env.APP_SECRET?.get === "function") env = { ...env, APP_SECRET: await env.APP_SECRET.get() };
      response = await route(request, env);
    } catch (err) {
      if (!(err instanceof AppError)) console.error(err);
      response = json({ error: err.code && err.status ? err.code : "server" }, err.status || 500);
    }
    response = new Response(response.body, response);
    for (const [name, value] of Object.entries(SECURITY)) response.headers.set(name, value);
    return response;
  }
};

// <stdin>
var FILES = { "/admin.css": { "type": "text/css; charset=utf-8", "body": ':root {\n  color-scheme: light dark;\n  --bg: light-dark(#f3f5f4, #101413); --card: light-dark(#fff, #191f1d); --text: light-dark(#16201c, #e8eeeb);\n  --soft: light-dark(#5a6863, #9aa8a2); --line: light-dark(#d8dfdc, #2c3532); --accent: light-dark(#0b6b4f, #4fcf9f);\n  --on-accent: light-dark(#fff, #06231a); --bad: light-dark(#b3261e, #ff8a80); --warn-bg: light-dark(#fff3d6, #3a2e10);\n}\n* { box-sizing: border-box; }\n[hidden] { display: none !important; }\nbody { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }\n#app { max-width: 640px; margin: 0 auto; padding: 24px 16px 80px; }\n#app.gate { max-width: 400px; padding-top: 12vh; }\nh1 { font-size: 1.5rem; line-height: 1.25; margin: 0 0 8px; }\nh2 { font-size: 1.1rem; margin: 0 0 4px; }\nh3 { font-size: 1rem; margin: 20px 0 4px; }\np { margin: 0 0 14px; color: var(--soft); }\nheader { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }\nheader h1 { margin: 0; }\nnav { display: flex; gap: 4px; margin-bottom: 20px; border-bottom: 1px solid var(--line); }\nnav button { background: none; color: var(--soft); border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 10px 12px; margin-bottom: -1px; }\nnav button[aria-current="page"] { color: var(--text); border-color: var(--accent); }\n.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px; margin-bottom: 16px; }\n.notice { background: var(--warn-bg); }\n.notice p { color: inherit; margin: 0; }\nbutton, .button { font: inherit; font-weight: 600; min-height: 44px; padding: 9px 16px; border-radius: 9px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; }\nbutton.main { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }\nbutton.danger { color: var(--bad); }\nbutton:disabled { opacity: .55; cursor: default; }\n:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }\n.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }\n.row.end { margin-top: 18px; }\nlabel.field { display: block; margin-bottom: 14px; font-weight: 600; }\nlabel.field input, label.field select { display: block; margin-top: 5px; }\ninput:not([type=checkbox]):not([type=color]), select { font: inherit; width: 100%; min-height: 44px; padding: 8px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--text); }\n.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0 14px; align-items: end; }\nsmall { display: block; margin-top: 4px; font-weight: 400; color: var(--soft); }\nlabel.check { display: flex; align-items: center; justify-content: space-between; min-height: 46px; border-top: 1px solid var(--line); }\nlabel.check input { width: 22px; height: 22px; accent-color: var(--accent); }\n.colors { display: flex; flex-wrap: wrap; gap: 18px; margin: 8px 0 18px; }\n.colors label { display: flex; align-items: center; gap: 8px; }\ninput[type=color] { width: 44px; height: 36px; padding: 2px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }\n.copy { display: flex; flex-wrap: wrap; gap: 8px; margin: 4px 0 12px; }\n.copy code { width: 100%; padding: 9px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); font: 1.05rem/1.5 ui-monospace, Menlo, Consolas, monospace; word-break: break-all; -webkit-user-select: all; user-select: all; }\n.source h2 { display: flex; gap: 10px; align-items: center; justify-content: space-between; }\n.badges { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }\n.chooser { margin-bottom: 16px; }\n.chooser [aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); color: var(--accent); }\n.badge { font-size: .8rem; font-weight: 600; background: var(--accent); color: var(--on-accent); padding: 2px 10px; border-radius: 99px; white-space: nowrap; }\n.error { color: var(--bad); }\n.pick { display: block; width: 100%; text-align: left; margin-bottom: 8px; padding: 12px 16px; }\n.pick span { display: block; font-weight: 400; color: var(--soft); }\n#toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: var(--text); color: var(--bg); padding: 10px 18px; border-radius: 9px; opacity: 0; transition: opacity .2s; pointer-events: none; max-width: 90vw; }\n#toast.on { opacity: 1; }\n.qr { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; margin-bottom: 14px; }\n.qr-image { width: 168px; flex: none; border: 1px solid var(--line); border-radius: 9px; overflow: hidden; }\n.qr-image svg { display: block; }\n.qr p { flex: 1 1 180px; margin: 0; }\n', "base64": false }, "/admin.js": { "type": "text/javascript; charset=utf-8", "body": 'import { errorText, formatAge, formatValue, setLanguage, t, toUnits } from "/i18n.js";\nimport { qrSvg } from "/qr.js";\n\nconst app = document.getElementById("app");\nlet salt = null;\nlet state = null;\nlet tab = "display";\nlet open = null; // source being edited, "new", "new:dexcom", or "new-display"\nlet displayId = null; // display being set up\n\n/** h("p", {class: "x"}, "text"): builds elements without ever parsing HTML. */\nfunction h(tag, props = {}, ...children) {\n  const node = document.createElement(tag);\n  for (const [key, value] of Object.entries(props)) {\n    if (value === undefined || value === null || value === false) continue;\n    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);\n    else if (key === "value" || key === "checked") node[key] = value;\n    else node.setAttribute(key, value === true ? "" : value);\n  }\n  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));\n  return node;\n}\n\nasync function api(path, method = "GET", body) {\n  let res, data;\n  try {\n    res = await fetch("/api/" + path, { method, headers: body && { "content-type": "application/json" }, body: body && JSON.stringify(body) });\n    data = await res.json();\n  } catch {\n    throw new Error(t("offline"));\n  }\n  if (res.ok) return data;\n  if (data.error === "login") return start(), new Promise(() => {});\n  throw new Error(errorText(data.error));\n}\n\nlet toastTimer;\nfunction toast(message) {\n  const el = document.getElementById("toast");\n  el.textContent = message;\n  el.classList.add("on");\n  clearTimeout(toastTimer);\n  toastTimer = setTimeout(() => el.classList.remove("on"), 2500);\n}\n\nconst toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");\nconst newSalt = () => toHex(crypto.getRandomValues(new Uint8Array(16)));\nasync function deriveKey(password, saltHex) {\n  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);\n  const bytes = new Uint8Array(saltHex.match(/../g).map((x) => parseInt(x, 16)));\n  return toHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations: 600000 }, raw, 256));\n}\n\nconst field = (label, props, hint) =>\n  h("label", { class: "field" }, label, h("input", { autocapitalize: "off", spellcheck: "false", ...props }), hint && h("small", {}, hint));\nconst select = (label, name, value, options) =>\n  h("label", { class: "field" }, label, h("select", { name }, options.map(([v, text]) => h("option", { value: v, selected: String(v) === String(value) }, text))));\n\n/** Form with an error line. The button is off while the request runs. */\nfunction form(children, buttonText, onSubmit, extra = []) {\n  const error = h("p", { class: "error", role: "alert", hidden: true });\n  const button = h("button", { class: "main", type: "submit" }, buttonText);\n  return h("form", {\n    onsubmit: async (event) => {\n      event.preventDefault();\n      error.hidden = true;\n      button.disabled = true;\n      button.textContent = t("working");\n      try {\n        await onSubmit(Object.fromEntries(new FormData(event.target)), event.target);\n      } catch (err) {\n        error.textContent = err.message;\n        error.hidden = false;\n      }\n      button.disabled = false;\n      button.textContent = buttonText;\n    },\n  }, children, error, h("div", { class: "row end" }, button, extra));\n}\n\nfunction copyLine(value, label) {\n  // Always shown whole, because some people type it into the phone by hand.\n  const text = h("code", { "aria-label": label }, value);\n  return h("div", { class: "copy" }, text, h("button", {\n    type: "button",\n    onclick: async () => {\n      getSelection().selectAllChildren(text);\n      try { await navigator.clipboard.writeText(value); } catch { document.execCommand("copy"); }\n      toast(t("copied"));\n    },\n  }, t("copy")));\n}\n\n/** QR code to scan with the phone. An address too long for it shows none. */\nfunction qrCode(value) {\n  const svg = qrSvg(value);\n  if (!svg) return null;\n  const image = h("div", { class: "qr-image", role: "img", "aria-label": "QR" });\n  image.innerHTML = svg; // made of numbers only, see qr.js\n  return h("div", { class: "qr" }, image, h("p", {}, t("qr_hint")));\n}\n\nfunction checkNew(password, again) {\n  if (password.length < 8) throw new Error(t("short"));\n  if (password !== again) throw new Error(t("mismatch"));\n}\n\n// --- Password screens ---\n\nfunction gate(setup) {\n  app.className = "gate";\n  const fields = setup\n    ? [\n        field(t("password"), { type: "password", name: "password", autocomplete: "new-password", required: true, autofocus: true }, t("password_hint")),\n        field(t("password_again"), { type: "password", name: "again", autocomplete: "new-password", required: true }),\n      ]\n    : [field(t("password"), { type: "password", name: "password", autocomplete: "current-password", required: true, autofocus: true })];\n  app.replaceChildren(\n    h("h1", {}, t(setup ? "setup_title" : "login_title")),\n    setup ? h("p", {}, t("setup_lead")) : "",\n    h("div", { class: "card" }, form(fields, t(setup ? "save_password" : "sign_in"), async ({ password, again }) => {\n      if (setup) {\n        checkNew(password, again);\n        const fresh = newSalt();\n        await api("auth/setup", "POST", { salt: fresh, key: await deriveKey(password, fresh) });\n        salt = fresh;\n      } else await api("auth/login", "POST", { key: await deriveKey(password, salt) });\n      await load();\n    })),\n  );\n  app.querySelector("input").focus();\n}\n\n// --- Settings ---\n\nconst current = () => state.displays.find((d) => d.id === displayId) || state.displays[0];\nconst nameOf = (display) => display.name || t("main_display");\n\nfunction newDisplayForm() {\n  return h("section", { class: "card" }, h("h2", {}, t("new_display")), h("p", {}, t("new_display_lead")),\n    form([field(t("display_name"), { name: "name", required: true, maxlength: 40, placeholder: t("name_example") })], t("add_display"), async ({ name }) => {\n      const { id } = await api("admin/displays", "POST", { name, copyFrom: current().id });\n      displayId = id;\n      open = null;\n      await load();\n    }, [h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel"))]));\n}\n\nfunction displayTab() {\n  if (open === "new-display") return [newDisplayForm()];\n  const display = current();\n  const s = display.settings;\n  const mmol = s.units === "mmol";\n  const step = mmol ? 0.1 : 1;\n  const check = (name, label) => h("label", { class: "check" }, label, h("input", { type: "checkbox", name, checked: s[name] }));\n  const color = (name, label) => h("label", {}, h("input", { type: "color", name, value: s[name] }), label);\n  const many = state.displays.length > 1;\n  return [\n    h("div", { class: "row chooser", role: "group", "aria-label": t("choose_display") },\n      many ? state.displays.map((d) => h("button", {\n        type: "button", "aria-pressed": String(d.id === display.id), onclick: () => ((displayId = d.id), render()),\n      }, nameOf(d))) : "",\n      h("button", { type: "button", onclick: () => ((open = "new-display"), render()) }, "+ " + t("add_display"))),\n    h("section", { class: "card" },\n      h("h2", {}, many ? `${t("link_title")}: ${nameOf(display)}` : t("link_title")), h("p", {}, t("link_lead")),\n      copyLine(display.url, t("link_title")),\n      qrCode(display.url),\n      h("div", { class: "row" },\n        h("a", { class: "button", href: display.url, target: "_blank", rel: "noopener" }, t("open")),\n        h("button", {\n          type: "button",\n          onclick: act(async () => {\n            if (!confirm(t("new_link_ask"))) return;\n            await api(`admin/displays/${display.id}/link`, "POST");\n            await load();\n          }),\n        }, t("new_link")),\n        many ? h("button", {\n          type: "button", class: "danger",\n          onclick: act(async () => {\n            if (!confirm(t("remove_display_ask", { name: nameOf(display) }))) return;\n            await api(`admin/displays/${display.id}`, "DELETE");\n            displayId = null;\n            await load();\n          }),\n        }, t("remove_display")) : "")),\n    h("section", { class: "card" },\n      h("h2", {}, t("look_title")),\n      form([\n        many ? field(t("display_name"), { name: "name", value: nameOf(display), required: true, maxlength: 40 }) : "",\n        state.sources.length ? select(t("display_source"), "sourceId", display.sourceId ?? "",\n          [...(display.sourceId ? [] : [["", t("no_source_option")]]), ...state.sources.map((x) => [x.id, x.name])]) : "",\n        h("div", { class: "grid" },\n          select(t("units"), "units", s.units, [["mmol", "mmol/l"], ["mgdl", "mg/dl"]]),\n          select(t("language"), "language", s.language, [["cs", "Čeština"], ["en", "English"]]),\n          field(`${t("low")} (${mmol ? "mmol/l" : "mg/dl"})`, { type: "number", name: "low", step, value: toUnits(s.low, s.units), required: true, inputmode: "decimal" }),\n          field(`${t("high")} (${mmol ? "mmol/l" : "mg/dl"})`, { type: "number", name: "high", step, value: toUnits(s.high, s.units), required: true, inputmode: "decimal" }),\n          field(`${t("stale")} (${t("minutes")})`, { type: "number", name: "staleMinutes", min: 6, max: 60, value: s.staleMinutes, required: true, inputmode: "numeric" }),\n          select(t("graph_hours"), "graphHours", s.graphHours, [3, 6, 12].map((n) => [n, `${n} ${t("hours")}`]))),\n        h("strong", {}, t("colors")),\n        h("div", { class: "colors" }, color("colorLow", t("color_low")), color("colorOk", t("color_ok")), color("colorHigh", t("color_high"))),\n        check("showTrend", t("show_trend")), check("showDelta", t("show_delta")), check("showAge", t("show_age")),\n        check("showClock", t("show_clock")), check("showGraph", t("show_graph")),\n        many ? check("showName", t("show_name")) : "",\n      ], t("save"), async (v, el) => {\n        // The two limits were typed in the units shown, so convert by those.\n        const limit = (text, old) => (Number(text) === toUnits(old, s.units) ? old : mmol ? Number(text) * 18.0182 : Number(text));\n        const body = { ...v, low: limit(v.low, s.low), high: limit(v.high, s.high) };\n        for (const box of el.querySelectorAll("[type=checkbox]")) body[box.name] = box.checked;\n        await api(`admin/displays/${display.id}`, "PUT", body);\n        toast(t("saved"));\n        await load();\n      })),\n  ];\n}\n\nconst act = (fn) => async (event) => {\n  const button = event.currentTarget;\n  button.disabled = true;\n  try { await fn(); } catch (err) { toast(err.message); }\n  button.disabled = false;\n};\n\nfunction loginForm(type, source) {\n  const cancel = h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel"));\n  const fields = [\n    h("p", {}, t("help_" + type)),\n    field(t("name"), { name: "name", value: source?.name ?? { dexcom: "Dexcom", libre: "LibreLinkUp", xdrip: "xDrip" }[type], maxlength: 40 }),\n  ];\n  if (type !== "xdrip") {\n    fields.push(\n      field(t("user_" + type), { name: "username", value: source?.username ?? "", required: true, autocomplete: "off" }),\n      field(t("password"), { name: "password", type: "password", required: !source, autocomplete: "off", placeholder: source ? t("keep_password") : undefined }));\n    if (type === "dexcom") fields.push(select(t("region"), "region", source?.region ?? "ous", ["ous", "us", "jp"].map((r) => [r, t(r)])));\n    if (source?.patients?.length > 1) fields.push(select(t("patient"), "patientId", source.patientId, source.patients.map((p) => [p.id, p.name || p.id])));\n  }\n  return form(fields, source ? t("save") : t(type === "xdrip" ? "create" : "connect"), async (v) => {\n    // The old patient belongs to the old account only.\n    if (source && v.username !== source.username) delete v.patientId;\n    if (source) await api(`admin/sources/${source.id}`, "PUT", v);\n    else await api("admin/sources", "POST", { ...v, type });\n    open = null;\n    toast(t("saved"));\n    await load();\n  }, [cancel]);\n}\n\nfunction xdripHelp(source) {\n  const host = new URL(state.origin);\n  return [\n    h("h3", {}, t("xp_android")), h("p", {}, t("xp_android_how")),\n    copyLine(`${host.protocol}//${source.secret}@${host.host}/api/v1/`, "Base URL"),\n    h("h3", {}, t("xp_ios")), h("p", {}, t("xp_ios_how")),\n    copyLine(state.origin, t("url")), copyLine(source.secret, t("secret")),\n    h("button", {\n      type: "button",\n      onclick: act(async () => {\n        if (!confirm(t("new_secret_ask"))) return;\n        await api(`admin/sources/${source.id}`, "PUT", { newSecret: true });\n        await load();\n      }),\n    }, t("new_secret")),\n  ];\n}\n\nfunction sourceCard(source) {\n  if (open === source.id) return h("section", { class: "card" }, h("h2", {}, source.name), loginForm(source.type, source), source.type === "xdrip" && source.secret ? xdripHelp(source) : "");\n  const status = source.ts\n    ? `${t("last")}: ${formatValue(source.mgdl, state.displays[0].settings.units)}, ${formatAge(state.now - source.ts)}`\n    : t("none_yet");\n  const only = state.displays.length === 1;\n  const shown = state.displays.filter((d) => d.sourceId === source.id);\n  return h("section", { class: "card source" },\n    h("h2", {}, source.name, h("span", { class: "badges" }, shown.map((d) => h("span", { class: "badge" }, only ? t("on_display") : nameOf(d))))),\n    h("p", {}, status),\n    source.error ? h("p", { class: "error" }, errorText(source.error)) : "",\n    source.type === "xdrip" && !source.ts && source.secret ? xdripHelp(source) : "",\n    h("div", { class: "row end" },\n      only && !shown.length ? h("button", { type: "button", class: "main", onclick: act(async () => { await api(`admin/displays/${state.displays[0].id}`, "PUT", { sourceId: source.id }); await load(); }) }, t("activate")) : "",\n      h("button", { type: "button", onclick: () => ((open = source.id), render()) }, t("edit")),\n      h("button", {\n        type: "button", class: "danger",\n        onclick: act(async () => {\n          if (!confirm(t("remove_ask", { name: source.name }))) return;\n          await api(`admin/sources/${source.id}`, "DELETE");\n          await load();\n        }),\n      }, t("remove"))));\n}\n\nfunction sourcesTab() {\n  const parts = state.sources.map(sourceCard);\n  if (open === "new" || (!open && !parts.length))\n    parts.push(h("section", { class: "card" },\n      parts.length ? "" : h("p", {}, t("no_sources")),\n      h("h2", {}, t("pick")),\n      [["dexcom", "Dexcom"], ["libre", "LibreLinkUp"], ["xdrip", "xDrip"]].map(([type, label]) =>\n        h("button", { type: "button", class: "pick", onclick: () => ((open = "new:" + type), render()) }, label, h("span", {}, t(type + "_about")))),\n      parts.length ? h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel")) : ""));\n  else if (open?.startsWith("new:")) parts.push(h("section", { class: "card" }, h("h2", {}, t("add")), loginForm(open.slice(4))));\n  else if (!open) parts.push(h("button", { type: "button", onclick: () => ((open = "new"), render()) }, t("add")));\n  return parts;\n}\n\nfunction securityTab() {\n  return [\n    h("section", { class: "card" }, h("h2", {}, t("change_password")), form([\n      field(t("old_password"), { type: "password", name: "old", autocomplete: "current-password", required: true }),\n      field(t("new_password"), { type: "password", name: "password", autocomplete: "new-password", required: true }, t("password_hint")),\n      field(t("password_again"), { type: "password", name: "again", autocomplete: "new-password", required: true }),\n    ], t("save_password"), async ({ old, password, again }, el) => {\n      checkNew(password, again);\n      const fresh = newSalt();\n      await api("auth/password", "POST", { oldKey: await deriveKey(old, salt), salt: fresh, key: await deriveKey(password, fresh) });\n      salt = fresh;\n      el.reset();\n      toast(t("password_changed"));\n    })),\n  ];\n}\n\nfunction render() {\n  app.className = "";\n  const tabs = { display: displayTab, sources: sourcesTab, security: securityTab };\n  app.replaceChildren(\n    h("header", {}, h("h1", {}, "CGM Display"), h("button", { type: "button", onclick: act(async () => { await api("auth/logout", "POST"); await start(); }) }, t("sign_out"))),\n    h("nav", {}, Object.keys(tabs).map((name) => h("button", { type: "button", "aria-current": name === tab ? "page" : undefined, onclick: () => ((tab = name), (open = null), render()) }, t("tab_" + name)))),\n    state.secretReady ? "" : h("section", { class: "card notice" }, h("h2", {}, t("no_app_secret_title")), h("p", {}, t("no_app_secret"))),\n    ...tabs[tab](),\n  );\n}\n\nasync function load() {\n  const first = !state;\n  state = await api("admin/state");\n  setLanguage(state.displays[0].settings.language);\n  if (first && !state.sources.length) tab = "sources";\n  render();\n}\n\nasync function start() {\n  state = null;\n  open = null;\n  tab = "display";\n  try {\n    const status = await api("auth/status");\n    salt = status.salt;\n    if (status.loggedIn) await load();\n    else gate(status.setup);\n  } catch (err) {\n    app.replaceChildren(h("p", { class: "error" }, err.message));\n  }\n}\n\nsetLanguage();\nstart();\n// Shows new readings while the source list is open, but never while someone types.\nsetInterval(() => {\n  if (state && tab === "sources" && !open && state.sources.length && document.visibilityState === "visible") load().catch(() => {});\n}, 20000);\n', "base64": false }, "/display.css": { "type": "text/css; charset=utf-8", "body": '* { margin: 0; box-sizing: border-box; }\n[hidden] { display: none !important; }\nhtml, body { height: 100%; background: #000; color: #fff; overflow: hidden; }\nbody { font-family: -apple-system, "SF Pro Display", Roboto, "Segoe UI", sans-serif; -webkit-user-select: none; user-select: none; }\n#screen {\n  --u: 20vw; /* one size drives everything; display.js sets the largest that fits */\n  position: fixed; top: 0; right: 0; bottom: 0; left: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--u) * .06);\n  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);\n  transition: transform 2s linear;\n}\n#reading { display: flex; align-items: center; justify-content: center; color: var(--color, #fff); }\n#value { font-size: calc(var(--u) * 1.18); line-height: 1.08; font-weight: 700; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }\n#arrow { display: flex; margin-left: calc(var(--u) * .16); }\n#arrow svg { width: calc(var(--u) * .62); height: calc(var(--u) * .62); fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }\n#arrow svg + svg { margin-left: calc(var(--u) * -.3); }\n#meta { font-size: calc(var(--u) * .16); min-height: 1.3em; color: #a4a9b0; text-align: center; padding: 0 1em; font-variant-numeric: tabular-nums; }\n#meta.warn { color: #ffb020; }\n#clock { font-size: calc(var(--u) * .2); color: #a4a9b0; font-variant-numeric: tabular-nums; }\n.old #reading { color: #6b7078; }\n.old #value { text-decoration: line-through; text-decoration-thickness: .05em; }\n#graph { width: 92%; max-width: 1100px; height: 30vh; flex: none; overflow: visible; }\n#graph text { fill: #a4a9b0; font-size: 1em; font-weight: 600; font-variant-numeric: tabular-nums; }\n#graph .ticks { stroke: #a4a9b0; stroke-width: 2; stroke-linecap: round; }\n.old #graph { opacity: .45; }\n@media (orientation: portrait) {\n  #screen { gap: calc(var(--u) * .12); }\n  #arrow { margin-left: calc(var(--u) * .1); }\n  #meta { font-size: calc(var(--u) * .2); }\n  #clock { font-size: calc(var(--u) * .28); }\n  #arrow svg { width: calc(var(--u) * .5); height: calc(var(--u) * .5); }\n}\n', "base64": false }, "/display": { "type": "text/html; charset=utf-8", "body": '<!doctype html>\n<html lang="cs">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-status-bar-style" content="black">\n<meta name="apple-mobile-web-app-title" content="Glykemie">\n<meta name="theme-color" content="#000000">\n<title>Glykemie</title>\n<link rel="apple-touch-icon" href="/icon.png">\n<link rel="icon" href="/icon.png">\n<link rel="stylesheet" href="/display.css">\n</head>\n<body>\n<main id="screen">\n  <div id="clock" hidden></div>\n  <div id="reading">\n    <div id="value">--</div>\n    <div id="arrow" hidden></div>\n  </div>\n  <div id="meta"></div>\n  <svg id="graph" hidden aria-hidden="true"></svg>\n</main>\n<script defer src="/display.js"><\/script>\n</body>\n</html>\n', "base64": false }, "/display.js": { "type": "text/javascript; charset=utf-8", "body": '// Generated file: change pages/display.js, then run "npm run build".\n(() => {\n  var __async = (__this, __arguments, generator) => {\n    return new Promise((resolve, reject) => {\n      var fulfilled = (value) => {\n        try {\n          step2(generator.next(value));\n        } catch (e) {\n          reject(e);\n        }\n      };\n      var rejected = (value) => {\n        try {\n          step2(generator.throw(value));\n        } catch (e) {\n          reject(e);\n        }\n      };\n      var step2 = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);\n      step2((generator = generator.apply(__this, __arguments)).next());\n    });\n  };\n\n  // public/i18n.js\n  var TEXTS = {\n    cs: {\n      setup_title: "Nastav si heslo",\n      setup_lead: "Heslo chrání nastavení a uložené účty. Kdo ho nezná, nic nezmění.",\n      login_title: "Přihlášení",\n      password: "Heslo",\n      password_again: "Heslo znovu",\n      password_hint: "Aspoň 8 znaků. Delší heslo je lepší než krátký PIN.",\n      save_password: "Uložit heslo",\n      sign_in: "Přihlásit se",\n      sign_out: "Odhlásit se",\n      short: "Heslo musí mít aspoň 8 znaků.",\n      mismatch: "Hesla se neshodují.",\n      tab_display: "Displeje",\n      tab_sources: "Zdroje",\n      tab_security: "Zabezpečení",\n      link_title: "Adresa displeje",\n      qr_hint: "Namiř na kód fotoaparát telefonu a klepni na odkaz. Displej se otevře a nemusíš nic opisovat.",\n      link_lead: "Otevři ji v telefonu, který bude viset na zdi. Heslo nepotřebuje, takže ji neukazuj nikomu, kdo nemá vidět tvou glykemii.",\n      copy: "Kopírovat",\n      copied: "Zkopírováno",\n      open: "Otevřít",\n      new_link: "Vytvořit novou adresu",\n      new_link_ask: "Stará adresa hned přestane fungovat. Vytvořit novou?",\n      look_title: "Co se zobrazí",\n      units: "Jednotky",\n      low: "Nízká pod",\n      high: "Vysoká nad",\n      stale: "Hodnota je stará po",\n      minutes: "min",\n      hours: "h",\n      show_trend: "Šipka trendu",\n      show_delta: "Změna za 5 minut",\n      show_age: "Stáří hodnoty",\n      show_clock: "Hodiny",\n      show_graph: "Graf",\n      show_name: "Název displeje nahoře",\n      graph_hours: "Délka grafu",\n      color_low: "Nízká",\n      color_ok: "V cíli",\n      color_high: "Vysoká",\n      colors: "Barvy",\n      language: "Jazyk",\n      save: "Uložit",\n      saved: "Uloženo",\n      cancel: "Zrušit",\n      edit: "Upravit",\n      remove: "Odebrat",\n      add: "Přidat zdroj",\n      no_sources: "Zatím tu není žádný zdroj. Přidej ten, odkud máš glykemii.",\n      on_display: "Na displeji",\n      main_display: "Hlavní displej",\n      add_display: "Přidat displej",\n      new_display: "Nový displej",\n      display_name: "Název displeje",\n      display_source: "Zdroj glykemie",\n      no_source_option: "Nevybraný",\n      choose_display: "Který displej nastavuješ?",\n      remove_display: "Odebrat displej",\n      remove_display_ask: "Odebrat displej {name}? Jeho adresa hned přestane fungovat.",\n      new_display_lead: "Každý displej má vlastní adresu, vzhled a zdroj. Nový začne jako kopie toho, který máš právě otevřený.",\n      name_example: "třeba Ložnice nebo Dílna",\n      err_last_display: "Aspoň jeden displej musí zůstat.",\n      err_too_many_displays: "Víc než 20 displejů přidat nejde.",\n      activate: "Zobrazit na displeji",\n      remove_ask: "Odebrat zdroj {name} i s jeho hodnotami?",\n      last: "Poslední hodnota",\n      none_yet: "Zatím nepřišla žádná hodnota.",\n      pick: "Odkud máš glykemii?",\n      dexcom_about: "Účet Dexcom se zapnutým sdílením",\n      libre_about: "FreeStyle Libre přes LibreLinkUp",\n      xdrip_about: "xDrip+ pro Android nebo xDrip4iOS",\n      name: "Název",\n      user_dexcom: "Jméno, e-mail nebo telefon (+420…)",\n      user_libre: "E-mail k LibreLinkUp",\n      keep_password: "Nech prázdné, pokud se nemění",\n      region: "Oblast účtu",\n      ous: "Evropa a zbytek světa",\n      us: "USA",\n      jp: "Japonsko a část Asie",\n      patient: "Koho sledovat",\n      help_dexcom: "Zadej účet toho, kdo nosí senzor, ne účet sledujícího. V oficiální aplikaci Dexcom musí být zapnuté sdílení a pozvaný aspoň jeden sledující.",\n      help_libre: "V aplikaci LibreLink pozvi sledujícího. Pak zadej přihlášení, které používáš v aplikaci LibreLinkUp.",\n      help_xdrip: "Vytvoří se přihlašovací údaje, které zadáš v xDripu do nastavení Nightscoutu.",\n      connect: "Přihlásit a uložit",\n      create: "Vytvořit údaje",\n      working: "Chvilku…",\n      xp_android: "xDrip+ (Android)",\n      xp_android_how: "Nastavení → Cloud Upload → Nightscout Sync (REST-API). Zapni Enabled a tohle vlož do Base URL:",\n      xp_ios: "xDrip4iOS",\n      xp_ios_how: "Nastavení → Nightscout. Zapni Nightscout a zadej adresu a API_SECRET:",\n      url: "Adresa",\n      secret: "API_SECRET",\n      new_secret: "Vytvořit nový API_SECRET",\n      new_secret_ask: "xDrip přestane posílat, dokud v něm nezadáš nový. Pokračovat?",\n      change_password: "Změna hesla",\n      old_password: "Současné heslo",\n      new_password: "Nové heslo",\n      password_changed: "Heslo je změněné. Ostatní zařízení jsou odhlášená.",\n      no_app_secret_title: "Chybí APP_SECRET",\n      no_app_secret: "Na Cloudflare přidej Workeru secret APP_SECRET s aspoň 32 náhodnými znaky. Bez něj nejde uložit žádný zdroj.",\n      now: "teď",\n      ago: "před {n} min",\n      ago_h: "před {n} h",\n      loading: "Načítám…",\n      offline: "Bez spojení",\n      old_value: "Stará hodnota",\n      err_bad_login: "Přihlášení neprošlo. Zkontroluj jméno, heslo a u Dexcomu oblast.",\n      err_account_locked: "Příliš mnoho pokusů. Účet je dočasně zamčený, zkus to za chvíli.",\n      err_libre_terms: "Otevři aplikaci LibreLinkUp a potvrď nové podmínky. Pak to zkus znovu.",\n      err_libre_no_patient: "Tento účet nikoho nesleduje. V LibreLinku pozvi sledujícího a v LibreLinkUp pozvánku přijmi.",\n      err_unreachable: "Služba teď neodpovídá. Zkus to za chvíli.",\n      err_reenter_login: "Uložené přihlášení nejde přečíst. Uprav zdroj a zadej ho znovu.",\n      err_no_data: "Zatím bez hodnot",\n      err_no_source: "Není vybraný zdroj",\n      err_bad_link: "Tahle adresa displeje neplatí",\n      err_wrong_password: "Heslo nesouhlasí.",\n      err_too_many: "Příliš mnoho pokusů. Zkus to později.",\n      err_missing_login: "Vyplň jméno i heslo.",\n      err_bad_limits: "Nízká hranice musí být menší než vysoká.",\n      err_already_set_up: "Heslo už je nastavené. Přihlas se.",\n      err_no_app_secret: "Na Cloudflare chybí APP_SECRET.",\n      err_no_database: "Chybí databáze. Na Cloudflare připoj k Workeru databázi D1 pod názvem DB a stránku načti znovu.",\n      err_server: "Něco se pokazilo. Zkus to znovu."\n    },\n    en: {\n      setup_title: "Set a password",\n      setup_lead: "The password protects the settings and saved accounts. Nobody can change anything without it.",\n      login_title: "Sign in",\n      password: "Password",\n      password_again: "Repeat password",\n      password_hint: "At least 8 characters. A longer password beats a short PIN.",\n      save_password: "Save password",\n      sign_in: "Sign in",\n      sign_out: "Sign out",\n      short: "The password needs at least 8 characters.",\n      mismatch: "The passwords don\'t match.",\n      tab_display: "Displays",\n      tab_sources: "Sources",\n      tab_security: "Security",\n      link_title: "Display address",\n      qr_hint: "Point the phone\'s camera at the code and tap the link. The display opens, with nothing to type.",\n      link_lead: "Open it on the phone that will show your glucose. It needs no password, so share it only with people who may see your readings.",\n      copy: "Copy",\n      copied: "Copied",\n      open: "Open",\n      new_link: "Create a new address",\n      new_link_ask: "The old address stops working right away. Create a new one?",\n      look_title: "What to show",\n      units: "Units",\n      low: "Low below",\n      high: "High above",\n      stale: "Reading is old after",\n      minutes: "min",\n      hours: "h",\n      show_trend: "Trend arrow",\n      show_delta: "Change in 5 minutes",\n      show_age: "Age of the reading",\n      show_clock: "Clock",\n      show_graph: "Graph",\n      show_name: "Display name at the top",\n      graph_hours: "Graph length",\n      color_low: "Low",\n      color_ok: "In range",\n      color_high: "High",\n      colors: "Colors",\n      language: "Language",\n      save: "Save",\n      saved: "Saved",\n      cancel: "Cancel",\n      edit: "Edit",\n      remove: "Remove",\n      add: "Add source",\n      no_sources: "There is no source yet. Add the one your glucose comes from.",\n      on_display: "On the display",\n      main_display: "Main display",\n      add_display: "Add display",\n      new_display: "New display",\n      display_name: "Display name",\n      display_source: "Glucose source",\n      no_source_option: "Not chosen",\n      choose_display: "Which display are you setting up?",\n      remove_display: "Remove display",\n      remove_display_ask: "Remove the display {name}? Its address stops working right away.",\n      new_display_lead: "Every display has its own address, look and source. A new one starts as a copy of the one you have open.",\n      name_example: "for example Bedroom or Workshop",\n      err_last_display: "At least one display must stay.",\n      err_too_many_displays: "You can\'t add more than 20 displays.",\n      activate: "Show on the display",\n      remove_ask: "Remove {name} and its readings?",\n      last: "Last reading",\n      none_yet: "No reading has arrived yet.",\n      pick: "Where does your glucose come from?",\n      dexcom_about: "Dexcom account with sharing turned on",\n      libre_about: "FreeStyle Libre through LibreLinkUp",\n      xdrip_about: "xDrip+ for Android or xDrip4iOS",\n      name: "Name",\n      user_dexcom: "Username, email or phone (+420…)",\n      user_libre: "LibreLinkUp email",\n      keep_password: "Leave empty to keep it",\n      region: "Account region",\n      ous: "Europe and the rest of the world",\n      us: "United States",\n      jp: "Japan and parts of Asia",\n      patient: "Who to follow",\n      help_dexcom: "Use the account of the person wearing the sensor, not a follower\'s. Sharing must be on in the official Dexcom app, with at least one follower invited.",\n      help_libre: "Invite a follower in the LibreLink app. Then enter the login you use in the LibreLinkUp app.",\n      help_xdrip: "This creates the details you enter in xDrip\'s Nightscout settings.",\n      connect: "Sign in and save",\n      create: "Create details",\n      working: "One moment…",\n      xp_android: "xDrip+ (Android)",\n      xp_android_how: "Settings → Cloud Upload → Nightscout Sync (REST-API). Turn on Enabled and paste this as the Base URL:",\n      xp_ios: "xDrip4iOS",\n      xp_ios_how: "Settings → Nightscout. Turn on Nightscout and enter the URL and API_SECRET:",\n      url: "URL",\n      secret: "API_SECRET",\n      new_secret: "Create a new API_SECRET",\n      new_secret_ask: "xDrip stops uploading until you enter the new one there. Continue?",\n      change_password: "Change password",\n      old_password: "Current password",\n      new_password: "New password",\n      password_changed: "Password changed. Other devices are signed out.",\n      no_app_secret_title: "APP_SECRET is missing",\n      no_app_secret: "Add the secret APP_SECRET with at least 32 random characters to the Worker on Cloudflare. No source can be saved without it.",\n      now: "now",\n      ago: "{n} min ago",\n      ago_h: "{n} h ago",\n      loading: "Loading…",\n      offline: "No connection",\n      old_value: "Old reading",\n      err_bad_login: "Sign-in failed. Check the username, the password and, for Dexcom, the region.",\n      err_account_locked: "Too many attempts. The account is locked for a while. Try again later.",\n      err_libre_terms: "Open the LibreLinkUp app and accept the new terms. Then try again.",\n      err_libre_no_patient: "This account follows nobody. Invite a follower in LibreLink and accept the invitation in LibreLinkUp.",\n      err_unreachable: "The service isn\'t answering. Try again in a moment.",\n      err_reenter_login: "The saved login can\'t be read. Edit the source and enter it again.",\n      err_no_data: "No readings yet",\n      err_no_source: "No source chosen",\n      err_bad_link: "This display address isn\'t valid",\n      err_wrong_password: "Wrong password.",\n      err_too_many: "Too many attempts. Try again later.",\n      err_missing_login: "Enter both the username and the password.",\n      err_bad_limits: "The low limit must be below the high one.",\n      err_already_set_up: "A password is already set. Sign in.",\n      err_no_app_secret: "APP_SECRET is missing on Cloudflare.",\n      err_no_database: "The database is missing. On Cloudflare, bind a D1 database to the Worker under the name DB, then reload this page.",\n      err_server: "Something went wrong. Try again."\n    }\n  };\n  var lang = /^(cs|sk)/i.test(navigator.language) ? "cs" : "en";\n  function setLanguage(value) {\n    lang = TEXTS[value] ? value : lang;\n    document.documentElement.lang = lang;\n  }\n  var language = () => lang;\n  var t = (key, vars = {}) => {\n    var _a;\n    return ((_a = TEXTS[lang][key]) != null ? _a : key).replace(/\\{(\\w+)\\}/g, (_, name) => {\n      var _a2;\n      return (_a2 = vars[name]) != null ? _a2 : "";\n    });\n  };\n  var errorText = (code) => TEXTS[lang]["err_" + code] ? t("err_" + code) : t("err_server");\n  var toUnits = (mgdl, units) => units === "mmol" ? Math.round(mgdl / 18.0182 * 10) / 10 : Math.round(mgdl);\n  var formatValue = (mgdl, units) => units === "mmol" ? toUnits(mgdl, units).toFixed(1).replace(".", lang === "cs" ? "," : ".") : String(Math.round(mgdl));\n  function formatAge(ms) {\n    const min = Math.max(0, Math.floor(ms / 6e4));\n    return min < 1 ? t("now") : min < 120 ? t("ago", { n: min }) : t("ago_h", { n: Math.floor(min / 60) });\n  }\n\n  // pages/display.js\n  var $ = (id) => document.getElementById(id);\n  var show = (el, on) => on ? el.removeAttribute("hidden") : el.setAttribute("hidden", "");\n  var token = location.pathname.split("/")[2] || "";\n  var TRENDS = { DoubleUp: [-90, 2], SingleUp: [-90, 1], FortyFiveUp: [-45, 1], Flat: [0, 1], FortyFiveDown: [45, 1], SingleDown: [90, 1], DoubleDown: [90, 2] };\n  var data = null;\n  var clockSkew = 0;\n  var failed = null;\n  function drawArrow(trend) {\n    const [angle, count] = TRENDS[trend] || [];\n    $("arrow").hidden = angle === void 0 || !data.settings.showTrend;\n    if (angle === void 0) return;\n    $("arrow").innerHTML = `<svg viewBox="0 0 24 24"><path transform="rotate(${Number(angle)} 12 12)" d="M3 12h17M13 5l7 7-7 7"/></svg>`.repeat(count);\n  }\n  function drawGraph() {\n    const { settings, history } = data;\n    const graph = $("graph");\n    const visible = settings.showGraph && history.length > 1;\n    show(graph, visible);\n    $("screen").classList.toggle("graph", visible);\n    if (!visible) return;\n    const width = graph.clientWidth;\n    const height = graph.clientHeight;\n    const font = Math.max(11, Math.min(24, height * 0.13));\n    const left = font * 2.4;\n    const right = width - font * 0.9;\n    const bottom = height - font * 0.8;\n    const { low, high, colorLow, colorOk, colorHigh } = settings;\n    const end = Date.now() + clockSkew;\n    const start = end - settings.graphHours * 36e5;\n    const values = history.map((h) => h[1]);\n    const max = Math.max(high + 25, ...values.map((v) => v + 8));\n    const min = Math.min(low - 15, ...values.map((v) => v - 8));\n    const x = (ts) => (left + (ts - start) / (end - start) * (right - left)).toFixed(1);\n    const y = (v) => ((max - v) / (max - min) * bottom).toFixed(1);\n    let line = "";\n    history.forEach(([ts, v], i) => {\n      const gap = !i || ts - history[i - 1][0] > 20 * 6e4;\n      line += `${gap ? "M" : "L"}${x(Math.max(ts, start))} ${y(v)}`;\n    });\n    let ticks = "";\n    for (let h = 0; h <= settings.graphHours; h++) ticks += `M${x(end - h * 36e5)} ${bottom + font * 0.25}v${font * 0.4}`;\n    const label = (v) => `<text x="${left - font * 0.45}" y="${y(v)}" dy=".35em" text-anchor="end">${formatValue(v, settings.units).replace(/[.,]0$/, "")}</text>`;\n    const [lastTs, lastV] = history[history.length - 1];\n    const stroke = Math.max(3.5, height * 0.024);\n    graph.setAttribute("viewBox", `0 0 ${width} ${height}`);\n    graph.style.fontSize = font + "px";\n    graph.innerHTML = `\n    <defs><linearGradient id="zones" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y(high)}" y2="${y(low)}">\n      <stop offset="0" stop-color="${colorHigh}"/><stop offset="0" stop-color="${colorOk}"/>\n      <stop offset="1" stop-color="${colorOk}"/><stop offset="1" stop-color="${colorLow}"/>\n    </linearGradient></defs>\n    <rect x="${left}" y="${y(high)}" width="${right - left}" height="${y(low) - y(high)}" fill="${colorOk}" opacity=".3"/>\n    <path d="M${left} ${y(high)}H${right}M${left} ${y(low)}H${right}" stroke="${colorOk}" stroke-width="1.5" opacity=".75"/>\n    ${label(high)}${label(low)}\n    <text x="${left}" y="${font * 0.8}">${settings.graphHours} h</text>\n    <path class="ticks" d="${ticks}"/>\n    <path d="${line}" fill="none" stroke="url(#zones)" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>\n    <circle cx="${x(lastTs)}" cy="${y(lastV)}" r="${stroke * 2.9}" fill="${colorOf(lastV)}" opacity=".35"/>\n    <circle cx="${x(lastTs)}" cy="${y(lastV)}" r="${stroke * 1.6}" fill="${colorOf(lastV)}" stroke="#fff" stroke-width="${stroke * 0.5}"/>`;\n  }\n  var colorOf = (mgdl) => {\n    const s = data.settings;\n    return mgdl < s.low ? s.colorLow : mgdl > s.high ? s.colorHigh : s.colorOk;\n  };\n  function render() {\n    const now = Date.now() + clockSkew;\n    const meta = [];\n    let warn = false;\n    if (!data) {\n      $("value").textContent = "--";\n      $("arrow").hidden = true;\n      $("meta").textContent = failed ? errorText2(failed) : t("loading");\n      fit();\n      return;\n    }\n    const { settings, reading } = data;\n    const head = [];\n    if (settings.showName && data.name) head.push(data.name);\n    if (settings.showClock) head.push(new Date(now).toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" }));\n    $("clock").hidden = !head.length;\n    $("clock").textContent = head.join(" · ");\n    if (reading) {\n      const old = now - reading.ts > settings.staleMinutes * 6e4;\n      $("screen").classList.toggle("old", old);\n      $("value").textContent = formatValue(reading.mgdl, settings.units);\n      $("reading").style.setProperty("--color", colorOf(reading.mgdl));\n      drawArrow(old ? null : reading.trend);\n      if (settings.showDelta && !old && reading.delta !== null) {\n        const sign = reading.delta > 0 ? "+" : reading.delta < 0 ? "−" : "±";\n        meta.push(sign + formatValue(Math.abs(reading.delta), settings.units));\n      }\n      if (settings.showAge || old) meta.push(formatAge(now - reading.ts));\n      if (old) meta.unshift(t("old_value"));\n      warn = old;\n    } else {\n      $("value").textContent = "--";\n      $("arrow").hidden = true;\n    }\n    const problem = failed || data.error;\n    if (problem && (warn || !reading)) meta.push(errorText2(problem));\n    $("meta").textContent = meta.join(" · ");\n    $("meta").classList.toggle("warn", warn || !reading);\n    fit();\n  }\n  function fit() {\n    const screen = $("screen");\n    const probe = 100;\n    screen.style.setProperty("--u", probe + "px");\n    let height = 0;\n    let fixed = 0;\n    for (const el of screen.children) {\n      if (el.id === "graph") fixed += el.getBoundingClientRect().height;\n      else height += el.offsetHeight;\n    }\n    height += (parseFloat(getComputedStyle(screen).rowGap) || 0) * screen.querySelectorAll(":scope > :not([hidden])").length;\n    const width = Math.max($("reading").offsetWidth, $("clock").offsetWidth);\n    const scale = Math.min(innerWidth * 0.93 / width, (innerHeight * 0.95 - fixed) / height);\n    screen.style.setProperty("--u", Math.max(20, probe * scale) + "px");\n  }\n  addEventListener("resize", () => {\n    if (data) drawGraph();\n    render();\n  });\n  var errorText2 = (code) => code === "offline" ? t("offline") : errorText(code);\n  function load() {\n    return __async(this, null, function* () {\n      const res = yield fetch(`/api/display/${encodeURIComponent(token)}`, { cache: "no-store" });\n      return [res, yield res.json()];\n    });\n  }\n  var timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));\n  function refresh() {\n    return __async(this, null, function* () {\n      try {\n        const [res, body] = yield Promise.race([load(), timeout(25e3)]);\n        if (!res.ok) {\n          if (body.error === "bad_link") data = null;\n          failed = body.error;\n        } else {\n          failed = null;\n          data = body;\n          clockSkew = body.now - Date.now();\n          setLanguage(body.settings.language);\n          drawGraph();\n        }\n      } catch (e) {\n        failed = "offline";\n      }\n      render();\n    });\n  }\n  var step = 0;\n  function shift() {\n    step++;\n    $("screen").style.transform = `translate(${[0, 5, 8, 5, 0, -5, -8, -5][step % 8]}px, ${[0, 3, 0, -3][step % 4]}px)`;\n  }\n  var fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;\n  function keepAwake() {\n    return __async(this, null, function* () {\n      var _a;\n      try {\n        if (document.visibilityState === "visible") yield (_a = navigator.wakeLock) == null ? void 0 : _a.request("screen");\n      } catch (e) {\n      }\n    });\n  }\n  document.addEventListener("visibilitychange", () => {\n    if (document.visibilityState !== "visible") return;\n    keepAwake();\n    refresh();\n  });\n  document.addEventListener("click", () => {\n    keepAwake();\n    if (fullscreen()) return;\n    const page = document.documentElement;\n    if (page.requestFullscreen) Promise.resolve(page.requestFullscreen({ navigationUI: "hide" })).catch(() => {\n    });\n    else if (page.webkitRequestFullscreen) page.webkitRequestFullscreen();\n  });\n  if (token) {\n    const link = document.createElement("link");\n    link.rel = "manifest";\n    link.href = `/d/${encodeURIComponent(token)}/manifest.json`;\n    document.head.appendChild(link);\n  }\n  setLanguage();\n  render();\n  keepAwake();\n  (function loop() {\n    return __async(this, null, function* () {\n      yield refresh();\n      setTimeout(loop, 3e4);\n    });\n  })();\n  setInterval(render, 5e3);\n  setInterval(shift, 6e4);\n  setInterval(() => fullscreen() || location.reload(), 24 * 36e5);\n})();\n', "base64": false }, "/i18n.js": { "type": "text/javascript; charset=utf-8", "body": `const TEXTS = {
  cs: {
    setup_title: "Nastav si heslo", setup_lead: "Heslo chrání nastavení a uložené účty. Kdo ho nezná, nic nezmění.",
    login_title: "Přihlášení", password: "Heslo", password_again: "Heslo znovu", password_hint: "Aspoň 8 znaků. Delší heslo je lepší než krátký PIN.",
    save_password: "Uložit heslo", sign_in: "Přihlásit se", sign_out: "Odhlásit se",
    short: "Heslo musí mít aspoň 8 znaků.", mismatch: "Hesla se neshodují.",
    tab_display: "Displeje", tab_sources: "Zdroje", tab_security: "Zabezpečení",
    link_title: "Adresa displeje", qr_hint: "Namiř na kód fotoaparát telefonu a klepni na odkaz. Displej se otevře a nemusíš nic opisovat.", link_lead: "Otevři ji v telefonu, který bude viset na zdi. Heslo nepotřebuje, takže ji neukazuj nikomu, kdo nemá vidět tvou glykemii.",
    copy: "Kopírovat", copied: "Zkopírováno", open: "Otevřít", new_link: "Vytvořit novou adresu",
    new_link_ask: "Stará adresa hned přestane fungovat. Vytvořit novou?",
    look_title: "Co se zobrazí", units: "Jednotky", low: "Nízká pod", high: "Vysoká nad", stale: "Hodnota je stará po",
    minutes: "min", hours: "h", show_trend: "Šipka trendu", show_delta: "Změna za 5 minut", show_age: "Stáří hodnoty", show_clock: "Hodiny", show_graph: "Graf", show_name: "Název displeje nahoře",
    graph_hours: "Délka grafu", color_low: "Nízká", color_ok: "V cíli", color_high: "Vysoká", colors: "Barvy", language: "Jazyk",
    save: "Uložit", saved: "Uloženo", cancel: "Zrušit", edit: "Upravit", remove: "Odebrat", add: "Přidat zdroj",
    no_sources: "Zatím tu není žádný zdroj. Přidej ten, odkud máš glykemii.", on_display: "Na displeji", main_display: "Hlavní displej", add_display: "Přidat displej", new_display: "Nový displej", display_name: "Název displeje", display_source: "Zdroj glykemie", no_source_option: "Nevybraný", choose_display: "Který displej nastavuješ?", remove_display: "Odebrat displej", remove_display_ask: "Odebrat displej {name}? Jeho adresa hned přestane fungovat.", new_display_lead: "Každý displej má vlastní adresu, vzhled a zdroj. Nový začne jako kopie toho, který máš právě otevřený.", name_example: "třeba Ložnice nebo Dílna", err_last_display: "Aspoň jeden displej musí zůstat.", err_too_many_displays: "Víc než 20 displejů přidat nejde.", activate: "Zobrazit na displeji",
    remove_ask: "Odebrat zdroj {name} i s jeho hodnotami?", last: "Poslední hodnota", none_yet: "Zatím nepřišla žádná hodnota.",
    pick: "Odkud máš glykemii?", dexcom_about: "Účet Dexcom se zapnutým sdílením", libre_about: "FreeStyle Libre přes LibreLinkUp", xdrip_about: "xDrip+ pro Android nebo xDrip4iOS",
    name: "Název", user_dexcom: "Jméno, e-mail nebo telefon (+420…)", user_libre: "E-mail k LibreLinkUp", keep_password: "Nech prázdné, pokud se nemění",
    region: "Oblast účtu", ous: "Evropa a zbytek světa", us: "USA", jp: "Japonsko a část Asie", patient: "Koho sledovat",
    help_dexcom: "Zadej účet toho, kdo nosí senzor, ne účet sledujícího. V oficiální aplikaci Dexcom musí být zapnuté sdílení a pozvaný aspoň jeden sledující.",
    help_libre: "V aplikaci LibreLink pozvi sledujícího. Pak zadej přihlášení, které používáš v aplikaci LibreLinkUp.",
    help_xdrip: "Vytvoří se přihlašovací údaje, které zadáš v xDripu do nastavení Nightscoutu.",
    connect: "Přihlásit a uložit", create: "Vytvořit údaje", working: "Chvilku…",
    xp_android: "xDrip+ (Android)", xp_android_how: "Nastavení → Cloud Upload → Nightscout Sync (REST-API). Zapni Enabled a tohle vlož do Base URL:",
    xp_ios: "xDrip4iOS", xp_ios_how: "Nastavení → Nightscout. Zapni Nightscout a zadej adresu a API_SECRET:",
    url: "Adresa", secret: "API_SECRET", new_secret: "Vytvořit nový API_SECRET", new_secret_ask: "xDrip přestane posílat, dokud v něm nezadáš nový. Pokračovat?",
    change_password: "Změna hesla", old_password: "Současné heslo", new_password: "Nové heslo", password_changed: "Heslo je změněné. Ostatní zařízení jsou odhlášená.",
    no_app_secret_title: "Chybí APP_SECRET", no_app_secret: "Na Cloudflare přidej Workeru secret APP_SECRET s aspoň 32 náhodnými znaky. Bez něj nejde uložit žádný zdroj.",
    now: "teď", ago: "před {n} min", ago_h: "před {n} h", loading: "Načítám…", offline: "Bez spojení", old_value: "Stará hodnota",
    err_bad_login: "Přihlášení neprošlo. Zkontroluj jméno, heslo a u Dexcomu oblast.", err_account_locked: "Příliš mnoho pokusů. Účet je dočasně zamčený, zkus to za chvíli.",
    err_libre_terms: "Otevři aplikaci LibreLinkUp a potvrď nové podmínky. Pak to zkus znovu.", err_libre_no_patient: "Tento účet nikoho nesleduje. V LibreLinku pozvi sledujícího a v LibreLinkUp pozvánku přijmi.",
    err_unreachable: "Služba teď neodpovídá. Zkus to za chvíli.", err_reenter_login: "Uložené přihlášení nejde přečíst. Uprav zdroj a zadej ho znovu.", err_no_data: "Zatím bez hodnot",
    err_no_source: "Není vybraný zdroj", err_bad_link: "Tahle adresa displeje neplatí", err_wrong_password: "Heslo nesouhlasí.", err_too_many: "Příliš mnoho pokusů. Zkus to později.",
    err_missing_login: "Vyplň jméno i heslo.", err_bad_limits: "Nízká hranice musí být menší než vysoká.", err_already_set_up: "Heslo už je nastavené. Přihlas se.",
    err_no_app_secret: "Na Cloudflare chybí APP_SECRET.", err_no_database: "Chybí databáze. Na Cloudflare připoj k Workeru databázi D1 pod názvem DB a stránku načti znovu.", err_server: "Něco se pokazilo. Zkus to znovu.",
  },
  en: {
    setup_title: "Set a password", setup_lead: "The password protects the settings and saved accounts. Nobody can change anything without it.",
    login_title: "Sign in", password: "Password", password_again: "Repeat password", password_hint: "At least 8 characters. A longer password beats a short PIN.",
    save_password: "Save password", sign_in: "Sign in", sign_out: "Sign out",
    short: "The password needs at least 8 characters.", mismatch: "The passwords don't match.",
    tab_display: "Displays", tab_sources: "Sources", tab_security: "Security",
    link_title: "Display address", qr_hint: "Point the phone's camera at the code and tap the link. The display opens, with nothing to type.", link_lead: "Open it on the phone that will show your glucose. It needs no password, so share it only with people who may see your readings.",
    copy: "Copy", copied: "Copied", open: "Open", new_link: "Create a new address",
    new_link_ask: "The old address stops working right away. Create a new one?",
    look_title: "What to show", units: "Units", low: "Low below", high: "High above", stale: "Reading is old after",
    minutes: "min", hours: "h", show_trend: "Trend arrow", show_delta: "Change in 5 minutes", show_age: "Age of the reading", show_clock: "Clock", show_graph: "Graph", show_name: "Display name at the top",
    graph_hours: "Graph length", color_low: "Low", color_ok: "In range", color_high: "High", colors: "Colors", language: "Language",
    save: "Save", saved: "Saved", cancel: "Cancel", edit: "Edit", remove: "Remove", add: "Add source",
    no_sources: "There is no source yet. Add the one your glucose comes from.", on_display: "On the display", main_display: "Main display", add_display: "Add display", new_display: "New display", display_name: "Display name", display_source: "Glucose source", no_source_option: "Not chosen", choose_display: "Which display are you setting up?", remove_display: "Remove display", remove_display_ask: "Remove the display {name}? Its address stops working right away.", new_display_lead: "Every display has its own address, look and source. A new one starts as a copy of the one you have open.", name_example: "for example Bedroom or Workshop", err_last_display: "At least one display must stay.", err_too_many_displays: "You can't add more than 20 displays.", activate: "Show on the display",
    remove_ask: "Remove {name} and its readings?", last: "Last reading", none_yet: "No reading has arrived yet.",
    pick: "Where does your glucose come from?", dexcom_about: "Dexcom account with sharing turned on", libre_about: "FreeStyle Libre through LibreLinkUp", xdrip_about: "xDrip+ for Android or xDrip4iOS",
    name: "Name", user_dexcom: "Username, email or phone (+420…)", user_libre: "LibreLinkUp email", keep_password: "Leave empty to keep it",
    region: "Account region", ous: "Europe and the rest of the world", us: "United States", jp: "Japan and parts of Asia", patient: "Who to follow",
    help_dexcom: "Use the account of the person wearing the sensor, not a follower's. Sharing must be on in the official Dexcom app, with at least one follower invited.",
    help_libre: "Invite a follower in the LibreLink app. Then enter the login you use in the LibreLinkUp app.",
    help_xdrip: "This creates the details you enter in xDrip's Nightscout settings.",
    connect: "Sign in and save", create: "Create details", working: "One moment…",
    xp_android: "xDrip+ (Android)", xp_android_how: "Settings → Cloud Upload → Nightscout Sync (REST-API). Turn on Enabled and paste this as the Base URL:",
    xp_ios: "xDrip4iOS", xp_ios_how: "Settings → Nightscout. Turn on Nightscout and enter the URL and API_SECRET:",
    url: "URL", secret: "API_SECRET", new_secret: "Create a new API_SECRET", new_secret_ask: "xDrip stops uploading until you enter the new one there. Continue?",
    change_password: "Change password", old_password: "Current password", new_password: "New password", password_changed: "Password changed. Other devices are signed out.",
    no_app_secret_title: "APP_SECRET is missing", no_app_secret: "Add the secret APP_SECRET with at least 32 random characters to the Worker on Cloudflare. No source can be saved without it.",
    now: "now", ago: "{n} min ago", ago_h: "{n} h ago", loading: "Loading…", offline: "No connection", old_value: "Old reading",
    err_bad_login: "Sign-in failed. Check the username, the password and, for Dexcom, the region.", err_account_locked: "Too many attempts. The account is locked for a while. Try again later.",
    err_libre_terms: "Open the LibreLinkUp app and accept the new terms. Then try again.", err_libre_no_patient: "This account follows nobody. Invite a follower in LibreLink and accept the invitation in LibreLinkUp.",
    err_unreachable: "The service isn't answering. Try again in a moment.", err_reenter_login: "The saved login can't be read. Edit the source and enter it again.", err_no_data: "No readings yet",
    err_no_source: "No source chosen", err_bad_link: "This display address isn't valid", err_wrong_password: "Wrong password.", err_too_many: "Too many attempts. Try again later.",
    err_missing_login: "Enter both the username and the password.", err_bad_limits: "The low limit must be below the high one.", err_already_set_up: "A password is already set. Sign in.",
    err_no_app_secret: "APP_SECRET is missing on Cloudflare.", err_no_database: "The database is missing. On Cloudflare, bind a D1 database to the Worker under the name DB, then reload this page.", err_server: "Something went wrong. Try again.",
  },
};

let lang = /^(cs|sk)/i.test(navigator.language) ? "cs" : "en";
export function setLanguage(value) {
  lang = TEXTS[value] ? value : lang;
  document.documentElement.lang = lang;
}
export const language = () => lang;
export const t = (key, vars = {}) =>
  (TEXTS[lang][key] ?? key).replace(/\\{(\\w+)\\}/g, (_, name) => vars[name] ?? "");
export const errorText = (code) => (TEXTS[lang]["err_" + code] ? t("err_" + code) : t("err_server"));

export const toUnits = (mgdl, units) => (units === "mmol" ? Math.round((mgdl / 18.0182) * 10) / 10 : Math.round(mgdl));
export const formatValue = (mgdl, units) =>
  units === "mmol" ? toUnits(mgdl, units).toFixed(1).replace(".", lang === "cs" ? "," : ".") : String(Math.round(mgdl));
export function formatAge(ms) {
  const min = Math.max(0, Math.floor(ms / 60000));
  return min < 1 ? t("now") : min < 120 ? t("ago", { n: min }) : t("ago_h", { n: Math.floor(min / 60) });
}
`, "base64": false }, "/icon-192.png": { "type": "image/png", "body": "iVBORw0KGgoAAAANSUhEUgAAAMAAAADAAgMAAAAvsoSUAAAADFBMVEUOFBI93IT///8meEvZtLMmAAACdklEQVR42u2XP2/TQBjGf7YDiaJYZICpDB07VghER38AhmysVOoECx8ACX+EfoQMLGxd2cyWMUulsmUIQkgdIqCRUdukw/3xOb27XMZK9yyJz/7l8fv6eWMboqKioqKioqKioqIekJ58cu5KrauPf1S7AQVnOwEJ/NrNAVYfdwEGuC2swIHHwgrMcFtYgcpTRWZb+w3A1Xmow8rXqNTRJGcVNqD2XQsbMFRfflZhQAXXJQCnYUAJ+0cAdIKADJj+LWUKA4A+UHEkcx4A1JCCsDgMAQ7hFoTFpTrN918rJzCGHtLiWq69LpJLJ1DCU6TFqmq5WoEMmKIsxGynBSSlA1gJE1mxOJEewL4D6IgfBG50EcPmKqauJgFrXcQUoOsAZvIM5OSd6RFcO4AK/smvC1lEZkzuPSArxYFmESvdbwvQNKkpIqEJVmqbz4LNIjxZOjDXFupPygPM4JHeuLk/RKmnSWJvAi99QKkyAHBbAgVjD5AAo2bzHTDMP3u6NGjP5QXQmeAB6vbSEp1rRzSa6DVFeLM0bqKni5BZscdbzadZhNTcBuj5NIsQF1BNqzt6RhHrCpLKBjTz2S7iiw5M6m2SKqL7583VyApsNkkWcUL/2BqNvDSjJ4oA1oUrSxOa+TTi+9wVvrzcbBJQk566gIntlrDkv+vGns+BdPN2vn72zTVxEzDnU+m769EhnwPUF/7HwXTDwJjPbUAu2jMKBoRBv9gC6DvxK3EuH4pAh0wc3912vAZeiI8TQoFQAwUkoQYKGIQaKKAONWhlKcSgBYQYKKAXamA6BBkoYAl7QQZa5293fU1axFfFqKioqKioqKioqIetO/tdl7ae+g4TAAAAAElFTkSuQmCC", "base64": true }, "/icon-512.png": { "type": "image/png", "body": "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", "base64": true }, "/icon.png": { "type": "image/png", "body": "iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAIAAACyr5FlAAAWfmNhQlgAABZ+anVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNjMnBhAAAAFlhqdW1iAAAAR2p1bWRjMm1hABEAEIAAAKoAOJtxA3VybjpjMnBhOjExMzNhZWJlLTYyYzYtNDg4OS1hMDJiLTg4NDFkOTgxZTY2YQAAAAOTanVtYgAAAClqdW1kYzJhcwARABCAAACqADibcQNjMnBhLmFzc2VydGlvbnMAAAAAuGp1bWIAAABEanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5pbmdyZWRpZW50LnYzAAAAABhjMnNoET1qPCQfiBkLu9llP6AbDwAAAGxjYm9yo2lkYzpmb3JtYXRpaW1hZ2UvcG5namluc3RhbmNlSUR4LHhtcDppaWQ6N2QwODZkN2UtOTg3ZC00NDk0LWJjODctYTcwMDRlOTAyMTlkbHJlbGF0aW9uc2hpcGhwYXJlbnRPZgAAAeJqdW1iAAAAQWp1bWRjYm9yABEAEIAAAKoAOJtxE2MycGEuYWN0aW9ucy52MgAAAAAYYzJzaDSI8tCwNYZvJ8YgfUID2xAAAAGZY2JvcqJnYWN0aW9uc4KiZmFjdGlvbmtjMnBhLm9wZW5lZGpwYXJhbWV0ZXJzoWtpbmdyZWRpZW50c4GiY3VybHgtc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5pbmdyZWRpZW50LnYzZGhhc2hYIOsP7xcIe18+lfFqj5HJyE0gQpPwZ9/kDs4Xm7adU2fipGZhY3Rpb254HWNvbS5hbnRocm9waWMuY2xhdWRlLnByb3ZpZGVkanBhcmFtZXRlcnOheB9jb20uYW50aHJvcGljLm9yaWdpbi1jb25maWRlbmNlZ3Vua25vd25rZGVzY3JpcHRpb254ZkNsYXVkZSBwcm92aWRlZCB0aGlzIGZpbGUgYXQgdGhlIHJlcXVlc3Qgb2YgYSB1c2VyIGFuZCBtYXkgaGF2ZSBjcmVhdGVkIG9yIG1vZGlmaWVkIHRoZSBmaWxlIGNvbnRlbnRzLm1zb2Z0d2FyZUFnZW50oWRuYW1lZkNsYXVkZXJhbGxBY3Rpb25zSW5jbHVkZWT1AAAAyGp1bWIAAABAanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5oYXNoLmRhdGEAAAAAGGMyc2isFh4VAszqWZN7jp4mD0ycAAAAgGNib3KlY2FsZ2ZzaGEyNTZjcGFkTQAAAAAAAAAAAAAAAABkaGFzaFggycuI5pTT3wUWvU6/2sXJ5QDQcbaUr+iNPcTYdeYvOrpkbmFtZW5qdW1iZiBtYW5pZmVzdGpleGNsdXNpb25zgaJlc3RhcnQYIWZsZW5ndGgZFooAAAI+anVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAg9jYm9ypWNhbGdmc2hhMjU2aXNpZ25hdHVyZXhNc2VsZiNqdW1iZj0vYzJwYS91cm46YzJwYToxMTMzYWViZS02MmM2LTQ4ODktYTAyYi04ODQxZDk4MWU2NmEvYzJwYS5zaWduYXR1cmVqaW5zdGFuY2VJRHgseG1wOmlpZDpiOGFkNTdhOS0xOTU3LTRmNjYtOTg4MC0yNDE0MGJlNmRiYjJyY3JlYXRlZF9hc3NlcnRpb25zg6JjdXJseC1zZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmluZ3JlZGllbnQudjNkaGFzaFgg6w/vFwh7Xz6V8WqPkcnITSBCk/Bn3+QOzhebtp1TZ+KiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIGzBjt5ECpiw1x+l5LAmZrss3wrHDUy2dk9Kf5wLIM9bomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIHEQrKPcd9oP/CeylbaaOmtnJWK5ZKJMTr8kctM07HZZdGNsYWltX2dlbmVyYXRvcl9pbmZvo2RuYW1lb0FudGhyb3BpYyBGaWxlc2d2ZXJzaW9uZTEuMC4wa3NwZWNWZXJzaW9uZTIuNC4wAAAQOGp1bWIAAAAoanVtZGMyY3MAEQAQgAAAqgA4m3EDYzJwYS5zaWduYXR1cmUAAAAQCGNib3LShFkCEqIBJhghWQIKMIICBjCCAY2gAwIBAgIUQOWgCu7COdC+uIP6BkIFPWdVEwAwCgYIKoZIzj0EAwMwSTEXMBUGA1UEChMOQW50aHJvcGljLCBQQkMxLjAsBgNVBAMTJUFudGhyb3BpYyBDb250ZW50IENyZWRlbnRpYWxzIFJvb3QgQ0EwHhcNMjYwODA3MTg0MzU2WhcNMjgwODA2MTk0MzU2WjBEMRcwFQYDVQQKEw5BbnRocm9waWMsIFBCQzEpMCcGA1UEAxMgQW50aHJvcGljIENsYXVkZSBDb250ZW50IFNpZ25pbmcwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAASYegpry1AYBRTVNL1CpTlbROnY3dey+UrsF9C3phYrATN3ZHf93Mo8RQN0KOUuOn19P4oWNFWe5n2/She9N7eTo1gwVjAOBgNVHQ8BAf8EBAMCB4AwFQYDVR0lBA4wDAYKKwYBBAGD6F4CATAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFM5R4gSBTmRbI/jjxM+aPpzB11zCMAoGCCqGSM49BAMDA2cAMGQCMDFzHRSeAXrSy1WOzkbhPZ6Km2wGTmZ/2gK18k8BQGXyqz88Rdrz6CTX9flAnYNVxgIwcF9c3fVhqmJKpi+UhasNUMko69cyX6STPfta3Q8EjyzDjzoyrol46FP6VFHhvUcJoWNwYWRZDZ4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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", "base64": true }, "/": { "type": "text/html; charset=utf-8", "body": '<!doctype html>\n<html lang="cs">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="color-scheme" content="light dark">\n<title>CGM Display</title>\n<link rel="icon" href="/icon.png">\n<link rel="stylesheet" href="/admin.css">\n</head>\n<body>\n<div id="app"></div>\n<div id="toast" role="status" aria-live="polite"></div>\n<script type="module" src="/admin.js"><\/script>\n</body>\n</html>\n', "base64": false }, "/qr.js": { "type": "text/javascript; charset=utf-8", "body": '// A small QR code maker, so the display address never leaves the browser.\n// Bytes only, error correction L, versions 1 to 6: up to 134 characters.\nconst VERSIONS = [[19, 7, 1], [34, 10, 1], [55, 15, 1], [80, 20, 1], [108, 26, 1], [68, 18, 2]]; // data and check bytes per block, blocks\n\nconst EXP = [];\nconst LOG = [];\nfor (let i = 0, x = 1; i < 255; i++, x = (x << 1) ^ (x > 127 ? 0x11d : 0)) [EXP[i], LOG[x]] = [x, i];\nconst mul = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);\n\nfunction checkBytes(data, count) {\n  let poly = [1];\n  for (let i = 0; i < count; i++) poly = [...poly, 0].map((c, j) => c ^ mul(poly[j - 1] ?? 0, EXP[i]));\n  const rest = [...data, ...Array(count).fill(0)];\n  for (let i = 0; i < data.length; i++) {\n    const lead = rest[i];\n    poly.forEach((c, j) => (rest[i + j] ^= mul(c, lead)));\n  }\n  return rest.slice(data.length);\n}\n\nconst MASKS = [\n  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,\n  (x, y) => ((x / 3 | 0) + (y / 2 | 0)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),\n  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,\n];\n\n/** How hard a pattern is to read, by the four rules of the standard. */\nfunction penalty(grid) {\n  const size = grid.length;\n  let score = 0;\n  let dark = 0;\n  for (const lines of [grid, grid.map((_, x) => grid.map((row) => row[x]))])\n    for (const line of lines) {\n      const text = line.map(Number).join("");\n      for (const run of text.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;\n      for (let i = 0; i + 11 <= size; i++) if (["10111010000", "00001011101"].includes(text.slice(i, i + 11))) score += 40;\n    }\n  for (let y = 0; y < size; y++)\n    for (let x = 0; x < size; x++) {\n      dark += grid[y][x];\n      if (x && y && grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3;\n    }\n  return score + Math.floor(Math.abs((dark * 20) / size ** 2 - 10)) * 10;\n}\n\n/** Rows of 0 and 1, or null when the text is too long. */\nexport function qr(text) {\n  const bytes = new TextEncoder().encode(text);\n  const version = VERSIONS.findIndex(([data, , blocks]) => bytes.length + 2 <= data * blocks) + 1;\n  if (!version) return null;\n  const [perBlock, checks, blocks] = VERSIONS[version - 1];\n  const size = 17 + version * 4;\n\n  // Mode, length and text, shifted by half a byte, then filler.\n  const half = [4, bytes.length >> 4, bytes.length & 15, ...[...bytes].flatMap((b) => [b >> 4, b & 15]), 0];\n  const data = [];\n  for (let i = 0; i < half.length; i += 2) data.push((half[i] << 4) | half[i + 1]);\n  for (let i = 0; data.length < perBlock * blocks; i++) data.push(i % 2 ? 17 : 236);\n  const parts = Array.from({ length: blocks }, (_, i) => data.slice(i * perBlock, (i + 1) * perBlock));\n  const extra = parts.map((part) => checkBytes(part, checks));\n  const stream = [parts, extra].flatMap((set) => set[0].flatMap((_, i) => set.map((part) => part[i])));\n\n  const grid = Array.from({ length: size }, () => Array(size).fill(0));\n  const fixed = grid.map((row) => [...row]);\n  const put = (x, y, on) => {\n    if (x >= 0 && y >= 0 && x < size && y < size) [grid[y][x], fixed[y][x]] = [on ? 1 : 0, 1];\n  };\n  for (let i = 0; i < size; i++) put(6, i, i % 2 === 0), put(i, 6, i % 2 === 0);\n  const square = (cx, cy, radius, light) => {\n    for (let dy = -radius; dy <= radius; dy++)\n      for (let dx = -radius; dx <= radius; dx++) put(cx + dx, cy + dy, !light.includes(Math.max(Math.abs(dx), Math.abs(dy))));\n  };\n  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, [2, 4]);\n  if (version > 1) square(size - 7, size - 7, 2, [1]);\n  const format = (target, mask) => {\n    let rest = (8 | mask) << 10;\n    for (let i = 14; i > 9; i--) if (rest >> i) rest ^= 0x537 << (i - 10);\n    const bits = (((8 | mask) << 10) | rest) ^ 0x5412;\n    for (let i = 0; i < 15; i++) {\n      const on = (bits >> i) & 1;\n      target(8, i < 6 ? i : i < 8 ? i + 1 : size - 15 + i, on);\n      target(i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i, 8, on);\n    }\n    target(8, size - 8, 1);\n  };\n  format(put, 0); // only keeps the place, the real mask comes below\n\n  let bit = 0;\n  for (let right = size - 1; right > 0; right -= 2) {\n    if (right === 6) right = 5;\n    for (let i = 0; i < size; i++)\n      for (const x of [right, right - 1]) {\n        const y = ((right + 1) & 2) === 0 ? size - 1 - i : i;\n        if (!fixed[y][x]) grid[y][x] = ((stream[bit >> 3] ?? 0) >> (7 - (bit++ & 7))) & 1;\n      }\n  }\n  const candidates = MASKS.map((mask, n) => {\n    const out = grid.map((row, y) => row.map((v, x) => (fixed[y][x] ? v : v ^ (mask(x, y) === 0 ? 1 : 0))));\n    format((x, y, on) => (out[y][x] = on), n);\n    return out;\n  });\n  return candidates.map((g) => [penalty(g), g]).reduce((a, b) => (b[0] < a[0] ? b : a))[1];\n}\n\n/** The same as an SVG, always dark on white with the free edge that cameras need. */\nexport function qrSvg(text) {\n  const grid = qr(text);\n  if (!grid) return null;\n  const size = grid.length + 8;\n  const path = grid.flatMap((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ""))).join("");\n  return `<svg viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path fill="#000" d="${path}"/></svg>`;\n}\n', "base64": false } };
var ASSETS = {
  async fetch(request) {
    const file = FILES[new URL(request.url).pathname];
    if (!file) return new Response("Not found", { status: 404 });
    const body = file.base64 ? Uint8Array.from(atob(file.body), (c) => c.charCodeAt(0)) : file.body;
    return new Response(body, { headers: { "content-type": file.type, "cache-control": "no-cache" } });
  }
};
var stdin_default = { fetch: (request, env) => src_default.fetch(request, { ...env, ASSETS }) };
export {
  stdin_default as default
};
