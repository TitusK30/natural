import { SETTINGS, dailyStatus, buildCycles, cycleLengthHistory, findCycleStarts, addDays, daysBetween } from "./algorithm.js";
import { buildAlerts, cycleInsights, forecastAccuracy, periodForecast, pregnancyProgress, safetyAudit, toCsv } from "./insights.js";
import { SYMPTOM_GROUPS, SYMPTOM_INDEX, symptomEmoji } from "./symptoms.js";
import { enhanceInputs, initTouch, haptic, dismissSheet } from "./touch.js";
import {
  DEFAULT_BASELINE_C, PHASES, calibrateBaseline, cleanTemperature, formatDuration, phaseMap, phasePatterns,
  sleepSummary, symptomPatterns, withAutoIgnored,
} from "./health.js";
import { downloadBackup, listBackups, uploadBackup } from "./backup.js";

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
  stats: "M4 20V10 M10 20V4 M16 20v-8 M22 20H2",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z",
  pulse: "M3 12h4l2-6 4 12 2-6h6",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14 M12 17.2v.1",
  cloud: "M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9.5 4.3 4.3 0 0 0 7 18z",
  orbit: "M20 12a8 8 0 1 1-3.2-6.4 M20 4v4h-4 M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  shield: "M12 3l7 3v5.5c0 4.4-2.9 8-7 9.5-4.1-1.5-7-5.1-7-9.5V6z M9 12l2 2 4-4",
  bloom: "M12 21v-7 M12 14c-3.5 0-6-2.5-6-6 3.5 0 6 2.5 6 6z M12 14c3.5 0 6-2.5 6-6-3.5 0-6 2.5-6 6z M12 10.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  sync: "M20 11a8 8 0 0 0-14.6-4.5L4 8 M4 4v4h4 M4 13a8 8 0 0 0 14.6 4.5L20 16 M20 20v-4h-4",
  restore: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 7v5l3 2",
};
const icon = (name) => `<svg viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;

const load = (key, fallback) => JSON.parse(localStorage.getItem(`natural.${key}`) || JSON.stringify(fallback));
const save = (key, value) => {
  localStorage.setItem(`natural.${key}`, JSON.stringify(value));
  if (key === "days") scheduleBackup();
};

let manualDays = load("days", {});
let ouraDays = load("oura", {});
let settings = {
  mode: "tracking", theme: "auto", workerUrl: "", appSecret: "", pregnancyStart: "",
  tempUnit: "F", tempBaselineC: null, autoBackup: true, lastBackupAt: "", dismissed: {},
  ...load("settings", {}),
};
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

// Shows a raw Oura-style deviation with its sign (used where the exact number matters, like the log sheet).
function formatDeviation(temp) {
  return `${temp > 0 ? "+" : temp < 0 ? "−" : ""}${Math.abs(temp).toFixed(2)}°`;
}

// The baseline that turns Oura's deviation into a body temperature: yours if you set it or logged thermometer
// readings on Oura nights, otherwise a typical 36.5 °C (shown with ≈).
function temperatureOptions() {
  const calibrated = settings.tempBaselineC ?? calibrateBaseline(ouraDays, manualDays);
  return { unit: settings.tempUnit === "C" ? "C" : "F", baselineC: calibrated ?? DEFAULT_BASELINE_C, calibrated: calibrated !== null };
}

// Any temperature as a clean body temperature in your unit, e.g. "≈97.9°F".
function formatTemp(temp) {
  const clean = cleanTemperature(temp, temperatureOptions());
  if (!clean) return "";
  return `${clean.estimated ? "≈" : ""}${clean.value.toFixed(clean.unit === "F" ? 1 : 2)}°${clean.unit}`;
}

// Manual entries win over Oura for the same day. Nights that look sick from Oura's signals are left out
// automatically (see health.js); your own "ignore" and "use this night anyway" choices always win.
function mergedDays() {
  const merged = {};
  for (const date of new Set([...Object.keys(ouraDays), ...Object.keys(manualDays)])) {
    const { badNight: _olderSyncFlag, ...oura } = ouraDays[date] || {}; // older syncs flagged poor sleep here; detection replaces it
    merged[date] = { ...oura, ...manualDays[date] };
  }
  return withAutoIgnored(merged);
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
  const tone = /fail|first|connect|couldn|offline/i.test(message) ? "warn" : message.endsWith("...") ? "busy" : "done";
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
const statsButton = `<button class="icon-button" id="open-stats" aria-label="Insights">${icon("stats")}</button>`;

// ---- Prompts on Today: one tap to act on what would make the app more reliable ----

// Each prompt can be put away for the day with "Not now".
const isDismissed = (key) => settings.dismissed?.[key] === todayIso();

function buildPrompts(days, today, status) {
  const prompts = [];
  // Last night (today's reading, or yesterday's if today has none yet).
  const night = [today, addDays(today, -1)].find((date) => days[date] && (typeof days[date].temp === "number" || days[date].lowHr !== undefined));
  const entry = night ? days[night] : null;
  const when = night === today ? "Last night" : "The night before last";
  if (entry?.autoIgnored && !isDismissed(`auto-${night}`)) {
    const what = entry.autoKind === "short" ? `was too short for a reliable temperature (${entry.autoIgnored[0]})` : `looked like you might be getting sick: ${entry.autoIgnored.join(", ")}`;
    prompts.push({ key: `auto-${night}`, tone: "warn", text: `${when} ${what}. Natural is leaving its temperature out so it cannot fake an ovulation shift.`,
      actions: [["keep-night", "Use it anyway", night], ["dismiss", "OK", ""]] });
  } else if (entry && !entry.badNight && !entry.keepNight && entry.watch?.length >= 2 && !isDismissed(`watch-${night}`)) {
    // Two weaker hints together (a temperature jump alone is usually just ovulation, so it never prompts on its own).
    prompts.push({ key: `watch-${night}`, tone: "warn", text: `${when} was a little off (${entry.watch.join(", ")}). Feeling sick, drinking or a late night? Mark it ignored so it cannot fake a shift.`,
      actions: [["ignore-night", "Ignore that night", night], ["dismiss", "I'm fine", ""]] });
  }
  // LH tests are the cheapest way to make the fertile window and green days more reliable.
  const nearOvulation = status.prediction && !status.ovulation && settings.mode !== "pregnant"
    && daysBetween(status.prediction.predictedOvulation, today) >= -4 && daysBetween(status.prediction.predictedOvulation, today) <= 2;
  if ((nearOvulation || status.fertility === "high" || status.fertility === "peak") && !status.ovulation && !days[today]?.lhTest && !isDismissed("lh")) {
    prompts.push({ key: "lh", tone: "info", text: "Ovulation could be close. Take an LH test today and log it: a positive test confirms the timing and can make green days come sooner.",
      actions: [["lh-positive", "Positive", today], ["lh-negative", "Negative", today], ["dismiss", "Not now", ""]] });
  }
  return prompts;
}

const promptsHtml = (prompts) => prompts.map((prompt) => `<div class="alert prompt ${prompt.tone}"><p>${escapeHtml(prompt.text)}</p><div class="prompt-actions">${prompt.actions.map(([action, label, date], index) =>
  `<button class="${index === prompt.actions.length - 1 && action === "dismiss" ? "prompt-quiet" : "alert-action"}" data-prompt="${action}" data-prompt-key="${prompt.key}" data-prompt-date="${date}">${escapeHtml(label)}</button>`).join("")}</div></div>`).join("");

function handlePrompt(button) {
  lightTouch();
  const { prompt: action, promptKey: key, promptDate: date } = button.dataset;
  const entry = { ...manualDays[date] };
  if (action === "keep-night") { entry.keepNight = true; delete entry.badNight; toast("Using that night's temperature"); }
  if (action === "ignore-night") { entry.badNight = true; delete entry.keepNight; toast("Night ignored"); }
  if (action === "lh-positive") { entry.lhTest = "positive"; toast("Positive LH test logged"); }
  if (action === "lh-negative") { entry.lhTest = "negative"; toast("Negative LH test logged"); }
  if (action === "dismiss") { settings.dismissed = { ...pruneDismissed(), [key]: todayIso() }; save("settings", settings); }
  else { manualDays[date] = entry; save("days", manualDays); }
  render();
}

// Keeps only today's "Not now" choices, so the list never grows.
const pruneDismissed = () => Object.fromEntries(Object.entries(settings.dismissed || {}).filter(([, day]) => day === todayIso()));

// ---- Sleep card ----

function sleepCardHtml(days, today, status) {
  const phaseKey = phaseMap(days, today)[today] || (status.ovulation ? "luteal" : null);
  const summary = sleepSummary(days, today, phaseKey);
  if (!summary) return "";
  const percent = (value) => (value === null ? "–" : `${Math.round(value)}%`);
  const tile = (label, value, usual) => `<div class="sleep-tile"><b>${value}</b><span>${label}</span>${usual ? `<small>usual ${usual}</small>` : ""}</div>`;
  return `<h2>Sleep</h2><div class="card sleep-card">
    <div class="sleep-head">${icon("moon")}<div><b>${summary.date === today ? "Last night" : "Night before last"}</b><span>${summary.bedtime && summary.wake ? `${summary.bedtime} to ${summary.wake}` : ""}</span></div></div>
    <div class="sleep-tiles">${tile("Asleep", formatDuration(summary.sleepSec), summary.usualSleepSec ? formatDuration(summary.usualSleepSec) : "")}${tile("Efficiency", percent(summary.efficiency), summary.usualEfficiency ? percent(summary.usualEfficiency) : "")}${tile("Bedtime", summary.bedtime || "–", summary.usualBedtime || "")}</div>
    ${summary.deepSec || summary.remSec ? `<p class="muted sleep-stages">Deep ${summary.deepSec ? formatDuration(summary.deepSec) : "–"} · REM ${summary.remSec ? formatDuration(summary.remSec) : "–"}${summary.latencySec ? ` · fell asleep in ${formatDuration(summary.latencySec)}` : ""}</p>` : ""}
    ${summary.notes.map((note) => `<p class="sleep-note">${escapeHtml(note)}</p>`).join("")}
    ${summary.tip ? `<div class="sleep-tip"><b>${PHASES[phaseKey].label} tip</b> ${escapeHtml(summary.tip)}</div>` : ""}</div>`;
}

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
  const todayHeader = header(prettyDate(today, { weekday: "long" }), prettyDate(today, { month: "long", day: "numeric" }), streakBadge + statsButton);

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
  const tempLine = status.cycleDay ? `<button class="ring-temp ${typeof todayTemp === "number" ? "" : "empty"} ${days[today]?.badNight ? "ignored" : ""}" data-log-date="${today}" aria-label="Today's temperature${days[today]?.badNight ? ", ignored" : ""}">${icon("thermo")}<span>${typeof todayTemp === "number" ? formatTemp(todayTemp) : "Add temp"}</span></button>` : "";
  const prompts = buildPrompts(days, today, status);

  return `${todayHeader}
    <div class="hero ${status.color}">
      ${ringHtml({ label: status.cycleDay ? "Cycle day" : "", big: status.cycleDay || "Start", small: status.cycleDay ? `of about ${cycleLength}` : "Log a period", progress, extra: tempLine })}
      <button class="pill-button" id="open-why" aria-label="Why ${status.color} today">${statusPill(wording.headline, status.color)}</button>
      ${wording.subline ? `<div class="summary">${escapeHtml(wording.subline)}</div>` : ""}
    </div>
    ${phase ? `<div class="phase"><b>${phase.name}</b><span>${phase.hint}</span></div>` : ""}
    ${forecast ? `<div class="forecast-card"><span class="forecast-icon">${icon("drop")}</span><div><b>${forecast.title}</b><p>${escapeHtml(forecast.text)}</p></div></div>` : ""}
    ${promptsHtml(prompts)}
    ${alertsHtml(alerts)}
    <div class="card week">${weekHtml}</div>
    <div class="quick">
      <button class="tile period ${periodToday ? "on" : ""}" id="quick-period"><span class="tile-icon">${icon("drop")}</span><span class="tile-text"><b>Period</b><small>${periodToday ? "Logged today ✓" : "Started today?"}</small></span></button>
      <button class="tile lh ${positiveToday ? "on" : ""}" id="quick-lh"><span class="tile-icon">${icon("test")}</span><span class="tile-text"><b>LH test</b><small>${positiveToday ? "Positive ✓" : "Positive today?"}</small></span></button>
    </div>
    ${logButton}
    ${!forecast && daysToPeriod !== null && daysToPeriod >= 0 ? `<div class="countdown"><span>Next period</span><b>${daysToPeriod === 0 ? "Today" : daysToPeriod === 1 ? "Tomorrow" : `in ${daysToPeriod} days`}</b></div>` : ""}
    ${sleepCardHtml(days, today, status)}
    <h2>Details</h2>
    <button class="row why-row" id="open-why-row"><div class="icon">${icon("help")}</div><div class="grow">Why ${status.color} today?</div><div class="value">${status.checks.filter((item) => item.ok).length} of ${status.checks.length} checks</div><span class="chevron">›</span></button>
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
    typeof entry.temp === "number" && `<span class="tag">${icon("thermo")}${formatTemp(entry.temp)}${entry.autoIgnored ? " (sick night, ignored)" : entry.badNight ? " (ignored)" : ""}</span>`,
    ...(entry.symptoms || []).map((name) => `<span class="tag">${symptomEmoji(name)} ${escapeHtml(name)}</span>`),
  ].filter(Boolean);
  const recentDates = Object.keys(manualDays).filter((date) => Object.keys(manualDays[date]).length).sort().reverse().slice(0, 6);
  const recentLabel = (entryForDate) => entryForDate.period ? "Period" : entryForDate.symptoms?.[0] ? `${symptomEmoji(entryForDate.symptoms[0])} ${entryForDate.symptoms[0]}` : typeof entryForDate.temp === "number" ? "Temperature" : "Note";

  return `${header(prettyDate(firstOfMonth, { month: "long", year: "numeric" }), "", statsButton)}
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

// ---- Segmented controls (Insights and Settings each have a few views) ----

const INSIGHT_VIEWS = [["overview", "Overview"], ["body", "Body"], ["accuracy", "Accuracy"]];
const SETTINGS_VIEWS = [["general", "General"], ["report", "Doctor report"], ["ring", "Ring & partner"]];
let insightsView = "overview";
let settingsView = "general";
let segmentMove = null; // { name, from, slide }: lets the highlight glide from the old choice to the new one

function segmented(name, views, current) {
  const index = Math.max(0, views.findIndex(([id]) => id === current));
  const from = segmentMove?.name === name ? segmentMove.from : index;
  return `<div class="segmented" data-segmented="${name}" data-index="${index}" style="--count:${views.length};--index:${from}" role="tablist"><span class="seg-pill"></span>${views.map(([id, label]) =>
    `<button role="tab" aria-selected="${id === current}" class="${id === current ? "on" : ""}" data-seg="${name}:${id}">${label}</button>`).join("")}</div>`;
}

const segmentBody = (name, html) => `<div class="seg-body ${segmentMove?.name === name ? segmentMove.slide : ""}">${html}</div>`;

function chooseSegment(button) {
  const [name, id] = button.dataset.seg.split(":");
  const views = name === "insights" ? INSIGHT_VIEWS : SETTINGS_VIEWS;
  const current = name === "insights" ? insightsView : settingsView;
  if (id === current) return;
  lightTouch();
  const from = views.findIndex(([view]) => view === current);
  const to = views.findIndex(([view]) => view === id);
  segmentMove = { name, from, slide: to > from ? "from-right" : "from-left" };
  if (name === "insights") insightsView = id; else settingsView = id;
  render();
}

// ---- Insights ----

const PHASE_TONES = { period: "var(--period)", follicular: "var(--accent)", ovulation: "var(--good)", luteal: "var(--warn)", premenstrual: "var(--bad)" };

// The average cycle drawn as a wheel: period, the days before the fertile window, the fertile window, and the
// luteal phase, with a dot for where you are today.
function cycleWheel(length, periodDays, ovulationDay, cycleDay) {
  const radius = 52, circumference = 2 * Math.PI * radius, gap = 2.2;
  const fertileStart = Math.max(periodDays + 1, ovulationDay - 5), fertileEnd = Math.min(length, ovulationDay + 1);
  const parts = [
    [1, periodDays, "var(--wheel-period)"], [periodDays + 1, fertileStart - 1, "var(--wheel-follicular)"],
    [fertileStart, fertileEnd, "var(--wheel-fertile)"], [fertileEnd + 1, length, "var(--wheel-luteal)"],
  ].filter(([from, to]) => to >= from);
  const arc = ([from, to, color], index) => {
    const start = ((from - 1) / length) * circumference, size = ((to - from + 1) / length) * circumference;
    return `<circle class="wheel-arc" style="animation-delay:${0.15 + index * 0.12}s" cx="70" cy="70" r="${radius}" fill="none" stroke="${color}" stroke-width="13" stroke-linecap="round"
      stroke-dasharray="${Math.max(size - gap - 13, 0.1)} ${circumference}" stroke-dashoffset="${-(start + gap / 2 + 6.5)}"/>`;
  };
  const angle = cycleDay ? ((Math.min(cycleDay, length) - 0.5) / length) * 2 * Math.PI : null;
  const marker = angle === null ? "" : `<circle class="wheel-today" cx="${70 + radius * Math.sin(angle)}" cy="${70 - radius * Math.cos(angle)}" r="8.5"/>`;
  return `<svg class="wheel" viewBox="0 0 140 140" aria-hidden="true"><g transform="rotate(-90 70 70)">
      <circle cx="70" cy="70" r="${radius}" fill="none" stroke="color-mix(in srgb, var(--ink) 7%, transparent)" stroke-width="13"/>${parts.map(arc).join("")}</g>${marker}
      <text x="70" y="66" text-anchor="middle" class="wheel-big">${cycleDay ? `Day ${cycleDay}` : `${length}`}</text>
      <text x="70" y="86" text-anchor="middle" class="wheel-small">${cycleDay ? `of about ${length}` : "day cycle"}</text></svg>`;
}

function renderInsights() {
  const days = mergedDays();
  const today = todayIso();
  const views = { overview: insightsOverview, body: insightsBody, accuracy: insightsAccuracy };
  return `${header("Insights")}${segmented("insights", INSIGHT_VIEWS, insightsView)}${segmentBody("insights", (views[insightsView] || insightsOverview)(days, today))}`;
}

function insightsOverview(days, today) {
  const insights = cycleInsights(days, today);
  const status = dailyStatus(days, today);
  const { current, finished } = buildCycles(days, today);
  const history = cycleLengthHistory(days, today);
  const number = (value) => (value === null || value === undefined ? "–" : value.toFixed(1));
  const length = Math.round(insights?.averageLength ?? status.prediction?.meanLength ?? 28);
  const periodDays = Math.max(1, Math.round(insights?.averagePeriodLength ?? 5));
  const ovulationDay = Math.round(insights?.averageOvulationDay ?? (status.prediction ? status.prediction.meanLength - status.prediction.lutealDays : length - 14));

  const hero = `<div class="hero-card">
      <div class="aurora" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="hero-card-text">
        <span class="eyebrow">${insights ? "Your average cycle" : "Getting to know you"}</span>
        ${insights ? `<div class="hero-number"><b>${insights.averageLength.toFixed(1)}</b><span>days</span></div>
          <div class="hero-sub">${escapeHtml(insights.regularity)}<br>${insights.shortest === insights.longest ? `${insights.shortest} days each time` : `${insights.shortest} to ${insights.longest} days`}</div>`
        : `<div class="hero-sub big">Your patterns appear after your first full cycle.</div><div class="hero-sub">${status.cycleDay ? `You're on day ${status.cycleDay}. Keep logging each morning.` : "Log a period start to begin."}</div>`}
      </div>
      ${cycleWheel(length, periodDays, ovulationDay, status.cycleDay)}
      <div class="wheel-legend"><span style="--c:var(--wheel-period)">Period</span><span style="--c:var(--wheel-follicular)">Follicular</span><span style="--c:var(--wheel-fertile)">Fertile</span><span style="--c:var(--wheel-luteal)">Luteal</span></div>
    </div>`;

  const metric = (label, value, unit, tone) => `<div class="metric" style="--tone:${tone}"><span class="metric-label">${label}</span><b>${value}</b><small>${unit}</small></div>`;
  const metrics = insights ? `<div class="metrics">
      ${metric("Period", number(insights.averagePeriodLength), "days on average", "var(--period)")}
      ${metric("Ovulation", insights.averageOvulationDay === null ? "–" : `Day ${Math.round(insights.averageOvulationDay)}`, "usually", "var(--good)")}
      ${metric("Luteal phase", number(insights.averageLutealDays), "days after ovulation", "var(--warn)")}
      ${metric("Ovulation found", insights.ovulationDetectedIn.replace(" of ", "/"), `in ${insights.cycleCount} cycle${insights.cycleCount === 1 ? "" : "s"}`, "var(--accent)")}
    </div>` : "";

  const patterns = phasePatterns(days, today);
  const highlight = patterns?.notes[0] ? `<div class="insight-note">${icon("spark")}<p>${escapeHtml(patterns.notes[0])}</p></div>` : "";
  const next = status.prediction && settings.mode !== "pregnant" ? `<div class="next-up">
      <div><span>Next period</span><b>${shortDate(status.prediction.nextPeriodStart)}</b></div>
      <div><span>Fertile window</span><b>${shortDate(status.prediction.fertileStart)} – ${shortDate(status.prediction.fertileEnd)}</b></div></div>` : "";

  return `${hero}${next}${metrics}${highlight}
    <h2>Temperature this cycle</h2><div class="card chart-card">${current ? temperatureChart(days, current, finished[finished.length - 1], today) : '<p class="muted">Log a period start to begin a cycle.</p>'}</div>
    <h2>Cycle lengths</h2><div class="card chart-card">${history.length ? lengthChart(history) : '<p class="muted">Your finished cycles will line up here.</p>'}</div>`;
}

function insightsBody(days, today) {
  const patterns = phasePatterns(days, today);
  const hasOura = Object.keys(ouraDays).length > 0;
  const value = (number, format) => (number === null ? "–" : format(number));
  const phaseHtml = patterns ? `<h2>Heart, HRV and sleep by phase</h2>
    <div class="card phase-card"><div class="phase-key"><span></span><span>Rest HR</span><span>HRV</span><span>Sleep</span></div>
      ${patterns.table.filter((row) => row.lowHr !== null || row.hrv !== null || row.sleepSec !== null).map((row) => `<div class="phase-row" style="--tone:${PHASE_TONES[row.phase]}">
        <span class="phase-name"><i></i>${row.label}</span>
        <span><b>${value(row.lowHr, (number) => number.toFixed(1))}</b><small>bpm</small></span>
        <span><b>${value(row.hrv, (number) => number.toFixed(0))}</b><small>ms</small></span>
        <span><b>${value(row.sleepSec, formatDuration)}</b><small>${value(row.efficiency, (number) => `${Math.round(number)}% eff.`)}</small></span></div>`).join("")}
      <p class="muted small-print">Nights from cycles with a confirmed ovulation. Sick and ignored nights are left out.</p></div>
    ${patterns.notes.map((note) => `<div class="insight-note">${icon("spark")}<p>${escapeHtml(note)}</p></div>`).join("")}`
    : `<div class="empty-card">${icon("ring")}<b>${hasOura ? "Patterns are on their way" : "See your body through the cycle"}</b><p>${hasOura ? "Heart rate, HRV and sleep by phase show up once a cycle with a confirmed ovulation has Oura nights." : "Connect your Oura ring to compare heart rate, HRV and sleep in each phase."}</p>${hasOura ? "" : '<button class="btn soft" data-go-settings="ring">Connect Oura</button>'}</div>`;

  const symptoms = symptomPatterns(days, today);
  const symptomHtml = `<h2>Symptom patterns</h2>${symptoms.length
    ? `<div class="card list-card">${symptoms.slice(0, 8).map((pattern) => `<div class="pattern-row" style="--tone:${PHASE_TONES[pattern.phase] || "var(--accent)"}"><span class="pattern-emoji">${symptomEmoji(pattern.name)}</span><div><b>${escapeHtml(pattern.name)}</b><span>${escapeHtml(pattern.text)}</span></div></div>`).join("")}</div>`
    : '<div class="card"><p class="muted">Log how you feel for a couple of cycles. Symptoms that keep landing in the same phase show up here.</p></div>'}`;

  const recentSick = Object.keys(days).filter((date) => date > addDays(today, -90) && days[date].autoIgnored);
  const sickHtml = hasOura ? `<h2>Sick nights</h2><div class="card sick-card"><b class="sick-count">${recentSick.length}</b><p><b>Night${recentSick.length === 1 ? "" : "s"} left out</b> in the last 90 days because they looked like illness or were very short. Open a day in the calendar to use one anyway.</p></div>` : "";
  return `${phaseHtml}${symptomHtml}${sickHtml}`;
}

function insightsAccuracy(days, today) {
  const accuracy = forecastAccuracy(days, today);
  const audit = safetyAudit(days, today);
  if (!accuracy && !audit) return '<div class="empty-card">' + icon("check") + '<b>Checks start after your first full cycle</b><p>Natural replays your own history to test its green days and forecasts.</p></div>';
  const greenShare = audit ? (audit.greenDays / audit.totalDays) * 100 : 0;
  return `${audit ? `<div class="card accuracy-card ${audit.greenInFertileWindow ? "warn" : "good"}">
      <span class="eyebrow">Safety check</span>
      <div class="accuracy-big"><b>${audit.greenInFertileWindow}</b><span>green days that fell in a fertile window</span></div>
      <div class="split-bar"><i style="width:${greenShare}%"></i></div>
      <div class="split-labels"><span><i class="dot green"></i>${audit.greenDays} green</span><span><i class="dot red"></i>${audit.redDays} red</span><span>${audit.totalDays} days replayed</span></div>
      <p class="muted">Natural replays your history day by day with only what it knew then. The goal is zero. This checks the code on your own data, not clinical accuracy.</p></div>` : ""}
    ${accuracy ? `<div class="card accuracy-card">
      <span class="eyebrow">Forecast accuracy</span>
      <div class="accuracy-big"><b>±${accuracy.averageErrorDays.toFixed(1)}</b><span>days off on average, across ${accuracy.cyclesChecked} cycle${accuracy.cyclesChecked === 1 ? "" : "s"}</span></div>
      <p class="muted">Each cycle's length was forecast using only the cycles before it, then compared with what really happened.</p></div>`
      : '<div class="card"><p class="muted">Forecast accuracy appears after three finished cycles.</p></div>'}`;
}

// A smooth line through the points (Catmull-Rom turned into Bézier curves).
function smoothPath(points) {
  if (points.length < 2) return "";
  const at = (index) => points[Math.max(0, Math.min(points.length - 1, index))];
  const pair = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
  let path = `M${pair(points[0])}`;
  for (let index = 0; index < points.length - 1; index++) {
    const [p0, p1, p2, p3] = [at(index - 1), at(index), at(index + 1), at(index + 2)];
    path += ` C${pair([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6])} ${pair([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6])} ${pair(p2)}`;
  }
  return path;
}

// This cycle's temperatures in your unit, with the previous cycle as a faint line, period days and the
// fertile window shaded, and the coverline and ovulation marked once confirmed.
function temperatureChart(days, cycle, previousCycle, today) {
  const options = temperatureOptions();
  const inUnit = (temp) => cleanTemperature(temp, options)?.value;
  const width = 340, height = 200, left = 34, right = 12, top = 18, bottom = 28;
  const totalDays = Math.max(daysBetween(cycle.start, today) + 1, previousCycle ? Math.min(previousCycle.length, 35) : 14, 14);
  const readings = (startDate) => {
    const points = [];
    for (let offset = 0; offset < totalDays; offset++) {
      const day = days[addDays(startDate, offset)];
      if (typeof day?.temp === "number") points.push({ offset, value: inUnit(day.temp), ignored: Boolean(day.badNight) });
    }
    return points;
  };
  const points = readings(cycle.start);
  if (!points.length) return '<p class="muted">No temperatures yet this cycle.</p>';
  const ghost = previousCycle ? readings(previousCycle.start).filter((point) => !point.ignored) : [];
  const ovulation = cycle.ovulation;
  const coverline = ovulation ? inUnit(ovulation.coverline) : null;
  const values = [...points, ...ghost].map((point) => point.value).concat(coverline ?? []);
  const step = options.unit === "F" ? 0.2 : 0.1;
  const low = Math.min(...values) - step, high = Math.max(...values) + step;
  const x = (offset) => left + (offset / (totalDays - 1)) * (width - left - right);
  const y = (value) => height - bottom - ((value - low) / (high - low)) * (height - top - bottom);
  const kept = points.filter((point) => !point.ignored);
  const line = smoothPath(kept.map((point) => [x(point.offset), y(point.value)]));
  const area = kept.length > 1 ? `<path fill="url(#temp-fill)" d="${line} L${x(kept[kept.length - 1].offset).toFixed(1)},${height - bottom} L${x(kept[0].offset).toFixed(1)},${height - bottom} Z"/>` : "";
  const band = (fromOffset, toOffset, color, opacity) => `<rect x="${x(Math.max(fromOffset - 0.5, 0))}" y="${top}" width="${Math.max(x(Math.min(toOffset + 0.5, totalDays - 1)) - x(Math.max(fromOffset - 0.5, 0)), 2)}" height="${height - top - bottom}" rx="6" fill="${color}" opacity="${opacity}"/>`;
  let periodEnd = -1;
  while (days[addDays(cycle.start, periodEnd + 1)]?.period) periodEnd++;
  const ovulationOffset = ovulation ? daysBetween(cycle.start, ovulation.ovulationDate) : null;
  const bands = (periodEnd >= 0 ? band(0, periodEnd, "var(--period)", 0.13) : "") + (ovulationOffset !== null ? band(ovulationOffset - 5, ovulationOffset + 1, "var(--bad)", 0.08) : "");
  const todayOffset = daysBetween(cycle.start, today);
  const dots = points.map((point) => point.ignored
    ? `<circle cx="${x(point.offset)}" cy="${y(point.value)}" r="3" fill="none" stroke="var(--muted)" stroke-width="1.5"/>`
    : `<circle cx="${x(point.offset)}" cy="${y(point.value)}" r="${point.offset === todayOffset ? 5 : 2.6}" class="${point.offset === todayOffset ? "today-dot" : ""}" fill="${point.offset === todayOffset ? "var(--ink)" : "var(--accent)"}"/>`).join("");
  const label = (value) => `${value.toFixed(1)}°`;
  const gridLines = [high - step, (high + low) / 2, low + step].map((value) => `<line x1="${left}" x2="${width - right}" y1="${y(value)}" y2="${y(value)}" class="grid-line"/><text x="${left - 6}" y="${y(value) + 3}" text-anchor="end">${label(value)}</text>`).join("");
  const coverlineHtml = coverline !== null ? `<line x1="${left}" x2="${width - right}" y1="${y(coverline)}" y2="${y(coverline)}" stroke="var(--good)" stroke-width="1.4" stroke-dasharray="4 4"/>` : "";
  const ovulationHtml = ovulationOffset !== null ? `<line x1="${x(ovulationOffset)}" x2="${x(ovulationOffset)}" y1="${top}" y2="${height - bottom}" stroke="var(--good)" stroke-width="1.4"/><g class="ov-tag"><rect x="${x(ovulationOffset) - 30}" y="${top - 14}" width="60" height="17" rx="8.5" fill="var(--good)"/><text x="${x(ovulationOffset)}" y="${top - 2}" text-anchor="middle">Ovulation</text></g>` : "";
  const latest = kept[kept.length - 1];
  return `<div class="chart-head"><div><b>${latest ? formatTemp(days[addDays(cycle.start, latest.offset)].temp) : "–"}</b><span>${latest?.offset === todayOffset ? "this morning" : `on cycle day ${latest ? latest.offset + 1 : "–"}`}</span></div>
      <span class="chart-chip ${ovulation ? "good" : ""}">${ovulation ? `Ovulated ${shortDate(ovulation.ovulationDate)}` : "Shift not confirmed yet"}</span></div>
    <svg class="chart" viewBox="0 0 ${width} ${height}"><defs>
      <linearGradient id="temp-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent)" stop-opacity=".32"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient>
      <linearGradient id="temp-line" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent-2)"/></linearGradient></defs>
      ${bands}${gridLines}${area}${coverlineHtml}${ovulationHtml}
      ${ghost.length > 1 ? `<path fill="none" stroke="var(--muted)" stroke-opacity=".4" stroke-width="1.6" stroke-dasharray="2 4" stroke-linecap="round" d="${smoothPath(ghost.map((point) => [x(point.offset), y(point.value)]))}"/>` : ""}
      <path class="draw" pathLength="1" fill="none" stroke="url(#temp-line)" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round" d="${line}"/>${dots}
      <text x="${left}" y="${height - 8}">Day 1</text><text x="${width - right}" y="${height - 8}" text-anchor="end">Day ${totalDays}</text></svg>
    <div class="chart-legend"><span><i class="lg-line"></i>This cycle</span>${ghost.length ? '<span><i class="lg-ghost"></i>Last cycle</span>' : ""}${periodEnd >= 0 ? '<span><i class="lg-band period"></i>Period</span>' : ""}${ovulation ? '<span><i class="lg-band fertile"></i>Fertile</span><span><i class="lg-dash"></i>Coverline</span>' : ""}${points.some((point) => point.ignored) ? '<span><i class="lg-ring"></i>Ignored</span>' : ""}</div>`;
}

function lengthChart(history) {
  const recent = history.slice(-12);
  const width = 340, height = 170, gap = 8, top = 22, bottom = 22;
  const average = recent.reduce((sum, cycle) => sum + cycle.length, 0) / recent.length;
  const maxLength = Math.max(...recent.map((cycle) => cycle.length), 35);
  const barWidth = Math.min((width - gap * (recent.length + 1)) / recent.length, 30);
  const leftEdge = (width - (barWidth * recent.length + gap * (recent.length - 1))) / 2;
  const barTop = (length) => height - bottom - (length / maxLength) * (height - top - bottom);
  const bars = recent.map((cycle, index) => {
    const barX = leftEdge + index * (barWidth + gap);
    const isLast = index === recent.length - 1;
    return `<rect x="${barX}" y="${barTop(cycle.length)}" width="${barWidth}" height="${height - bottom - barTop(cycle.length)}" fill="url(#bar-fill)" opacity="${isLast ? 1 : 0.5}" rx="${Math.min(9, barWidth / 2)}" class="bar" style="animation-delay:${index * 0.045}s"/>
      <text x="${barX + barWidth / 2}" y="${barTop(cycle.length) - 6}" text-anchor="middle" class="${isLast ? "bar-label strong" : "bar-label"}">${cycle.length}</text>
      <text x="${barX + barWidth / 2}" y="${height - 6}" text-anchor="middle">${prettyDate(cycle.start, { month: "narrow" })}</text>`;
  }).join("");
  const averageY = barTop(average);
  return `<div class="chart-head"><div><b>${average.toFixed(1)} days</b><span>average of the last ${recent.length}</span></div></div>
    <svg class="chart" viewBox="0 0 ${width} ${height}"><defs><linearGradient id="bar-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--accent-2)"/><stop offset="1" stop-color="var(--accent)"/></linearGradient></defs>
      ${bars}<line x1="8" x2="${width - 8}" y1="${averageY}" y2="${averageY}" stroke="var(--ink)" stroke-opacity=".35" stroke-width="1.2" stroke-dasharray="3 5"/></svg>`;
}

// "20261219153909" -> "Dec 19, 15:39", the time this version was published.
const versionLabel = (version) => /^\d{12}/.test(version)
  ? `${shortDate(`${version.slice(0, 4)}-${version.slice(4, 6)}-${version.slice(6, 8)}`)}, ${version.slice(8, 10)}:${version.slice(10, 12)}` : `v${version}`;

// ---- Settings: General, Doctor report, Ring & partner ----

const MODES = [
  { id: "tracking", label: "Tracking", text: "Phases, temperature and body signals", icon: "orbit", tone: "var(--accent)" },
  { id: "conceive", label: "Trying to conceive", text: "Spot your most fertile days", icon: "heart", tone: "var(--period)" },
  { id: "birth_control", label: "Birth control", text: "Clear green and red days", icon: "shield", tone: "var(--good)" },
  { id: "pregnant", label: "Pregnant", text: "Week by week, with a due date", icon: "bloom", tone: "var(--accent-2)" },
];
const modeOf = (id) => MODES.find((mode) => mode.id === id) || MODES[0];

function renderSettings() {
  const views = { general: settingsGeneral, report: settingsReport, ring: settingsRing };
  return `${header("Settings")}${segmented("settings", SETTINGS_VIEWS, settingsView)}${segmentBody("settings", (views[settingsView] || settingsGeneral)())}`;
}

// One settings row. tone colors its icon; a row with a switch toggles in place, the rest open a sheet.
const settingsRow = ({ id, iconName, tone, label, value = "", detail = "", toggle = null }) =>
  `<div class="row set-row" role="button" tabindex="0" id="${id}" style="--tone:${tone}"><div class="icon">${icon(iconName)}</div>
    <div class="grow"><span class="row-label">${label}</span>${detail ? `<small>${detail}</small>` : ""}</div>
    ${toggle ? `<button class="switch ${toggle.on ? "on" : ""}" id="${toggle.id}" role="switch" aria-checked="${toggle.on}" aria-label="${label}"><i></i></button>` : `<div class="value">${value}</div><span class="chevron">›</span>`}</div>`;

function settingsGeneral() {
  const options = temperatureOptions();
  const mode = modeOf(settings.mode);
  const backupDetail = !backupConfigured() ? "Needs your Oura worker" : settings.lastBackupAt ? `Saved ${backupLabel(settings.lastBackupAt)}` : "Not saved yet";
  return `<h2>Appearance</h2>
    <div class="themes">${THEMES.map(([id, label, color]) => `<button class="theme ${settings.theme === id ? "on" : ""}" data-theme-choice="${id}" aria-label="${label} theme"><span class="theme-dot" style="background:${color}">${icon("check")}</span>${label}</button>`).join("")}</div>
    <h2>Your cycle</h2><div class="group">
      ${settingsRow({ id: "open-mode", iconName: mode.icon, tone: mode.tone, label: "Purpose", value: mode.label })}
      ${settingsRow({ id: "open-temp", iconName: "thermo", tone: "var(--warn)", label: "Temperature", value: `°${options.unit} · ${formatTemp(0)}` })}
    </div>
    <h2>Backup and data</h2><div class="group">
      ${settingsRow({ id: "open-backup", iconName: "cloud", tone: "var(--accent)", label: "Automatic backup", detail: backupDetail, toggle: backupConfigured() ? { id: "backup-switch", on: settings.autoBackup } : null })}
      ${settingsRow({ id: "open-restore", iconName: "restore", tone: "var(--good)", label: "Restore backup" })}
      ${settingsRow({ id: "data-export", iconName: "share", tone: "var(--accent-2)", label: "Save a backup file" })}
      <label class="row set-row" style="--tone:var(--muted)"><div class="icon">${icon("disk")}</div><div class="grow"><span class="row-label">Open a backup file</span></div><span class="chevron">›</span><input type="file" id="data-import" accept="application/json,.json" hidden></label>
    </div>
    <h2>App</h2><div class="group">
      ${settingsRow({ id: "update-app", iconName: "sync", tone: "var(--muted)", label: "Check for updates", value: loadedVersion ? versionLabel(loadedVersion) : "" })}
    </div>
    <p class="muted footnote">Your log lives on this phone. The automatic backup is encrypted on the phone before it goes to your own Oura worker, and never to GitHub. Natural is not a medical device and is not clinically proven.</p>`;
}

// ---- Doctor report ----

function periodLength(days, start) {
  let length = 0;
  while (days[addDays(start, length)]?.period) length++;
  return length;
}

function reportData() {
  const days = mergedDays();
  const today = todayIso();
  const insights = cycleInsights(days, today);
  const { finished, current } = buildCycles(days, today);
  const cycles = finished.slice(-12).reverse().map((cycle) => ({
    start: cycle.start, length: cycle.length, period: periodLength(days, cycle.start),
    ovulationDay: cycle.ovulation && cycle.ovulationPlausible ? cycle.ovulationDay : null,
    luteal: cycle.ovulation && cycle.ovulationPlausible ? cycle.lutealDays : null,
  }));
  const since = addDays(today, -180);
  const tally = {};
  for (const [date, day] of Object.entries(days)) if (date >= since) for (const name of day.symptoms || []) tally[name] = (tally[name] || 0) + 1;
  const symptoms = Object.entries(tally).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const sex = Object.entries(days).filter(([date, day]) => date >= addDays(today, -30) && day.sex).length;
  return { today, insights, cycles, current, symptoms, sex, positiveTests: Object.values(days).filter((day) => day.pregnancyTest === "positive").length };
}

function reportText(data = reportData()) {
  const { today, insights, cycles, current, symptoms } = data;
  if (!insights) return "Not enough data yet. Log at least one full cycle.";
  const lines = [
    `Cycle summary as of ${today}`,
    `Cycles tracked: ${insights.cycleCount}${current ? ` (current cycle started ${current.start})` : ""}`,
    `Average cycle length: ${insights.averageLength.toFixed(1)} days (shortest ${insights.shortest}, longest ${insights.longest}), ${insights.regularity.toLowerCase()}`,
    `Average period length: ${insights.averagePeriodLength.toFixed(1)} days`,
  ];
  if (insights.averageLutealDays !== null) lines.push(`Average luteal phase: ${insights.averageLutealDays.toFixed(1)} days (ovulation found in ${insights.ovulationDetectedIn} cycles)`);
  if (insights.averageOvulationDay !== null) lines.push(`Usual ovulation: cycle day ${Math.round(insights.averageOvulationDay)}`);
  lines.push("", "Recent cycles (start, length, period, ovulation day, luteal phase):");
  cycles.forEach((cycle) => lines.push(`${cycle.start}: ${cycle.length} days, period ${cycle.period}, ovulation ${cycle.ovulationDay ? `day ${cycle.ovulationDay}` : "not confirmed"}, luteal ${cycle.luteal ?? "–"}`));
  if (symptoms.length) lines.push("", `Most logged symptoms (last 6 months): ${symptoms.map(([name, count]) => `${name} (${count})`).join(", ")}`);
  lines.push("", "Source: self-tracked waking temperature, Oura ring nights and logs. Not a medical device.");
  return lines.join("\n");
}

function settingsReport() {
  const data = reportData();
  const { insights, cycles, symptoms } = data;
  if (!insights) return `<div class="empty-card">${icon("report")}<b>Your report builds itself</b><p>After your first full cycle, a clean summary for your doctor appears here, ready to share.</p></div>`;
  const number = (value) => (value === null ? "–" : value.toFixed(1));
  const fact = (label, value) => `<div class="fact"><span>${label}</span><b>${value}</b></div>`;
  return `<div class="card report-card">
      <div class="report-head"><div><span class="eyebrow">Cycle summary</span><b>${insights.cycleCount} cycle${insights.cycleCount === 1 ? "" : "s"} tracked</b></div><span class="muted">${prettyDate(data.today, { month: "short", day: "numeric", year: "numeric" })}</span></div>
      <div class="facts">${fact("Average cycle", `${number(insights.averageLength)} days`)}${fact("Range", `${insights.shortest}–${insights.longest} days`)}${fact("Regularity", insights.regularity)}
        ${fact("Average period", `${number(insights.averagePeriodLength)} days`)}${fact("Luteal phase", insights.averageLutealDays === null ? "–" : `${number(insights.averageLutealDays)} days`)}${fact("Usual ovulation", insights.averageOvulationDay === null ? "–" : `Day ${Math.round(insights.averageOvulationDay)}`)}</div>
    </div>
    <h2>Recent cycles</h2>
    <div class="card cycle-table"><div class="ct-row ct-head"><span>Started</span><span>Length</span><span>Period</span><span>Ovulation</span><span>Luteal</span></div>
      ${cycles.map((cycle) => `<div class="ct-row"><span>${prettyDate(cycle.start, { month: "short", day: "numeric" })}</span><span><b>${cycle.length}</b></span><span>${cycle.period}</span><span>${cycle.ovulationDay ? `Day ${cycle.ovulationDay}` : "–"}</span><span>${cycle.luteal ?? "–"}</span></div>`).join("")}</div>
    ${symptoms.length ? `<h2>Most logged, last 6 months</h2><div class="chips report-symptoms">${symptoms.map(([name, count]) => `<span class="tag">${symptomEmoji(name)} ${escapeHtml(name)} <b>${count}</b></span>`).join("")}</div>` : ""}
    <div class="action-pair"><button class="btn" id="report-share">${icon("share")}<span>Share summary</span></button><button class="btn soft" id="report-copy">Copy</button></div>
    <button class="btn soft" id="report-csv">${icon("disk")}<span>Every daily entry (CSV)</span></button>
    <p class="muted footnote">Self-tracked data. Natural is not a medical device.</p>`;
}

// ---- Oura ring and partner view ----

function settingsRing() {
  const nights = Object.keys(ouraDays).sort();
  const connected = backupConfigured();
  const status = dailyStatus(mergedDays(), todayIso());
  const wording = describeStatus(status, settings.mode);
  const lastNight = nights[nights.length - 1];
  return `<div class="card ring-card ${connected ? "connected" : ""}">
      <div class="oura-art" aria-hidden="true"><span></span></div>
      <div class="ring-card-text"><span class="eyebrow">Oura ring</span><b>${connected ? "Connected" : "Not connected"}</b>
        <span class="muted">${nights.length ? `${nights.length} nights on this phone · latest ${shortDate(lastNight)}` : "Temperature, heart rate, HRV and sleep sync each morning."}</span>
        ${settings.lastSyncAt ? `<span class="muted">Last synced ${backupLabel(settings.lastSyncAt)}</span>` : ""}</div>
    </div>
    <div class="action-pair">${connected ? `<button class="btn" id="ring-sync">${icon("sync")}<span>Sync now</span></button>` : ""}<button class="btn ${connected ? "soft" : ""}" id="open-oura">${connected ? "Connection" : "Connect Oura"}</button></div>
    <h2>Partner view</h2>
    <div class="card partner-card ${status.color}">
      <div class="partner-preview"><span class="partner-dot"></span><div><b>${escapeHtml(wording.headline)}</b><span>What your partner sees today</span></div></div>
      <p class="muted">A read-only snapshot of today's color. No temperatures, logs or notes are included. Share again whenever you want them to see a new day.</p>
      <div class="action-pair"><button class="btn" id="partner-share">${icon("share")}<span>Share link</span></button><button class="btn soft" id="partner-copy">Copy</button></div>
    </div>`;
}

// Opens the phone's share sheet, or falls back to copying (or downloading a file) where sharing isn't available.
async function shareOrCopy({ title, text, url }, button) {
  try {
    if (navigator.share) { await navigator.share({ title, text, url }); return; }
  } catch (error) { if (error.name === "AbortError") return; }
  await copyText(url || text, button);
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    if (button) { const label = button.querySelector("span") || button; const before = label.textContent; label.textContent = "Copied ✓"; setTimeout(() => { label.textContent = before; }, 1600); }
    haptic();
  } catch { toast("Couldn't copy. Try Share instead"); }
}

async function saveFile(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
  } catch (error) { if (error.name === "AbortError") return; }
  const url = URL.createObjectURL(blob);
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function goToSettings(view) {
  settingsView = view;
  if (currentTab === "settings") { closeSheet(); closeDrawer(); render(); window.scrollTo({ top: 0, behavior: "smooth" }); }
  else goTo("settings");
}

// ---- Side menu ----

const DRAWER_ITEMS = [
  { tab: "today", label: "Today", color: "var(--accent)" }, { tab: "calendar", label: "Calendar", color: "var(--period)" },
  { tab: "insights", label: "Insights", color: "var(--good)" }, { tab: "settings", label: "Settings", color: "var(--muted)" },
  { action: "report", label: "Doctor report", icon: "report", color: "var(--warn)" }, { action: "ring", label: "Ring & partner", icon: "ring", color: "var(--accent)" },
  { action: "mode", label: "Purpose", icon: "heart", color: "var(--bad)" },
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
  const judged = mergedDays()[date] || {};
  const autoReasons = judged.autoIgnored || judged.autoKept;
  const toggle = (label, key, isOn) => `<button class="chip ${key === "period" ? "period" : ""} ${isOn ? "on" : ""}" data-toggle="${key}">${label}</button>`;
  const choice = (name, field, options) => options.map(([value, label]) => `<button class="chip ${entry[field] === value ? "on" : ""}" data-group="${name}" data-value="${value}">${label}</button>`).join("");
  const yesNo = [["positive", "Positive"], ["negative", "Negative"]];
  openSheet(`
    <h3>${prettyDate(date, { weekday: "short", month: "long", day: "numeric" })}</h3>
    <div class="stack">
      <label class="field">Temperature ${typeof ouraTemp === "number" ? `(Oura gave ${formatDeviation(ouraTemp)}, ${formatTemp(ouraTemp)})` : "(same unit every day)"}</label>
      <div class="temp-row"><div class="grow-field"><input type="text" inputmode="decimal" id="log-temp" value="${typeof entry.temp === "number" ? Number(entry.temp.toFixed(2)) : ""}" placeholder="e.g. 0.25"></div><button class="chip" id="temp-sign" type="button" aria-label="Plus or minus">+ / −</button></div>
      <label class="field">Today</label>
      <div class="chips">${toggle("Period", "period", entry.period)}${toggle("Ignore this night's temperature", "badNight", entry.badNight)}${autoReasons ? toggle("Use this night anyway", "keepNight", entry.keepNight) : ""}</div>
      ${autoReasons ? `<p class="sheet-note">${judged.autoKind === "short" ? "This night was too short for a reliable temperature" : "This night looked like illness"}: ${escapeHtml(autoReasons.join(", "))}. ${entry.keepNight ? "You chose to use it anyway." : "Natural leaves it out automatically."}</p>` : ""}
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
      const entry = JSON.parse(JSON.stringify({
        temp,
        period: isOn('[data-toggle="period"]') || undefined,
        badNight: isOn('[data-toggle="badNight"]') || undefined,
        keepNight: isOn('[data-toggle="keepNight"]') || undefined,
        lhTest: groupValue("lh"), sex: groupValue("sex"), pregnancyTest: groupValue("preg"),
        symptoms: [...sheet.querySelectorAll("[data-symptom].on")].map((element) => element.dataset.symptom),
        notes: sheet.querySelector("#log-notes").value.trim() || undefined,
      }));
      if (!entry.symptoms.length) delete entry.symptoms;
      // A day with nothing left on it is removed, so it doesn't linger as an empty "Note" in recent entries.
      if (Object.keys(entry).length) manualDays[date] = entry; else delete manualDays[date];
      save("days", manualDays);
      haptic();
      closeSheet();
      render();
      toast("Saved");
    });
  }, "Save");
}

// ---- "Why red/green today?": the rule that decided, every check it needs, and the rule as code ----

function ruleExplanation(rule) {
  const s = SETTINGS;
  const rules = {
    "no-cycle": { title: "Waiting for a first period", code: "status = RED  // until a period start is logged" },
    "early-shift": {
      title: "Checking an early temperature rise",
      code: `shiftIsEarly = shiftDay < usualOvulation - yourSpread
trusted = !shiftIsEarly
       || (raisedDays >= ${s.sustainedHighDaysForEarlyShift} && averageRise >= ${s.thirdDayRise}°)
status = trusted ? checkGreenAfterOvulation() : RED`,
    },
    "after-ovulation": {
      title: "Rule: after ovulation is confirmed",
      code: `green = shiftConfirmed  // 3 readings over the 6 before, 3rd ≥ +${s.thirdDayRise}°
     && finishedCycles >= ${s.cyclesNeededAfterShift}
     && today >= confirmedOn + (lhBacksShift ? 1 : ${1 + s.extraDaysWithoutLh})
     && today >= lastPositiveLH + ${s.daysFromLhToSafe}
     && latestTemp > coverline + ${s.minimumRise}°`,
    },
    "before-ovulation": {
      title: "Rule: before ovulation is confirmed",
      code: `lastSafeDay = min(
  ${s.absoluteSafeCycleDay},
  earliestOvulationDay - 7,  // minus-8 rule
  earliestOvulationDay - ${s.fertileDaysBeforeOvulation} - spread - ${s.safetyMarginDays}
)
green = finishedCycles >= ${s.cyclesNeededForGreen}
     && cyclesWithOvulation >= ${s.cyclesNeededForGreen}
     && lastCycleOvulated
     && tempInLast(${s.maxDaysWithoutTemp} days)
     && !positiveLHInLast(${s.lhFertileDays} days)
     && cycleDay <= lastSafeDay`,
    },
  };
  return rules[rule] || { title: "Status", code: "status = RED  // anything uncertain is red" };
}

function openWhySheet() {
  const days = mergedDays();
  const today = todayIso();
  const status = dailyStatus(days, today);
  const explanation = ruleExplanation(status.rule);
  const { current } = buildCycles(days, today);
  const leftOut = current ? Object.keys(days).filter((date) => date >= current.start && date <= today && days[date].badNight).sort().reverse() : [];
  const isGreen = status.color === "green";
  openSheet(`<h3>Why ${status.color} today</h3>
    <div class="why-top ${status.color}">${statusPill(describeStatus(status, settings.mode).headline, status.color)}<p><b>${escapeHtml(explanation.title)}</b>${isGreen ? "Every check below passed." : "Red until every check below passes. Anything uncertain stays red."}</p></div>
    <ul class="checklist">${status.checks.map((item) => `<li class="${item.ok ? "ok" : "no"}"><span>${item.ok ? "✓" : "✕"}</span>${escapeHtml(item.text)}</li>`).join("")}</ul>
    <label class="field">The rule, exactly as the app runs it</label>
    <pre class="rule-code">${escapeHtml(explanation.code)}</pre>
    ${leftOut.length ? `<label class="field">Nights left out this cycle</label><ul class="checklist muted-list">${leftOut.map((date) => `<li class="skip"><span>–</span>${shortDate(date)}: ${escapeHtml(days[date].autoIgnored ? `looked sick (${days[date].autoIgnored.join(", ")})` : "you marked it ignored")}</li>`).join("")}</ul>` : ""}
    <p class="muted footnote">Every number comes from published research (Sensiplan, Wilcox 1995, Bull 2019). Natural is not clinically validated.</p>`);
}

// ---- Purpose picker: one card per mode; the tapped card lights up, then the sheet closes ----

function openModeSheet() {
  openSheet(`<h3>Purpose</h3>
    <div class="mode-list">${MODES.map((mode, index) => `<button class="mode-card ${settings.mode === mode.id ? "on" : ""}" data-mode="${mode.id}" style="--tone:${mode.tone};animation-delay:${0.04 + index * 0.05}s" aria-pressed="${settings.mode === mode.id}">
      <span class="mode-icon">${icon(mode.icon)}</span><span class="mode-text"><b>${mode.label}</b><small>${mode.text}</small></span><span class="mode-radio">${icon("check")}</span></button>`).join("")}</div>`, (sheet) => {
    let chosen = false;
    sheet.querySelectorAll("[data-mode]").forEach((button) => button.addEventListener("click", () => {
      if (chosen) return;
      chosen = true;
      haptic();
      const id = button.dataset.mode;
      sheet.querySelectorAll("[data-mode]").forEach((other) => { other.classList.toggle("on", other === button); other.setAttribute("aria-pressed", other === button); });
      button.classList.add("chosen");
      setTimeout(() => {
        if (id === "pregnant") return openPregnancySheet();
        const changed = settings.mode !== id;
        settings.mode = id;
        save("settings", settings);
        closeSheet();
        render();
        if (changed) toast(`Purpose: ${modeOf(id).label}`);
      }, 360);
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

function openTemperatureSheet() {
  const options = temperatureOptions();
  const calibrated = calibrateBaseline(ouraDays, manualDays);
  const baselineInUnit = (celsius) => (options.unit === "F" ? celsius * 9 / 5 + 32 : celsius).toFixed(options.unit === "F" ? 1 : 2);
  openSheet(`<h3>Temperature</h3><p class="muted">Oura measures how far each night is from your own normal. Natural adds that to your baseline to show a clean body temperature on the ring.</p>
    <div class="stack"><label class="field">Unit</label><div class="chips"><button class="chip ${options.unit === "F" ? "on" : ""}" data-unit="F">°F</button><button class="chip ${options.unit === "C" ? "on" : ""}" data-unit="C">°C</button></div>
    <label class="field">Your baseline (°${options.unit})</label><input type="text" inputmode="decimal" id="temp-baseline" value="${settings.tempBaselineC !== null && settings.tempBaselineC !== undefined ? baselineInUnit(settings.tempBaselineC) : ""}" placeholder="${baselineInUnit(calibrated ?? DEFAULT_BASELINE_C)}">
    <p class="muted">${calibrated !== null ? `Calibrated from your thermometer readings: ${baselineInUnit(calibrated)}°${options.unit}.` : `Leave empty to use ${baselineInUnit(DEFAULT_BASELINE_C)}°${options.unit} (shown with ≈), or log a few waking thermometer readings on Oura nights to calibrate it.`}</p>
    <button class="btn" id="temp-save" style="margin-top:12px">Save</button></div>`, (sheet) => {
    sheet.querySelectorAll("[data-unit]").forEach((chip) => chip.addEventListener("click", () => {
      lightTouch();
      sheet.querySelectorAll("[data-unit]").forEach((other) => other.classList.toggle("on", other === chip));
    }));
    sheet.querySelector("#temp-save").addEventListener("click", () => {
      const unit = sheet.querySelector("[data-unit].on").dataset.unit;
      const text = sheet.querySelector("#temp-baseline").value.replace(",", ".").trim();
      const value = Number(text);
      // The baseline is typed in the unit shown when the sheet opened.
      const celsius = text === "" || Number.isNaN(value) ? null : options.unit === "F" || value > 50 ? (value - 32) * 5 / 9 : value;
      if (celsius !== null && (celsius < 34 || celsius > 39)) return toast("That baseline looks off. Try something like 97.7");
      settings.tempUnit = unit;
      settings.tempBaselineC = celsius === null ? null : Number(celsius.toFixed(2));
      save("settings", settings);
      closeSheet();
      render();
      toast("Saved");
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
  document.querySelector("nav").hidden = false;
  glowTone = "";
  app.innerHTML = { today: renderToday, calendar: renderCalendar, insights: renderInsights, settings: renderSettings }[currentTab]();
  document.body.dataset.glow = glowTone;
  const tabs = [...document.querySelectorAll("nav button")];
  tabs.forEach((button) => button.classList.toggle("active", button.dataset.tab === currentTab));
  document.querySelector("nav").style.setProperty("--tab-index", tabs.findIndex((button) => button.dataset.tab === currentTab));
  app.classList.toggle("entering", enteringTab);
  monthSlide = "";
  // Reading the width makes the browser lay out the old position first, so the highlight glides to the new one.
  if (segmentMove) document.querySelectorAll("[data-segmented]").forEach((control) => { void control.offsetWidth; control.style.setProperty("--index", control.dataset.index); });
  segmentMove = null;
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
  on("open-mode", "click", () => { lightTouch(); openModeSheet(); });
  on("open-oura", "click", openOuraSheet);
  on("open-stats", "click", () => { lightTouch(); goTo("insights"); });
  document.querySelectorAll("[data-seg]").forEach((element) => element.addEventListener("click", () => chooseSegment(element)));
  document.querySelectorAll("[data-go-settings]").forEach((element) => element.addEventListener("click", () => { lightTouch(); goToSettings(element.dataset.goSettings); }));
  // Rows are role="button" divs (one holds a switch), so Enter and Space work as on a real button.
  document.querySelectorAll(".set-row[role=button]").forEach((element) => element.addEventListener("keydown", (event) => {
    if ((event.key === "Enter" || event.key === " ") && event.target === element) { event.preventDefault(); element.click(); }
  }));
  on("backup-switch", "click", (event) => {
    event.stopPropagation();
    lightTouch();
    settings.autoBackup = !settings.autoBackup;
    save("settings", settings);
    event.currentTarget.classList.toggle("on", settings.autoBackup);
    event.currentTarget.setAttribute("aria-checked", settings.autoBackup);
    toast(settings.autoBackup ? "Automatic backup on" : "Automatic backup off");
    if (settings.autoBackup) scheduleBackup();
  });
  on("report-share", "click", (event) => shareOrCopy({ title: "Cycle summary", text: reportText() }, event.currentTarget));
  on("report-copy", "click", (event) => copyText(reportText(), event.currentTarget));
  on("report-csv", "click", () => saveFile(new Blob([toCsv(mergedDays())], { type: "text/csv" }), `natural-${todayIso()}.csv`));
  on("ring-sync", "click", async (event) => {
    const button = event.currentTarget;
    if (button.classList.contains("busy")) return;
    lightTouch();
    button.classList.add("busy");
    await refreshFromOura();
  });
  on("partner-share", "click", (event) => shareOrCopy({ title: "Natural", text: "Today's status", url: partnerLinkFor(dailyStatus(mergedDays(), todayIso())) }, event.currentTarget));
  on("partner-copy", "click", (event) => copyText(partnerLinkFor(dailyStatus(mergedDays(), todayIso())), event.currentTarget));
  on("open-why", "click", () => { lightTouch(); openWhySheet(); });
  on("open-why-row", "click", () => { lightTouch(); openWhySheet(); });
  on("open-temp", "click", openTemperatureSheet);
  on("open-backup", "click", openBackupSheet);
  on("open-restore", "click", openRestoreSheet);
  document.querySelectorAll("[data-prompt]").forEach((element) => element.addEventListener("click", () => handlePrompt(element)));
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
  const cleaned = JSON.parse(JSON.stringify(entry));
  if (Object.keys(cleaned).length) manualDays[today] = cleaned; else delete manualDays[today];
  save("days", manualDays);
  render();
}

async function fetchOuraRange(start, end) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);
  let response;
  try {
    response = await fetch(`${settings.workerUrl}/temps?start=${start}&end=${end}`, { headers: { Authorization: `Bearer ${settings.appSecret}` }, signal: controller.signal });
  } catch (error) {
    throw new Error(navigator.onLine === false ? "you're offline" : error.name === "AbortError" ? "your worker took too long to answer" : "couldn't reach your worker");
  } finally { clearTimeout(timer); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 401 ? "the app secret doesn't match" : body.error || `worker answered ${response.status}`);
  return body;
}

// The first sync pulls six months in two-month pieces; later syncs only the last week or so.
// Returns the updated nights; ouraDays is replaced only when every piece arrived.
async function fetchOura() {
  const today = todayIso();
  const detailed = Object.keys(ouraDays).filter((date) => ouraDays[date].lowHr !== undefined || ouraDays[date].sleepSec !== undefined).sort();
  let start = detailed.length ? addDays(detailed[detailed.length - 1], -7) : addDays(today, -179);
  const nights = { ...ouraDays };
  while (start <= today) {
    const end = addDays(start, 59) < today ? addDays(start, 59) : today;
    Object.assign(nights, await fetchOuraRange(start, end));
    start = addDays(end, 1);
  }
  return nights;
}

async function syncOura() {
  settings.workerUrl = document.getElementById("set-worker").value.trim().replace(/\/$/, "");
  settings.appSecret = document.getElementById("set-secret").value.trim();
  save("settings", settings);
  const message = document.getElementById("sync-message");
  if (!settings.workerUrl || !settings.appSecret) { message.textContent = "Add the worker address and app secret first."; return; }
  if (!/^https:\/\//.test(settings.workerUrl)) { message.textContent = "The worker address should start with https://"; return; }
  message.textContent = "Syncing...";
  try {
    ouraDays = await fetchOura();
    save("oura", ouraDays);
    rememberSync();
    message.textContent = `Synced ${Object.keys(ouraDays).length} nights.`;
    haptic();
    render();
  } catch (error) {
    message.textContent = `Sync failed: ${error.message}.`;
  }
}

function rememberSync() {
  settings.lastSyncAt = new Date().toISOString();
  localStorage.setItem("natural.settings", JSON.stringify(settings));
}

// Pull-to-refresh and "Sync now": re-sync Oura when it is set up.
async function refreshFromOura() {
  if (!settings.workerUrl || !settings.appSecret) return toast("Connect Oura in Settings to sync");
  try {
    ouraDays = await fetchOura();
    save("oura", ouraDays);
    rememberSync();
    toast(`Synced ${Object.keys(ouraDays).length} nights`);
  } catch (error) {
    toast(`Sync failed: ${error.message}`);
  }
  if (!document.activeElement?.matches("input, textarea")) render();
}

// ---- Backup and restore ----

const backupConfigured = () => Boolean(settings.workerUrl && settings.appSecret);
const backupLabel = (iso) => `${shortDate(iso.slice(0, 10))}, ${new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;

function backupData() {
  const { mode, theme, pregnancyStart, tempUnit, tempBaselineC } = settings;
  return { version: 2, createdAt: new Date().toISOString(), days: manualDays, settings: { mode, theme, pregnancyStart, tempUnit, tempBaselineC } };
}

// Settings are written straight to storage here, so recording the backup time never schedules another backup.
function rememberBackupTime(savedAt) {
  settings.lastBackupAt = savedAt;
  localStorage.setItem("natural.settings", JSON.stringify(settings));
}

let backupTimer;
function scheduleBackup() {
  if (!settings.autoBackup || !backupConfigured()) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => runBackup(), 4000);
}

// Never uploads an empty log, so a fresh or wiped phone cannot overwrite a good backup.
async function runBackup({ quiet = true } = {}) {
  if (!backupConfigured() || !Object.keys(manualDays).length) { if (!quiet) toast("Nothing to back up yet"); return false; }
  try {
    const { savedAt } = await uploadBackup(settings.workerUrl, settings.appSecret, backupData());
    rememberBackupTime(savedAt);
    if (!quiet) toast("Backed up");
    return true;
  } catch (error) {
    if (!quiet) toast(`Backup failed: ${error.message}`);
    return false;
  }
}

function restoreFrom(data, label) {
  const previous = { days: manualDays, settings: { ...settings } };
  manualDays = data.days || {};
  settings = { ...settings, ...data.settings };
  save("days", manualDays);
  save("settings", settings);
  applyTheme();
  closeSheet();
  render();
  toast(`Restored ${label}`, () => {
    manualDays = previous.days; settings = previous.settings;
    save("days", manualDays); save("settings", settings); applyTheme(); render();
  });
}

function openBackupSheet() {
  if (!backupConfigured()) {
    openSheet(`<h3>Automatic backup</h3><p class="muted">Backups go to your own Oura worker, encrypted on this phone with your app secret first. Connect the worker in Oura ring settings to turn them on.</p>
      <div class="stack"><button class="btn" id="backup-oura">Set up Oura worker</button><button class="btn soft" id="backup-file">Download a backup file instead</button></div>`, (sheet) => {
      sheet.querySelector("#backup-oura").addEventListener("click", openOuraSheet);
      sheet.querySelector("#backup-file").addEventListener("click", exportData);
    });
    return;
  }
  openSheet(`<h3>Automatic backup</h3><p class="muted">Every change is encrypted on this phone and saved to your Oura worker a few seconds later, with a dated copy kept for 45 days. Only your app secret can unlock it.</p>
    <div class="stack"><div class="row"><div class="grow">Back up automatically</div><button class="chip ${settings.autoBackup ? "on" : ""}" id="backup-toggle">${settings.autoBackup ? "On" : "Off"}</button></div>
    <p class="muted" id="backup-status">${settings.lastBackupAt ? `Last saved ${backupLabel(settings.lastBackupAt)}.` : "Not saved yet."}</p>
    <button class="btn" id="backup-now">Back up now</button></div>`, (sheet) => {
    sheet.querySelector("#backup-toggle").addEventListener("click", (event) => {
      lightTouch();
      settings.autoBackup = !settings.autoBackup;
      save("settings", settings);
      event.target.classList.toggle("on", settings.autoBackup);
      event.target.textContent = settings.autoBackup ? "On" : "Off";
    });
    sheet.querySelector("#backup-now").addEventListener("click", async () => {
      sheet.querySelector("#backup-status").textContent = "Saving...";
      await runBackup({ quiet: false });
      sheet.querySelector("#backup-status").textContent = settings.lastBackupAt ? `Last saved ${backupLabel(settings.lastBackupAt)}.` : "Not saved yet.";
    });
  });
}

async function openRestoreSheet() {
  openSheet(`<h3>Restore backup</h3><p class="muted">Restoring replaces the log on this phone. You can undo it right after.</p>
    <div class="stack" id="restore-list">${backupConfigured() ? '<p class="muted">Looking for backups...</p>' : '<p class="muted">Connect your Oura worker to restore automatic backups.</p>'}</div>
    <label class="row" style="margin-top:14px"><div class="icon">${icon("disk")}</div><div class="grow">Restore from a file</div><input type="file" id="restore-file" accept="application/json" hidden></label>`, (sheet) => {
    sheet.querySelector("#restore-file").addEventListener("change", importData);
  });
  if (!backupConfigured()) return;
  const list = document.getElementById("restore-list");
  try {
    const dates = await listBackups(settings.workerUrl, settings.appSecret);
    const choices = [["latest", "Latest backup"], ...dates.map((date) => [date, prettyDate(date, { weekday: "short", month: "short", day: "numeric" })])];
    if (!list?.isConnected) return;
    list.innerHTML = dates.length ? choices.map(([date, label]) => `<button class="row" data-restore="${date}"><div class="icon">${icon("cloud")}</div><div class="grow">${label}</div><span class="chevron">›</span></button>`).join("") : '<p class="muted">No backups yet.</p>';
    list.querySelectorAll("[data-restore]").forEach((button) => button.addEventListener("click", async () => {
      lightTouch();
      button.querySelector(".grow").textContent = "Unlocking...";
      try {
        const { data, savedAt } = await downloadBackup(settings.workerUrl, settings.appSecret, button.dataset.restore);
        restoreFrom(data, `from ${backupLabel(savedAt)}`);
      } catch (error) { toast(`Restore failed: ${error.message}`); button.querySelector(".grow").textContent = "Try again"; }
    }));
  } catch (error) {
    if (list?.isConnected) list.innerHTML = `<p class="muted">Could not reach your worker: ${escapeHtml(error.message)}</p>`;
  }
}

// On open: back up if the last one is old; on an empty phone, offer the latest backup instead.
async function backupOnOpen() {
  if (!backupConfigured()) return;
  if (!Object.keys(manualDays).length) {
    try {
      const { data, savedAt } = await downloadBackup(settings.workerUrl, settings.appSecret);
      const count = Object.keys(data.days || {}).length;
      if (!count || Object.keys(manualDays).length || document.getElementById("sheet-holder")) return;
      openSheet(`<h3>Restore your data?</h3><p class="muted">This phone has no log yet, and your backup from ${backupLabel(savedAt)} has ${count} logged days.</p>
        <div class="stack"><button class="btn" id="restore-yes">Restore</button><button class="btn soft" id="restore-no">Start fresh</button></div>`, (sheet) => {
        sheet.querySelector("#restore-yes").addEventListener("click", () => restoreFrom(data, `from ${backupLabel(savedAt)}`));
        sheet.querySelector("#restore-no").addEventListener("click", closeSheet);
      });
    } catch { /* no backup yet, or offline */ }
    return;
  }
  const hoursSince = settings.lastBackupAt ? (Date.now() - Date.parse(settings.lastBackupAt)) / 3600000 : Infinity;
  if (settings.autoBackup && hoursSince > 20) runBackup();
}

function exportData() {
  saveFile(new Blob([JSON.stringify(backupData())], { type: "application/json" }), `natural-backup-${todayIso()}.json`);
}

async function importData(event) {
  try {
    const backup = JSON.parse(await event.target.files[0].text());
    if (!backup || typeof backup.days !== "object") throw new Error("not a Natural backup");
    restoreFrom(backup, "from file");
  } catch (error) {
    toast(`Import failed: ${error.message === "not a Natural backup" ? error.message : "that file isn't a Natural backup"}`);
  } finally {
    event.target.value = ""; // so picking the same file again still works
  }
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
  if (item.dataset.do === "report") return goToSettings("report");
  if (item.dataset.do === "ring") return goToSettings("ring");
  if (item.dataset.do === "mode") openModeSheet();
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
backupOnOpen();
if (settings.workerUrl && settings.appSecret) {
  fetchOura().then((body) => {
    ouraDays = body;
    save("oura", ouraDays);
    rememberSync();
    if (!document.getElementById("sheet-holder") && !document.activeElement?.matches("input, textarea")) render();
  }).catch(() => {});
}
