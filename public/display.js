// Generated file: change pages/display.js, then run "npm run build".
(() => {
  var __async = (__this, __arguments, generator) => {
    return new Promise((resolve, reject) => {
      var fulfilled = (value) => {
        try {
          step2(generator.next(value));
        } catch (e) {
          reject(e);
        }
      };
      var rejected = (value) => {
        try {
          step2(generator.throw(value));
        } catch (e) {
          reject(e);
        }
      };
      var step2 = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
      step2((generator = generator.apply(__this, __arguments)).next());
    });
  };

  // public/i18n.js
  var TEXTS = {
    cs: {
      setup_title: "Nastav si heslo",
      setup_lead: "Heslo chrání nastavení a uložené účty. Kdo ho nezná, nic nezmění.",
      login_title: "Přihlášení",
      password: "Heslo",
      password_again: "Heslo znovu",
      password_hint: "Aspoň 8 znaků. Delší heslo je lepší než krátký PIN.",
      save_password: "Uložit heslo",
      sign_in: "Přihlásit se",
      sign_out: "Odhlásit se",
      short: "Heslo musí mít aspoň 8 znaků.",
      mismatch: "Hesla se neshodují.",
      tab_display: "Displeje",
      tab_sources: "Zdroje",
      tab_security: "Zabezpečení",
      link_title: "Adresa displeje",
      qr_hint: "Namiř na kód fotoaparát telefonu a klepni na odkaz. Displej se otevře a nemusíš nic opisovat.",
      link_lead: "Otevři ji v telefonu, který bude viset na zdi. Heslo nepotřebuje, takže ji neukazuj nikomu, kdo nemá vidět tvou glykemii.",
      copy: "Kopírovat",
      copied: "Zkopírováno",
      open: "Otevřít",
      new_link: "Vytvořit novou adresu",
      new_link_ask: "Stará adresa hned přestane fungovat. Vytvořit novou?",
      look_title: "Co se zobrazí",
      units: "Jednotky",
      low: "Nízká pod",
      high: "Vysoká nad",
      stale: "Hodnota je stará po",
      minutes: "min",
      hours: "h",
      show_trend: "Šipka trendu",
      show_delta: "Změna za 5 minut",
      show_age: "Stáří hodnoty",
      show_clock: "Hodiny",
      show_graph: "Graf",
      show_name: "Název displeje nahoře",
      graph_hours: "Délka grafu",
      color_low: "Nízká",
      color_ok: "V cíli",
      color_high: "Vysoká",
      colors: "Barvy",
      language: "Jazyk",
      save: "Uložit",
      saved: "Uloženo",
      cancel: "Zrušit",
      edit: "Upravit",
      remove: "Odebrat",
      add: "Přidat zdroj",
      no_sources: "Zatím tu není žádný zdroj. Přidej ten, odkud máš glykemii.",
      on_display: "Na displeji",
      main_display: "Hlavní displej",
      add_display: "Přidat displej",
      new_display: "Nový displej",
      display_name: "Název displeje",
      display_source: "Zdroj glykemie",
      no_source_option: "Nevybraný",
      choose_display: "Který displej nastavuješ?",
      remove_display: "Odebrat displej",
      remove_display_ask: "Odebrat displej {name}? Jeho adresa hned přestane fungovat.",
      new_display_lead: "Každý displej má vlastní adresu, vzhled a zdroj. Nový začne jako kopie toho, který máš právě otevřený.",
      name_example: "třeba Ložnice nebo Dílna",
      err_last_display: "Aspoň jeden displej musí zůstat.",
      err_too_many_displays: "Víc než 20 displejů přidat nejde.",
      activate: "Zobrazit na displeji",
      remove_ask: "Odebrat zdroj {name} i s jeho hodnotami?",
      last: "Poslední hodnota",
      none_yet: "Zatím nepřišla žádná hodnota.",
      pick: "Odkud máš glykemii?",
      dexcom_about: "Účet Dexcom se zapnutým sdílením",
      libre_about: "FreeStyle Libre přes LibreLinkUp",
      xdrip_about: "xDrip+ pro Android nebo xDrip4iOS",
      name: "Název",
      user_dexcom: "Jméno, e-mail nebo telefon (+420…)",
      user_libre: "E-mail k LibreLinkUp",
      keep_password: "Nech prázdné, pokud se nemění",
      region: "Oblast účtu",
      ous: "Evropa a zbytek světa",
      us: "USA",
      jp: "Japonsko a část Asie",
      patient: "Koho sledovat",
      help_dexcom: "Zadej účet toho, kdo nosí senzor, ne účet sledujícího. V oficiální aplikaci Dexcom musí být zapnuté sdílení a pozvaný aspoň jeden sledující.",
      help_libre: "V aplikaci LibreLink pozvi sledujícího. Pak zadej přihlášení, které používáš v aplikaci LibreLinkUp.",
      help_xdrip: "Vytvoří se přihlašovací údaje, které zadáš v xDripu do nastavení Nightscoutu.",
      connect: "Přihlásit a uložit",
      create: "Vytvořit údaje",
      working: "Chvilku…",
      xp_android: "xDrip+ (Android)",
      xp_android_how: "Nastavení → Cloud Upload → Nightscout Sync (REST-API). Zapni Enabled a tohle vlož do Base URL:",
      xp_ios: "xDrip4iOS",
      xp_ios_how: "Nastavení → Nightscout. Zapni Nightscout a zadej adresu a API_SECRET:",
      url: "Adresa",
      secret: "API_SECRET",
      new_secret: "Vytvořit nový API_SECRET",
      new_secret_ask: "xDrip přestane posílat, dokud v něm nezadáš nový. Pokračovat?",
      change_password: "Změna hesla",
      old_password: "Současné heslo",
      new_password: "Nové heslo",
      password_changed: "Heslo je změněné. Ostatní zařízení jsou odhlášená.",
      no_app_secret_title: "Chybí APP_SECRET",
      no_app_secret: "Na Cloudflare přidej Workeru secret APP_SECRET s aspoň 32 náhodnými znaky. Bez něj nejde uložit žádný zdroj.",
      now: "teď",
      ago: "před {n} min",
      ago_h: "před {n} h",
      loading: "Načítám…",
      offline: "Bez spojení",
      old_value: "Stará hodnota",
      err_bad_login: "Přihlášení neprošlo. Zkontroluj jméno, heslo a u Dexcomu oblast.",
      err_account_locked: "Příliš mnoho pokusů. Účet je dočasně zamčený, zkus to za chvíli.",
      err_libre_terms: "Otevři aplikaci LibreLinkUp a potvrď nové podmínky. Pak to zkus znovu.",
      err_libre_no_patient: "Tento účet nikoho nesleduje. V LibreLinku pozvi sledujícího a v LibreLinkUp pozvánku přijmi.",
      err_unreachable: "Služba teď neodpovídá. Zkus to za chvíli.",
      err_reenter_login: "Uložené přihlášení nejde přečíst. Uprav zdroj a zadej ho znovu.",
      err_no_data: "Zatím bez hodnot",
      err_no_source: "Není vybraný zdroj",
      err_bad_link: "Tahle adresa displeje neplatí",
      err_wrong_password: "Heslo nesouhlasí.",
      err_too_many: "Příliš mnoho pokusů. Zkus to později.",
      err_missing_login: "Vyplň jméno i heslo.",
      err_bad_limits: "Nízká hranice musí být menší než vysoká.",
      err_already_set_up: "Heslo už je nastavené. Přihlas se.",
      err_no_app_secret: "Na Cloudflare chybí APP_SECRET.",
      err_no_database: "Chybí databáze. Na Cloudflare připoj k Workeru databázi D1 pod názvem DB a stránku načti znovu.",
      err_server: "Něco se pokazilo. Zkus to znovu."
    },
    en: {
      setup_title: "Set a password",
      setup_lead: "The password protects the settings and saved accounts. Nobody can change anything without it.",
      login_title: "Sign in",
      password: "Password",
      password_again: "Repeat password",
      password_hint: "At least 8 characters. A longer password beats a short PIN.",
      save_password: "Save password",
      sign_in: "Sign in",
      sign_out: "Sign out",
      short: "The password needs at least 8 characters.",
      mismatch: "The passwords don't match.",
      tab_display: "Displays",
      tab_sources: "Sources",
      tab_security: "Security",
      link_title: "Display address",
      qr_hint: "Point the phone's camera at the code and tap the link. The display opens, with nothing to type.",
      link_lead: "Open it on the phone that will show your glucose. It needs no password, so share it only with people who may see your readings.",
      copy: "Copy",
      copied: "Copied",
      open: "Open",
      new_link: "Create a new address",
      new_link_ask: "The old address stops working right away. Create a new one?",
      look_title: "What to show",
      units: "Units",
      low: "Low below",
      high: "High above",
      stale: "Reading is old after",
      minutes: "min",
      hours: "h",
      show_trend: "Trend arrow",
      show_delta: "Change in 5 minutes",
      show_age: "Age of the reading",
      show_clock: "Clock",
      show_graph: "Graph",
      show_name: "Display name at the top",
      graph_hours: "Graph length",
      color_low: "Low",
      color_ok: "In range",
      color_high: "High",
      colors: "Colors",
      language: "Language",
      save: "Save",
      saved: "Saved",
      cancel: "Cancel",
      edit: "Edit",
      remove: "Remove",
      add: "Add source",
      no_sources: "There is no source yet. Add the one your glucose comes from.",
      on_display: "On the display",
      main_display: "Main display",
      add_display: "Add display",
      new_display: "New display",
      display_name: "Display name",
      display_source: "Glucose source",
      no_source_option: "Not chosen",
      choose_display: "Which display are you setting up?",
      remove_display: "Remove display",
      remove_display_ask: "Remove the display {name}? Its address stops working right away.",
      new_display_lead: "Every display has its own address, look and source. A new one starts as a copy of the one you have open.",
      name_example: "for example Bedroom or Workshop",
      err_last_display: "At least one display must stay.",
      err_too_many_displays: "You can't add more than 20 displays.",
      activate: "Show on the display",
      remove_ask: "Remove {name} and its readings?",
      last: "Last reading",
      none_yet: "No reading has arrived yet.",
      pick: "Where does your glucose come from?",
      dexcom_about: "Dexcom account with sharing turned on",
      libre_about: "FreeStyle Libre through LibreLinkUp",
      xdrip_about: "xDrip+ for Android or xDrip4iOS",
      name: "Name",
      user_dexcom: "Username, email or phone (+420…)",
      user_libre: "LibreLinkUp email",
      keep_password: "Leave empty to keep it",
      region: "Account region",
      ous: "Europe and the rest of the world",
      us: "United States",
      jp: "Japan and parts of Asia",
      patient: "Who to follow",
      help_dexcom: "Use the account of the person wearing the sensor, not a follower's. Sharing must be on in the official Dexcom app, with at least one follower invited.",
      help_libre: "Invite a follower in the LibreLink app. Then enter the login you use in the LibreLinkUp app.",
      help_xdrip: "This creates the details you enter in xDrip's Nightscout settings.",
      connect: "Sign in and save",
      create: "Create details",
      working: "One moment…",
      xp_android: "xDrip+ (Android)",
      xp_android_how: "Settings → Cloud Upload → Nightscout Sync (REST-API). Turn on Enabled and paste this as the Base URL:",
      xp_ios: "xDrip4iOS",
      xp_ios_how: "Settings → Nightscout. Turn on Nightscout and enter the URL and API_SECRET:",
      url: "URL",
      secret: "API_SECRET",
      new_secret: "Create a new API_SECRET",
      new_secret_ask: "xDrip stops uploading until you enter the new one there. Continue?",
      change_password: "Change password",
      old_password: "Current password",
      new_password: "New password",
      password_changed: "Password changed. Other devices are signed out.",
      no_app_secret_title: "APP_SECRET is missing",
      no_app_secret: "Add the secret APP_SECRET with at least 32 random characters to the Worker on Cloudflare. No source can be saved without it.",
      now: "now",
      ago: "{n} min ago",
      ago_h: "{n} h ago",
      loading: "Loading…",
      offline: "No connection",
      old_value: "Old reading",
      err_bad_login: "Sign-in failed. Check the username, the password and, for Dexcom, the region.",
      err_account_locked: "Too many attempts. The account is locked for a while. Try again later.",
      err_libre_terms: "Open the LibreLinkUp app and accept the new terms. Then try again.",
      err_libre_no_patient: "This account follows nobody. Invite a follower in LibreLink and accept the invitation in LibreLinkUp.",
      err_unreachable: "The service isn't answering. Try again in a moment.",
      err_reenter_login: "The saved login can't be read. Edit the source and enter it again.",
      err_no_data: "No readings yet",
      err_no_source: "No source chosen",
      err_bad_link: "This display address isn't valid",
      err_wrong_password: "Wrong password.",
      err_too_many: "Too many attempts. Try again later.",
      err_missing_login: "Enter both the username and the password.",
      err_bad_limits: "The low limit must be below the high one.",
      err_already_set_up: "A password is already set. Sign in.",
      err_no_app_secret: "APP_SECRET is missing on Cloudflare.",
      err_no_database: "The database is missing. On Cloudflare, bind a D1 database to the Worker under the name DB, then reload this page.",
      err_server: "Something went wrong. Try again."
    }
  };
  var lang = /^(cs|sk)/i.test(navigator.language) ? "cs" : "en";
  function setLanguage(value) {
    lang = TEXTS[value] ? value : lang;
    document.documentElement.lang = lang;
  }
  var language = () => lang;
  var t = (key, vars = {}) => {
    var _a;
    return ((_a = TEXTS[lang][key]) != null ? _a : key).replace(/\{(\w+)\}/g, (_, name) => {
      var _a2;
      return (_a2 = vars[name]) != null ? _a2 : "";
    });
  };
  var errorText = (code) => TEXTS[lang]["err_" + code] ? t("err_" + code) : t("err_server");
  var toUnits = (mgdl, units) => units === "mmol" ? Math.round(mgdl / 18.0182 * 10) / 10 : Math.round(mgdl);
  var formatValue = (mgdl, units) => units === "mmol" ? toUnits(mgdl, units).toFixed(1).replace(".", lang === "cs" ? "," : ".") : String(Math.round(mgdl));
  function formatAge(ms) {
    const min = Math.max(0, Math.floor(ms / 6e4));
    return min < 1 ? t("now") : min < 120 ? t("ago", { n: min }) : t("ago_h", { n: Math.floor(min / 60) });
  }

  // pages/display.js
  var $ = (id) => document.getElementById(id);
  var show = (el, on) => on ? el.removeAttribute("hidden") : el.setAttribute("hidden", "");
  var token = location.pathname.split("/")[2] || "";
  var TRENDS = { DoubleUp: [-90, 2], SingleUp: [-90, 1], FortyFiveUp: [-45, 1], Flat: [0, 1], FortyFiveDown: [45, 1], SingleDown: [90, 1], DoubleDown: [90, 2] };
  var data = null;
  var clockSkew = 0;
  var failed = null;
  function drawArrow(trend) {
    const [angle, count] = TRENDS[trend] || [];
    $("arrow").hidden = angle === void 0 || !data.settings.showTrend;
    if (angle === void 0) return;
    $("arrow").innerHTML = `<svg viewBox="0 0 24 24"><path transform="rotate(${Number(angle)} 12 12)" d="M3 12h17M13 5l7 7-7 7"/></svg>`.repeat(count);
  }
  function drawGraph() {
    const { settings, history } = data;
    const graph = $("graph");
    const visible = settings.showGraph && history.length > 1;
    show(graph, visible);
    $("screen").classList.toggle("graph", visible);
    if (!visible) return;
    const width = graph.clientWidth;
    const height = graph.clientHeight;
    const font = Math.max(11, Math.min(24, height * 0.13));
    const left = font * 2.4;
    const right = width - font * 0.9;
    const bottom = height - font * 0.8;
    const { low, high, colorLow, colorOk, colorHigh } = settings;
    const end = Date.now() + clockSkew;
    const start = end - settings.graphHours * 36e5;
    const values = history.map((h) => h[1]);
    const max = Math.max(high + 25, ...values.map((v) => v + 8));
    const min = Math.min(low - 15, ...values.map((v) => v - 8));
    const x = (ts) => (left + (ts - start) / (end - start) * (right - left)).toFixed(1);
    const y = (v) => ((max - v) / (max - min) * bottom).toFixed(1);
    let line = "";
    history.forEach(([ts, v], i) => {
      const gap = !i || ts - history[i - 1][0] > 20 * 6e4;
      line += `${gap ? "M" : "L"}${x(Math.max(ts, start))} ${y(v)}`;
    });
    let ticks = "";
    for (let h = 0; h <= settings.graphHours; h++) ticks += `M${x(end - h * 36e5)} ${bottom + font * 0.25}v${font * 0.4}`;
    const label = (v) => `<text x="${left - font * 0.45}" y="${y(v)}" dy=".35em" text-anchor="end">${formatValue(v, settings.units).replace(/[.,]0$/, "")}</text>`;
    const [lastTs, lastV] = history[history.length - 1];
    const stroke = Math.max(3.5, height * 0.024);
    graph.setAttribute("viewBox", `0 0 ${width} ${height}`);
    graph.style.fontSize = font + "px";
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
  var colorOf = (mgdl) => {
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
      const old = now - reading.ts > settings.staleMinutes * 6e4;
      $("screen").classList.toggle("old", old);
      $("value").textContent = formatValue(reading.mgdl, settings.units);
      $("reading").style.setProperty("--color", colorOf(reading.mgdl));
      drawArrow(old ? null : reading.trend);
      if (settings.showDelta && !old && reading.delta !== null) {
        const sign = reading.delta > 0 ? "+" : reading.delta < 0 ? "−" : "±";
        meta.push(sign + formatValue(Math.abs(reading.delta), settings.units));
      }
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
    const scale = Math.min(innerWidth * 0.93 / width, (innerHeight * 0.95 - fixed) / height);
    screen.style.setProperty("--u", Math.max(20, probe * scale) + "px");
  }
  addEventListener("resize", () => {
    if (data) drawGraph();
    render();
  });
  var errorText2 = (code) => code === "offline" ? t("offline") : errorText(code);
  function load() {
    return __async(this, null, function* () {
      const res = yield fetch(`/api/display/${encodeURIComponent(token)}`, { cache: "no-store" });
      return [res, yield res.json()];
    });
  }
  var timeout = (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), ms));
  function refresh() {
    return __async(this, null, function* () {
      try {
        const [res, body] = yield Promise.race([load(), timeout(25e3)]);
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
      } catch (e) {
        failed = "offline";
      }
      render();
    });
  }
  var step = 0;
  function shift() {
    step++;
    $("screen").style.transform = `translate(${[0, 5, 8, 5, 0, -5, -8, -5][step % 8]}px, ${[0, 3, 0, -3][step % 4]}px)`;
  }
  var fullscreen = () => document.fullscreenElement || document.webkitFullscreenElement;
  function keepAwake() {
    return __async(this, null, function* () {
      var _a;
      try {
        if (document.visibilityState === "visible") yield (_a = navigator.wakeLock) == null ? void 0 : _a.request("screen");
      } catch (e) {
      }
    });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    keepAwake();
    refresh();
  });
  document.addEventListener("click", () => {
    keepAwake();
    if (fullscreen()) return;
    const page = document.documentElement;
    if (page.requestFullscreen) Promise.resolve(page.requestFullscreen({ navigationUI: "hide" })).catch(() => {
    });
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
  (function loop() {
    return __async(this, null, function* () {
      yield refresh();
      setTimeout(loop, 3e4);
    });
  })();
  setInterval(render, 5e3);
  setInterval(shift, 6e4);
  setInterval(() => fullscreen() || location.reload(), 24 * 36e5);
})();
