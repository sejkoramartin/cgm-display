// The display page has to run on old phones. "npm run build" turns this file into public/display.js
// for Chrome 49 and Safari 10. It converts new syntax, but not new functions, so avoid those here.
import { errorText, formatAge, formatValue, language, setLanguage, t } from "../public/i18n.js";

const $ = (id) => document.getElementById(id);
const show = (el, on) => (on ? el.removeAttribute("hidden") : el.setAttribute("hidden", ""));
const token = location.pathname.split("/")[2] || "";
// Degrees clockwise from an arrow that points right.
const TRENDS = { DoubleUp: [-90, 2], SingleUp: [-90, 1], FortyFiveUp: [-45, 1], Flat: [0, 1], FortyFiveDown: [45, 1], SingleDown: [90, 1], DoubleDown: [90, 2] };

let data = null;
let clockSkew = 0; // the old phone's clock can be wrong, so age uses server time
let failed = null;

function drawArrow(trend) {
  const [angle, count] = TRENDS[trend] || [];
  $("arrow").hidden = angle === undefined || !data.settings.showTrend;
  if (angle === undefined) return;
  $("arrow").innerHTML = `<svg viewBox="0 0 24 24"><path transform="rotate(${Number(angle)} 12 12)" d="M3 12h17M13 5l7 7-7 7"/></svg>`.repeat(count);
}

function drawGraph() {
  const { settings, history } = data;
  const graph = $("graph");
  const visible = settings.showGraph && history.length > 1;
  show(graph, visible);
  $("screen").classList.toggle("graph", visible);
  if (!visible) return;

  // Drawn in real pixels, so that text and dots keep their shape on every screen.
  const width = graph.clientWidth;
  const height = graph.clientHeight;
  const font = Math.max(11, Math.min(24, height * 0.13));
  const left = font * 2.4;
  const right = width - font * 0.9;
  const bottom = height - font * 0.8;
  const { low, high, colorLow, colorOk, colorHigh } = settings;
  const end = Date.now() + clockSkew;
  const start = end - settings.graphHours * 3600e3;
  const values = history.map((h) => h[1]);
  const max = Math.max(high + 25, ...values.map((v) => v + 8));
  const min = Math.min(low - 15, ...values.map((v) => v - 8));
  const x = (ts) => (left + ((ts - start) / (end - start)) * (right - left)).toFixed(1);
  const y = (v) => (((max - v) / (max - min)) * bottom).toFixed(1);

  let line = "";
  history.forEach(([ts, v], i) => {
    // A gap longer than 20 minutes stays a gap.
    const gap = !i || ts - history[i - 1][0] > 20 * 60e3;
    line += `${gap ? "M" : "L"}${x(Math.max(ts, start))} ${y(v)}`;
  });
  let ticks = "";
  for (let h = 0; h <= settings.graphHours; h++) ticks += `M${x(end - h * 3600e3)} ${bottom + font * 0.25}v${font * 0.4}`;
  const label = (v) => `<text x="${left - font * 0.45}" y="${y(v)}" dy=".35em" text-anchor="end">${formatValue(v, settings.units).replace(/[.,]0$/, "")}</text>`;
  const [lastTs, lastV] = history[history.length - 1];
  const stroke = Math.max(3.5, height * 0.024);

  graph.setAttribute("viewBox", `0 0 ${width} ${height}`);
  graph.style.fontSize = font + "px";
  // The gradient has sharp edges at both limits, so the line changes color exactly there.
  graph.innerHTML = `
    <defs><linearGradient id="zones" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${y(high)}" y2="${y(low)}">
      <stop offset="0" stop-color="${colorHigh}"/><stop offset="0" stop-color="${colorOk}"/>
      <stop offset="1" stop-color="${colorOk}"/><stop offset="1" stop-color="${colorLow}"/>
    </linearGradient></defs>
    <rect x="${left}" y="${y(high)}" width="${right - left}" height="${y(low) - y(high)}" fill="${colorOk}" opacity=".3"/>
    <path d="M${left} ${y(high)}H${right}M${left} ${y(low)}H${right}" stroke="${colorOk}" stroke-width="1.5" opacity=".75"/>
    ${label(high)}${label(low)}
    <text x="${left}" y="${font * 0.8}">${settings.graphHours} h</text>
    <path class="ticks" d="${ticks}"/>
    <path d="${line}" fill="none" stroke="url(#zones)" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${x(lastTs)}" cy="${y(lastV)}" r="${stroke * 2.9}" fill="${colorOf(lastV)}" opacity=".35"/>
    <circle cx="${x(lastTs)}" cy="${y(lastV)}" r="${stroke * 1.6}" fill="${colorOf(lastV)}" stroke="#fff" stroke-width="${stroke * 0.5}"/>`;
}

const colorOf = (mgdl) => {
  const s = data.settings;
  return mgdl < s.low ? s.colorLow : mgdl > s.high ? s.colorHigh : s.colorOk;
};

function render() {
  const now = Date.now() + clockSkew;
  const meta = [];
  let warn = false;
  if (!data) {
    $("value").textContent = "--";
    $("arrow").hidden = true;
    $("meta").textContent = failed ? errorText2(failed) : t("loading");
    fit();
    return;
  }
  const { settings, reading } = data;
  const head = [];
  if (settings.showName && data.name) head.push(data.name);
  if (settings.showClock) head.push(new Date(now).toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" }));
  $("clock").hidden = !head.length;
  $("clock").textContent = head.join(" · ");

  if (reading) {
    const old = now - reading.ts > settings.staleMinutes * 60e3;
    $("screen").classList.toggle("old", old);
    $("value").textContent = formatValue(reading.mgdl, settings.units);
    $("reading").style.setProperty("--color", colorOf(reading.mgdl));
    drawArrow(old ? null : reading.trend);
    if (settings.showDelta && !old && reading.delta !== null) {
      const sign = reading.delta > 0 ? "+" : reading.delta < 0 ? "−" : "±";
      meta.push(sign + formatValue(Math.abs(reading.delta), settings.units));
    }
    // An old reading always says so, even when its age is turned off.
    if (settings.showAge || old) meta.push(formatAge(now - reading.ts));
    if (old) meta.unshift(t("old_value"));
    warn = old;
  } else {
    $("value").textContent = "--";
    $("arrow").hidden = true;
  }
  const problem = failed || data.error;
  if (problem && (warn || !reading)) meta.push(errorText2(problem));
  $("meta").textContent = meta.join(" · ");
  $("meta").classList.toggle("warn", warn || !reading);
  fit();
}

/** Makes the reading as large as the screen allows, whatever its length. */
function fit() {
  const screen = $("screen");
  const probe = 100;
  screen.style.setProperty("--u", probe + "px");
  let height = 0;
  let fixed = 0;
  for (const el of screen.children) {
    if (el.id === "graph") fixed += el.getBoundingClientRect().height;
    else height += el.offsetHeight;
  }
  height += (parseFloat(getComputedStyle(screen).rowGap) || 0) * screen.querySelectorAll(":scope > :not([hidden])").length;
  const width = Math.max($("reading").offsetWidth, $("clock").offsetWidth);
  const scale = Math.min((innerWidth * 0.93) / width, (innerHeight * 0.95 - fixed) / height);
  screen.style.setProperty("--u", Math.max(20, probe * scale) + "px");
}
addEventListener("resize", () => {
  if (data) drawGraph();
  render();
});

const errorText2 = (code) => (code === "offline" ? t("offline") : errorText(code));

async function load() {
  const res = await fetch(`/api/display/${encodeURIComponent(token)}`, { cache: "no-store" });
  return [res, await res.json()];
}
const timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));

async function refresh() {
  try {
    const [res, body] = await Promise.race([load(), timeout(25000)]);
    if (!res.ok) {
      if (body.error === "bad_link") data = null;
      failed = body.error;
    } else {
      failed = null;
      data = body;
      clockSkew = body.now - Date.now();
      setLanguage(body.settings.language);
      drawGraph();
    }
  } catch {
    failed = "offline";
  }
  render();
}

// Moves the picture by a few pixels every minute, which protects OLED screens.
let step = 0;
function shift() {
  step++;
  $("screen").style.transform = `translate(${[0, 5, 8, 5, 0, -5, -8, -5][step % 8]}px, ${[0, 3, 0, -3][step % 4]}px)`;
}

const fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;

async function keepAwake() {
  try {
    if (document.visibilityState === "visible") await navigator.wakeLock?.request("screen");
  } catch {} // needs a tap first on some phones
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  keepAwake();
  refresh();
});
document.addEventListener("click", () => {
  keepAwake();
  // One tap hides the browser bar where the page was not installed as an app.
  if (fullscreen()) return;
  const page = document.documentElement;
  if (page.requestFullscreen) Promise.resolve(page.requestFullscreen({ navigationUI: "hide" })).catch(() => {});
  else if (page.webkitRequestFullscreen) page.webkitRequestFullscreen();
});
if (token) {
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = `/d/${encodeURIComponent(token)}/manifest.json`;
  document.head.appendChild(link);
}

setLanguage();
render();
keepAwake();
(async function loop() {
  await refresh();
  setTimeout(loop, 30000);
})();
setInterval(render, 5000);
setInterval(shift, 60000);
// Picks up a new version once a day. A reload would bring the browser bar back, so not after a tap.
setInterval(() => fullscreen() || location.reload(), 24 * 3600e3);
