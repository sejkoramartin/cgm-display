export const MIN = 60_000;

/** Error with a short code that the web UI translates. */
export class AppError extends Error {
  constructor(code, status = 400, detail = "") {
    super(detail || code);
    this.code = code;
    this.status = status;
  }
}

export const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

export async function readJson(request, limit = 1_000_000) {
  if (Number(request.headers.get("content-length") || 0) > limit) throw new AppError("too_large", 413);
  const text = await request.text();
  if (text.length > limit) throw new AppError("too_large", 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError("bad_request", 400);
  }
}

const enc = new TextEncoder();
export const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const digestHex = async (algo, text) => toHex(await crypto.subtle.digest(algo, enc.encode(text)));

export function randomToken(length = 24) {
  // Letters and digits without look-alikes. 32 characters, so no modulo bias.
  const abc = "abcdefghijkmnpqrstuvwxyz23456789";
  return [...crypto.getRandomValues(new Uint8Array(length))].map((b) => abc[b % 32]).join("");
}

export function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export const secretReady = (env) => typeof env.APP_SECRET === "string" && env.APP_SECRET.trim().length >= 32;

async function aesKey(env) {
  if (!secretReady(env)) throw new AppError("no_app_secret", 503);
  const raw = await crypto.subtle.digest("SHA-256", enc.encode("cgm-display:" + env.APP_SECRET.trim()));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function seal(env, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(env), enc.encode(JSON.stringify(value)));
  return toHex(iv) + toHex(data);
}

export async function unseal(env, hex) {
  const key = await aesKey(env);
  const bytes = new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    // APP_SECRET was changed: the saved login can't be read any more.
    throw new AppError("reenter_login", 409);
  }
}

/** POST/GET that always gives { status, data }, or throws "unreachable". */
export async function fetchJson(url, init) {
  let resp, text;
  try {
    resp = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    text = await resp.text();
  } catch {
    throw new AppError("unreachable", 502);
  }
  try {
    return { status: resp.status, data: JSON.parse(text) };
  } catch {
    throw new AppError("unreachable", 502, `HTTP ${resp.status}, not JSON`);
  }
}
