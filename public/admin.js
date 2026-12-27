import { errorText, formatAge, formatValue, setLanguage, t, toUnits } from "/i18n.js";
import { qrSvg } from "/qr.js";

const app = document.getElementById("app");
let salt = null;
let state = null;
let tab = "display";
let open = null; // source being edited, "new", "new:dexcom", or "new-display"
let displayId = null; // display being set up

/** h("p", {class: "x"}, "text"): builds elements without ever parsing HTML. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "value" || key === "checked") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

async function api(path, method = "GET", body) {
  let res, data;
  try {
    res = await fetch("/api/" + path, { method, headers: body && { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    data = await res.json();
  } catch {
    throw new Error(t("offline"));
  }
  if (res.ok) return data;
  if (data.error === "login") return start(), new Promise(() => {});
  throw new Error(errorText(data.error));
}

let toastTimer;
function toast(message) {
  const el = document.getElementById("toast");
  el.textContent = message;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 2500);
}

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const newSalt = () => toHex(crypto.getRandomValues(new Uint8Array(16)));
async function deriveKey(password, saltHex) {
  const raw = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  const bytes = new Uint8Array(saltHex.match(/../g).map((x) => parseInt(x, 16)));
  return toHex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: bytes, iterations: 600000 }, raw, 256));
}

const field = (label, props, hint) =>
  h("label", { class: "field" }, label, h("input", { autocapitalize: "off", spellcheck: "false", ...props }), hint && h("small", {}, hint));
const select = (label, name, value, options) =>
  h("label", { class: "field" }, label, h("select", { name }, options.map(([v, text]) => h("option", { value: v, selected: String(v) === String(value) }, text))));

/** Form with an error line. The button is off while the request runs. */
function form(children, buttonText, onSubmit, extra = []) {
  const error = h("p", { class: "error", role: "alert", hidden: true });
  const button = h("button", { class: "main", type: "submit" }, buttonText);
  return h("form", {
    onsubmit: async (event) => {
      event.preventDefault();
      error.hidden = true;
      button.disabled = true;
      button.textContent = t("working");
      try {
        await onSubmit(Object.fromEntries(new FormData(event.target)), event.target);
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
      }
      button.disabled = false;
      button.textContent = buttonText;
    },
  }, children, error, h("div", { class: "row end" }, button, extra));
}

function copyLine(value, label) {
  // Always shown whole, because some people type it into the phone by hand.
  const text = h("code", { "aria-label": label }, value);
  return h("div", { class: "copy" }, text, h("button", {
    type: "button",
    onclick: async () => {
      getSelection().selectAllChildren(text);
      try { await navigator.clipboard.writeText(value); } catch { document.execCommand("copy"); }
      toast(t("copied"));
    },
  }, t("copy")));
}

/** QR code to scan with the phone. An address too long for it shows none. */
function qrCode(value) {
  const svg = qrSvg(value);
  if (!svg) return null;
  const image = h("div", { class: "qr-image", role: "img", "aria-label": "QR" });
  image.innerHTML = svg; // made of numbers only, see qr.js
  return h("div", { class: "qr" }, image, h("p", {}, t("qr_hint")));
}

function checkNew(password, again) {
  if (password.length < 8) throw new Error(t("short"));
  if (password !== again) throw new Error(t("mismatch"));
}

// --- Password screens ---

function gate(setup) {
  app.className = "gate";
  const fields = setup
    ? [
        field(t("password"), { type: "password", name: "password", autocomplete: "new-password", required: true, autofocus: true }, t("password_hint")),
        field(t("password_again"), { type: "password", name: "again", autocomplete: "new-password", required: true }),
      ]
    : [field(t("password"), { type: "password", name: "password", autocomplete: "current-password", required: true, autofocus: true })];
  app.replaceChildren(
    h("h1", {}, t(setup ? "setup_title" : "login_title")),
    setup ? h("p", {}, t("setup_lead")) : "",
    h("div", { class: "card" }, form(fields, t(setup ? "save_password" : "sign_in"), async ({ password, again }) => {
      if (setup) {
        checkNew(password, again);
        const fresh = newSalt();
        await api("auth/setup", "POST", { salt: fresh, key: await deriveKey(password, fresh) });
        salt = fresh;
      } else await api("auth/login", "POST", { key: await deriveKey(password, salt) });
      await load();
    })),
  );
  app.querySelector("input").focus();
}

// --- Settings ---

const current = () => state.displays.find((d) => d.id === displayId) || state.displays[0];
const nameOf = (display) => display.name || t("main_display");

function newDisplayForm() {
  return h("section", { class: "card" }, h("h2", {}, t("new_display")), h("p", {}, t("new_display_lead")),
    form([field(t("display_name"), { name: "name", required: true, maxlength: 40, placeholder: t("name_example") })], t("add_display"), async ({ name }) => {
      const { id } = await api("admin/displays", "POST", { name, copyFrom: current().id });
      displayId = id;
      open = null;
      await load();
    }, [h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel"))]));
}

function displayTab() {
  if (open === "new-display") return [newDisplayForm()];
  const display = current();
  const s = display.settings;
  const mmol = s.units === "mmol";
  const step = mmol ? 0.1 : 1;
  const check = (name, label) => h("label", { class: "check" }, label, h("input", { type: "checkbox", name, checked: s[name] }));
  const color = (name, label) => h("label", {}, h("input", { type: "color", name, value: s[name] }), label);
  const many = state.displays.length > 1;
  return [
    h("div", { class: "row chooser", role: "group", "aria-label": t("choose_display") },
      many ? state.displays.map((d) => h("button", {
        type: "button", "aria-pressed": String(d.id === display.id), onclick: () => ((displayId = d.id), render()),
      }, nameOf(d))) : "",
      h("button", { type: "button", onclick: () => ((open = "new-display"), render()) }, "+ " + t("add_display"))),
    h("section", { class: "card" },
      h("h2", {}, many ? `${t("link_title")}: ${nameOf(display)}` : t("link_title")), h("p", {}, t("link_lead")),
      copyLine(display.url, t("link_title")),
      qrCode(display.url),
      h("div", { class: "row" },
        h("a", { class: "button", href: display.url, target: "_blank", rel: "noopener" }, t("open")),
        h("button", {
          type: "button",
          onclick: act(async () => {
            if (!confirm(t("new_link_ask"))) return;
            await api(`admin/displays/${display.id}/link`, "POST");
            await load();
          }),
        }, t("new_link")),
        many ? h("button", {
          type: "button", class: "danger",
          onclick: act(async () => {
            if (!confirm(t("remove_display_ask", { name: nameOf(display) }))) return;
            await api(`admin/displays/${display.id}`, "DELETE");
            displayId = null;
            await load();
          }),
        }, t("remove_display")) : "")),
    h("section", { class: "card" },
      h("h2", {}, t("look_title")),
      form([
        many ? field(t("display_name"), { name: "name", value: nameOf(display), required: true, maxlength: 40 }) : "",
        state.sources.length ? select(t("display_source"), "sourceId", display.sourceId ?? "",
          [...(display.sourceId ? [] : [["", t("no_source_option")]]), ...state.sources.map((x) => [x.id, x.name])]) : "",
        h("div", { class: "grid" },
          select(t("units"), "units", s.units, [["mmol", "mmol/l"], ["mgdl", "mg/dl"]]),
          select(t("language"), "language", s.language, [["cs", "Čeština"], ["en", "English"]]),
          field(`${t("low")} (${mmol ? "mmol/l" : "mg/dl"})`, { type: "number", name: "low", step, value: toUnits(s.low, s.units), required: true, inputmode: "decimal" }),
          field(`${t("high")} (${mmol ? "mmol/l" : "mg/dl"})`, { type: "number", name: "high", step, value: toUnits(s.high, s.units), required: true, inputmode: "decimal" }),
          field(`${t("stale")} (${t("minutes")})`, { type: "number", name: "staleMinutes", min: 6, max: 60, value: s.staleMinutes, required: true, inputmode: "numeric" }),
          select(t("graph_hours"), "graphHours", s.graphHours, [3, 6, 12].map((n) => [n, `${n} ${t("hours")}`]))),
        h("strong", {}, t("colors")),
        h("div", { class: "colors" }, color("colorLow", t("color_low")), color("colorOk", t("color_ok")), color("colorHigh", t("color_high"))),
        check("showTrend", t("show_trend")), check("showDelta", t("show_delta")), check("showAge", t("show_age")),
        check("showClock", t("show_clock")), check("showGraph", t("show_graph")),
        many ? check("showName", t("show_name")) : "",
      ], t("save"), async (v, el) => {
        // The two limits were typed in the units shown, so convert by those.
        const limit = (text, old) => (Number(text) === toUnits(old, s.units) ? old : mmol ? Number(text) * 18.0182 : Number(text));
        const body = { ...v, low: limit(v.low, s.low), high: limit(v.high, s.high) };
        for (const box of el.querySelectorAll("[type=checkbox]")) body[box.name] = box.checked;
        await api(`admin/displays/${display.id}`, "PUT", body);
        toast(t("saved"));
        await load();
      })),
  ];
}

const act = (fn) => async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try { await fn(); } catch (err) { toast(err.message); }
  button.disabled = false;
};

function loginForm(type, source) {
  const cancel = h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel"));
  const fields = [
    h("p", {}, t("help_" + type)),
    field(t("name"), { name: "name", value: source?.name ?? { dexcom: "Dexcom", libre: "LibreLinkUp", xdrip: "xDrip" }[type], maxlength: 40 }),
  ];
  if (type !== "xdrip") {
    fields.push(
      field(t("user_" + type), { name: "username", value: source?.username ?? "", required: true, autocomplete: "off" }),
      field(t("password"), { name: "password", type: "password", required: !source, autocomplete: "off", placeholder: source ? t("keep_password") : undefined }));
    if (type === "dexcom") fields.push(select(t("region"), "region", source?.region ?? "ous", ["ous", "us", "jp"].map((r) => [r, t(r)])));
    if (source?.patients?.length > 1) fields.push(select(t("patient"), "patientId", source.patientId, source.patients.map((p) => [p.id, p.name || p.id])));
  }
  return form(fields, source ? t("save") : t(type === "xdrip" ? "create" : "connect"), async (v) => {
    // The old patient belongs to the old account only.
    if (source && v.username !== source.username) delete v.patientId;
    if (source) await api(`admin/sources/${source.id}`, "PUT", v);
    else await api("admin/sources", "POST", { ...v, type });
    open = null;
    toast(t("saved"));
    await load();
  }, [cancel]);
}

function xdripHelp(source) {
  const host = new URL(state.origin);
  return [
    h("h3", {}, t("xp_android")), h("p", {}, t("xp_android_how")),
    copyLine(`${host.protocol}//${source.secret}@${host.host}/api/v1/`, "Base URL"),
    h("h3", {}, t("xp_ios")), h("p", {}, t("xp_ios_how")),
    copyLine(state.origin, t("url")), copyLine(source.secret, t("secret")),
    h("button", {
      type: "button",
      onclick: act(async () => {
        if (!confirm(t("new_secret_ask"))) return;
        await api(`admin/sources/${source.id}`, "PUT", { newSecret: true });
        await load();
      }),
    }, t("new_secret")),
  ];
}

function sourceCard(source) {
  if (open === source.id) return h("section", { class: "card" }, h("h2", {}, source.name), loginForm(source.type, source), source.type === "xdrip" && source.secret ? xdripHelp(source) : "");
  const status = source.ts
    ? `${t("last")}: ${formatValue(source.mgdl, state.displays[0].settings.units)}, ${formatAge(state.now - source.ts)}`
    : t("none_yet");
  const only = state.displays.length === 1;
  const shown = state.displays.filter((d) => d.sourceId === source.id);
  return h("section", { class: "card source" },
    h("h2", {}, source.name, h("span", { class: "badges" }, shown.map((d) => h("span", { class: "badge" }, only ? t("on_display") : nameOf(d))))),
    h("p", {}, status),
    source.error ? h("p", { class: "error" }, errorText(source.error)) : "",
    source.type === "xdrip" && !source.ts && source.secret ? xdripHelp(source) : "",
    h("div", { class: "row end" },
      only && !shown.length ? h("button", { type: "button", class: "main", onclick: act(async () => { await api(`admin/displays/${state.displays[0].id}`, "PUT", { sourceId: source.id }); await load(); }) }, t("activate")) : "",
      h("button", { type: "button", onclick: () => ((open = source.id), render()) }, t("edit")),
      h("button", {
        type: "button", class: "danger",
        onclick: act(async () => {
          if (!confirm(t("remove_ask", { name: source.name }))) return;
          await api(`admin/sources/${source.id}`, "DELETE");
          await load();
        }),
      }, t("remove"))));
}

function sourcesTab() {
  const parts = state.sources.map(sourceCard);
  if (open === "new" || (!open && !parts.length))
    parts.push(h("section", { class: "card" },
      parts.length ? "" : h("p", {}, t("no_sources")),
      h("h2", {}, t("pick")),
      [["dexcom", "Dexcom"], ["libre", "LibreLinkUp"], ["xdrip", "xDrip"]].map(([type, label]) =>
        h("button", { type: "button", class: "pick", onclick: () => ((open = "new:" + type), render()) }, label, h("span", {}, t(type + "_about")))),
      parts.length ? h("button", { type: "button", onclick: () => ((open = null), render()) }, t("cancel")) : ""));
  else if (open?.startsWith("new:")) parts.push(h("section", { class: "card" }, h("h2", {}, t("add")), loginForm(open.slice(4))));
  else if (!open) parts.push(h("button", { type: "button", onclick: () => ((open = "new"), render()) }, t("add")));
  return parts;
}

function securityTab() {
  return [
    h("section", { class: "card" }, h("h2", {}, t("change_password")), form([
      field(t("old_password"), { type: "password", name: "old", autocomplete: "current-password", required: true }),
      field(t("new_password"), { type: "password", name: "password", autocomplete: "new-password", required: true }, t("password_hint")),
      field(t("password_again"), { type: "password", name: "again", autocomplete: "new-password", required: true }),
    ], t("save_password"), async ({ old, password, again }, el) => {
      checkNew(password, again);
      const fresh = newSalt();
      await api("auth/password", "POST", { oldKey: await deriveKey(old, salt), salt: fresh, key: await deriveKey(password, fresh) });
      salt = fresh;
      el.reset();
      toast(t("password_changed"));
    })),
  ];
}

function render() {
  app.className = "";
  const tabs = { display: displayTab, sources: sourcesTab, security: securityTab };
  app.replaceChildren(
    h("header", {}, h("h1", {}, "CGM Display"), h("button", { type: "button", onclick: act(async () => { await api("auth/logout", "POST"); await start(); }) }, t("sign_out"))),
    h("nav", {}, Object.keys(tabs).map((name) => h("button", { type: "button", "aria-current": name === tab ? "page" : undefined, onclick: () => ((tab = name), (open = null), render()) }, t("tab_" + name)))),
    state.secretReady ? "" : h("section", { class: "card notice" }, h("h2", {}, t("no_app_secret_title")), h("p", {}, t("no_app_secret"))),
    ...tabs[tab](),
  );
}

async function load() {
  const first = !state;
  state = await api("admin/state");
  setLanguage(state.displays[0].settings.language);
  if (first && !state.sources.length) tab = "sources";
  render();
}

async function start() {
  state = null;
  open = null;
  tab = "display";
  try {
    const status = await api("auth/status");
    salt = status.salt;
    if (status.loggedIn) await load();
    else gate(status.setup);
  } catch (err) {
    app.replaceChildren(h("p", { class: "error" }, err.message));
  }
}

setLanguage();
start();
// Shows new readings while the source list is open, but never while someone types.
setInterval(() => {
  if (state && tab === "sources" && !open && state.sources.length && document.visibilityState === "visible") load().catch(() => {});
}, 20000);
