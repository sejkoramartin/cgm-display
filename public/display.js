import { errorText, formatAge, formatValue, language, setLanguage, t } from "/i18n.js";

const $ = (id) => document.getElementById(id);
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
  const show = settings.showGraph && history.length > 1;
  graph.toggleAttribute("hidden", !show);
  $("screen").classList.toggle("graph", show);
  if (!show) return;
  const end = Date.now() + clockSkew;
  const start = end - settings.graphHours * 3600e3;
  const top = Math.max(settings.high + 40, ...history.map((h) => h[1] + 10));
  const bottom = Math.min(settings.low - 20, ...history.map((h) => h[1] - 10));
  const x = (ts) => (((ts - start) / (end - start)) * 1000).toFixed(1);
  const y = (v) => (((top - v) / (top - bottom)) * 300).toFixed(1);
  let line = "";
  history.forEach(([ts, v], i) => {
    // A gap longer than 20 minutes stays a gap.
    const gap = !i || ts - history[i - 1][0] > 20 * 60e3;
    line += `${gap ? "M" : "L"}${x(ts)} ${y(v)}`;
  });
  const [lastTs, lastV] = history.at(-1);
  graph.setAttribute("viewBox", "0 0 1000 300");
  graph.innerHTML =
    `<rect class="band" x="0" width="1000" y="${y(settings.high)}" height="${(y(settings.low) - y(settings.high)).toFixed(1)}"/>` +
    `<path class="line" d="${line}"/><path class="dot" stroke="${colorOf(lastV)}" d="M${x(lastTs)} ${y(lastV)}h.01"/>`;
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
  $("clock").hidden = !settings.showClock;
  $("clock").textContent = new Date(now).toLocaleTimeString(language(), { hour: "2-digit", minute: "2-digit" });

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
  height += parseFloat(getComputedStyle(screen).rowGap) * screen.querySelectorAll(":scope > :not([hidden])").length;
  const width = Math.max($("reading").offsetWidth, $("clock").offsetWidth);
  const scale = Math.min((innerWidth * 0.93) / width, (innerHeight * 0.95 - fixed) / height);
  screen.style.setProperty("--u", Math.max(20, probe * scale) + "px");
}
addEventListener("resize", render);

const errorText2 = (code) => (code === "offline" ? t("offline") : errorText(code));

async function refresh() {
  try {
    const res = await fetch(`/api/display/${encodeURIComponent(token)}`, { cache: "no-store", signal: AbortSignal.timeout(25000) });
    const body = await res.json();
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
document.addEventListener("click", keepAwake);

setLanguage();
render();
keepAwake();
(async function loop() {
  await refresh();
  setTimeout(loop, 30000);
})();
setInterval(render, 5000);
setInterval(shift, 60000);
setInterval(() => location.reload(), 24 * 3600e3); // picks up a new version once a day
