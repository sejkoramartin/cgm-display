import { AppError, MIN, digestHex, randomToken, seal, unseal } from "./util.js";
import { getSetting, saveReadings, setSetting } from "./db.js";
import { nextDexcomPoll, pollDexcom } from "./dexcom.js";
import { nextLibrePoll, pollLibre } from "./libre.js";

const CLOUD = {
  dexcom: { poll: pollDexcom, next: nextDexcomPoll },
  libre: { poll: pollLibre, next: nextLibrePoll },
};
// The person must fix these. Asking again too soon could lock the account.
const NEEDS_USER = ["bad_login", "account_locked", "libre_terms", "libre_no_patient", "reenter_login"];

const latestTs = async (db, id) =>
  (await db.prepare("SELECT MAX(ts) AS ts FROM readings WHERE source_id = ?").bind(id).first())?.ts || 0;

/** Asks Dexcom or Libre for new data, but only when it is due. Never throws. */
export async function refreshSource(env, source) {
  const cloud = CLOUD[source.type];
  const now = Date.now();
  if (!cloud || source.next_poll > now) return;
  // Whoever moves next_poll first does the work, so two displays never ask twice.
  const lease = await env.DB.prepare("UPDATE sources SET next_poll = ? WHERE id = ? AND next_poll = ?")
    .bind(now + MIN, source.id, source.next_poll)
    .run();
  if (!lease.meta.changes) return;
  try {
    const old = await unseal(env, source.login);
    const { login, readings } = await cloud.poll(old);
    await saveReadings(env.DB, source.id, readings);
    const blob = JSON.stringify(login) === JSON.stringify(old) ? source.login : await seal(env, login);
    // "login = old" keeps a change made in the settings meanwhile.
    await env.DB.prepare("UPDATE sources SET login = ?, next_poll = ?, last_error = NULL WHERE id = ? AND login = ?")
      .bind(blob, cloud.next(await latestTs(env.DB, source.id), now), source.id, source.login)
      .run();
  } catch (err) {
    const code = err.code || "server";
    if (!err.code) console.error("poll failed", source.type, err);
    await env.DB.prepare("UPDATE sources SET next_poll = ?, last_error = ? WHERE id = ? AND login = ?")
      .bind(now + (NEEDS_USER.includes(code) ? 30 * MIN : MIN), code, source.id, source.login)
      .run();
  }
}

export const getSource = (db, id) => db.prepare("SELECT * FROM sources WHERE id = ?").bind(id).first();

/** List for the settings page. Passwords never leave the Worker. */
export async function listSources(env) {
  const active = await getSetting(env.DB, "active");
  const { results } = await env.DB.prepare(
    `SELECT s.*, r.ts, r.mgdl FROM sources s
     LEFT JOIN readings r ON r.source_id = s.id AND r.ts = (SELECT MAX(ts) FROM readings WHERE source_id = s.id)
     ORDER BY s.created`,
  ).all();
  return Promise.all(
    results.map(async (s) => {
      const out = { id: s.id, type: s.type, name: s.name, active: s.id === active, error: s.last_error, ts: s.ts, mgdl: s.mgdl };
      try {
        const login = await unseal(env, s.login);
        if (s.type === "xdrip") out.secret = login.secret;
        else Object.assign(out, { username: login.username, region: login.region, patientId: login.patientId, patients: login.patients });
      } catch (err) {
        out.error = err.code || "server";
      }
      return out;
    }),
  );
}

const text = (value, max) => (typeof value === "string" ? value.trim().slice(0, max) : "");

function readLogin(type, input, old) {
  const username = text(input.username, 200) || old?.username;
  // Passwords are not trimmed: a space can belong to them.
  const password = (typeof input.password === "string" && input.password.slice(0, 200)) || old?.password;
  if (!username || !password) throw new AppError("missing_login");
  if (type === "dexcom") return { username, password, region: ["ous", "us", "jp"].includes(input.region) ? input.region : old?.region || "ous" };
  const sameUser = username === old?.username;
  return { username, password, patientId: text(input.patientId, 80) || (sameUser ? old?.patientId : undefined), patients: sameUser ? old?.patients : undefined };
}

const newUpload = async () => {
  const secret = randomToken(24);
  return { secret, hash: await digestHex("SHA-1", secret) };
};

const names = { dexcom: "Dexcom", libre: "LibreLinkUp", xdrip: "xDrip" };

/** Signs in first and saves only a login that works. */
export async function addSource(env, input) {
  const { type } = input;
  if (!names[type]) throw new AppError("bad_request");
  const id = randomToken(12);
  const name = text(input.name, 40) || names[type];
  const insert = (login, hash, nextPoll) =>
    env.DB.prepare("INSERT INTO sources (id, type, name, login, upload_hash, next_poll, created) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, type, name, login, hash, nextPoll, Date.now())
      .run();
  if (type === "xdrip") {
    const { secret, hash } = await newUpload();
    await insert(await seal(env, { secret }), hash, 0);
  } else {
    const wanted = readLogin(type, input);
    await seal(env, {}); // fail early when APP_SECRET is missing
    const { login, readings } = await CLOUD[type].poll(wanted);
    await insert(await seal(env, login), null, Date.now() + MIN);
    await saveReadings(env.DB, id, readings);
  }
  if (!(await getSetting(env.DB, "active"))) await setSetting(env.DB, "active", id);
  return id;
}

export async function editSource(env, id, input) {
  const source = await getSource(env.DB, id);
  if (!source) throw new AppError("not_found", 404);
  const name = text(input.name, 40) || source.name;
  if (source.type === "xdrip") {
    if (!input.newSecret) return env.DB.prepare("UPDATE sources SET name = ? WHERE id = ?").bind(name, id).run();
    const { secret, hash } = await newUpload();
    return env.DB.prepare("UPDATE sources SET name = ?, login = ?, upload_hash = ?, last_error = NULL WHERE id = ?")
      .bind(name, await seal(env, { secret }), hash, id)
      .run();
  }
  const old = await unseal(env, source.login).catch(() => undefined);
  const wanted = readLogin(source.type, input, old);
  const { login, readings } = await CLOUD[source.type].poll(wanted);
  const samePerson = old && old.username === login.username && old.patientId === login.patientId && old.region === login.region;
  // Never mix the readings of two people in one graph.
  if (!samePerson) await env.DB.prepare("DELETE FROM readings WHERE source_id = ?").bind(id).run();
  await env.DB.prepare("UPDATE sources SET name = ?, login = ?, last_error = NULL, next_poll = ? WHERE id = ?")
    .bind(name, await seal(env, login), Date.now() + MIN, id)
    .run();
  await saveReadings(env.DB, id, readings);
}

export async function removeSource(env, id) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM readings WHERE source_id = ?").bind(id),
    env.DB.prepare("DELETE FROM sources WHERE id = ?").bind(id),
  ]);
  // The display then says that no source is chosen. It never switches to another
  // source by itself, because that one can belong to a different person.
  if ((await getSetting(env.DB, "active")) === id) await setSetting(env.DB, "active", null);
}

export async function activateSource(env, id) {
  if (!(await getSource(env.DB, id))) throw new AppError("not_found", 404);
  await setSetting(env.DB, "active", id);
}
