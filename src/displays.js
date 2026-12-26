// Every display has its own address, look and glucose source.
import { AppError, randomToken } from "./util.js";
import { DEFAULTS, cleanDisplaySettings } from "./db.js";

const MAX = 20;
const unpack = (row) => row && { ...row, settings: { ...DEFAULTS, ...JSON.parse(row.settings) } };

const insert = (db, id, { name = "", settings = {}, sourceId = null }, created) =>
  db.prepare("INSERT OR IGNORE INTO displays (id, token, name, settings, source_id, created) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, randomToken(24), name, JSON.stringify(settings), sourceId, created)
    .run();

export async function listDisplays(db) {
  const read = async () => (await db.prepare("SELECT * FROM displays ORDER BY created, id").all()).results.map(unpack);
  const list = await read();
  if (list.length) return list;
  // The only source, if there is one, belongs on the first display.
  const { results } = await db.prepare("SELECT id FROM sources LIMIT 2").all();
  await insert(db, "main", { sourceId: results.length === 1 ? results[0].id : null }, 0);
  return read();
}

export const displayByToken = async (db, token) =>
  unpack(await db.prepare("SELECT * FROM displays WHERE token = ?").bind(token || "").first());

async function getDisplay(db, id) {
  const display = unpack(await db.prepare("SELECT * FROM displays WHERE id = ?").bind(id).first());
  if (!display) throw new AppError("not_found", 404);
  return display;
}

const cleanName = (value, old) => (typeof value === "string" ? value.trim().slice(0, 40) : old);

/** A new display starts as a copy of another one, with its own address. */
export async function addDisplay(db, input) {
  const list = await listDisplays(db);
  if (list.length >= MAX) throw new AppError("too_many_displays");
  const from = list.find((d) => d.id === input.copyFrom) || list[0];
  const id = randomToken(12);
  await insert(db, id, { name: cleanName(input.name, ""), settings: from.settings, sourceId: from.source_id }, Date.now());
  return id;
}

export async function editDisplay(db, id, input) {
  const old = await getDisplay(db, id);
  const settings = cleanDisplaySettings(input, old.settings);
  if (settings.low >= settings.high) throw new AppError("bad_limits");
  let sourceId = old.source_id;
  if (input.sourceId !== undefined) {
    sourceId = input.sourceId || null;
    if (sourceId && !(await db.prepare("SELECT 1 FROM sources WHERE id = ?").bind(sourceId).first())) throw new AppError("not_found", 404);
  }
  await db.prepare("UPDATE displays SET name = ?, settings = ?, source_id = ? WHERE id = ?")
    .bind(cleanName(input.name, old.name), JSON.stringify(settings), sourceId, id)
    .run();
}

export async function newDisplayLink(db, id) {
  await getDisplay(db, id);
  await db.prepare("UPDATE displays SET token = ? WHERE id = ?").bind(randomToken(24), id).run();
}

export async function removeDisplay(db, id) {
  await getDisplay(db, id);
  const res = await db.prepare("DELETE FROM displays WHERE id = ? AND (SELECT COUNT(*) FROM displays) > 1").bind(id).run();
  if (!res.meta.changes) throw new AppError("last_display");
}
