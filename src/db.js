import { MIN } from "./util.js";

const SCHEMA = [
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
  "DELETE FROM settings WHERE key IN ('display', 'display_token') OR (key = 'active' AND EXISTS (SELECT 1 FROM displays))",
];

let ready;
export function ensureSchema(db) {
  ready ??= db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}

export async function getSetting(db, key) {
  const row = await db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  return row ? JSON.parse(row.value) : null;
}

export const setSetting = (db, key, value) =>
  db
    .prepare("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2")
    .bind(key, JSON.stringify(value))
    .run();

const KEEP_MS = 72 * 60 * MIN;

/** Keeps valid readings only. Repeated ones are ignored. Returns how many were valid. */
export async function saveReadings(db, sourceId, readings) {
  const now = Date.now();
  const valid = readings.filter(
    (r) =>
      Number.isFinite(r.mgdl) && r.mgdl >= 20 && r.mgdl <= 600 &&
      Number.isFinite(r.ts) && r.ts > now - KEEP_MS && r.ts < now + 5 * MIN,
  );
  if (!valid.length) return 0;
  const sql = db.prepare("INSERT OR IGNORE INTO readings (source_id, ts, mgdl, trend) VALUES (?, ?, ?, ?)");
  const batch = valid.slice(0, 300).map((r) => sql.bind(sourceId, Math.round(r.ts), Math.round(r.mgdl), r.trend || null));
  if (Math.random() < 0.02) batch.push(db.prepare("DELETE FROM readings WHERE ts < ?").bind(now - KEEP_MS));
  await db.batch(batch);
  return valid.length;
}

export const DEFAULTS = {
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
  language: "cs",
};

/** Takes only known fields with sane values. Limits are stored in mg/dL. */
export function cleanDisplaySettings(input, current) {
  const out = { ...current };
  const num = (key, min, max) => {
    const n = Number(input[key]);
    if (input[key] !== undefined && Number.isFinite(n) && n >= min && n <= max) out[key] = n;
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
