// LibreLinkUp: the service behind the LibreLinkUp follower app. Unofficial.
import { AppError, MIN, digestHex, fetchJson } from "./util.js";

const DEFAULT_VERSION = "4.16.0";
// Libre knows five arrows: falling fast, falling, steady, rising, rising fast.
const TRENDS = { 1: "SingleDown", 2: "FortyFiveDown", 3: "Flat", 4: "FortyFiveUp", 5: "SingleUp" };

async function call(login, path, body) {
  const version = login.version || DEFAULT_VERSION;
  const headers = {
    "content-type": "application/json",
    accept: "application/json",
    "cache-control": "no-cache",
    product: "llu.android",
    version,
    // Without a user agent Abbott's firewall answers 403 with an HTML page.
    "user-agent": `LibreLinkUp/${version} (Android)`,
  };
  if (login.session) {
    headers.authorization = `Bearer ${login.session.token}`;
    headers["account-id"] = login.session.accountHash;
  }
  const host = login.host ? `api-${login.host}` : "api";
  const { status, data } = await fetchJson(`https://${host}.libreview.io/llu/${path}`, {
    method: body ? "POST" : "GET",
    headers,
    body: body && JSON.stringify(body),
  });
  // Abbott sometimes raises the lowest accepted app version and tells us which.
  const wanted = data?.data?.minimumVersion;
  if (data?.status === 920 && /^\d+\.\d+\.\d+$/.test(wanted || "") && wanted !== version) {
    login.version = wanted;
    return call(login, path, body);
  }
  if (login.session && status === 401) throw new AppError("session_expired", 401);
  if (status === 429 || data?.status === 429) throw new AppError("account_locked", 422);
  return data;
}

async function signIn(login, hops = 0) {
  login.session = null;
  const res = await call(login, "auth/login", { email: login.username, password: login.password });
  if (res?.data?.redirect && /^[a-z0-9]{2,4}$/.test(res.data.region || "") && hops < 2) {
    login.host = res.data.region;
    return signIn(login, hops + 1);
  }
  if (res?.status === 2) throw new AppError("bad_login", 422);
  if (res?.status === 4 || res?.data?.step) throw new AppError("libre_terms", 422);
  const token = res?.data?.authTicket?.token;
  const userId = res?.data?.user?.id;
  if (!token || !userId) throw new AppError("unreachable", 502, `status ${res?.status}`);
  login.session = { token, accountHash: await digestHex("SHA-256", userId) };
}

async function readAll(login) {
  if (!login.session) await signIn(login);
  if (!login.patientId) {
    const list = (await call(login, "connections"))?.data;
    if (!Array.isArray(list)) throw new AppError("unreachable", 502);
    if (!list.length) throw new AppError("libre_no_patient", 422);
    login.patients = list.map((p) => ({ id: p.patientId, name: `${p.firstName || ""} ${p.lastName || ""}`.trim() }));
    login.patientId = login.patients[0].id;
  }
  return (await call(login, `connections/${encodeURIComponent(login.patientId)}/graph`))?.data;
}

export async function pollLibre(input) {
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
  const items = [...(data.graphData || []), data.connection.glucoseMeasurement].filter(Boolean);
  const readings = items.map((r) => ({
    // FactoryTimestamp is UTC, for example "8/9/2026 8:04:39 PM".
    ts: Date.parse(`${r.FactoryTimestamp} UTC`),
    mgdl: Number(r.ValueInMgPerDl),
    trend: TRENDS[r.TrendArrow],
  }));
  return { login, readings };
}

export const nextLibrePoll = (_latestTs, now) => now + MIN;
