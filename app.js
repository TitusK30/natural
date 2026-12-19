import { dailyStatus, buildCycles, cycleLengthHistory, addDays, daysBetween } from "./algorithm.js";

const SYMPTOMS = ["Cramps", "Headache", "Bloating", "Mood swings", "Tender breasts", "Spotting", "Sick", "Alcohol", "Poor sleep"];
const MODE_LABELS = { tracking: "Tracking", conceive: "Trying to conceive", birth_control: "Birth control (not clinically validated)" };

const load = (key, fallback) => JSON.parse(localStorage.getItem(`natural.${key}`) || JSON.stringify(fallback));
const save = (key, value) => localStorage.setItem(`natural.${key}`, JSON.stringify(value));

let manualDays = load("days", {});
let ouraDays = load("oura", {});
let settings = load("settings", { mode: "tracking", workerUrl: "", appSecret: "" });
let currentTab = "today";
let selectedDate = todayIso();

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const escapeHtml = (text) => String(text ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

// Manual entries win over Oura for the same day.
function mergedDays() {
  const merged = {};
  for (const date of new Set([...Object.keys(ouraDays), ...Object.keys(manualDays)])) {
    merged[date] = { ...ouraDays[date], ...manualDays[date] };
  }
  return merged;
}

// ---- Status wording per mode ----

function describeStatus(status, mode) {
  const isGreen = status.color === "green";
  if (mode === "birth_control") {
    return {
      headline: isGreen ? "Green" : "Red",
      subline: isGreen ? "Not fertile today" : "Use protection or abstain",
      warning: "Not clinically validated. Do not rely on this alone for birth control.",
    };
  }
  if (mode === "conceive") {
    const headline = status.fertility === "peak" ? "Peak fertility" : isGreen ? "Low chance" : status.fertility === "high" ? "Fertile window" : "Possible";
    return { headline, subline: status.fertility === "peak" ? "Best days to try" : "", warning: "" };
  }
  return { headline: isGreen ? "Not fertile" : "Fertile or uncertain", subline: "", warning: "" };
}

// ---- Views ----

function renderToday() {
  const days = mergedDays();
  const today = todayIso();
  const status = dailyStatus(days, today);
  const wording = describeStatus(status, settings.mode);
  const entry = manualDays[selectedDate] || {};
  const ouraTemp = ouraDays[selectedDate]?.temp;
  const cycleLine = status.cycleDay ? `Cycle day ${status.cycleDay}` : "No cycle started";
  const nextPeriod = status.prediction ? ` · next period about ${status.prediction.nextPeriodStart}` : "";

  return `
    <div class="status ${status.color}">
      <h1>${escapeHtml(wording.headline)}</h1>
      <p>${escapeHtml(wording.subline)}</p>
      <p>${cycleLine}${nextPeriod}</p>
    </div>
    ${wording.warning ? `<p class="warning">${wording.warning}</p>` : ""}
    <div class="card"><h2>Why ${status.color}?</h2><ul>${status.reasons.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("")}</ul></div>
    <div class="card">
      <h2>Log</h2>
      <label>Date</label><input type="date" id="log-date" value="${selectedDate}" max="${today}">
      <label>Temperature${ouraTemp !== undefined ? ` (Oura: ${ouraTemp.toFixed(2)})` : " (manual, same unit every day)"}</label>
      <input type="number" step="0.01" id="log-temp" value="${entry.temp ?? ""}">
      <label><input type="checkbox" id="log-period" ${entry.period ? "checked" : ""}> Period</label>
      <label>Ovulation test</label>
      <select id="log-lh"><option value="">None</option><option value="positive" ${entry.lhTest === "positive" ? "selected" : ""}>Positive</option><option value="negative" ${entry.lhTest === "negative" ? "selected" : ""}>Negative</option></select>
      <label>Symptoms</label>
      <div class="chips">${SYMPTOMS.map((name) => `<label><input type="checkbox" class="log-symptom" value="${name}" ${entry.symptoms?.includes(name) ? "checked" : ""}> ${name}</label>`).join("")}</div>
      <label>Notes</label><textarea id="log-notes" rows="2">${escapeHtml(entry.notes)}</textarea>
      <label><input type="checkbox" id="log-bad-night" ${entry.badNight ? "checked" : ""}> Ignore this night's temperature (ill, alcohol, bad sleep)</label>
      <button class="primary" id="log-save">Save</button>
    </div>`;
}

function renderCharts() {
  const days = mergedDays();
  const today = todayIso();
  const { current } = buildCycles(days, today);
  const history = cycleLengthHistory(days, today);
  return `
    <div class="card"><h2>Temperature, current cycle</h2>${current ? temperatureChart(days, current, today) : '<p class="muted">Log a period start to begin a cycle.</p>'}</div>
    <div class="card"><h2>Cycle lengths</h2>${history.length ? lengthChart(history) : '<p class="muted">No finished cycles yet.</p>'}</div>`;
}

function temperatureChart(days, cycle, today) {
  const width = 320, height = 160, pad = 24;
  const totalDays = Math.max(daysBetween(cycle.start, today) + 1, 14);
  const points = [];
  for (let offset = 0; offset < totalDays; offset++) {
    const day = days[addDays(cycle.start, offset)];
    if (typeof day?.temp === "number") points.push({ offset, temp: day.temp, ignored: day.badNight });
  }
  if (!points.length) return '<p class="muted">No temperatures logged this cycle.</p>';
  const temps = points.map((point) => point.temp);
  const low = Math.min(...temps) - 0.1, high = Math.max(...temps) + 0.1;
  const x = (offset) => pad + (offset / (totalDays - 1)) * (width - 2 * pad);
  const y = (temp) => height - pad - ((temp - low) / (high - low)) * (height - 2 * pad);
  const line = points.filter((point) => !point.ignored).map((point) => `${x(point.offset)},${y(point.temp)}`).join(" ");
  const dots = points.map((point) => `<circle cx="${x(point.offset)}" cy="${y(point.temp)}" r="3" fill="${point.ignored ? "#bbb" : "#c0443b"}"/>`).join("");
  const coverline = cycle.ovulation ? `<line x1="${pad}" x2="${width - pad}" y1="${y(cycle.ovulation.coverline)}" y2="${y(cycle.ovulation.coverline)}" stroke="#3f8f5b" stroke-dasharray="4"/>` : "";
  const ovulationMark = cycle.ovulation ? `<line x1="${x(daysBetween(cycle.start, cycle.ovulation.ovulationDate))}" x2="${x(daysBetween(cycle.start, cycle.ovulation.ovulationDate))}" y1="${pad}" y2="${height - pad}" stroke="#3f8f5b"/>` : "";
  return `<svg viewBox="0 0 ${width} ${height}">${coverline}${ovulationMark}<polyline fill="none" stroke="#c0443b" points="${line}"/>${dots}
    <text x="${pad}" y="${height - 6}" font-size="10" fill="#7a756c">Day 1</text><text x="${width - pad}" y="${height - 6}" font-size="10" text-anchor="end" fill="#7a756c">Day ${totalDays}</text></svg>
    <p class="muted">${cycle.ovulation ? `Ovulation confirmed ${cycle.ovulation.ovulationDate} (green line). Dashed line is the coverline.` : "No temperature shift confirmed yet."} Grey dots are ignored nights.</p>`;
}

function lengthChart(history) {
  const recent = history.slice(-12);
  const width = 320, height = 140, barGap = 6;
  const maxLength = Math.max(...recent.map((cycle) => cycle.length), 35);
  const barWidth = (width - barGap * (recent.length + 1)) / recent.length;
  const bars = recent.map((cycle, index) => {
    const barHeight = (cycle.length / maxLength) * (height - 30);
    const barX = barGap + index * (barWidth + barGap);
    return `<rect x="${barX}" y="${height - 16 - barHeight}" width="${barWidth}" height="${barHeight}" fill="#3f8f5b" rx="3"/><text x="${barX + barWidth / 2}" y="${height - 4}" font-size="10" text-anchor="middle" fill="#7a756c">${cycle.length}</text>`;
  }).join("");
  return `<svg viewBox="0 0 ${width} ${height}">${bars}</svg>`;
}

function renderSettings() {
  const partnerLink = partnerLinkFor(dailyStatus(mergedDays(), todayIso()));
  return `
    <div class="card"><h2>Purpose</h2>
      <select id="set-mode">${Object.entries(MODE_LABELS).map(([value, label]) => `<option value="${value}" ${settings.mode === value ? "selected" : ""}>${label}</option>`).join("")}</select>
    </div>
    <div class="card"><h2>Oura sync</h2>
      <label>Worker URL</label><input type="text" id="set-worker" value="${escapeHtml(settings.workerUrl)}" placeholder="https://natural-oura.example.workers.dev">
      <label>App secret</label><input type="password" id="set-secret" value="${escapeHtml(settings.appSecret)}">
      <button class="primary" id="set-sync">Save and sync now</button>
      <p class="muted" id="sync-message">${Object.keys(ouraDays).length} nights from Oura stored on this phone.</p>
    </div>
    <div class="card"><h2>Partner view</h2>
      <p class="muted">A read-only snapshot of today's status only. No temperatures or logs are included. Re-share it to refresh.</p>
      <input type="text" readonly value="${escapeHtml(partnerLink)}" onclick="this.select()">
    </div>
    <div class="card"><h2>Your data</h2>
      <p class="muted">Everything is stored only on this phone.</p>
      <button class="secondary" id="data-export">Export backup</button>
      <label>Import backup</label><input type="file" id="data-import" accept="application/json">
    </div>`;
}

function partnerLinkFor(status) {
  const snapshot = { color: status.color, date: todayIso(), mode: settings.mode, fertility: status.fertility };
  return `${location.origin}${location.pathname}#partner=${btoa(JSON.stringify(snapshot))}`;
}

function renderPartnerView(snapshot) {
  const wording = describeStatus({ color: snapshot.color, fertility: snapshot.fertility }, snapshot.mode);
  return `<div class="status ${snapshot.color}"><h1>${escapeHtml(wording.headline)}</h1><p>${escapeHtml(wording.subline)}</p><p>As of ${escapeHtml(snapshot.date)}</p></div>
    <p class="muted">${escapeHtml(wording.warning)}</p>`;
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
  app.innerHTML = { today: renderToday, charts: renderCharts, settings: renderSettings }[currentTab]();
  document.querySelectorAll("nav button").forEach((button) => button.classList.toggle("active", button.dataset.tab === currentTab));
  bindHandlers();
}

function bindHandlers() {
  const on = (id, event, handler) => document.getElementById(id)?.addEventListener(event, handler);
  on("log-date", "change", (event) => { selectedDate = event.target.value || todayIso(); render(); });
  on("log-save", "click", saveLog);
  on("set-mode", "change", (event) => { settings.mode = event.target.value; save("settings", settings); });
  on("set-sync", "click", syncOura);
  on("data-export", "click", exportData);
  on("data-import", "change", importData);
}

function saveLog() {
  const tempText = document.getElementById("log-temp").value;
  const entry = {
    temp: tempText === "" ? undefined : Number(tempText),
    period: document.getElementById("log-period").checked || undefined,
    lhTest: document.getElementById("log-lh").value || undefined,
    symptoms: [...document.querySelectorAll(".log-symptom:checked")].map((box) => box.value),
    notes: document.getElementById("log-notes").value.trim() || undefined,
    badNight: document.getElementById("log-bad-night").checked || undefined,
  };
  manualDays[selectedDate] = JSON.parse(JSON.stringify(entry)); // drops undefined fields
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
    const response = await fetch(`${settings.workerUrl}/temps`, { headers: { Authorization: `Bearer ${settings.appSecret}` } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || response.status);
    ouraDays = body;
    save("oura", ouraDays);
    message.textContent = `Synced ${Object.keys(ouraDays).length} nights.`;
  } catch (error) {
    message.textContent = `Sync failed: ${error.message}`;
  }
}

function exportData() {
  const backup = new Blob([JSON.stringify({ days: manualDays, settings: { mode: settings.mode } })], { type: "application/json" });
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(backup), download: `natural-backup-${todayIso()}.json` });
  link.click();
}

async function importData(event) {
  const backup = JSON.parse(await event.target.files[0].text());
  manualDays = backup.days || {};
  if (backup.settings?.mode) settings.mode = backup.settings.mode;
  save("days", manualDays);
  save("settings", settings);
  render();
}

document.querySelectorAll("nav button").forEach((button) => button.addEventListener("click", () => { currentTab = button.dataset.tab; render(); }));
window.addEventListener("hashchange", render);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
render();
// Quietly refresh Oura data on open when it has been set up.
if (settings.workerUrl && settings.appSecret) {
  fetch(`${settings.workerUrl}/temps`, { headers: { Authorization: `Bearer ${settings.appSecret}` } })
    .then((response) => response.ok ? response.json() : null)
    .then((body) => { if (body) { ouraDays = body; save("oura", ouraDays); if (!document.activeElement?.matches("input, textarea, select")) render(); } })
    .catch(() => {});
}
