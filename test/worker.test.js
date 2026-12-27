// Runs the real Worker in Cloudflare's local runtime. Dexcom and Abbott are faked.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { build } from "esbuild";
import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";

const ORIGIN = "https://cgm.test";
const ID = "11111111-2222-3333-4444-555555555555";
const KEY = "a".repeat(64);
const SALT = "b".repeat(32);
let mf, db, cookie, token, bundle;
let calls = [];
let fake = { dexcom: "ok", libre: "ok" };
let dexcomAt = Date.now() - 60_000;

function upstream(request) {
  const url = new URL(request.url);
  calls.push(url.hostname + url.pathname);
  const reply = (data, status = 200) => new Response(JSON.stringify(data), { status });
  if (url.hostname === "shareous1.dexcom.com") {
    if (fake.dexcom === "bad") return reply({ Code: "AccountPasswordInvalid" }, 500);
    if (fake.dexcom === "html") return new Response("<!DOCTYPE html>", { status: 403 });
    if (!url.pathname.endsWith("ReadPublisherLatestGlucoseValues")) return reply(ID);
    if (fake.dexcom === "expired") return (fake.dexcom = "ok"), reply({ Code: "SessionNotValid" }, 500);
    return reply([{ WT: `Date(${dexcomAt})`, Value: 126, Trend: "FortyFiveUp" }, { WT: `Date(${dexcomAt - 300_000})`, Value: 117, Trend: "Flat" }]);
  }
  if (url.hostname.endsWith("libreview.io")) {
    if (!request.headers.get("user-agent")) return new Response("<html>", { status: 403 });
    if (request.headers.get("version") !== "4.99.0") return reply({ status: 920, data: { minimumVersion: "4.99.0" } });
    if (url.pathname.endsWith("/auth/login")) {
      if (url.hostname === "api.libreview.io") return reply({ status: 0, data: { redirect: true, region: "eu" } });
      return reply({ status: 0, data: { user: { id: "user-1" }, authTicket: { token: "tok" } } });
    }
    if (request.headers.get("account-id") !== createHash("sha256").update("user-1").digest("hex")) return reply({}, 401);
    if (url.pathname.endsWith("/connections"))
      return reply({ status: 0, data: [{ patientId: "p1", firstName: "Eva", lastName: "A" }, { patientId: "p2", firstName: "Jan", lastName: "B" }] });
    const FactoryTimestamp = new Date(Date.now() - 60_000).toLocaleString("en-US", { timeZone: "UTC" });
    const mgdl = url.pathname.includes("p2") ? 250 : 90;
    return reply({ status: 0, data: { connection: { glucoseMeasurement: { FactoryTimestamp, ValueInMgPerDl: mgdl, TrendArrow: 2 } }, graphData: [] } });
  }
  return reply({ unexpected: url.href }, 500);
}

async function call(path, { method = "GET", body, headers = {}, auth = true, origin = ORIGIN } = {}) {
  const res = await mf.dispatchFetch(ORIGIN + path, {
    method,
    headers: { ...(auth && cookie ? { cookie } : {}), ...(origin && method !== "GET" ? { origin } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}
const state = async () => (await call("/api/admin/state")).data;
const display = async () => (await call(`/api/display/${token}`, { auth: false })).data;
const show = (sourceId) => call("/api/admin/displays/main", { method: "PUT", body: { sourceId } });
const due = () => db.prepare("UPDATE sources SET next_poll = 0").run();

before(async () => {
  const out = await build({ entryPoints: ["src/index.js"], bundle: true, format: "esm", write: false });
  bundle = out.outputFiles[0].text;
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: out.outputFiles[0].text, compatibilityDate: "2026-05-01",
    d1Databases: ["DB"], bindings: { APP_SECRET: "x".repeat(40) },
    serviceBindings: { ASSETS: (r) => new Response("page " + new URL(r.url).pathname) },
    outboundService: upstream,
  }));
  db = await mf.getD1Database("DB");
});
after(() => mf.dispose());

test("settings are closed until a password is set, and it can be set only once", async () => {
  assert.equal((await call("/api/auth/status")).data.setup, true);
  assert.equal((await call("/api/admin/state")).status, 401);
  const first = await call("/api/auth/setup", { method: "POST", body: { salt: SALT, key: KEY } });
  assert.equal(first.status, 200);
  assert.match(first.headers.get("set-cookie"), /HttpOnly; SameSite=Strict; .*Secure/);
  assert.equal((await call("/api/auth/setup", { method: "POST", body: { salt: SALT, key: "c".repeat(64) } })).status, 409);
  cookie = first.headers.get("set-cookie").split(";")[0];
  token = (await state()).displays[0].url.split("/d/")[1];
  assert.equal(token.length, 24);
});

test("changes from another site are refused", async () => {
  assert.equal((await call("/api/admin/displays/main/link", { method: "POST", origin: "https://evil.test" })).status, 403);
  assert.equal((await call("/api/admin/displays/main/link", { method: "POST", origin: null })).status, 403);
});

test("five wrong passwords lock the address, even for the right one", async () => {
  const login = (key, ip) => call("/api/auth/login", { method: "POST", auth: false, body: { key }, headers: { "cf-connecting-ip": ip } });
  for (let i = 0; i < 5; i++) assert.equal((await login("d".repeat(64), "1.1.1.1")).status, 401);
  assert.equal((await login(KEY, "1.1.1.1")).status, 429);
  assert.equal((await login(KEY, "2.2.2.2")).status, 200);
});

test("Dexcom: a wrong login is not saved, a good one is and stays hidden", async () => {
  assert.equal((await display()).error, "no_source");
  const add = () => call("/api/admin/sources", { method: "POST", body: { type: "dexcom", username: "me", password: "TopSecret1", region: "ous" } });
  fake.dexcom = "bad";
  assert.deepEqual((await add()).data, { error: "bad_login" });
  assert.equal((await state()).sources.length, 0);
  fake.dexcom = "ok";
  assert.equal((await add()).status, 200);
  const s = await state();
  assert.equal(s.displays[0].sourceId, s.sources[0].id);
  assert.ok(!JSON.stringify(s).includes("TopSecret1"));
  assert.ok(!JSON.stringify((await db.prepare("SELECT * FROM sources").all()).results).includes("TopSecret1"));
  const { reading } = await display();
  assert.deepEqual([reading.mgdl, reading.mmol, reading.trend, reading.delta], [126, 7, "FortyFiveUp", 9]);
});

test("Dexcom is asked only when due, once for many displays, and signs in again when needed", async () => {
  await due();
  calls = [];
  await Promise.all([display(), display(), display()]);
  assert.equal(calls.length, 1);
  await display();
  assert.equal(calls.length, 1);
  await due();
  fake.dexcom = "expired";
  calls = [];
  assert.equal((await display()).error, null);
  assert.equal(calls.length, 4);
});

test("an outage keeps the last reading, a wrong password stops the asking", async () => {
  await due();
  fake.dexcom = "html";
  let d = await display();
  assert.equal(d.error, "unreachable");
  assert.equal(d.reading.mgdl, 126);
  await due();
  fake.dexcom = "bad";
  await db.prepare("UPDATE sources SET last_error = NULL").run();
  d = await display();
  assert.equal(d.error, "bad_login");
  const { next_poll } = await db.prepare("SELECT next_poll FROM sources").first();
  assert.ok(next_poll > Date.now() + 25 * 60_000);
  fake.dexcom = "ok";
});

test("LibreLinkUp: region, new version, account id and the choice of person", async () => {
  const { data } = await call("/api/admin/sources", { method: "POST", body: { type: "libre", username: "a@b.cz", password: "pw" } });
  assert.ok(data.id, JSON.stringify(data));
  let s = (await state()).sources[1];
  assert.deepEqual([s.mgdl, s.patients.length], [90, 2]);
  assert.notEqual((await state()).displays[0].sourceId, s.id);
  const put = await call(`/api/admin/sources/${s.id}`, { method: "PUT", body: { username: "a@b.cz", password: "", patientId: "p2" } });
  assert.equal(put.status, 200, JSON.stringify(put.data));
  await show(s.id);
  const d = await display();
  assert.deepEqual([d.reading.mgdl, d.reading.trend], [250, "FortyFiveDown"]);
  const rows = (await db.prepare("SELECT mgdl FROM readings WHERE source_id = ?").bind(s.id).all()).results;
  assert.ok(rows.every((r) => r.mgdl === 250), "readings of the first person must be gone");
});

test("xDrip uploads with its own secret", async () => {
  const { data } = await call("/api/admin/sources", { method: "POST", body: { type: "xdrip" } });
  const { secret } = (await state()).sources[2];
  const hash = createHash("sha1").update(secret).digest("hex");
  const now = Date.now();
  const send = (key, body) => call("/api/v1/entries", { method: "POST", auth: false, origin: null, headers: { "api-secret": key }, body });
  const entry = { type: "sgv", date: now - 1000, sgv: 206, direction: "SINGLE_DOWN", device: "xDrip" };
  assert.equal((await send("0".repeat(40), [entry])).status, 401);
  assert.equal((await send(hash, [entry, { ...entry, date: now + 9e6, sgv: 99 }, { type: "mbg", date: now, mbg: 1 }, { ...entry, date: now, sgv: 5 }])).status, 200);
  assert.equal((await call("/api/v1/experiments/test", { auth: false, headers: { "api-secret": hash } })).status, 200);
  assert.equal((await call("/api/v1/status.json", { auth: false, headers: { "api-secret": hash } })).data.status, "ok");
  assert.equal((await call("/api/v1/devicestatus", { method: "POST", auth: false, origin: null, headers: { "api-secret": hash }, body: {} })).status, 200);
  await show(data.id);
  const d = await display();
  assert.deepEqual([d.reading.mgdl, d.reading.mmol, d.reading.trend], [206, 11.4, "SingleDown"]);
  await call(`/api/admin/sources/${data.id}`, { method: "PUT", body: { newSecret: true } });
  assert.equal((await send(hash, [entry])).status, 401);
});

test("settings are checked, and removing the source never shows another one", async () => {
  const put = (body) => call("/api/admin/displays/main", { method: "PUT", body });
  assert.equal((await put({ low: 120, high: 110 })).data.error, "bad_limits");
  assert.equal((await put({ units: "mgdl", colorLow: "red;}", showGraph: true, extra: 1 })).status, 200);
  const data = (await state()).displays[0].settings;
  assert.deepEqual([data.units, data.colorLow, data.showGraph, data.extra], ["mgdl", "#ff4d4d", true, undefined]);
  assert.equal((await display()).history.length, 1);
  const id = (await state()).displays[0].sourceId;
  await call(`/api/admin/sources/${id}`, { method: "DELETE" });
  assert.equal((await display()).error, "no_source");
});

test("a new display address stops the old one, a new password signs out other devices", async () => {
  await call("/api/admin/displays/main/link", { method: "POST" });
  assert.equal((await call(`/api/display/${token}`)).status, 404);
  const res = await call("/api/auth/password", { method: "POST", body: { oldKey: KEY, salt: SALT, key: "e".repeat(64) } });
  assert.equal(res.status, 200);
  assert.equal((await call("/api/admin/state")).status, 401);
  cookie = res.headers.get("set-cookie").split(";")[0];
  assert.equal((await call("/api/admin/state")).status, 200);
  assert.equal((await call("/d/whatever")).data, "page /display");
  const app = await call("/d/what-ever_1/manifest.json", { auth: false });
  assert.equal(app.headers.get("content-type"), "application/manifest+json");
  assert.deepEqual([app.data.start_url, app.data.display], ["/d/what-ever_1", "fullscreen"]);
  assert.match((await call("/")).headers.get("content-security-policy"), /default-src 'none'/);
});

test("each display has its own address, look and source", async () => {
  const before = await state();
  const [dexcom, libre] = before.sources;
  const { data } = await call("/api/admin/displays", { method: "POST", body: { name: "Dílna", copyFrom: "main" } });
  await call(`/api/admin/displays/${data.id}`, { method: "PUT", body: { sourceId: libre.id, units: "mmol", low: 90 } });
  await show(dexcom.id);
  const [main, shop] = (await state()).displays;
  assert.deepEqual([shop.name, shop.sourceId, shop.settings.units, shop.settings.low], ["Dílna", libre.id, "mmol", 90]);
  assert.deepEqual([main.settings.units, main.settings.low], ["mgdl", 70]);
  const get = async (d) => (await call(d.url.replace(ORIGIN + "/d/", "/api/display/"), { auth: false })).data;
  assert.deepEqual([(await get(main)).reading.mgdl, (await get(shop)).reading.mgdl], [126, 250]);

  assert.equal((await call(`/api/admin/displays/${data.id}`, { method: "PUT", body: { sourceId: "nope" } })).status, 404);
  await call(`/api/admin/sources/${libre.id}`, { method: "DELETE" });
  assert.equal((await get(shop)).error, "no_source");
  assert.equal((await get(main)).reading.mgdl, 126);
  assert.equal((await call(`/api/admin/displays/${data.id}`, { method: "DELETE" })).status, 200);
  assert.equal((await get(shop)).error, "bad_link");
  assert.equal((await call("/api/admin/displays/main", { method: "DELETE" })).data.error, "last_display");
});

test("an update from version 1.0 keeps the address, the look and the source", async () => {
  const old = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: bundle, compatibilityDate: "2026-05-01", d1Databases: ["DB"], bindings: { APP_SECRET: "x".repeat(40) },
  }));
  const odb = await old.getD1Database("DB");
  await odb.batch([
    "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    "CREATE TABLE sources (id TEXT PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL, login TEXT NOT NULL, upload_hash TEXT UNIQUE, next_poll INTEGER NOT NULL DEFAULT 0, last_error TEXT, created INTEGER NOT NULL)",
    "CREATE TABLE readings (source_id TEXT NOT NULL, ts INTEGER NOT NULL, mgdl INTEGER NOT NULL, trend TEXT, PRIMARY KEY (source_id, ts)) WITHOUT ROWID",
    `INSERT INTO settings VALUES ('auth', '{"salt":"s","hash":"h"}'), ('display_token', '"oldtoken"'), ('active', '"src1"'), ('display', '{"units":"mgdl","showGraph":true}')`,
    "INSERT INTO sources VALUES ('src1', 'xdrip', 'xDrip', '00', 'hash', 0, NULL, 1)",
    `INSERT INTO readings VALUES ('src1', ${Date.now() - 60000}, 101, 'Flat')`,
  ].map((sql) => odb.prepare(sql)));
  const res = await (await old.dispatchFetch(ORIGIN + "/api/display/oldtoken")).json();
  assert.deepEqual([res.reading.mgdl, res.settings.units, res.settings.showGraph, res.settings.low], [101, "mgdl", true, 70]);
  assert.deepEqual((await odb.prepare("SELECT key FROM settings").all()).results, [{ key: "auth" }]);
  await old.dispose();
});
