import { dailyStatus, buildCycles, cycleLengthHistory, findCycleStarts, addDays, daysBetween } from "./algorithm.js";
import { buildAlerts, cycleInsights, forecastAccuracy, periodForecast, pregnancyProgress, safetyAudit, toCsv } from "./insights.js";
import { SYMPTOM_GROUPS, SYMPTOM_INDEX, symptomEmoji } from "./symptoms.js";
import { enhanceInputs, initTouch, haptic, dismissSheet } from "./touch.js";

const MODE_LABELS = { tracking: "Tracking", conceive: "Trying to conceive", birth_control: "Birth control", pregnant: "Pregnant" };
const THEMES = [
  ["auto", "Auto", "linear-gradient(135deg,#0d0e11 50%,#f2f3f7 50%)"], ["dusk", "Dusk", "#1a1c21"], ["daylight", "Daylight", "#ffffff"],
  ["parchment", "Parchment", "#f3e9d7"], ["bright", "Bright", "#1cb0f6"], ["blush", "Blush", "#f5c9c3"],
];
const ICONS = {
  today: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
  calendar: "M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5",
  insights: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  settings: "M4 6h10 M18 6h2 M4 12h4 M12 12h8 M4 18h12 M20 18h0 M16 4v4 M10 10v4 M18 16v4",
  heart: "M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.5A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z",
  ring: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  share: "M4 12v7h16v-7 M12 3v12 M8 7l4-4 4 4",
  disk: "M5 3h12l2 2v16H5z M8 3v6h8V3 M8 21v-7h8v7",
  menu: "M4 7h16 M4 12h16 M4 17h16",
  report: "M6 3h9l4 4v14H6z M14 3v5h5 M9 13h6 M9 17h6",
  drop: "M12 3s6 6.4 6 11a6 6 0 0 1-12 0c0-4.6 6-11 6-11z",
  test: "M7 3h10 M9 3v6l-4 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-4-9V3 M7.5 14h9",
  plus: "M12 5v14 M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  close: "M7 7l10 10M17 7L7 17",
  thermo: "M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z",
};
const icon = (name) => `<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;

const load = (key, fallback) => JSON.parse(localStorage.getItem(`natural.${key}`) || JSON.stringify(fallback));
const save = (key, value) => localStorage.setItem(`natural.${key}`, JSON.stringify(value));

let manualDays = load("days", {});
let ouraDays = load("oura", {});
let settings = { mode: "tracking", theme: "auto", workerUrl: "", appSecret: "", pregnancyStart: "", ...load("settings", {}) };
let currentTab = "today";
let calendarMonth = todayIso().slice(0, 7);
let calendarSelected = todayIso();
let monthSlide = "";
let glowTone = "";      // tints the background glow on Today (green, red or calm)
let enteringTab = true; // play the entrance animation only when a tab first appears

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
const prettyDate = (iso, options) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, options);
const shortDate = (iso) => prettyDate(iso, { month: "short", day: "numeric" });
const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const lightTouch = haptic;

// Shows a temperature the way it was logged: Oura-style deviations get a sign, Fahrenheit and Celsius get their unit.
function formatTemp(temp) {
  if (typeof temp !== "number") return "";
  if (Math.abs(temp) < 5) return `${temp > 0 ? "+" : temp < 0 ? "−" : ""}${Math.abs(temp).toFixed(2)}°`;
  return `${temp.toFixed(2)}°${temp > 50 ? "F" : "C"}`;
}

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
  document.documentElement.dataset.theme = settings.theme === "auto" ? (prefersLight ? "daylight" : "dusk") : settings.theme;
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
}

// ---- Toast with optional Undo ----

let toastTimer;
function toast(message, undo) {
  const element = document.getElementById("toast");
  const tone = /fail|first|connect/i.test(message) ? "warn" : message.endsWith("...") ? "busy" : "done";
  element.innerHTML = `<span class="toast-icon ${tone}">${tone === "warn" ? "!" : tone === "done" ? icon("check") : ""}</span><span class="toast-text">${escapeHtml(message)}</span>${undo ? '<button id="toast-undo">Undo</button>' : ""}`;
  element.classList.add("show");
  element.querySelector("#toast-undo")?.addEventListener("click", () => { undo(); element.classList.remove("show"); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => element.classList.remove("show"), undo ? 5000 : 2200);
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

// Where you are in the cycle, in plain words.
function describePhase(status, days, today) {
  if (!status.cycleDay) return null;
  if (days[today]?.period || status.cycleDay <= 3) return { name: "Period", hint: "Rest, warmth and iron-rich food can help." };
  if (status.ovulation && daysBetween(status.ovulation.ovulationDate, today) >= 0) return { name: "Luteal phase", hint: "Temperature stays raised until your next period." };
  if (status.fertility === "peak" || status.fertility === "high") return { name: "Fertile window", hint: "Ovulation is close." };
  return { name: "Follicular phase", hint: "Energy usually rises as ovulation approaches." };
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
  const predictedOvulationDates = new Set();
  if (prediction) {
    const cycleShift = Math.round(prediction.meanLength);
    if (!status.ovulation) predictedOvulationDates.add(prediction.predictedOvulation);
    predictedOvulationDates.add(addDays(prediction.predictedOvulation, cycleShift));
    addWindow(prediction.fertileStart, prediction.fertileEnd);
    addWindow(addDays(prediction.fertileStart, cycleShift), addDays(prediction.fertileEnd, cycleShift));
    [prediction.nextPeriodStart, addDays(prediction.nextPeriodStart, cycleShift)].forEach((start) => {
      for (let offset = 0; offset < 4; offset++) predictedPeriodDates.add(addDays(start, offset));
    });
  }
  // Peak fertility: the two days before ovulation and the day itself, confirmed or predicted.
  const peakDates = new Set();
  [...ovulationDates, ...predictedOvulationDates].forEach((date) => { for (let back = 0; back <= 2; back++) peakDates.add(addDays(date, -back)); });
  return (date) => ({
    period: Boolean(days[date]?.period),
    ovulation: ovulationDates.has(date),
    predictedOvulation: predictedOvulationDates.has(date) && date >= today && !ovulationDates.has(date),
    peak: peakDates.has(date) && (fertileDates.has(date) || ovulationDates.has(date)),
    sex: Boolean(days[date]?.sex),
    symptoms: days[date]?.symptoms?.length || 0,
    test: Boolean(days[date]?.lhTest || days[date]?.pregnancyTest),
    fertile: fertileDates.has(date),
    predictedPeriod: predictedPeriodDates.has(date) && !days[date]?.period && date >= today,
    logged: Boolean(days[date] && (days[date].temp !== undefined || days[date].symptoms?.length || days[date].notes || days[date].lhTest || days[date].sex || days[date].pregnancyTest)),
  });
}

// ---- Shared pieces ----

const header = (title, subtitle = "", extra = "") => `<div class="header"><button class="icon-button" id="open-drawer" aria-label="Menu">${icon("menu")}</button><div class="titles"><h1>${title}</h1>${subtitle ? `<div class="muted">${subtitle}</div>` : ""}</div>${extra}</div>`;

// The status ring: a colored arc for progress through the cycle, with a big number in the middle.
function ringHtml({ label, big, small, progress, extra = "" }) {
  const circumference = 2 * Math.PI * 100;
  const isNumber = /^\d+$/.test(String(big));
  const wordy = !isNumber && String(big).length > 2; // words get a smaller size than numbers and emoji
  return `<div class="ring"><div class="ring-glow"></div><svg viewBox="0 0 232 232"><defs><linearGradient id="ring-gradient" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--status-2)"/><stop offset="1" stop-color="var(--status)"/></linearGradient></defs>
    <circle class="track" cx="116" cy="116" r="100" fill="none" stroke-width="16"/>
    <circle class="progress" id="ring-progress" cx="116" cy="116" r="100" fill="none" stroke="url(#ring-gradient)" stroke-width="16" stroke-dasharray="${circumference}" stroke-dashoffset="${circumference}" data-target="${circumference * (1 - progress)}"/></svg>
    <div class="center">${label ? `<div class="ring-label">${escapeHtml(label)}</div>` : ""}<div class="big ${wordy ? "wordy" : ""}" ${isNumber ? `data-count="${big}"` : ""}>${escapeHtml(big)}</div>${small ? `<div class="small">${escapeHtml(small)}</div>` : ""}${extra}</div></div>`;
}

const statusPill = (text, tone) => `<div class="status-pill ${tone}"><span class="pulse"></span>${escapeHtml(text)}</div>`;

// Consecutive days, ending today or yesterday, that have a temperature. A small reward for logging.
function loggingStreak(days, today) {
  let date = typeof days[today]?.temp === "number" ? today : addDays(today, -1);
  let streak = 0;
  while (typeof days[date]?.temp === "number") { streak++; date = addDays(date, -1); }
  return streak;
}

const alertsHtml = (alerts) => alerts.map((alert) => `<div class="alert ${alert.tone}">${escapeHtml(alert.text)}${alert.action ? '<button class="alert-action" data-alert-action="pregnancy">Switch to pregnancy mode</button>' : ""}</div>`).join("");

// ---- Views ----

function renderToday() {
  const days = mergedDays();
  const today = todayIso();
  const status = dailyStatus(days, today);
  const marksFor = buildDayMarks(days, today, status);
  const streak = loggingStreak(days, today);
  const streakBadge = streak >= 2 ? `<div class="streak" title="Days in a row with a temperature">🔥 ${streak}</div>` : "";
  const todayHeader = header(prettyDate(today, { weekday: "long" }), prettyDate(today, { month: "long", day: "numeric" }), streakBadge);

  const weekHtml = Array.from({ length: 7 }, (_, index) => addDays(today, index - 5)).map((date) => {
    const marks = marksFor(date);
    const classes = ["day", date === today && "today", date > today && "future", marks.period && "period", marks.ovulation && "ovulation", marks.fertile && !marks.period && !marks.ovulation && "fertile", marks.logged && "logged"].filter(Boolean).join(" ");
    return `<button class="${classes}" data-log-date="${date}"><span class="dow">${prettyDate(date, { weekday: "narrow" })}</span><span class="dot">${Number(date.slice(8))}</span><span class="pip"></span></button>`;
  }).join("");
  const logButton = `<button class="btn big-btn" data-log-date="${today}">${icon("plus")}<span>${marksFor(today).logged || manualDays[today]?.period ? "Edit today" : "Log today"}</span></button>`;

  if (settings.mode === "pregnant" && settings.pregnancyStart) {
    glowTone = "calm";
    const progress = pregnancyProgress(settings.pregnancyStart, today, days);
    return `${todayHeader}<div class="hero pregnant">${ringHtml({ label: "Week", big: progress.week, small: `Day ${progress.dayOfWeek + 1} · Trimester ${progress.trimester}`, progress: progress.progress })}
      ${statusPill(`Due ${prettyDate(progress.dueDate, { month: "short", day: "numeric" })} · ${Math.max(280 - progress.daysPregnant, 0)} days to go`, "calm")}</div>
      <div class="card week">${weekHtml}</div>${logButton}
      <p class="muted footnote">Dates are estimated from ${progress.datedBy === "ovulation" ? "your confirmed ovulation" : progress.datedBy === "cycle length" ? "your last period and usual cycle length" : "your last period"}. Confirm with your doctor.</p>`;
  }

  const periodToday = Boolean(manualDays[today]?.period);
  const positiveToday = manualDays[today]?.lhTest === "positive";
  const wording = describeStatus(status, settings.mode);
  const cycleLength = status.prediction ? Math.round(status.prediction.meanLength) : 28;
  const progress = status.cycleDay ? Math.min(status.cycleDay / cycleLength, 1) : 0;
  const prediction = status.prediction;
  const phase = describePhase(status, days, today);
  const alerts = buildAlerts({ days, today, status, mode: settings.mode, isFertileDate: (date) => marksFor(date).fertile });
  glowTone = status.color;
  const details = prediction ? [
    `Next period around ${shortDate(prediction.nextPeriodStart)}`,
    `Predicted fertile window ${shortDate(prediction.fertileStart)} to ${shortDate(prediction.fertileEnd)}`,
    `Average cycle ${prediction.meanLength.toFixed(1)} days (±${prediction.spread})`,
    `Luteal phase about ${Math.round(prediction.lutealDays)} days`,
  ] : ["Log at least one full cycle to see predictions."];
  const daysToPeriod = prediction ? daysBetween(today, prediction.nextPeriodStart) : null;
  const forecast = periodForecast(status, today, days);
  const todayTemp = days[today]?.temp;
  const tempLine = status.cycleDay ? `<button class="ring-temp ${typeof todayTemp === "number" ? "" : "empty"} ${days[today]?.badNight ? "ignored" : ""}" data-log-date="${today}" aria-label="Today's temperature">${icon("thermo")}<span>${typeof todayTemp === "number" ? formatTemp(todayTemp) : "Add temp"}</span></button>` : "";

  return `${todayHeader}
    <div class="hero ${status.color}">
      ${ringHtml({ label: status.cycleDay ? "Cycle day" : "", big: status.cycleDay || "Start", small: status.cycleDay ? `of about ${cycleLength}` : "Log a period", progress, extra: tempLine })}
      ${statusPill(wording.headline, status.color)}
      ${wording.subline ? `<div class="summary">${escapeHtml(wording.subline)}</div>` : ""}
    </div>
    ${phase ? `<div class="phase"><b>${phase.name}</b><span>${phase.hint}</span></div>` : ""}
    ${forecast ? `<div class="forecast-card"><span class="forecast-icon">${icon("drop")}</span><div><b>${forecast.title}</b><p>${escapeHtml(forecast.text)}</p></div></div>` : ""}
    ${wording.warning ? `<div class="warning">${wording.warning}</div>` : ""}
    ${alertsHtml(alerts)}
    <div class="card week">${weekHtml}</div>
    <div class="quick">
      <button class="tile period ${periodToday ? "on" : ""}" id="quick-period"><span class="tile-icon">${icon("drop")}</span><span class="tile-text"><b>Period</b><small>${periodToday ? "Logged today ✓" : "Started today?"}</small></span></button>
      <button class="tile lh ${positiveToday ? "on" : ""}" id="quick-lh"><span class="tile-icon">${icon("test")}</span><span class="tile-text"><b>LH test</b><small>${positiveToday ? "Positive ✓" : "Positive today?"}</small></span></button>
    </div>
    ${logButton}
    ${!forecast && daysToPeriod !== null && daysToPeriod >= 0 ? `<div class="countdown"><span>Next period</span><b>${daysToPeriod === 0 ? "Today" : daysToPeriod === 1 ? "Tomorrow" : `in ${daysToPeriod} days`}</b></div>` : ""}
    <h2>Details</h2>
    <details><summary>Why ${status.color === "green" ? "green" : "red"}?</summary><ul>${status.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul></details>
    <details><summary>Cycle forecast</summary><ul>${details.map((line) => `<li>${escapeHtml(line)}</li>`).join("")}</ul></details>`;
}

// Cycle day and phase for any date: from logged periods in the past, from the forecast in the future.
function cycleFacts(date, days, today, status) {
  const prediction = status.prediction;
  const cycleLength = prediction ? Math.round(prediction.meanLength) : null;
  if (prediction && date >= prediction.nextPeriodStart) {
    const offset = daysBetween(prediction.nextPeriodStart, date) % cycleLength;
    return { cycleDay: offset + 1, ovulationDay: cycleLength - Math.round(prediction.lutealDays) };
  }
  const { finished, current } = buildCycles(days, today);
  const cycle = [...finished, current].filter((item) => item && item.start <= date).pop();
  if (!cycle) return { cycleDay: null, ovulationDay: null };
  const ovulationDay = cycle.ovulation ? daysBetween(cycle.start, cycle.ovulation.ovulationDate) + 1
    : prediction ? daysBetween(cycle.start, prediction.predictedOvulation) + 1 : null;
  return { cycleDay: daysBetween(cycle.start, date) + 1, ovulationDay };
}

// The callout under the calendar: what the tapped day is, its cycle day, how fertile, and (up to today) its status.
function dayCallout(date, days, today, status, marks) {
  const { cycleDay, ovulationDay } = cycleFacts(date, days, today, status);
  const title = marks.ovulation ? "Ovulation" : marks.predictedOvulation ? "Ovulation predicted" : marks.period ? "Period"
    : marks.predictedPeriod ? "Period predicted" : marks.fertile ? "Fertile window"
    : cycleDay && ovulationDay ? (cycleDay < ovulationDay ? "Follicular phase" : "Luteal phase") : "No cycle data";
  const hasForecast = Boolean(status.prediction) || marks.ovulation || marks.fertile;
  const fertility = !hasForecast ? "" : marks.ovulation || marks.peak ? "Peak fertility" : marks.fertile ? "High fertility" : "Low fertility";
  const facts = [cycleDay && `Cycle day ${cycleDay}`, fertility].filter(Boolean).join(", ");
  let pill = "";
  if (date <= today && cycleDay) {
    // Replays the app with only what was known that day, so the color matches what it showed then.
    const knownSoFar = Object.fromEntries(Object.entries(days).filter(([day]) => day <= date));
    const dayStatus = dailyStatus(knownSoFar, date);
    pill = statusPill(describeStatus(dayStatus, settings.mode).headline, dayStatus.color);
  } else if (date > today && hasForecast) {
    pill = statusPill(settings.mode === "birth_control" ? "Prediction, not a green day" : "Prediction", "calm");
  }
  const tone = marks.ovulation || marks.predictedOvulation ? "ovulation" : marks.period || marks.predictedPeriod ? "period" : marks.fertile ? "fertile" : "plain";
  return { title, facts, pill, tone };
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
    const classes = ["cell", date === today && "today", date === calendarSelected && "selected", marks.period && "period", marks.ovulation && "ovulation", marks.fertile && !marks.period && !marks.ovulation && "fertile", marks.predictedPeriod && "predicted-period", marks.predictedOvulation && "predicted-ovulation"].filter(Boolean).join(" ");
    const dots = [marks.sex && '<i class="m-sex"></i>', marks.symptoms && '<i class="m-symptom"></i>', marks.test && '<i class="m-test"></i>'].filter(Boolean).join("");
    cells.push(`<button class="${classes}" data-select-date="${date}"><span class="num">${dayNumber}</span>${dots ? `<span class="marks">${dots}</span>` : ""}</button>`);
  }

  const selectedMarks = marksFor(calendarSelected);
  const entry = days[calendarSelected] || {};
  const callout = dayCallout(calendarSelected, days, today, status, selectedMarks);
  const inThisMonth = calendarSelected.slice(0, 7) === calendarMonth;
  const column = (leadingBlanks + Number(calendarSelected.slice(8)) - 1) % 7;
  const logged = [
    entry.sex && `<span class="tag t-sex">♥ ${capitalize(entry.sex)} sex</span>`,
    entry.lhTest && `<span class="tag t-test">${capitalize(entry.lhTest)} ovulation test</span>`,
    entry.pregnancyTest && `<span class="tag t-test">${capitalize(entry.pregnancyTest)} pregnancy test</span>`,
    typeof entry.temp === "number" && `<span class="tag">${icon("thermo")}${formatTemp(entry.temp)}${entry.badNight ? " (ignored)" : ""}</span>`,
    ...(entry.symptoms || []).map((name) => `<span class="tag">${symptomEmoji(name)} ${escapeHtml(name)}</span>`),
  ].filter(Boolean);
  const recentDates = Object.keys(manualDays).filter((date) => Object.keys(manualDays[date]).length).sort().reverse().slice(0, 6);
  const recentLabel = (entryForDate) => entryForDate.period ? "Period" : entryForDate.symptoms?.[0] ? `${symptomEmoji(entryForDate.symptoms[0])} ${entryForDate.symptoms[0]}` : typeof entryForDate.temp === "number" ? "Temperature" : "Note";

  return `${header(prettyDate(firstOfMonth, { month: "long", year: "numeric" }))}
    <div class="month-tools"><button class="chip" id="month-prev" aria-label="Previous month">‹</button><button class="chip" id="month-today">Today</button><button class="chip" id="month-next" aria-label="Next month">›</button></div>
    <div class="month-swipe ${monthSlide}"><div class="grid">${["S", "M", "T", "W", "T", "F", "S"].map((letter) => `<div class="dow">${letter}</div>`).join("")}${cells.join("")}</div></div>
    <div class="callout ${callout.tone} ${inThisMonth ? "pointed" : ""}" style="--col:${column}" data-date="${calendarSelected}">
      <div class="day-card-top"><span class="muted">${prettyDate(calendarSelected, { weekday: "long", month: "long", day: "numeric" })}</span><button class="chip on" data-log-date="${calendarSelected}">${Object.keys(manualDays[calendarSelected] || {}).length ? "Edit" : "Log"}</button></div>
      <div class="callout-title">${escapeHtml(callout.title)}</div>
      ${callout.facts ? `<div class="callout-facts">${escapeHtml(callout.facts)}</div>` : ""}
      ${callout.pill}
      ${logged.length ? `<div class="chips logged">${logged.join("")}</div>` : ""}
      ${entry.notes ? `<p class="callout-note">${escapeHtml(entry.notes)}</p>` : ""}
    </div>
    <div class="legend"><span><i style="background:var(--period)"></i>Period</span><span><i style="background:color-mix(in srgb,var(--bad) 40%,transparent)"></i>Fertile</span><span><i style="background:var(--good)"></i>Ovulation</span><span><i style="border:2px dashed var(--period)"></i>Predicted</span>
      <span><i class="m-sex"></i>Sex</span><span><i class="m-symptom"></i>Symptoms</span><span><i class="m-test"></i>Test</span></div>
    ${recentDates.length ? `<h2>Recent entries <span class="hint">swipe left to delete</span></h2>${recentDates.map((date) => `<div class="swipe-wrap"><button class="swipe-delete" data-delete-date="${date}">Delete</button><button class="row swipe-item" data-log-date="${date}"><div class="grow">${prettyDate(date, { weekday: "short", month: "short", day: "numeric" })}</div><div class="value">${escapeHtml(recentLabel(manualDays[date]))}</div></button></div>`).join("")}` : ""}`;
}

function renderInsights() {
  const days = mergedDays();
  const today = todayIso();
  const insights = cycleInsights(days, today);
  const accuracy = forecastAccuracy(days, today);
  const audit = safetyAudit(days, today);
  const { current, finished } = buildCycles(days, today);
  const history = cycleLengthHistory(days, today);
  const STAT_COLORS = ["var(--accent)", "var(--good)", "var(--period)", "var(--warn)", "var(--accent)", "var(--good)"];
  let statIndex = 0;
  const stat = (value, label) => `<div class="stat" style="--c:${STAT_COLORS[statIndex++ % STAT_COLORS.length]}"><b>${value}</b><span>${label}</span></div>`;
  const number = (value) => (value === null ? "–" : value.toFixed(1));

  const statsHtml = insights ? `<div class="stats">
      ${stat(number(insights.averageLength), "Avg cycle (days)")}${stat(insights.regularity, "Regularity")}
      ${stat(number(insights.averagePeriodLength), "Avg period (days)")}${stat(number(insights.averageLutealDays), "Luteal phase (days)")}
      ${stat(insights.averageOvulationDay === null ? "–" : `Day ${Math.round(insights.averageOvulationDay)}`, "Usual ovulation")}${stat(insights.ovulationDetectedIn, "Ovulation found")}</div>` : '<div class="card"><p class="muted">Insights appear after your first finished cycle.</p></div>';

  const trustHtml = `${accuracy ? `<div class="card"><h3>Forecast accuracy</h3><p>Cycle-length forecasts were off by <b>${accuracy.averageErrorDays.toFixed(1)} days</b> on average across ${accuracy.cyclesChecked} cycles, each forecast using only the cycles before it.</p></div>` : ""}
    ${audit ? `<div class="card"><h3>Safety check</h3><p>Replaying your history day by day, the app showed green on <b>${audit.greenDays}</b> of ${audit.totalDays} days and red on ${audit.redDays}. Green days that fell in a fertile window: <b>${audit.greenInFertileWindow}</b>.</p><p class="muted">The goal is zero. This checks the code on your own data, not clinical accuracy.</p></div>` : ""}`;

  return `${header("Insights")}${statsHtml}${trustHtml}
    <h2>Temperature this cycle</h2><div class="card">${current ? temperatureChart(days, current, finished[finished.length - 1], today) : '<p class="muted">Log a period start to begin a cycle.</p>'}</div>
    <h2>Cycle lengths</h2><div class="card">${history.length ? lengthChart(history) : '<p class="muted">No finished cycles yet.</p>'}</div>`;
}

// Draws this cycle, with the previous cycle as a faint line for comparison.
function temperatureChart(days, cycle, previousCycle, today) {
  const width = 320, height = 170, pad = 26;
  const totalDays = Math.max(daysBetween(cycle.start, today) + 1, previousCycle ? Math.min(previousCycle.length, 35) : 14, 14);
  const readings = (startDate) => {
    const points = [];
    for (let offset = 0; offset < totalDays; offset++) {
      const day = days[addDays(startDate, offset)];
      if (typeof day?.temp === "number") points.push({ offset, temp: day.temp, ignored: day.badNight });
    }
    return points;
  };
  const points = readings(cycle.start);
  if (!points.length) return '<p class="muted">No temperatures yet this cycle.</p>';
  const ghost = previousCycle ? readings(previousCycle.start).filter((point) => !point.ignored) : [];
  const temps = [...points, ...ghost].map((point) => point.temp);
  const low = Math.min(...temps) - 0.1, high = Math.max(...temps) + 0.1;
  const x = (offset) => pad + (offset / (totalDays - 1)) * (width - 2 * pad);
  const y = (temp) => height - pad - ((temp - low) / (high - low)) * (height - 2 * pad);
  const path = (list) => list.map((point) => `${x(point.offset)},${y(point.temp)}`).join(" ");
  const dots = points.map((point) => `<circle cx="${x(point.offset)}" cy="${y(point.temp)}" r="3.5" fill="${point.ignored ? "var(--muted)" : "var(--accent)"}"/>`).join("");
  const ovulation = cycle.ovulation;
  const coverline = ovulation ? `<line x1="${pad}" x2="${width - pad}" y1="${y(ovulation.coverline)}" y2="${y(ovulation.coverline)}" stroke="var(--good)" stroke-dasharray="4"/>` : "";
  const ovulationX = ovulation ? x(daysBetween(cycle.start, ovulation.ovulationDate)) : 0;
  const ovulationMark = ovulation ? `<line x1="${ovulationX}" x2="${ovulationX}" y1="${pad}" y2="${height - pad}" stroke="var(--good)"/>` : "";
  const kept = points.filter((point) => !point.ignored);
  const area = kept.length > 1 ? `<polygon fill="url(#temp-fill)" points="${x(kept[0].offset)},${height - pad} ${path(kept)} ${x(kept[kept.length - 1].offset)},${height - pad}"/>` : "";
  return `<svg class="chart" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="temp-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".35"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>${area}${coverline}${ovulationMark}
    ${ghost.length ? `<polyline fill="none" stroke="var(--muted)" stroke-opacity=".45" stroke-width="2" points="${path(ghost)}"/>` : ""}
    <polyline class="draw" pathLength="1" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${path(kept)}"/>${dots}
    <text x="${pad}" y="${height - 8}">Day 1</text><text x="${width - pad}" y="${height - 8}" text-anchor="end">Day ${totalDays}</text></svg>
    <p class="muted">${ovulation ? `Ovulation confirmed ${shortDate(ovulation.ovulationDate)} (green line).` : "No temperature shift confirmed yet."}${ghost.length ? " Faint line is your last cycle." : ""} Grey dots are ignored nights.</p>`;
}

function lengthChart(history) {
  const recent = history.slice(-12);
  const width = 320, height = 150, gap = 6;
  const maxLength = Math.max(...recent.map((cycle) => cycle.length), 35);
  const barWidth = Math.min((width - gap * (recent.length + 1)) / recent.length, 34);
  const leftEdge = (width - (barWidth * recent.length + gap * (recent.length - 1))) / 2;
  const bars = recent.map((cycle, index) => {
    const barHeight = (cycle.length / maxLength) * (height - 34);
    const barX = leftEdge + index * (barWidth + gap);
    return `<rect x="${barX}" y="${height - 18 - barHeight}" width="${barWidth}" height="${barHeight}" fill="var(--accent)" rx="5" class="bar" style="animation-delay:${index * 0.04}s"/><text x="${barX + barWidth / 2}" y="${height - 5}" text-anchor="middle">${cycle.length}</text>`;
  }).join("");
  return `<svg class="chart" viewBox="0 0 ${width} ${height}">${bars}</svg>`;
}

// "20261219153909" -> "Dec 19, 15:39", the time this version was published.
const versionLabel = (version) => /^\d{12}/.test(version)
  ? `${shortDate(`${version.slice(0, 4)}-${version.slice(4, 6)}-${version.slice(6, 8)}`)}, ${version.slice(8, 10)}:${version.slice(10, 12)}` : `v${version}`;

function renderSettings() {
  const ouraNights = Object.keys(ouraDays).length;
  const row = (id, iconName, label, value = "") => `<button class="row" id="${id}"><div class="icon">${icon(iconName)}</div><div class="grow">${label}</div><div class="value">${value}</div><span class="chevron">›</span></button>`;
  return `${header("Settings")}
    <h2>Look</h2>
    <div class="swatches">${THEMES.map(([id, label, color]) => `<button class="swatch ${settings.theme === id ? "on" : ""}" data-theme-choice="${id}"><span style="background:${color}"></span>${label}</button>`).join("")}</div>
    <h2>Cycle</h2><div class="group">${row("open-mode", "heart", "Purpose", MODE_LABELS[settings.mode])}</div>
    <h2>Connections</h2><div class="group">${row("open-oura", "ring", "Oura ring", ouraNights ? `${ouraNights} nights` : "Not connected")}${row("open-partner", "share", "Partner view")}</div>
    <h2>Data</h2><div class="group">${row("open-report", "report", "Doctor report")}${row("data-export", "disk", "Export backup")}
    <label class="row"><div class="icon">${icon("disk")}</div><div class="grow">Import backup</div><input type="file" id="data-import" accept="application/json" hidden></label></div>
    <h2>App</h2><div class="group">${row("update-app", "disk", "Update app", loadedVersion ? versionLabel(loadedVersion) : "")}</div>
    <p class="muted footnote">Everything is stored only on this phone. Natural is not a medical device and is not clinically proven.</p>`;
}

// ---- Side menu ----

const DRAWER_ITEMS = [
  { tab: "today", label: "Today", color: "var(--accent)" }, { tab: "calendar", label: "Calendar", color: "var(--period)" },
  { tab: "insights", label: "Insights", color: "var(--good)" }, { tab: "settings", label: "Settings", color: "var(--muted)" },
  { action: "report", label: "Doctor report", icon: "report", color: "var(--warn)" }, { action: "oura", label: "Oura ring", icon: "ring", color: "var(--accent)" },
  { action: "partner", label: "Partner view", icon: "share", color: "var(--period)" }, { action: "mode", label: "Purpose", icon: "heart", color: "var(--bad)" },
];

function buildDrawer() {
  document.getElementById("drawer").innerHTML = `<div class="drawer-title">Natural</div>${DRAWER_ITEMS.map((item, index) =>
    `<button class="${item.tab === currentTab ? "active-tab" : ""}" style="--menu-color:${item.color};animation-delay:${0.02 + index * 0.03}s" ${item.tab ? `data-go="${item.tab}"` : `data-do="${item.action}"`}><span class="menu-icon">${icon(item.icon || item.tab)}</span>${item.label}</button>`).join("")}`;
}

function openDrawer() { buildDrawer(); document.body.classList.add("drawer-open"); }
function closeDrawer() { document.body.classList.remove("drawer-open"); }

// ---- Sheets ----

// A sheet has a fixed top bar (handle, title, action and close buttons) and a body that scrolls on its own.
// It closes by tapping the dimmed area, the close button, or dragging the top bar down. Nothing else closes it.
function openSheet(html, bind, action) {
  closeSheet();
  const titleMatch = html.match(/^\s*<h3>([\s\S]*?)<\/h3>/);
  const body = titleMatch ? html.slice(titleMatch[0].length) : html;
  const holder = document.createElement("div");
  holder.id = "sheet-holder";
  holder.innerHTML = `<div class="backdrop"></div><div class="sheet" role="dialog" aria-modal="true">
    <div class="sheet-bar"><div class="handle"></div><div class="bar-row"><div class="bar-title">${titleMatch ? titleMatch[1] : ""}</div>
      ${action ? `<button class="bar-action" id="sheet-action">${action}</button>` : ""}<button class="bar-close" id="sheet-close" aria-label="Close">${icon("close")}</button></div></div>
    <div class="sheet-body">${body}</div></div>`;
  document.body.appendChild(holder);
  document.body.classList.add("sheet-open");
  holder.querySelector(".backdrop").addEventListener("click", closeSheet);
  holder.querySelector("#sheet-close").addEventListener("click", closeSheet);
  enhanceInputs(holder);
  bind?.(holder.querySelector(".sheet"));
}

function closeSheet() { const holder = document.getElementById("sheet-holder"); if (holder) dismissSheet(holder); }

// ---- Symptom and mood picker ----

// Groups with a pick start open; so do the busiest ones. Search shows every match across all groups.
const OPEN_BY_DEFAULT = new Set(["mood", "pain", "body"]);

function symptomPickerHtml(chosen) {
  const picked = new Set(chosen);
  const unknown = chosen.filter((name) => !SYMPTOM_INDEX.has(name)); // from older versions, kept so saving never drops them
  const groups = unknown.length ? [...SYMPTOM_GROUPS, { id: "other", title: "Other", items: unknown.map((name) => [name, "•"]) }] : SYMPTOM_GROUPS;
  const total = SYMPTOM_INDEX.size;
  return `<div class="symptom-search"><input type="text" id="symptom-search" placeholder="Search ${total} symptoms and moods" autocapitalize="off" enterkeyhint="search"></div>
    <p class="muted symptom-empty" hidden>Nothing matches. Try another word, or add it to Notes.</p>
    ${groups.map((group) => {
      const count = group.items.filter(([name]) => picked.has(name)).length;
      const open = count || OPEN_BY_DEFAULT.has(group.id);
      const item = ([name, emoji]) => group.grid
        ? `<button type="button" class="mood ${picked.has(name) ? "on" : ""}" data-symptom="${escapeHtml(name)}"><span class="emoji">${emoji}</span><span class="mood-name">${escapeHtml(name)}</span></button>`
        : `<button type="button" class="chip sym ${picked.has(name) ? "on" : ""}" data-symptom="${escapeHtml(name)}"><span class="emoji">${emoji}</span>${escapeHtml(name)}</button>`;
      return `<section class="sym-group ${open ? "open" : ""}" data-sym-group="${group.id}" ${group.single ? "data-single" : ""}>
        <button type="button" class="sym-head"><b>${group.title}</b>${group.single ? '<span class="sym-hint">pick one</span>' : ""}<span class="sym-count" ${count ? "" : "hidden"}>${count}</span><span class="sym-chevron">›</span></button>
        <div class="sym-items ${group.grid ? "mood-grid" : "chips"}">${group.items.map(item).join("")}</div></section>`;
    }).join("")}`;
}

function bindSymptomPicker(sheet) {
  const updateCount = (section) => {
    const badge = section.querySelector(".sym-count");
    const count = section.querySelectorAll("[data-symptom].on").length;
    badge.textContent = count;
    badge.hidden = !count;
  };
  sheet.querySelectorAll(".sym-head").forEach((head) => head.addEventListener("click", () => {
    lightTouch();
    head.parentElement.classList.toggle("open");
  }));
  sheet.querySelectorAll("[data-symptom]").forEach((button) => button.addEventListener("click", () => {
    lightTouch();
    const section = button.closest(".sym-group");
    const turningOn = !button.classList.contains("on");
    if (turningOn && section.hasAttribute("data-single")) section.querySelectorAll("[data-symptom].on").forEach((other) => other.classList.remove("on"));
    button.classList.toggle("on", turningOn);
    updateCount(section);
  }));
  // Filters in place (no redraw), so typing in the search box never stutters.
  const search = sheet.querySelector("#symptom-search");
  search.addEventListener("input", () => {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    sheet.querySelectorAll(".sym-group").forEach((section) => {
      let shown = 0;
      section.querySelectorAll("[data-symptom]").forEach((button) => {
        const hit = !query || button.dataset.symptom.toLowerCase().includes(query) || section.querySelector(".sym-head b").textContent.toLowerCase().includes(query);
        button.hidden = !hit;
        shown += hit;
      });
      section.hidden = !shown;
      section.classList.toggle("searching", Boolean(query));
      matches += shown;
    });
    sheet.querySelector(".symptom-empty").hidden = matches > 0;
  });
}

function openLogSheet(date) {
  const entry = manualDays[date] || {};
  const ouraTemp = ouraDays[date]?.temp;
  const toggle = (label, key, isOn) => `<button class="chip ${key === "period" ? "period" : ""} ${isOn ? "on" : ""}" data-toggle="${key}">${label}</button>`;
  const choice = (name, field, options) => options.map(([value, label]) => `<button class="chip ${entry[field] === value ? "on" : ""}" data-group="${name}" data-value="${value}">${label}</button>`).join("");
  const yesNo = [["positive", "Positive"], ["negative", "Negative"]];
  openSheet(`
    <h3>${prettyDate(date, { weekday: "short", month: "long", day: "numeric" })}</h3>
    <div class="stack">
      <label class="field">Temperature ${ouraTemp !== undefined ? `(Oura gave ${ouraTemp.toFixed(2)})` : "(same unit every day)"}</label>
      <div class="temp-row"><div class="grow-field"><input type="text" inputmode="decimal" id="log-temp" value="${typeof entry.temp === "number" ? Number(entry.temp.toFixed(2)) : ""}" placeholder="e.g. 0.25"></div><button class="chip" id="temp-sign" type="button" aria-label="Plus or minus">+ / −</button></div>
      <label class="field">Today</label>
      <div class="chips">${toggle("Period", "period", entry.period)}${toggle("Ignore this night's temperature", "badNight", entry.badNight)}</div>
      <label class="field">Ovulation test</label><div class="chips">${choice("lh", "lhTest", yesNo)}</div>
      <label class="field">Sex</label><div class="chips">${choice("sex", "sex", [["protected", "Protected"], ["unprotected", "Unprotected"]])}</div>
      <label class="field">Pregnancy test</label><div class="chips">${choice("preg", "pregnancyTest", yesNo)}</div>
      <label class="field">How do you feel</label>
      ${symptomPickerHtml(entry.symptoms || [])}
      <label class="field">Notes</label><textarea id="log-notes" rows="2" placeholder="Anything worth remembering">${escapeHtml(entry.notes)}</textarea>
    </div>`, (sheet) => {
    // The phone's decimal keypad has no minus key, so this flips the sign.
    sheet.querySelector("#temp-sign").addEventListener("click", () => {
      const field = sheet.querySelector("#log-temp");
      field.value = field.value.startsWith("-") ? field.value.slice(1) : field.value ? `-${field.value}` : "-";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    bindSymptomPicker(sheet);
    sheet.querySelectorAll(".chip:not(#temp-sign):not([data-symptom])").forEach((chip) => chip.addEventListener("click", () => {
      lightTouch();
      const turningOn = !chip.classList.contains("on");
      if (chip.dataset.group) sheet.querySelectorAll(`[data-group="${chip.dataset.group}"]`).forEach((other) => other.classList.remove("on"));
      chip.classList.toggle("on", turningOn);
    }));
    document.getElementById("sheet-action").addEventListener("click", () => {
      const isOn = (selector) => sheet.querySelector(selector)?.classList.contains("on");
      const groupValue = (name) => sheet.querySelector(`[data-group="${name}"].on`)?.dataset.value;
      const tempText = sheet.querySelector("#log-temp").value.replace(",", ".").trim();
      const temp = tempText === "" || Number.isNaN(Number(tempText)) ? undefined : Number(tempText);
      manualDays[date] = JSON.parse(JSON.stringify({
        temp,
        period: isOn('[data-toggle="period"]') || undefined,
        badNight: isOn('[data-toggle="badNight"]') || undefined,
        lhTest: groupValue("lh"), sex: groupValue("sex"), pregnancyTest: groupValue("preg"),
        symptoms: [...sheet.querySelectorAll("[data-symptom].on")].map((element) => element.dataset.symptom),
        notes: sheet.querySelector("#log-notes").value.trim() || undefined,
      }));
      save("days", manualDays);
      haptic();
      closeSheet();
      render();
      toast("Saved");
    });
  }, "Save");
}

function openModeSheet() {
  openSheet(`<h3>Purpose</h3><p class="muted">Changes the wording. The cycle logic is the same in every mode.</p>
    <div class="stack">${Object.entries(MODE_LABELS).map(([id, label]) => `<button class="row" data-mode="${id}"><div class="grow">${label}</div>${settings.mode === id ? "✓" : ""}</button>`).join("")}</div>
    <p class="warning">Birth control mode is not clinically validated. Do not rely on it alone.</p>`, (sheet) => {
    sheet.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => {
      if (button.dataset.mode === "pregnant") return openPregnancySheet();
      settings.mode = button.dataset.mode; save("settings", settings); closeSheet(); render();
    }));
  });
}

// Pregnancy mode needs the first day of the last period. The phone's own date picker handles the typing.
function openPregnancySheet() {
  const lastPeriod = findCycleStarts(mergedDays()).pop() || "";
  openSheet(`<h3>Pregnancy mode</h3><p class="muted">Tracks your week and due date. Please see a doctor to confirm.</p>
    <div class="stack"><label class="field">First day of your last period</label><input type="date" id="pregnancy-start" value="${settings.pregnancyStart || lastPeriod}" max="${todayIso()}">
    <button class="btn" id="pregnancy-save" style="margin-top:18px">Start pregnancy mode</button></div>`, (sheet) => {
    sheet.querySelector("#pregnancy-save").addEventListener("click", () => {
      const chosen = sheet.querySelector("#pregnancy-start").value;
      if (!chosen) return toast("Pick a date first");
      settings.pregnancyStart = chosen; settings.mode = "pregnant"; save("settings", settings); closeSheet(); render();
    });
  });
}

function openOuraSheet() {
  openSheet(`<h3>Oura ring</h3><p class="muted" id="sync-message">${Object.keys(ouraDays).length} nights stored on this phone.</p>
    <div class="stack">
      <label class="field">Worker address</label><input type="text" id="set-worker" value="${escapeHtml(settings.workerUrl)}" placeholder="https://natural-oura.example.workers.dev" autocapitalize="off" inputmode="url">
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

function reportText() {
  const today = todayIso();
  const insights = cycleInsights(mergedDays(), today);
  if (!insights) return "Not enough data yet. Log at least one full cycle.";
  const lines = [
    `Cycle summary as of ${today}`,
    `Cycles tracked: ${insights.cycleCount}`,
    `Average cycle length: ${insights.averageLength.toFixed(1)} days (shortest ${insights.shortest}, longest ${insights.longest}), ${insights.regularity.toLowerCase()}`,
    `Average period length: ${insights.averagePeriodLength.toFixed(1)} days`,
  ];
  if (insights.averageLutealDays !== null) lines.push(`Average luteal phase: ${insights.averageLutealDays.toFixed(1)} days (ovulation found in ${insights.ovulationDetectedIn} cycles)`);
  lines.push("Source: self-tracked temperature and logs. Not a medical device.");
  return lines.join("\n");
}

function openReportSheet() {
  openSheet(`<h3>Doctor report</h3><p class="muted">A plain summary to show or send. The CSV has every daily entry.</p>
    <div class="card" style="white-space:pre-wrap">${escapeHtml(reportText())}</div>
    <div class="stack"><button class="btn" id="report-copy">Copy summary</button><button class="btn soft" id="report-csv">Download CSV</button></div>`, (sheet) => {
    sheet.querySelector("#report-copy").addEventListener("click", async () => { await navigator.clipboard?.writeText(reportText()); sheet.querySelector("#report-copy").textContent = "Copied ✓"; });
    sheet.querySelector("#report-csv").addEventListener("click", () => {
      const file = new Blob([toCsv(mergedDays())], { type: "text/csv" });
      Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `natural-${todayIso()}.csv` }).click();
    });
  });
}

function partnerLinkFor(status) {
  const snapshot = { color: status.color, date: todayIso(), mode: settings.mode, fertility: status.fertility };
  return `${location.origin}${location.pathname}#partner=${btoa(JSON.stringify(snapshot))}`;
}

function renderPartnerView(snapshot) {
  const wording = describeStatus({ color: snapshot.color, fertility: snapshot.fertility }, snapshot.mode);
  return `<div class="header"><div class="titles"><h1>Natural</h1></div></div><div class="hero ${snapshot.color === "green" ? "green" : "red"}">
    ${ringHtml({ label: "Partner view", big: snapshot.color === "green" ? "🌿" : "❤️", small: `As of ${shortDate(snapshot.date)}`, progress: 1 })}
    ${statusPill(wording.headline, snapshot.color === "green" ? "green" : "red")}</div>
    <p class="muted" style="text-align:center">${escapeHtml(wording.warning)}</p>`;
}

// ---- Wiring ----

function render() {
  const app = document.getElementById("app");
  const partnerHash = location.hash.startsWith("#partner=") ? location.hash.slice(9) : null;
  if (partnerHash) {
    document.querySelector("nav").hidden = true;
    try { app.innerHTML = renderPartnerView(JSON.parse(atob(partnerHash))); } catch { app.textContent = "Invalid partner link."; }
    animateRing(true);
    return;
  }
  glowTone = "";
  app.innerHTML = { today: renderToday, calendar: renderCalendar, insights: renderInsights, settings: renderSettings }[currentTab]();
  document.body.dataset.glow = glowTone;
  const tabs = [...document.querySelectorAll("nav button")];
  tabs.forEach((button) => button.classList.toggle("active", button.dataset.tab === currentTab));
  document.querySelector("nav").style.setProperty("--tab-index", tabs.findIndex((button) => button.dataset.tab === currentTab));
  app.classList.toggle("entering", enteringTab);
  monthSlide = "";
  bindHandlers();
  animateRing(enteringTab);
  enteringTab = false;
}

// On a fresh tab the ring sweeps in and the number counts up; on later redraws they just show the new value.
function animateRing(fromZero) {
  const ring = document.getElementById("ring-progress");
  if (!ring) return;
  const counter = document.querySelector("[data-count]");
  if (!fromZero || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    ring.style.transition = "none";
    ring.setAttribute("stroke-dashoffset", ring.dataset.target);
    return;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => ring.setAttribute("stroke-dashoffset", ring.dataset.target)));
  if (!counter) return;
  const target = Number(counter.dataset.count), started = performance.now(), duration = 1100;
  const step = (now) => {
    const t = Math.min((now - started) / duration, 1);
    counter.textContent = Math.round(target * (1 - Math.pow(1 - t, 3)));
    if (t < 1) requestAnimationFrame(step);
  };
  counter.textContent = "0";
  requestAnimationFrame(step);
}

function changeMonth(direction) {
  if (direction === 0) { calendarMonth = todayIso().slice(0, 7); calendarSelected = todayIso(); monthSlide = ""; }
  else {
    calendarMonth = addDays(`${calendarMonth}-01`, direction > 0 ? 32 : -1).slice(0, 7);
    monthSlide = direction > 0 ? "from-right" : "from-left";
  }
  render();
}

function bindHandlers() {
  const on = (id, event, handler) => document.getElementById(id)?.addEventListener(event, handler);
  document.querySelectorAll("[data-log-date]").forEach((element) => element.addEventListener("click", () => { lightTouch(); openLogSheet(element.dataset.logDate); }));
  document.querySelectorAll("[data-select-date]").forEach((element) => element.addEventListener("click", () => { lightTouch(); calendarSelected = element.dataset.selectDate; render(); }));
  document.querySelectorAll("[data-delete-date]").forEach((element) => element.addEventListener("click", () => deleteEntry(element.dataset.deleteDate)));
  document.querySelectorAll("[data-theme-choice]").forEach((element) => element.addEventListener("click", () => {
    settings.theme = element.dataset.themeChoice; save("settings", settings); applyTheme(); render();
  }));
  document.querySelectorAll("[data-alert-action]").forEach((element) => element.addEventListener("click", openPregnancySheet));
  on("open-drawer", "click", openDrawer);
  on("quick-period", "click", () => quickToggle("period"));
  on("quick-lh", "click", () => quickToggle("lhTest"));
  on("month-prev", "click", () => changeMonth(-1));
  on("month-next", "click", () => changeMonth(1));
  on("month-today", "click", () => changeMonth(0));
  on("open-mode", "click", openModeSheet);
  on("open-oura", "click", openOuraSheet);
  on("open-partner", "click", openPartnerSheet);
  on("open-report", "click", openReportSheet);
  on("update-app", "click", forceUpdate);
  on("data-export", "click", exportData);
  on("data-import", "change", importData);
  watchMonthSwipe();
}

// Swipe the month grid sideways to change month.
function watchMonthSwipe() {
  const grid = document.querySelector(".month-swipe");
  if (!grid) return;
  let from = null;
  grid.addEventListener("touchstart", (event) => { from = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }, { passive: true });
  grid.addEventListener("touchend", (event) => {
    if (!from) return;
    const dx = event.changedTouches[0].clientX - from.x, dy = event.changedTouches[0].clientY - from.y;
    from = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { lightTouch(); changeMonth(dx < 0 ? 1 : -1); }
  }, { passive: true });
}

function deleteEntry(date) {
  const removed = manualDays[date];
  delete manualDays[date];
  save("days", manualDays);
  render();
  toast("Entry deleted", () => { manualDays[date] = removed; save("days", manualDays); render(); });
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

async function fetchOura() {
  const response = await fetch(`${settings.workerUrl}/temps`, { headers: { Authorization: `Bearer ${settings.appSecret}` } });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || response.status);
  return body;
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

// Pull-to-refresh: re-sync Oura when it is set up.
async function refreshFromOura() {
  if (!settings.workerUrl || !settings.appSecret) return toast("Connect Oura in Settings to sync");
  try {
    ouraDays = await fetchOura();
    save("oura", ouraDays);
    render();
    toast(`Synced ${Object.keys(ouraDays).length} nights`);
  } catch (error) {
    toast(`Sync failed: ${error.message}`);
  }
}

function exportData() {
  const backup = new Blob([JSON.stringify({ days: manualDays, settings: { mode: settings.mode, theme: settings.theme, pregnancyStart: settings.pregnancyStart } })], { type: "application/json" });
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
  toast("Backup imported");
}

function goTo(tab) {
  if (tab === currentTab) { window.scrollTo({ top: 0, behavior: "smooth" }); closeDrawer(); return; }
  currentTab = tab; enteringTab = true; closeSheet(); closeDrawer(); render(); window.scrollTo(0, 0);
}

document.querySelectorAll("nav button").forEach((button) => {
  button.innerHTML = `${icon(button.dataset.tab)}<span>${capitalize(button.dataset.tab)}</span>`;
  button.setAttribute("aria-label", capitalize(button.dataset.tab));
  button.addEventListener("click", () => { lightTouch(); goTo(button.dataset.tab); });
});
document.getElementById("drawer").addEventListener("click", (event) => {
  const item = event.target.closest("button");
  if (!item) return;
  lightTouch();
  if (item.dataset.go) return goTo(item.dataset.go);
  closeDrawer();
  ({ report: openReportSheet, oura: openOuraSheet, partner: openPartnerSheet, mode: openModeSheet })[item.dataset.do]();
});
document.getElementById("scrim").addEventListener("click", closeDrawer);
window.addEventListener("hashchange", render);
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if (settings.theme === "auto") applyTheme(); });
// ---- Updates: check on open and every time the app comes back to the front; reload once when a new version is found ----

let loadedVersion = null;
async function latestVersion() {
  try { return (await (await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" })).json()).version; } catch { return null; }
}

async function checkForUpdate() {
  const latest = await latestVersion();
  if (!latest) return;
  if (loadedVersion === null) { loadedVersion = latest; return; }
  if (latest !== loadedVersion && !document.getElementById("sheet-holder")) {
    toast("Updating Natural...");
    await navigator.serviceWorker?.getRegistration().then((registration) => registration?.update());
    setTimeout(() => location.reload(), 600);
  }
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!reloading && loadedVersion !== null) { reloading = true; location.reload(); } });
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkForUpdate(); });
checkForUpdate();

// Settings "Update app": clears the saved copy and reloads (your logged data is not touched).
async function forceUpdate() {
  toast("Updating...");
  await Promise.all((await caches.keys()).map((name) => caches.delete(name)));
  await Promise.all((await navigator.serviceWorker.getRegistrations()).map((registration) => registration.unregister()));
  location.reload();
}
applyTheme();
initTouch({ onRefresh: refreshFromOura, openDrawer, closeDrawer, openLog: openLogSheet });
render();
// Quietly refresh Oura data on open when it has been set up.
if (settings.workerUrl && settings.appSecret) {
  fetchOura().then((body) => {
    ouraDays = body;
    save("oura", ouraDays);
    if (!document.getElementById("sheet-holder") && !document.activeElement?.matches("input, textarea")) render();
  }).catch(() => {});
}
