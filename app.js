import { dailyStatus, buildCycles, cycleLengthHistory, addDays, daysBetween } from "./algorithm.js";

const SYMPTOMS = ["Cramps", "Headache", "Bloating", "Mood swings", "Tender breasts", "Spotting", "Sick", "Alcohol", "Poor sleep"];
const MODE_LABELS = { tracking: "Tracking", conceive: "Trying to conceive", birth_control: "Birth control" };
const THEMES = [
  ["auto", "Auto", "linear-gradient(135deg,#0d0e11 50%,#f2f3f7 50%)"], ["dusk", "Dusk", "#1a1c21"], ["daylight", "Daylight", "#ffffff"],
  ["parchment", "Parchment", "#f3e9d7"], ["bright", "Bright", "#1cb0f6"], ["blush", "Blush", "#f5c9c3"],
];
const ICONS = {
  today: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
  calendar: "M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5",
  charts: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  settings: "M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M20 18h0 M16 4v4 M10 10v4 M18 16v4",
  drop: "M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z",
  test: "M9 3h6v6l4 9a2 2 0 0 1-2 3H7a2 2 0 0 1-2-3l4-9z",
  brush: "M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 0 0 3-3 9 9 0 0 0-8-11z",
  heart: "M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z",
  ring: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  share: "M4 12v7h16v-7 M12 3v12 M8 7l4-4 4 4",
  disk: "M5 3h12l2 2v16H5z M8 3v6h8V3 M8 21v-7h8v7",
};
const icon = (name) => `<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;

const load = (key, fallback) => JSON.parse(localStorage.getItem(`natural.${key}`) || JSON.stringify(fallback));
const save = (key, value) => localStorage.setItem(`natural.${key}`, JSON.stringify(value));

let manualDays = load("days", {});
let ouraDays = load("oura", {});
let settings = { mode: "tracking", theme: "auto", workerUrl: "", appSecret: "", ...load("settings", {}) };
let currentTab = "today";
let calendarMonth = todayIso().slice(0, 7);

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const prettyDate = (iso, options) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, options);
const lightTouch = () => navigator.vibrate?.(8);

// Manual entries win over Oura for the same day.
function mergedDays() {
  const merged = {};
  for (const date of new Set([...Object.keys(ouraDays), ...Object.keys(manualDays)])) {
    merged[date] = { ...ouraDays[date], ...manualDays[date] };
  }
  return merged;
}

// ---- Theme ----

function applyTheme() {
  const prefersLight = matchMedia("(prefers-color-scheme: light)").matches;
  const shown = settings.theme === "auto" ? (prefersLight ? "daylight" : "dusk") : settings.theme;
  document.documentElement.dataset.theme = shown;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
}

// ---- Wording per purpose ----

function describeStatus(status, mode) {
  const isGreen = status.color === "green";
  if (mode === "birth_control") {
    return { headline: isGreen ? "Not fertile" : "Use protection", subline: isGreen ? "Green day" : "Red day", warning: "Not clinically validated. Do not rely on this alone for birth control." };
  }
  if (mode === "conceive") {
    const headline = status.fertility === "peak" ? "Peak fertility" : isGreen ? "Low chance" : status.fertility === "high" ? "Fertile window" : "Possible";
    return { headline, subline: status.fertility === "peak" ? "Best days to try" : "", warning: "" };
  }
  return { headline: isGreen ? "Not fertile" : "Fertile or unsure", subline: "", warning: "" };
}

// ---- What each date looks like (period, fertile window, ovulation) ----

function buildDayMarks(days, today, status) {
  const { finished, current } = buildCycles(days, today);
  const ovulationDates = new Set([...finished, current].filter((cycle) => cycle?.ovulation).map((cycle) => cycle.ovulation.ovulationDate));
  const fertileDates = new Set();
  const addWindow = (from, to) => { for (let date = from; date <= to; date = addDays(date, 1)) fertileDates.add(date); };
  finished.filter((cycle) => cycle.ovulation).forEach((cycle) => addWindow(addDays(cycle.ovulation.ovulationDate, -5), addDays(cycle.ovulation.ovulationDate, 1)));
  const prediction = status.prediction;
  const predictedPeriodDates = new Set();
  if (prediction) {
    const cycleShift = Math.round(prediction.meanLength);
    addWindow(prediction.fertileStart, prediction.fertileEnd);
    addWindow(addDays(prediction.fertileStart, cycleShift), addDays(prediction.fertileEnd, cycleShift));
    [prediction.nextPeriodStart, addDays(prediction.nextPeriodStart, cycleShift)].forEach((start) => {
      for (let offset = 0; offset < 4; offset++) predictedPeriodDates.add(addDays(start, offset));
    });
  }
  return (date) => ({
    period: Boolean(days[date]?.period),
    ovulation: ovulationDates.has(date),
    fertile: fertileDates.has(date),
    predictedPeriod: predictedPeriodDates.has(date) && !days[date]?.period && date >= today,
    logged: Boolean(days[date] && (days[date].temp !== undefined || days[date].symptoms?.length || days[date].notes || days[date].lhTest)),
  });
}

// ---- Views ----

function renderToday() {
  const days = mergedDays();
  const today = todayIso();
  const status = dailyStatus(days, today);
  const wording = describeStatus(status, settings.mode);
  const marksFor = buildDayMarks(days, today, status);
  const cycleLength = status.prediction ? Math.round(status.prediction.meanLength) : 28;
  const progress = status.cycleDay ? Math.min(status.cycleDay / cycleLength, 1) : 0;
  const circumference = 2 * Math.PI * 100;
  const periodToday = Boolean(manualDays[today]?.period);
  const prediction = status.prediction;

  const weekDates = Array.from({ length: 7 }, (_, index) => addDays(today, index - 5));
  const weekHtml = weekDates.map((date) => {
    const marks = marksFor(date);
    const classes = ["day", date === today && "today", date > today && "future", marks.period && "period", marks.ovulation && "ovulation", marks.fertile && !marks.period && !marks.ovulation && "fertile"].filter(Boolean).join(" ");
    return `<button class="${classes}" data-log-date="${date}"><span>${prettyDate(date, { weekday: "narrow" })}</span><span class="dot">${Number(date.slice(8))}</span></button>`;
  }).join("");

  const details = prediction ? [
    `Next period around ${prettyDate(prediction.nextPeriodStart, { month: "short", day: "numeric" })}`,
    `Predicted fertile window ${prettyDate(prediction.fertileStart, { month: "short", day: "numeric" })} to ${prettyDate(prediction.fertileEnd, { month: "short", day: "numeric" })}`,
    `Average cycle ${prediction.meanLength.toFixed(1)} days (±${prediction.spread})`,
    `Luteal phase about ${Math.round(prediction.lutealDays)} days`,
  ] : ["Log at least one full cycle to see predictions."];

  return `
    <div class="header"><div><h1>${prettyDate(today, { weekday: "long" })}</h1><div class="muted">${prettyDate(today, { month: "long", day: "numeric" })}</div></div></div>
    <div class="hero ${status.color}">
      <div class="ring">
        <svg viewBox="0 0 232 232"><circle class="track" cx="116" cy="116" r="100" fill="none" stroke-width="14"/>
          <circle class="progress" id="ring-progress" cx="116" cy="116" r="100" fill="none" stroke-width="14" stroke-dasharray="${circumference}" stroke-dashoffset="${circumference}" data-target="${circumference * (1 - progress)}"/></svg>
        <div class="center"><div class="big">${escapeHtml(wording.headline)}</div><div class="small">${status.cycleDay ? `Cycle day ${status.cycleDay}` : "No cycle yet"}</div></div>
      </div>
      ${wording.subline ? `<div class="summary">${escapeHtml(wording.subline)}</div>` : ""}
    </div>
    ${wording.warning ? `<div class="warning">${wording.warning}</div>` : ""}
    <div class="week">${weekHtml}</div>
    <div class="chips" style="margin:8px 0 16px">
      <button class="chip period ${periodToday ? "on" : ""}" id="quick-period">${periodToday ? "Period today ✓" : "Period started"}</button>
      <button class="chip ${manualDays[today]?.lhTest === "positive" ? "on" : ""}" id="quick-lh">Positive test</button>
    </div>
    <button class="btn" data-log-date="${today}">Log today</button>
    <h2>Details</h2>
    <details><summary>Why ${status.color === "green" ? "green" : "red"}?</summary><ul>${status.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul></details>
    <details><summary>Cycle forecast</summary><ul>${details.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul></details>`;
}

function renderCalendar() {
  const days = mergedDays();
  const today = todayIso();
  const status = dailyStatus(days, today);
  const marksFor = buildDayMarks(days, today, status);
  const firstOfMonth = `${calendarMonth}-01`;
  const leadingBlanks = new Date(`${firstOfMonth}T12:00:00`).getDay();
  const daysInMonth = new Date(Number(calendarMonth.slice(0, 4)), Number(calendarMonth.slice(5)), 0).getDate();
  const cells = Array.from({ length: leadingBlanks }, () => '<div class="cell empty"></div>');
  for (let dayNumber = 1; dayNumber <= daysInMonth; dayNumber++) {
    const date = `${calendarMonth}-${String(dayNumber).padStart(2, "0")}`;
    const marks = marksFor(date);
    const classes = ["cell", date === today && "today", marks.period && "period", marks.ovulation && "ovulation", marks.fertile && !marks.period && !marks.ovulation && "fertile", marks.predictedPeriod && "predicted-period"].filter(Boolean).join(" ");
    cells.push(`<button class="${classes}" data-log-date="${date}">${dayNumber}${marks.logged ? '<span class="mark"></span>' : ""}</button>`);
  }
  return `
    <div class="month-head"><button id="month-prev" aria-label="Previous month">‹</button><h1>${prettyDate(firstOfMonth, { month: "long", year: "numeric" })}</h1><button id="month-next" aria-label="Next month">›</button></div>
    <div class="grid">${["S", "M", "T", "W", "T", "F", "S"].map((letter) => `<div class="dow">${letter}</div>`).join("")}${cells.join("")}</div>
    <div class="legend"><span><i style="background:var(--period)"></i>Period</span><span><i style="background:color-mix(in srgb,var(--bad) 40%,transparent)"></i>Fertile window</span><span><i style="background:var(--good)"></i>Ovulation</span><span><i style="border:2px dashed var(--period)"></i>Predicted period</span></div>
    <p class="muted">Tap a day to log it.</p>`;
}

function renderCharts() {
  const days = mergedDays();
  const today = todayIso();
  const { current } = buildCycles(days, today);
  const history = cycleLengthHistory(days, today);
  return `
    <div class="header"><h1>Charts</h1></div>
    <h2>Temperature this cycle</h2><div class="card">${current ? temperatureChart(days, current, today) : '<p class="muted">Log a period start to begin a cycle.</p>'}</div>
    <h2>Cycle lengths</h2><div class="card">${history.length ? lengthChart(history) : '<p class="muted">No finished cycles yet.</p>'}</div>`;
}

function temperatureChart(days, cycle, today) {
  const width = 320, height = 170, pad = 26;
  const totalDays = Math.max(daysBetween(cycle.start, today) + 1, 14);
  const points = [];
  for (let offset = 0; offset < totalDays; offset++) {
    const day = days[addDays(cycle.start, offset)];
    if (typeof day?.temp === "number") points.push({ offset, temp: day.temp, ignored: day.badNight });
  }
  if (!points.length) return '<p class="muted">No temperatures yet this cycle.</p>';
  const temps = points.map((point) => point.temp);
  const low = Math.min(...temps) - 0.1, high = Math.max(...temps) + 0.1;
  const x = (offset) => pad + (offset / (totalDays - 1)) * (width - 2 * pad);
  const y = (temp) => height - pad - ((temp - low) / (high - low)) * (height - 2 * pad);
  const line = points.filter((point) => !point.ignored).map((point) => `${x(point.offset)},${y(point.temp)}`).join(" ");
  const dots = points.map((point) => `<circle cx="${x(point.offset)}" cy="${y(point.temp)}" r="3.5" fill="${point.ignored ? "var(--muted)" : "var(--accent)"}"/>`).join("");
  const ovulation = cycle.ovulation;
  const coverline = ovulation ? `<line x1="${pad}" x2="${width - pad}" y1="${y(ovulation.coverline)}" y2="${y(ovulation.coverline)}" stroke="var(--good)" stroke-dasharray="4"/>` : "";
  const ovulationX = ovulation ? x(daysBetween(cycle.start, ovulation.ovulationDate)) : 0;
  const ovulationMark = ovulation ? `<line x1="${ovulationX}" x2="${ovulationX}" y1="${pad}" y2="${height - pad}" stroke="var(--good)"/>` : "";
  return `<svg class="chart" viewBox="0 0 ${width} ${height}">${coverline}${ovulationMark}<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" points="${line}"/>${dots}
    <text x="${pad}" y="${height - 8}">Day 1</text><text x="${width - pad}" y="${height - 8}" text-anchor="end">Day ${totalDays}</text></svg>
    <p class="muted">${ovulation ? `Ovulation confirmed ${prettyDate(ovulation.ovulationDate, { month: "short", day: "numeric" })} (green line).` : "No temperature shift confirmed yet."} Grey dots are ignored nights.</p>`;
}

function lengthChart(history) {
  const recent = history.slice(-12);
  const width = 320, height = 150, gap = 6;
  const maxLength = Math.max(...recent.map((cycle) => cycle.length), 35);
  const barWidth = (width - gap * (recent.length + 1)) / recent.length;
  const bars = recent.map((cycle, index) => {
    const barHeight = (cycle.length / maxLength) * (height - 34);
    const barX = gap + index * (barWidth + gap);
    return `<rect x="${barX}" y="${height - 18 - barHeight}" width="${barWidth}" height="${barHeight}" fill="var(--accent)" rx="5"/><text x="${barX + barWidth / 2}" y="${height - 5}" text-anchor="middle">${cycle.length}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${width} ${height}">${bars}</svg>`;
}

function renderSettings() {
  const ouraNights = Object.keys(ouraDays).length;
  return `
    <div class="header"><h1>Settings</h1></div>
    <h2>Look</h2>
    <div class="swatches">${THEMES.map(([id, label, color]) => `<button class="swatch ${settings.theme === id ? "on" : ""}" data-theme-choice="${id}"><span style="background:${color}"></span>${label}</button>`).join("")}</div>
    <h2>Cycle</h2>
    <button class="row" id="open-mode"><div class="icon">${icon("heart")}</div><div class="grow">Purpose</div><div class="value">${MODE_LABELS[settings.mode]}</div></button>
    <h2>Connections</h2>
    <button class="row" id="open-oura"><div class="icon">${icon("ring")}</div><div class="grow">Oura ring</div><div class="value">${ouraNights ? `${ouraNights} nights` : "Not connected"}</div></button>
    <button class="row" id="open-partner"><div class="icon">${icon("share")}</div><div class="grow">Partner view</div></button>
    <h2>Data</h2>
    <button class="row" id="data-export"><div class="icon">${icon("disk")}</div><div class="grow">Export backup</div></button>
    <label class="row"><div class="icon">${icon("disk")}</div><div class="grow">Import backup</div><input type="file" id="data-import" accept="application/json" hidden></label>
    <p class="muted" style="margin:16px 4px">Everything is stored only on this phone. Natural is not a medical device and is not clinically proven.</p>`;
}

// ---- Sheets ----

function openSheet(html, bind) {
  closeSheet();
  const holder = document.createElement("div");
  holder.id = "sheet-holder";
  holder.innerHTML = `<div class="backdrop"></div><div class="sheet"><div class="grab"></div>${html}</div>`;
  document.body.appendChild(holder);
  holder.querySelector(".backdrop").addEventListener("click", closeSheet);
  bind?.(holder.querySelector(".sheet"));
}

function closeSheet() { document.getElementById("sheet-holder")?.remove(); }

function openLogSheet(date) {
  const entry = manualDays[date] || {};
  const ouraTemp = ouraDays[date]?.temp;
  openSheet(`
    <h3>${prettyDate(date, { weekday: "long", month: "long", day: "numeric" })}</h3>
    <div class="stack">
      <label class="field">Temperature ${ouraTemp !== undefined ? `(Oura gave ${ouraTemp.toFixed(2)})` : "(use the same unit every day)"}</label>
      <input type="number" step="0.01" inputmode="decimal" id="log-temp" value="${entry.temp ?? ""}">
      <label class="field">Today</label>
      <div class="chips">
        <button class="chip period ${entry.period ? "on" : ""}" data-toggle="period">Period</button>
        <button class="chip ${entry.lhTest === "positive" ? "on" : ""}" data-toggle="lh-positive">Positive ovulation test</button>
        <button class="chip ${entry.lhTest === "negative" ? "on" : ""}" data-toggle="lh-negative">Negative test</button>
        <button class="chip ${entry.badNight ? "on" : ""}" data-toggle="bad-night">Ignore this night's temperature</button>
      </div>
      <label class="field">Symptoms</label>
      <div class="chips">${SYMPTOMS.map((name) => `<button class="chip ${entry.symptoms?.includes(name) ? "on" : ""}" data-symptom="${name}">${name}</button>`).join("")}</div>
      <label class="field">Notes</label><textarea id="log-notes" rows="2">${escapeHtml(entry.notes)}</textarea>
      <button class="btn" id="log-save" style="margin-top:18px">Save</button>
    </div>`, (sheet) => {
    // Chips toggle on tap; the lh chips are mutually exclusive.
    sheet.querySelectorAll(".chip").forEach((chip) => chip.addEventListener("click", () => {
      lightTouch();
      const turningOn = !chip.classList.contains("on");
      if (chip.dataset.toggle?.startsWith("lh-")) sheet.querySelectorAll('[data-toggle^="lh-"]').forEach((other) => other.classList.remove("on"));
      chip.classList.toggle("on", turningOn);
    }));
    sheet.querySelector("#log-save").addEventListener("click", () => {
      const isOn = (selector) => sheet.querySelector(selector)?.classList.contains("on");
      const tempText = sheet.querySelector("#log-temp").value;
      manualDays[date] = JSON.parse(JSON.stringify({
        temp: tempText === "" ? undefined : Number(tempText),
        period: isOn('[data-toggle="period"]') || undefined,
        lhTest: isOn('[data-toggle="lh-positive"]') ? "positive" : isOn('[data-toggle="lh-negative"]') ? "negative" : undefined,
        badNight: isOn('[data-toggle="bad-night"]') || undefined,
        symptoms: [...sheet.querySelectorAll("[data-symptom].on")].map((chip) => chip.dataset.symptom),
        notes: sheet.querySelector("#log-notes").value.trim() || undefined,
      }));
      save("days", manualDays);
      closeSheet();
      render();
    });
  });
}

function openModeSheet() {
  openSheet(`<h3>Purpose</h3><p class="muted">Changes the wording. The cycle logic is the same in every mode.</p>
    <div class="stack">${Object.entries(MODE_LABELS).map(([id, label]) => `<button class="row" data-mode="${id}"><div class="grow">${label}</div>${settings.mode === id ? "✓" : ""}</button>`).join("")}</div>
    <p class="warning">Birth control mode is not clinically validated. Do not rely on it alone.</p>`, (sheet) => {
    sheet.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => {
      settings.mode = button.dataset.mode; save("settings", settings); closeSheet(); render();
    }));
  });
}

function openOuraSheet() {
  openSheet(`<h3>Oura ring</h3><p class="muted" id="sync-message">${Object.keys(ouraDays).length} nights stored on this phone.</p>
    <div class="stack">
      <label class="field">Worker address</label><input type="text" id="set-worker" value="${escapeHtml(settings.workerUrl)}" placeholder="https://natural-oura.example.workers.dev" autocapitalize="off">
      <label class="field">App secret</label><input type="password" id="set-secret" value="${escapeHtml(settings.appSecret)}">
      <button class="btn" id="set-sync" style="margin-top:18px">Save and sync now</button>
    </div>`, (sheet) => sheet.querySelector("#set-sync").addEventListener("click", syncOura));
}

function openPartnerSheet() {
  const link = partnerLinkFor(dailyStatus(mergedDays(), todayIso()));
  openSheet(`<h3>Partner view</h3><p class="muted">A read-only snapshot of today's status. No temperatures or logs are included. Share again to refresh it.</p>
    <div class="stack"><input type="text" readonly id="partner-link" value="${escapeHtml(link)}"><button class="btn" id="partner-copy">Copy link</button></div>`, (sheet) => {
    sheet.querySelector("#partner-copy").addEventListener("click", async () => {
      await navigator.clipboard?.writeText(link);
      sheet.querySelector("#partner-copy").textContent = "Copied ✓";
    });
  });
}

function partnerLinkFor(status) {
  const snapshot = { color: status.color, date: todayIso(), mode: settings.mode, fertility: status.fertility };
  return `${location.origin}${location.pathname}#partner=${btoa(JSON.stringify(snapshot))}`;
}

function renderPartnerView(snapshot) {
  const wording = describeStatus({ color: snapshot.color, fertility: snapshot.fertility }, snapshot.mode);
  return `<div class="header"><h1>Natural</h1></div><div class="hero ${snapshot.color === "green" ? "green" : "red"}"><div class="ring">
    <svg viewBox="0 0 232 232"><circle class="progress" cx="116" cy="116" r="100" fill="none" stroke-width="14"/></svg>
    <div class="center"><div class="big">${escapeHtml(wording.headline)}</div><div class="small">As of ${escapeHtml(snapshot.date)}</div></div></div></div>
    <p class="muted" style="text-align:center">${escapeHtml(wording.warning)}</p>`;
}

// ---- Wiring ----

function render() {
  const app = document.getElementById("app");
  const partnerHash = location.hash.startsWith("#partner=") ? location.hash.slice(9) : null;
  if (partnerHash) {
    document.querySelector("nav").hidden = true;
    try { app.innerHTML = renderPartnerView(JSON.parse(atob(partnerHash))); } catch { app.textContent = "Invalid partner link."; }
    return;
  }
  app.innerHTML = { today: renderToday, calendar: renderCalendar, charts: renderCharts, settings: renderSettings }[currentTab]();
  document.querySelectorAll("nav button").forEach((button) => button.classList.toggle("active", button.dataset.tab === currentTab));
  bindHandlers();
  const ring = document.getElementById("ring-progress");
  if (ring) requestAnimationFrame(() => requestAnimationFrame(() => ring.setAttribute("stroke-dashoffset", ring.dataset.target)));
}

function bindHandlers() {
  const on = (id, event, handler) => document.getElementById(id)?.addEventListener(event, handler);
  document.querySelectorAll("[data-log-date]").forEach((element) => element.addEventListener("click", () => { lightTouch(); openLogSheet(element.dataset.logDate); }));
  document.querySelectorAll("[data-theme-choice]").forEach((element) => element.addEventListener("click", () => {
    settings.theme = element.dataset.themeChoice; save("settings", settings); applyTheme(); render();
  }));
  on("quick-period", "click", () => quickToggle("period"));
  on("quick-lh", "click", () => quickToggle("lhTest"));
  on("month-prev", "click", () => { calendarMonth = addDays(`${calendarMonth}-01`, -1).slice(0, 7); render(); });
  on("month-next", "click", () => { calendarMonth = addDays(`${calendarMonth}-01`, 32).slice(0, 7); render(); });
  on("open-mode", "click", openModeSheet);
  on("open-oura", "click", openOuraSheet);
  on("open-partner", "click", openPartnerSheet);
  on("data-export", "click", exportData);
  on("data-import", "change", importData);
}

// One-tap logging from the Today screen.
function quickToggle(field) {
  lightTouch();
  const today = todayIso();
  const entry = { ...manualDays[today] };
  if (field === "period") entry.period = entry.period ? undefined : true;
  if (field === "lhTest") entry.lhTest = entry.lhTest === "positive" ? undefined : "positive";
  manualDays[today] = JSON.parse(JSON.stringify(entry));
  save("days", manualDays);
  render();
}

async function syncOura() {
  settings.workerUrl = document.getElementById("set-worker").value.trim().replace(/\/$/, "");
  settings.appSecret = document.getElementById("set-secret").value;
  save("settings", settings);
  const message = document.getElementById("sync-message");
  message.textContent = "Syncing...";
  try {
    ouraDays = await fetchOura();
    save("oura", ouraDays);
    message.textContent = `Synced ${Object.keys(ouraDays).length} nights.`;
  } catch (error) {
    message.textContent = `Sync failed: ${error.message}`;
  }
}

async function fetchOura() {
  const response = await fetch(`${settings.workerUrl}/temps`, { headers: { Authorization: `Bearer ${settings.appSecret}` } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || response.status);
  return body;
}

function exportData() {
  const backup = new Blob([JSON.stringify({ days: manualDays, settings: { mode: settings.mode, theme: settings.theme } })], { type: "application/json" });
  Object.assign(document.createElement("a"), { href: URL.createObjectURL(backup), download: `natural-backup-${todayIso()}.json` }).click();
}

async function importData(event) {
  const backup = JSON.parse(await event.target.files[0].text());
  manualDays = backup.days || {};
  settings = { ...settings, ...backup.settings };
  save("days", manualDays);
  save("settings", settings);
  applyTheme();
  render();
}

document.querySelectorAll("nav button").forEach((button) => {
  button.innerHTML = `${icon(button.dataset.tab)}<span>${button.dataset.tab[0].toUpperCase() + button.dataset.tab.slice(1)}</span>`;
  button.addEventListener("click", () => { lightTouch(); currentTab = button.dataset.tab; closeSheet(); render(); window.scrollTo(0, 0); });
});
window.addEventListener("hashchange", render);
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if (settings.theme === "auto") applyTheme(); });
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
applyTheme();
render();
// Quietly refresh Oura data on open when it has been set up.
if (settings.workerUrl && settings.appSecret) {
  fetchOura().then((body) => {
    ouraDays = body;
    save("oura", ouraDays);
    if (!document.getElementById("sheet-holder") && !document.activeElement?.matches("input, textarea")) render();
  }).catch(() => {});
}
