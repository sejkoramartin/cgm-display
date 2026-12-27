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
var FILES = { "/admin.css": { "type": "text/css; charset=utf-8", "body": ':root {\n  color-scheme: light dark;\n  --bg: light-dark(#f3f5f4, #101413); --card: light-dark(#fff, #191f1d); --text: light-dark(#16201c, #e8eeeb);\n  --soft: light-dark(#5a6863, #9aa8a2); --line: light-dark(#d8dfdc, #2c3532); --accent: light-dark(#0b6b4f, #4fcf9f);\n  --on-accent: light-dark(#fff, #06231a); --bad: light-dark(#b3261e, #ff8a80); --warn-bg: light-dark(#fff3d6, #3a2e10);\n}\n* { box-sizing: border-box; }\n[hidden] { display: none !important; }\nbody { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }\n#app { max-width: 640px; margin: 0 auto; padding: 24px 16px 80px; }\n#app.gate { max-width: 400px; padding-top: 12vh; }\nh1 { font-size: 1.5rem; line-height: 1.25; margin: 0 0 8px; }\nh2 { font-size: 1.1rem; margin: 0 0 4px; }\nh3 { font-size: 1rem; margin: 20px 0 4px; }\np { margin: 0 0 14px; color: var(--soft); }\nheader { display: flex; align-items: center; justify-content: space-between; margin-bottom: 16px; }\nheader h1 { margin: 0; }\nnav { display: flex; gap: 4px; margin-bottom: 20px; border-bottom: 1px solid var(--line); }\nnav button { background: none; color: var(--soft); border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 10px 12px; margin-bottom: -1px; }\nnav button[aria-current="page"] { color: var(--text); border-color: var(--accent); }\n.card { background: var(--card); border: 1px solid var(--line); border-radius: 12px; padding: 18px; margin-bottom: 16px; }\n.notice { background: var(--warn-bg); }\n.notice p { color: inherit; margin: 0; }\nbutton, .button { font: inherit; font-weight: 600; min-height: 44px; padding: 9px 16px; border-radius: 9px; border: 1px solid var(--line); background: var(--card); color: var(--text); cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center; }\nbutton.main { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }\nbutton.danger { color: var(--bad); }\nbutton:disabled { opacity: .55; cursor: default; }\n:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }\n.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }\n.row.end { margin-top: 18px; }\nlabel.field { display: block; margin-bottom: 14px; font-weight: 600; }\nlabel.field input, label.field select { display: block; margin-top: 5px; }\ninput:not([type=checkbox]):not([type=color]), select { font: inherit; width: 100%; min-height: 44px; padding: 8px 11px; border: 1px solid var(--line); border-radius: 9px; background: var(--bg); color: var(--text); }\n.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0 14px; align-items: end; }\nsmall { display: block; margin-top: 4px; font-weight: 400; color: var(--soft); }\nlabel.check { display: flex; align-items: center; justify-content: space-between; min-height: 46px; border-top: 1px solid var(--line); }\nlabel.check input { width: 22px; height: 22px; accent-color: var(--accent); }\n.colors { display: flex; flex-wrap: wrap; gap: 18px; margin: 8px 0 18px; }\n.colors label { display: flex; align-items: center; gap: 8px; }\ninput[type=color] { width: 44px; height: 36px; padding: 2px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }\n.copy { display: flex; gap: 8px; margin: 4px 0 12px; }\n.copy input { font-family: ui-monospace, Menlo, Consolas, monospace !important; font-size: .85rem !important; min-width: 0; }\n.source h2 { display: flex; gap: 10px; align-items: center; justify-content: space-between; }\n.badges { display: flex; flex-wrap: wrap; gap: 6px; justify-content: flex-end; }\n.chooser { margin-bottom: 16px; }\n.chooser [aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); color: var(--accent); }\n.badge { font-size: .8rem; font-weight: 600; background: var(--accent); color: var(--on-accent); padding: 2px 10px; border-radius: 99px; white-space: nowrap; }\n.error { color: var(--bad); }\n.pick { display: block; width: 100%; text-align: left; margin-bottom: 8px; padding: 12px 16px; }\n.pick span { display: block; font-weight: 400; color: var(--soft); }\n#toast { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); background: var(--text); color: var(--bg); padding: 10px 18px; border-radius: 9px; opacity: 0; transition: opacity .2s; pointer-events: none; max-width: 90vw; }\n#toast.on { opacity: 1; }\n', "base64": false }, "/admin.js": { "type": "text/javascript; charset=utf-8", "body": 'import { errorText, formatAge, formatValue, setLanguage, t, toUnits } from "/i18n.js";\n\nconst app = document.getElementById("app");\nlet salt = null;\nlet state = null;\nlet tab = "display";\nlet open = null; // source being edited, "new", "new:dexcom", or "new-display"\nlet displayId = null; // display being set up\n\n/** h("p", {class: "x"}, "text"): builds elements without ever parsing HTML. */\nfunction h(tag, props = {}, ...children) {\n  const node = document.createElement(tag);\n  for (const [key, value] of Object.entries(props)) {\n    if (value === undefined || value === null || value === false) continue;\n    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);\n    else if (key === "value" || key === "checked") node[key] = value;\n    else node.setAttribute(key, value === true ? "" : value);\n  }\n  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));\n  return node;\n}\n\nasync function api(path, method = "GET", body) {\n  let res, data;\n  try {\n    res = await fetch("/api/" + path, { method, headers: body && { "content-type": "application/json" }, body: body && JSON.stringify(body) });\n    data = await res.json();\n  } catch {\n    throw new Error(t("offline"));\n  }\n  if (res.ok) return data;\n  if (data.error === "login") return start(), new Promise(() => {});\n  throw new Error(errorText(data.error));\n}\n\nlet toastTimer;\nfunction toast(message) {\n  const el = document.getElementById("toast");\n  el.textContent = message;\n  el.classList.add("on");\n  clearTimeout(toastTimer);\n  toastTimer = setTimeout(() => el.classList.remove("on"), 2500);\n}\n\nconst toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");\nconst newSalt = () => toHex(crypto.getRandomValues(new Uint8Array(16)));\nasync function deriveKey(password, saltHex) {\n  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);\n  const bytes = new Uint8Array(saltHex.match(/../g).map((x) => parseInt(x, 16)));\n  return toHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations: 600000 }, raw, 256));\n}\n\nconst field = (label, props, hint) =>\n  h("label", { class: "field" }, label, h("input", { autocapitalize: "off", spellcheck: "false", ...props }), hint && h("small", {}, hint));\nconst select = (label, name, value, options) =>\n  h("label", { class: "field" }, label, h("select", { name }, options.map(([v, text]) => h("option", { value: v, selected: String(v) === String(value) }, text))));\n\n/** Form with an error line. The button is off while the request runs. */\nfunction form(children, buttonText, onSubmit, extra = []) {\n  const error = h("p", { class: "error", role: "alert", hidden: true });\n  const button = h("button", { class: "main", type: "submit" }, buttonText);\n  return h("form", {\n    onsubmit: async (event) => {\n      event.preventDefault();\n      error.hidden = true;\n      button.disabled = true;\n      button.textContent = t("working");\n      try {\n        await onSubmit(Object.fromEntries(new FormData(event.target)), event.target);\n      } catch (err) {\n        error.textContent = err.message;\n        error.hidden = false;\n      }\n      button.disabled = false;\n      button.textContent = buttonText;\n    },\n  }, children, error, h("div", { class: "row end" }, button, extra));\n}\n\nfunction copyLine(value, label) {\n  const input = h("input", { readonly: true, value, "aria-label": label, onclick: (e) => e.target.select() });\n  return h("div", { class: "copy" }, input, h("button", {\n    type: "button",\n    onclick: async () => {\n      input.select();\n      try { await navigator.clipboard.writeText(value); } catch { document.execCommand("copy"); }\n      toast(t("copied"));\n    },\n  }, t("copy")));\n}\n\nfunction checkNew(password, again) {\n  if (password.length < 8) throw new Error(t("short"));\n  if (password !== again) throw new Error(t("mismatch"));\n}\n\n// --- Password screens ---\n\nfunction gate(setup) {\n  app.className = "gate";\n  const fields = setup\n    ? [\n        field(t("password"), { type: "password", name: "password", autocomplete: "new-password", required: true, autofocus: true }, t("password_hint")),\n        field(t("password_again"), { type: "password", name: "again", autocomplete: "new-password", required: true }),\n      ]\n    : [field(t("password"), { type: "password", name: "password", autocomplete: "current-password", required: true, autofocus: true })];\n  app.replaceChildren(\n    h("h1", {}, t(setup ? "setup_title" : "login_title")),\n    setup ? h("p", {}, t("setup_lead")) : "",\n    h("div", { class: "card" }, form(fields, t(setup ? "save_password" : "sign_in"), async ({ password, again }) => {\n      if (setup) {\n        checkNew(password, again);\n        const fresh = newSalt();\n        await api("auth/setup", "POST", { salt: fresh, key: await deriveKey(password, fresh) });\n        salt = fresh;\n      } else await api("auth/login", "POST", { key: await deriveKey(password, salt) });\n      await load();\n    })),\n  );\n  app.querySelector("input").focus();\n}\n\n// --- Settings ---\n\nconst current = () => state.displays.find((d) => d.id === displayId) || state.displays[0];\nconst nameOf = (display) => display.name || t("main_display");\n\nfunction newDisplayForm() {\n  return h("section", { class: "card" }, h("h2", {}, t("new_display")), h("p", {}, t("new_display_lead")),\n    form([field(t("display_name"), { name: "name", required: true, maxlength: 40, placeholder: t("name_example") })], t("add_display"), async ({ name }) => {\n      const { id } = await api("admin/displays", "POST", { name, copyFrom: current().id });\n      displayId = id;\n      open = null;\n      await load();\n    }, [h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel"))]));\n}\n\nfunction displayTab() {\n  if (open === "new-display") return [newDisplayForm()];\n  const display = current();\n  const s = display.settings;\n  const mmol = s.units === "mmol";\n  const step = mmol ? 0.1 : 1;\n  const check = (name, label) => h("label", { class: "check" }, label, h("input", { type: "checkbox", name, checked: s[name] }));\n  const color = (name, label) => h("label", {}, h("input", { type: "color", name, value: s[name] }), label);\n  const many = state.displays.length > 1;\n  return [\n    h("div", { class: "row chooser", role: "group", "aria-label": t("choose_display") },\n      many ? state.displays.map((d) => h("button", {\n        type: "button", "aria-pressed": String(d.id === display.id), onclick: () => ((displayId = d.id), render()),\n      }, nameOf(d))) : "",\n      h("button", { type: "button", onclick: () => ((open = "new-display"), render()) }, "+ " + t("add_display"))),\n    h("section", { class: "card" },\n      h("h2", {}, many ? `${t("link_title")}: ${nameOf(display)}` : t("link_title")), h("p", {}, t("link_lead")),\n      copyLine(display.url, t("link_title")),\n      h("div", { class: "row" },\n        h("a", { class: "button", href: display.url, target: "_blank", rel: "noopener" }, t("open")),\n        h("button", {\n          type: "button",\n          onclick: act(async () => {\n            if (!confirm(t("new_link_ask"))) return;\n            await api(`admin/displays/${display.id}/link`, "POST");\n            await load();\n          }),\n        }, t("new_link")),\n        many ? h("button", {\n          type: "button", class: "danger",\n          onclick: act(async () => {\n            if (!confirm(t("remove_display_ask", { name: nameOf(display) }))) return;\n            await api(`admin/displays/${display.id}`, "DELETE");\n            displayId = null;\n            await load();\n          }),\n        }, t("remove_display")) : "")),\n    h("section", { class: "card" },\n      h("h2", {}, t("look_title")),\n      form([\n        many ? field(t("display_name"), { name: "name", value: nameOf(display), required: true, maxlength: 40 }) : "",\n        state.sources.length ? select(t("display_source"), "sourceId", display.sourceId ?? "",\n          [...(display.sourceId ? [] : [["", t("no_source_option")]]), ...state.sources.map((x) => [x.id, x.name])]) : "",\n        h("div", { class: "grid" },\n          select(t("units"), "units", s.units, [["mmol", "mmol/l"], ["mgdl", "mg/dl"]]),\n          select(t("language"), "language", s.language, [["cs", "Čeština"], ["en", "English"]]),\n          field(`${t("low")} (${mmol ? "mmol/l" : "mg/dl"})`, { type: "number", name: "low", step, value: toUnits(s.low, s.units), required: true, inputmode: "decimal" }),\n          field(`${t("high")} (${mmol ? "mmol/l" : "mg/dl"})`, { type: "number", name: "high", step, value: toUnits(s.high, s.units), required: true, inputmode: "decimal" }),\n          field(`${t("stale")} (${t("minutes")})`, { type: "number", name: "staleMinutes", min: 6, max: 60, value: s.staleMinutes, required: true, inputmode: "numeric" }),\n          select(t("graph_hours"), "graphHours", s.graphHours, [3, 6, 12].map((n) => [n, `${n} ${t("hours")}`]))),\n        h("strong", {}, t("colors")),\n        h("div", { class: "colors" }, color("colorLow", t("color_low")), color("colorOk", t("color_ok")), color("colorHigh", t("color_high"))),\n        check("showTrend", t("show_trend")), check("showDelta", t("show_delta")), check("showAge", t("show_age")),\n        check("showClock", t("show_clock")), check("showGraph", t("show_graph")),\n        many ? check("showName", t("show_name")) : "",\n      ], t("save"), async (v, el) => {\n        // The two limits were typed in the units shown, so convert by those.\n        const limit = (text, old) => (Number(text) === toUnits(old, s.units) ? old : mmol ? Number(text) * 18.0182 : Number(text));\n        const body = { ...v, low: limit(v.low, s.low), high: limit(v.high, s.high) };\n        for (const box of el.querySelectorAll("[type=checkbox]")) body[box.name] = box.checked;\n        await api(`admin/displays/${display.id}`, "PUT", body);\n        toast(t("saved"));\n        await load();\n      })),\n  ];\n}\n\nconst act = (fn) => async (event) => {\n  const button = event.currentTarget;\n  button.disabled = true;\n  try { await fn(); } catch (err) { toast(err.message); }\n  button.disabled = false;\n};\n\nfunction loginForm(type, source) {\n  const cancel = h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel"));\n  const fields = [\n    h("p", {}, t("help_" + type)),\n    field(t("name"), { name: "name", value: source?.name ?? { dexcom: "Dexcom", libre: "LibreLinkUp", xdrip: "xDrip" }[type], maxlength: 40 }),\n  ];\n  if (type !== "xdrip") {\n    fields.push(\n      field(t("user_" + type), { name: "username", value: source?.username ?? "", required: true, autocomplete: "off" }),\n      field(t("password"), { name: "password", type: "password", required: !source, autocomplete: "off", placeholder: source ? t("keep_password") : undefined }));\n    if (type === "dexcom") fields.push(select(t("region"), "region", source?.region ?? "ous", ["ous", "us", "jp"].map((r) => [r, t(r)])));\n    if (source?.patients?.length > 1) fields.push(select(t("patient"), "patientId", source.patientId, source.patients.map((p) => [p.id, p.name || p.id])));\n  }\n  return form(fields, source ? t("save") : t(type === "xdrip" ? "create" : "connect"), async (v) => {\n    // The old patient belongs to the old account only.\n    if (source && v.username !== source.username) delete v.patientId;\n    if (source) await api(`admin/sources/${source.id}`, "PUT", v);\n    else await api("admin/sources", "POST", { ...v, type });\n    open = null;\n    toast(t("saved"));\n    await load();\n  }, [cancel]);\n}\n\nfunction xdripHelp(source) {\n  const host = new URL(state.origin);\n  return [\n    h("h3", {}, t("xp_android")), h("p", {}, t("xp_android_how")),\n    copyLine(`${host.protocol}//${source.secret}@${host.host}/api/v1/`, "Base URL"),\n    h("h3", {}, t("xp_ios")), h("p", {}, t("xp_ios_how")),\n    copyLine(state.origin, t("url")), copyLine(source.secret, t("secret")),\n    h("button", {\n      type: "button",\n      onclick: act(async () => {\n        if (!confirm(t("new_secret_ask"))) return;\n        await api(`admin/sources/${source.id}`, "PUT", { newSecret: true });\n        await load();\n      }),\n    }, t("new_secret")),\n  ];\n}\n\nfunction sourceCard(source) {\n  if (open === source.id) return h("section", { class: "card" }, h("h2", {}, source.name), loginForm(source.type, source), source.type === "xdrip" && source.secret ? xdripHelp(source) : "");\n  const status = source.ts\n    ? `${t("last")}: ${formatValue(source.mgdl, state.displays[0].settings.units)}, ${formatAge(state.now - source.ts)}`\n    : t("none_yet");\n  const only = state.displays.length === 1;\n  const shown = state.displays.filter((d) => d.sourceId === source.id);\n  return h("section", { class: "card source" },\n    h("h2", {}, source.name, h("span", { class: "badges" }, shown.map((d) => h("span", { class: "badge" }, only ? t("on_display") : nameOf(d))))),\n    h("p", {}, status),\n    source.error ? h("p", { class: "error" }, errorText(source.error)) : "",\n    source.type === "xdrip" && !source.ts && source.secret ? xdripHelp(source) : "",\n    h("div", { class: "row end" },\n      only && !shown.length ? h("button", { type: "button", class: "main", onclick: act(async () => { await api(`admin/displays/${state.displays[0].id}`, "PUT", { sourceId: source.id }); await load(); }) }, t("activate")) : "",\n      h("button", { type: "button", onclick: () => ((open = source.id), render()) }, t("edit")),\n      h("button", {\n        type: "button", class: "danger",\n        onclick: act(async () => {\n          if (!confirm(t("remove_ask", { name: source.name }))) return;\n          await api(`admin/sources/${source.id}`, "DELETE");\n          await load();\n        }),\n      }, t("remove"))));\n}\n\nfunction sourcesTab() {\n  const parts = state.sources.map(sourceCard);\n  if (open === "new" || (!open && !parts.length))\n    parts.push(h("section", { class: "card" },\n      parts.length ? "" : h("p", {}, t("no_sources")),\n      h("h2", {}, t("pick")),\n      [["dexcom", "Dexcom"], ["libre", "LibreLinkUp"], ["xdrip", "xDrip"]].map(([type, label]) =>\n        h("button", { type: "button", class: "pick", onclick: () => ((open = "new:" + type), render()) }, label, h("span", {}, t(type + "_about")))),\n      parts.length ? h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel")) : ""));\n  else if (open?.startsWith("new:")) parts.push(h("section", { class: "card" }, h("h2", {}, t("add")), loginForm(open.slice(4))));\n  else if (!open) parts.push(h("button", { type: "button", onclick: () => ((open = "new"), render()) }, t("add")));\n  return parts;\n}\n\nfunction securityTab() {\n  return [\n    h("section", { class: "card" }, h("h2", {}, t("change_password")), form([\n      field(t("old_password"), { type: "password", name: "old", autocomplete: "current-password", required: true }),\n      field(t("new_password"), { type: "password", name: "password", autocomplete: "new-password", required: true }, t("password_hint")),\n      field(t("password_again"), { type: "password", name: "again", autocomplete: "new-password", required: true }),\n    ], t("save_password"), async ({ old, password, again }, el) => {\n      checkNew(password, again);\n      const fresh = newSalt();\n      await api("auth/password", "POST", { oldKey: await deriveKey(old, salt), salt: fresh, key: await deriveKey(password, fresh) });\n      salt = fresh;\n      el.reset();\n      toast(t("password_changed"));\n    })),\n  ];\n}\n\nfunction render() {\n  app.className = "";\n  const tabs = { display: displayTab, sources: sourcesTab, security: securityTab };\n  app.replaceChildren(\n    h("header", {}, h("h1", {}, "CGM Display"), h("button", { type: "button", onclick: act(async () => { await api("auth/logout", "POST"); await start(); }) }, t("sign_out"))),\n    h("nav", {}, Object.keys(tabs).map((name) => h("button", { type: "button", "aria-current": name === tab ? "page" : undefined, onclick: () => ((tab = name), (open = null), render()) }, t("tab_" + name)))),\n    state.secretReady ? "" : h("section", { class: "card notice" }, h("h2", {}, t("no_app_secret_title")), h("p", {}, t("no_app_secret"))),\n    ...tabs[tab](),\n  );\n}\n\nasync function load() {\n  const first = !state;\n  state = await api("admin/state");\n  setLanguage(state.displays[0].settings.language);\n  if (first && !state.sources.length) tab = "sources";\n  render();\n}\n\nasync function start() {\n  state = null;\n  open = null;\n  tab = "display";\n  try {\n    const status = await api("auth/status");\n    salt = status.salt;\n    if (status.loggedIn) await load();\n    else gate(status.setup);\n  } catch (err) {\n    app.replaceChildren(h("p", { class: "error" }, err.message));\n  }\n}\n\nsetLanguage();\nstart();\n// Shows new readings while the source list is open, but never while someone types.\nsetInterval(() => {\n  if (state && tab === "sources" && !open && state.sources.length && document.visibilityState === "visible") load().catch(() => {});\n}, 20000);\n', "base64": false }, "/display.css": { "type": "text/css; charset=utf-8", "body": '* { margin: 0; box-sizing: border-box; }\n[hidden] { display: none !important; }\nhtml, body { height: 100%; background: #000; color: #fff; overflow: hidden; }\nbody { font-family: -apple-system, "SF Pro Display", Roboto, "Segoe UI", sans-serif; -webkit-user-select: none; user-select: none; }\n#screen {\n  --u: 20vw; /* one size drives everything; display.js sets the largest that fits */\n  position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: calc(var(--u) * .06);\n  padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);\n  transition: transform 2s linear;\n}\n#reading { display: flex; align-items: center; justify-content: center; gap: calc(var(--u) * .16); color: var(--color, #fff); }\n#value { font-size: calc(var(--u) * 1.18); line-height: 1.08; font-weight: 700; letter-spacing: -.03em; font-variant-numeric: tabular-nums; }\n#arrow { display: flex; }\n#arrow svg { width: calc(var(--u) * .62); height: calc(var(--u) * .62); fill: none; stroke: currentColor; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }\n#arrow svg + svg { margin-left: calc(var(--u) * -.3); }\n#meta { font-size: calc(var(--u) * .16); min-height: 1.3em; color: #a4a9b0; text-align: center; padding: 0 1em; font-variant-numeric: tabular-nums; }\n#meta.warn { color: #ffb020; }\n#clock { font-size: calc(var(--u) * .2); color: #a4a9b0; font-variant-numeric: tabular-nums; }\n.old #reading { color: #6b7078; }\n.old #value { text-decoration: line-through; text-decoration-thickness: .05em; }\n#graph { width: min(92%, 1100px); height: 30vh; flex: none; overflow: visible; }\n#graph text { fill: #a4a9b0; font-size: 1em; font-weight: 600; font-variant-numeric: tabular-nums; }\n#graph .ticks { stroke: #a4a9b0; stroke-width: 2; stroke-linecap: round; }\n.old #graph { opacity: .45; }\n@media (orientation: portrait) {\n  #screen { gap: calc(var(--u) * .12); }\n  #reading { gap: calc(var(--u) * .1); }\n  #meta { font-size: calc(var(--u) * .2); }\n  #clock { font-size: calc(var(--u) * .28); }\n  #arrow svg { width: calc(var(--u) * .5); height: calc(var(--u) * .5); }\n}\n', "base64": false }, "/display": { "type": "text/html; charset=utf-8", "body": '<!doctype html>\n<html lang="cs">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-status-bar-style" content="black">\n<meta name="apple-mobile-web-app-title" content="Glykemie">\n<meta name="theme-color" content="#000000">\n<title>Glykemie</title>\n<link rel="apple-touch-icon" href="/icon.png">\n<link rel="icon" href="/icon.png">\n<link rel="stylesheet" href="/display.css">\n</head>\n<body>\n<main id="screen">\n  <div id="clock" hidden></div>\n  <div id="reading">\n    <div id="value">--</div>\n    <div id="arrow" hidden></div>\n  </div>\n  <div id="meta"></div>\n  <svg id="graph" hidden aria-hidden="true"></svg>\n</main>\n<script type="module" src="/display.js"><\/script>\n</body>\n</html>\n', "base64": false }, "/display.js": { "type": "text/javascript; charset=utf-8", "body": 'import { errorText, formatAge, formatValue, language, setLanguage, t } from "/i18n.js";\n\nconst $ = (id) => document.getElementById(id);\nconst token = location.pathname.split("/")[2] || "";\n// Degrees clockwise from an arrow that points right.\nconst TRENDS = { DoubleUp: [-90, 2], SingleUp: [-90, 1], FortyFiveUp: [-45, 1], Flat: [0, 1], FortyFiveDown: [45, 1], SingleDown: [90, 1], DoubleDown: [90, 2] };\n\nlet data = null;\nlet clockSkew = 0; // the old phone\'s clock can be wrong, so age uses server time\nlet failed = null;\n\nfunction drawArrow(trend) {\n  const [angle, count] = TRENDS[trend] || [];\n  $("arrow").hidden = angle === undefined || !data.settings.showTrend;\n  if (angle === undefined) return;\n  $("arrow").innerHTML = `<svg viewBox="0 0 24 24"><path transform="rotate(${Number(angle)} 12 12)" d="M3 12h17M13 5l7 7-7 7"/></svg>`.repeat(count);\n}\n\nfunction drawGraph() {\n  const { settings, history } = data;\n  const graph = $("graph");\n  const show = settings.showGraph && history.length > 1;\n  graph.toggleAttribute("hidden", !show);\n  $("screen").classList.toggle("graph", show);\n  if (!show) return;\n\n  // Drawn in real pixels, so that text and dots keep their shape on every screen.\n  const width = graph.clientWidth;\n  const height = graph.clientHeight;\n  const font = Math.max(11, Math.min(24, height * 0.13));\n  const left = font * 2.4;\n  const right = width - font * 0.9;\n  const bottom = height - font * 0.8;\n  const { low, high, colorLow, colorOk, colorHigh } = settings;\n  const end = Date.now() + clockSkew;\n  const start = end - settings.graphHours * 3600e3;\n  const values = history.map((h) => h[1]);\n  const max = Math.max(high + 25, ...values.map((v) => v + 8));\n  const min = Math.min(low - 15, ...values.map((v) => v - 8));\n  const x = (ts) => (left + ((ts - start) / (end - start)) * (right - left)).toFixed(1);\n  const y = (v) => (((max - v) / (max - min)) * bottom).toFixed(1);\n\n  let line = "";\n  history.forEach(([ts, v], i) => {\n    // A gap longer than 20 minutes stays a gap.\n    const gap = !i || ts - history[i - 1][0] > 20 * 60e3;\n    line += `${gap ? "M" : "L"}${x(Math.max(ts, start))} ${y(v)}`;\n  });\n  let ticks = "";\n  for (let h = 0; h <= settings.graphHours; h++) ticks += `M${x(end - h * 3600e3)} ${bottom + font * 0.25}v${font * 0.4}`;\n  const label = (v) => `<text x="${left - font * 0.45}" y="${y(v)}" dy=".35em" text-anchor="end">${formatValue(v, settings.units).replace(/[.,]0$/, "")}</text>`;\n  const [lastTs, lastV] = history.at(-1);\n  const stroke = Math.max(3.5, height * 0.024);\n\n  graph.setAttribute("viewBox", `0 0 ${width} ${height}`);\n  graph.style.fontSize = font + "px";\n  // The gradient has sharp edges at both limits, so the line changes color exactly there.\n  graph.innerHTML = `\n    <defs><linearGradient id="zones" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y(high)}" y2="${y(low)}">\n      <stop offset="0" stop-color="${colorHigh}"/><stop offset="0" stop-color="${colorOk}"/>\n      <stop offset="1" stop-color="${colorOk}"/><stop offset="1" stop-color="${colorLow}"/>\n    </linearGradient></defs>\n    <rect x="${left}" y="${y(high)}" width="${right - left}" height="${y(low) - y(high)}" fill="${colorOk}" opacity=".3"/>\n    <path d="M${left} ${y(high)}H${right}M${left} ${y(low)}H${right}" stroke="${colorOk}" stroke-width="1.5" opacity=".75"/>\n    ${label(high)}${label(low)}\n    <text x="${left}" y="${font * 0.8}">${settings.graphHours} h</text>\n    <path class="ticks" d="${ticks}"/>\n    <path d="${line}" fill="none" stroke="url(#zones)" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>\n    <circle cx="${x(lastTs)}" cy="${y(lastV)}" r="${stroke * 2.9}" fill="${colorOf(lastV)}" opacity=".35"/>\n    <circle cx="${x(lastTs)}" cy="${y(lastV)}" r="${stroke * 1.6}" fill="${colorOf(lastV)}" stroke="#fff" stroke-width="${stroke * 0.5}"/>`;\n}\n\nconst colorOf = (mgdl) => {\n  const s = data.settings;\n  return mgdl < s.low ? s.colorLow : mgdl > s.high ? s.colorHigh : s.colorOk;\n};\n\nfunction render() {\n  const now = Date.now() + clockSkew;\n  const meta = [];\n  let warn = false;\n  if (!data) {\n    $("value").textContent = "--";\n    $("arrow").hidden = true;\n    $("meta").textContent = failed ? errorText2(failed) : t("loading");\n    fit();\n    return;\n  }\n  const { settings, reading } = data;\n  const head = [];\n  if (settings.showName && data.name) head.push(data.name);\n  if (settings.showClock) head.push(new Date(now).toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" }));\n  $("clock").hidden = !head.length;\n  $("clock").textContent = head.join(" · ");\n\n  if (reading) {\n    const old = now - reading.ts > settings.staleMinutes * 60e3;\n    $("screen").classList.toggle("old", old);\n    $("value").textContent = formatValue(reading.mgdl, settings.units);\n    $("reading").style.setProperty("--color", colorOf(reading.mgdl));\n    drawArrow(old ? null : reading.trend);\n    if (settings.showDelta && !old && reading.delta !== null) {\n      const sign = reading.delta > 0 ? "+" : reading.delta < 0 ? "−" : "±";\n      meta.push(sign + formatValue(Math.abs(reading.delta), settings.units));\n    }\n    // An old reading always says so, even when its age is turned off.\n    if (settings.showAge || old) meta.push(formatAge(now - reading.ts));\n    if (old) meta.unshift(t("old_value"));\n    warn = old;\n  } else {\n    $("value").textContent = "--";\n    $("arrow").hidden = true;\n  }\n  const problem = failed || data.error;\n  if (problem && (warn || !reading)) meta.push(errorText2(problem));\n  $("meta").textContent = meta.join(" · ");\n  $("meta").classList.toggle("warn", warn || !reading);\n  fit();\n}\n\n/** Makes the reading as large as the screen allows, whatever its length. */\nfunction fit() {\n  const screen = $("screen");\n  const probe = 100;\n  screen.style.setProperty("--u", probe + "px");\n  let height = 0;\n  let fixed = 0;\n  for (const el of screen.children) {\n    if (el.id === "graph") fixed += el.getBoundingClientRect().height;\n    else height += el.offsetHeight;\n  }\n  height += parseFloat(getComputedStyle(screen).rowGap) * screen.querySelectorAll(":scope > :not([hidden])").length;\n  const width = Math.max($("reading").offsetWidth, $("clock").offsetWidth);\n  const scale = Math.min((innerWidth * 0.93) / width, (innerHeight * 0.95 - fixed) / height);\n  screen.style.setProperty("--u", Math.max(20, probe * scale) + "px");\n}\naddEventListener("resize", () => {\n  if (data) drawGraph();\n  render();\n});\n\nconst errorText2 = (code) => (code === "offline" ? t("offline") : errorText(code));\n\nasync function refresh() {\n  try {\n    const res = await fetch(`/api/display/${encodeURIComponent(token)}`, { cache: "no-store", signal: AbortSignal.timeout(25000) });\n    const body = await res.json();\n    if (!res.ok) {\n      if (body.error === "bad_link") data = null;\n      failed = body.error;\n    } else {\n      failed = null;\n      data = body;\n      clockSkew = body.now - Date.now();\n      setLanguage(body.settings.language);\n      drawGraph();\n    }\n  } catch {\n    failed = "offline";\n  }\n  render();\n}\n\n// Moves the picture by a few pixels every minute, which protects OLED screens.\nlet step = 0;\nfunction shift() {\n  step++;\n  $("screen").style.transform = `translate(${[0, 5, 8, 5, 0, -5, -8, -5][step % 8]}px, ${[0, 3, 0, -3][step % 4]}px)`;\n}\n\nasync function keepAwake() {\n  try {\n    if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen");\n  } catch {} // needs a tap first on some phones\n}\ndocument.addEventListener("visibilitychange", () => {\n  if (document.visibilityState !== "visible") return;\n  keepAwake();\n  refresh();\n});\ndocument.addEventListener("click", () => {\n  keepAwake();\n  // One tap hides the browser bar where the page was not installed as an app.\n  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: "hide" }).catch(() => {});\n});\nif (token) {\n  const link = document.createElement("link");\n  link.rel = "manifest";\n  link.href = `/d/${encodeURIComponent(token)}/manifest.json`;\n  document.head.append(link);\n}\n\nsetLanguage();\nrender();\nkeepAwake();\n(async function loop() {\n  await refresh();\n  setTimeout(loop, 30000);\n})();\nsetInterval(render, 5000);\nsetInterval(shift, 60000);\n// Picks up a new version once a day. A reload would bring the browser bar back, so not after a tap.\nsetInterval(() => document.fullscreenElement || location.reload(), 24 * 3600e3);\n', "base64": false }, "/i18n.js": { "type": "text/javascript; charset=utf-8", "body": `const TEXTS = {
  cs: {
    setup_title: "Nastav si heslo", setup_lead: "Heslo chrání nastavení a uložené účty. Kdo ho nezná, nic nezmění.",
    login_title: "Přihlášení", password: "Heslo", password_again: "Heslo znovu", password_hint: "Aspoň 8 znaků. Delší heslo je lepší než krátký PIN.",
    save_password: "Uložit heslo", sign_in: "Přihlásit se", sign_out: "Odhlásit se",
    short: "Heslo musí mít aspoň 8 znaků.", mismatch: "Hesla se neshodují.",
    tab_display: "Displeje", tab_sources: "Zdroje", tab_security: "Zabezpečení",
    link_title: "Adresa displeje", link_lead: "Otevři ji v telefonu, který bude viset na zdi. Heslo nepotřebuje, takže ji neukazuj nikomu, kdo nemá vidět tvou glykemii.",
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
    link_title: "Display address", link_lead: "Open it on the phone that will show your glucose. It needs no password, so share it only with people who may see your readings.",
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
`, "base64": false }, "/icon-192.png": { "type": "image/png", "body": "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", "base64": true }, "/icon-512.png": { "type": "image/png", "body": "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AAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAICgEAACAoBAAAgKAQAAAAgkIAAAAI6v8DgB+m6R7RB0UAAAAASUVORK5CYII=", "base64": true }, "/icon.png": { "type": "image/png", "body": "iVBORw0KGgoAAAANSUhEUgAAALQAAAC0CAIAAACyr5FlAAAWfmNhQlgAABZ+anVtYgAAAB5qdW1kYzJwYQARABCAAACqADibcQNjMnBhAAAAFlhqdW1iAAAAR2p1bWRjMm1hABEAEIAAAKoAOJtxA3VybjpjMnBhOjExMzNhZWJlLTYyYzYtNDg4OS1hMDJiLTg4NDFkOTgxZTY2YQAAAAOTanVtYgAAAClqdW1kYzJhcwARABCAAACqADibcQNjMnBhLmFzc2VydGlvbnMAAAAAuGp1bWIAAABEanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5pbmdyZWRpZW50LnYzAAAAABhjMnNoET1qPCQfiBkLu9llP6AbDwAAAGxjYm9yo2lkYzpmb3JtYXRpaW1hZ2UvcG5namluc3RhbmNlSUR4LHhtcDppaWQ6N2QwODZkN2UtOTg3ZC00NDk0LWJjODctYTcwMDRlOTAyMTlkbHJlbGF0aW9uc2hpcGhwYXJlbnRPZgAAAeJqdW1iAAAAQWp1bWRjYm9yABEAEIAAAKoAOJtxE2MycGEuYWN0aW9ucy52MgAAAAAYYzJzaDSI8tCwNYZvJ8YgfUID2xAAAAGZY2JvcqJnYWN0aW9uc4KiZmFjdGlvbmtjMnBhLm9wZW5lZGpwYXJhbWV0ZXJzoWtpbmdyZWRpZW50c4GiY3VybHgtc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5pbmdyZWRpZW50LnYzZGhhc2hYIOsP7xcIe18+lfFqj5HJyE0gQpPwZ9/kDs4Xm7adU2fipGZhY3Rpb254HWNvbS5hbnRocm9waWMuY2xhdWRlLnByb3ZpZGVkanBhcmFtZXRlcnOheB9jb20uYW50aHJvcGljLm9yaWdpbi1jb25maWRlbmNlZ3Vua25vd25rZGVzY3JpcHRpb254ZkNsYXVkZSBwcm92aWRlZCB0aGlzIGZpbGUgYXQgdGhlIHJlcXVlc3Qgb2YgYSB1c2VyIGFuZCBtYXkgaGF2ZSBjcmVhdGVkIG9yIG1vZGlmaWVkIHRoZSBmaWxlIGNvbnRlbnRzLm1zb2Z0d2FyZUFnZW50oWRuYW1lZkNsYXVkZXJhbGxBY3Rpb25zSW5jbHVkZWT1AAAAyGp1bWIAAABAanVtZGNib3IAEQAQgAAAqgA4m3ETYzJwYS5oYXNoLmRhdGEAAAAAGGMyc2isFh4VAszqWZN7jp4mD0ycAAAAgGNib3KlY2FsZ2ZzaGEyNTZjcGFkTQAAAAAAAAAAAAAAAABkaGFzaFggycuI5pTT3wUWvU6/2sXJ5QDQcbaUr+iNPcTYdeYvOrpkbmFtZW5qdW1iZiBtYW5pZmVzdGpleGNsdXNpb25zgaJlc3RhcnQYIWZsZW5ndGgZFooAAAI+anVtYgAAACdqdW1kYzJjbAARABCAAACqADibcQNjMnBhLmNsYWltLnYyAAAAAg9jYm9ypWNhbGdmc2hhMjU2aXNpZ25hdHVyZXhNc2VsZiNqdW1iZj0vYzJwYS91cm46YzJwYToxMTMzYWViZS02MmM2LTQ4ODktYTAyYi04ODQxZDk4MWU2NmEvYzJwYS5zaWduYXR1cmVqaW5zdGFuY2VJRHgseG1wOmlpZDpiOGFkNTdhOS0xOTU3LTRmNjYtOTg4MC0yNDE0MGJlNmRiYjJyY3JlYXRlZF9hc3NlcnRpb25zg6JjdXJseC1zZWxmI2p1bWJmPWMycGEuYXNzZXJ0aW9ucy9jMnBhLmluZ3JlZGllbnQudjNkaGFzaFgg6w/vFwh7Xz6V8WqPkcnITSBCk/Bn3+QOzhebtp1TZ+KiY3VybHgqc2VsZiNqdW1iZj1jMnBhLmFzc2VydGlvbnMvYzJwYS5hY3Rpb25zLnYyZGhhc2hYIGzBjt5ECpiw1x+l5LAmZrss3wrHDUy2dk9Kf5wLIM9bomN1cmx4KXNlbGYjanVtYmY9YzJwYS5hc3NlcnRpb25zL2MycGEuaGFzaC5kYXRhZGhhc2hYIHEQrKPcd9oP/CeylbaaOmtnJWK5ZKJMTr8kctM07HZZdGNsYWltX2dlbmVyYXRvcl9pbmZvo2RuYW1lb0FudGhyb3BpYyBGaWxlc2d2ZXJzaW9uZTEuMC4wa3NwZWNWZXJzaW9uZTIuNC4wAAAQOGp1bWIAAAAoanVtZGMyY3MAEQAQgAAAqgA4m3EDYzJwYS5zaWduYXR1cmUAAAAQCGNib3LShFkCEqIBJhghWQIKMIICBjCCAY2gAwIBAgIUQOWgCu7COdC+uIP6BkIFPWdVEwAwCgYIKoZIzj0EAwMwSTEXMBUGA1UEChMOQW50aHJvcGljLCBQQkMxLjAsBgNVBAMTJUFudGhyb3BpYyBDb250ZW50IENyZWRlbnRpYWxzIFJvb3QgQ0EwHhcNMjYwODA3MTg0MzU2WhcNMjgwODA2MTk0MzU2WjBEMRcwFQYDVQQKEw5BbnRocm9waWMsIFBCQzEpMCcGA1UEAxMgQW50aHJvcGljIENsYXVkZSBDb250ZW50IFNpZ25pbmcwWTATBgcqhkjOPQIBBggqhkjOPQMBBwNCAASYegpry1AYBRTVNL1CpTlbROnY3dey+UrsF9C3phYrATN3ZHf93Mo8RQN0KOUuOn19P4oWNFWe5n2/She9N7eTo1gwVjAOBgNVHQ8BAf8EBAMCB4AwFQYDVR0lBA4wDAYKKwYBBAGD6F4CATAMBgNVHRMBAf8EAjAAMB8GA1UdIwQYMBaAFM5R4gSBTmRbI/jjxM+aPpzB11zCMAoGCCqGSM49BAMDA2cAMGQCMDFzHRSeAXrSy1WOzkbhPZ6Km2wGTmZ/2gK18k8BQGXyqz88Rdrz6CTX9flAnYNVxgIwcF9c3fVhqmJKpi+UhasNUMko69cyX6STPfta3Q8EjyzDjzoyrol46FP6VFHhvUcJoWNwYWRZDZ4AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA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", "base64": true }, "/": { "type": "text/html; charset=utf-8", "body": '<!doctype html>\n<html lang="cs">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="color-scheme" content="light dark">\n<title>CGM Display</title>\n<link rel="icon" href="/icon.png">\n<link rel="stylesheet" href="/admin.css">\n</head>\n<body>\n<div id="app"></div>\n<div id="toast" role="status" aria-live="polite"></div>\n<script type="module" src="/admin.js"><\/script>\n</body>\n</html>\n', "base64": false } };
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
