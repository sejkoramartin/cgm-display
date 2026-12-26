// Dexcom Share: the service behind the Dexcom Follow app. Unofficial.
// Works with the login of the person wearing the sensor, not of a follower.
import { AppError, MIN, fetchJson } from "./util.js";

const APP_ID = "d89443d2-327c-4a6f-89e5-496bbb0317db";
const REGIONS = {
  ous: { url: "https://shareous1.dexcom.com", app: APP_ID },
  us: { url: "https://share2.dexcom.com", app: APP_ID },
  jp: { url: "https://share.dexcom.jp", app: "d8665ade-9673-4e27-9ff6-92db4ce13d13" },
};
const NULL_ID = "00000000-0000-0000-0000-000000000000";
const isId = (v) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v || "");
const EXPIRED = ["SessionIdNotFound", "SessionNotValid"];

async function call(login, endpoint, params, body = {}) {
  const region = REGIONS[login.region] || REGIONS.ous;
  const { status, data } = await fetchJson(
    `${region.url}/ShareWebServices/Services/${endpoint}?${new URLSearchParams(params)}`,
    {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "user-agent": "Dexcom Share/3.0.2.11" },
      body: JSON.stringify(body),
    },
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
  const accountId = isId(username)
    ? username
    : await call(login, "General/AuthenticatePublisherAccount", {}, { accountName: username, password, applicationId });
  if (!isId(accountId) || accountId === NULL_ID) throw new AppError("bad_login", 422);
  const session = await call(login, "General/LoginPublisherAccountById", {}, { accountId, password, applicationId });
  if (!isId(session) || session === NULL_ID) throw new AppError("bad_login", 422);
  return { ...login, session };
}

const read = (login) =>
  call(login, "Publisher/ReadPublisherLatestGlucoseValues", { sessionId: login.session, minutes: 1440, maxCount: 150 });

export async function pollDexcom(login) {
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
    trend: r.Trend,
  }));
  return { login, readings };
}

/** A new value comes every 5 minutes. When it is late, ask every minute. */
export const nextDexcomPoll = (latestTs, now) => Math.max(now + MIN, (latestTs || 0) + 5 * MIN + 10_000);
