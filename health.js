// Oura night data turned into decisions and patterns: sick-night detection, cycle phases, sleep, heart rate and HRV
// by phase, symptom patterns, and a clean body temperature. Pure functions with no DOM, shared by the app and tests.
//
// A night from Oura (see worker/index.js) can carry: temp (°C deviation), readiness, sleepScore, bedStart, bedEnd,
// sleepSec, inBedSec, efficiency, latencySec, deepSec, remSec, avgHr, lowHr (bpm), hrv (ms), breath (per minute).
//
// Why these signals: illness raises resting heart rate and breathing rate and lowers HRV within a night or two,
// often before a fever is felt (Mishra et al., Nat Biomed Eng 2020; Smarr et al., Sci Rep 2020, Oura data).
// The luteal phase also nudges them (resting HR about +2 bpm, HRV lower, breathing +0.3/min: Alzueta et al.,
// Psychoneuroendocrinology 2022), so the thresholds sit well above those normal swings and two signals are required.
import { addDays, buildCycles, daysBetween } from "./algorithm.js";

export const HEALTH_SETTINGS = {
  baselineNights: 30,      // your normal is the median of up to this many earlier nights
  minBaselineNights: 7,
  heartRateRise: 5,        // bpm above your normal lowest night-time heart rate
  hrvDropShare: 0.25,      // HRV this much below your normal
  breathRise: 1.0,         // breaths per minute above your normal
  tempJump: 0.5,           // °C above the median of the previous week
  tempWindowNights: 7,
  feverDeviation: 1.0,     // an Oura deviation this high is a fever on its own
  shortNightSeconds: 4 * 3600, // too little sleep for a trustworthy temperature
  signalsNeeded: 2,
};

const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const hasSignals = (night) => night && (isNumber(night.lowHr) || isNumber(night.hrv) || isNumber(night.breath) || isNumber(night.sleepSec));

// Your normal for one measure: the median of earlier nights, skipping nights already judged sick.
function normalOf(days, date, field, sickDates, nights = HEALTH_SETTINGS.baselineNights) {
  const values = [];
  for (let back = 1; back <= nights * 2 && values.length < nights; back++) {
    const earlier = addDays(date, -back);
    if (sickDates.has(earlier)) continue;
    const value = days[earlier]?.[field];
    if (isNumber(value)) values.push(value);
  }
  return values.length >= HEALTH_SETTINGS.minBaselineNights ? median(values) : null;
}

function recentTempMedian(days, date, sickDates) {
  const temps = [];
  for (let back = 1; back <= HEALTH_SETTINGS.tempWindowNights * 2 && temps.length < HEALTH_SETTINGS.tempWindowNights; back++) {
    const earlier = addDays(date, -back);
    const temp = days[earlier]?.temp;
    if (!sickDates.has(earlier) && isNumber(temp) && Math.abs(temp) < 5) temps.push(temp);
  }
  return temps.length >= 3 ? median(temps) : null;
}

const signed = (value, digits = 0) => `${value >= 0 ? "+" : "−"}${Math.abs(value).toFixed(digits)}`;

// Looks at one night against your own normal. Only earlier nights are used, so the answer never changes later.
// Returns { sick, signals: [plain text], kind: "illness" | "short" | null, watch: [weaker hints] }.
export function judgeNight(days, date, sickDates = new Set(), previousSick = false) {
  const h = HEALTH_SETTINGS;
  const night = days[date];
  const result = { sick: false, kind: null, signals: [], watch: [] };
  if (!night) return result;

  const signals = [];
  const watch = [];
  const lowHrNormal = normalOf(days, date, "lowHr", sickDates);
  if (isNumber(night.lowHr) && lowHrNormal !== null) {
    const rise = night.lowHr - lowHrNormal;
    if (rise >= h.heartRateRise) signals.push(`resting heart rate ${signed(rise)} bpm`);
    else if (rise >= h.heartRateRise - 2) watch.push(`resting heart rate ${signed(rise)} bpm`);
  }
  const hrvNormal = normalOf(days, date, "hrv", sickDates);
  if (isNumber(night.hrv) && hrvNormal) {
    const change = (night.hrv - hrvNormal) / hrvNormal;
    if (change <= -h.hrvDropShare) signals.push(`HRV ${signed(change * 100)}%`);
    else if (change <= -h.hrvDropShare + 0.1) watch.push(`HRV ${signed(change * 100)}%`);
  }
  const breathNormal = normalOf(days, date, "breath", sickDates);
  if (isNumber(night.breath) && breathNormal !== null) {
    const rise = night.breath - breathNormal;
    if (rise >= h.breathRise) signals.push(`breathing rate ${signed(rise, 1)}/min`);
  }
  const isDeviation = isNumber(night.temp) && Math.abs(night.temp) < 5;
  const tempNormal = isDeviation ? recentTempMedian(days, date, sickDates) : null;
  const tempRise = tempNormal !== null ? night.temp - tempNormal : null;
  if (tempRise !== null && tempRise >= h.tempJump) signals.push(`temperature ${signed(tempRise, 1)}° in a night`);
  else if (tempRise !== null && tempRise >= h.tempJump - 0.15) watch.push(`temperature ${signed(tempRise, 1)}° in a night`);

  result.signals = signals;
  result.watch = watch;
  if (isDeviation && night.temp >= h.feverDeviation) {
    return { ...result, sick: true, kind: "illness", signals: [`temperature ${signed(night.temp, 1)}° above your baseline`, ...signals] };
  }
  // A second signal is needed, except while already recovering: one signal the night after a sick night still counts.
  if (signals.length >= h.signalsNeeded || (previousSick && signals.length >= 1)) {
    return { ...result, sick: true, kind: "illness", signals: previousSick && signals.length < h.signalsNeeded ? [...signals, "still recovering"] : signals };
  }
  if (isNumber(night.sleepSec) && night.sleepSec < h.shortNightSeconds) {
    return { ...result, sick: true, kind: "short", signals: [`only ${formatDuration(night.sleepSec)} of sleep`] };
  }
  return result;
}

// Every night judged in date order, so each night's normal leaves out earlier sick nights.
export function detectSickNights(days) {
  const verdicts = {};
  const sickDates = new Set();
  let previousDate = null;
  for (const date of Object.keys(days).sort()) {
    if (!hasSignals(days[date]) && !isNumber(days[date]?.temp)) continue;
    const previousSick = previousDate === addDays(date, -1) && sickDates.has(previousDate);
    const verdict = judgeNight(days, date, sickDates, previousSick);
    if (verdict.sick) { sickDates.add(date); verdicts[date] = verdict; }
    else if (verdict.watch.length || verdict.signals.length) verdicts[date] = verdict;
    previousDate = date;
  }
  return verdicts;
}

// The days the algorithm sees: a night that looks sick is left out automatically (badNight), unless you chose to
// keep it (keepNight). Your own "ignore" (badNight) always stays. autoIgnored keeps the reasons for the app to show.
export function withAutoIgnored(days) {
  const verdicts = detectSickNights(days);
  const result = {};
  for (const [date, day] of Object.entries(days)) {
    const verdict = verdicts[date];
    if (verdict?.sick && !day.keepNight && !day.badNight) {
      result[date] = { ...day, badNight: true, autoIgnored: verdict.signals, autoKind: verdict.kind };
    } else if (verdict?.sick && day.keepNight) {
      result[date] = { ...day, autoKept: verdict.signals };
    } else {
      result[date] = verdict && !verdict.sick ? { ...day, watch: [...verdict.signals, ...verdict.watch] } : day;
    }
  }
  return result;
}

// ---- Cycle phases ----

export const PHASES = {
  period: { label: "Period", tip: "Iron-rich food, warmth and an earlier night help. Cramps can break up sleep, so keep the room dark and cool." },
  follicular: { label: "Follicular", tip: "Sleep is usually at its best now. A steady wake time locks it in." },
  ovulation: { label: "Ovulation", tip: "Your temperature is about to climb. A cooler bedroom keeps sleep deep." },
  luteal: { label: "Luteal", tip: "Body temperature runs higher: a cool room (about 65–68°F) and no late caffeine help deep sleep." },
  premenstrual: { label: "Before period", tip: "Sleep is often lighter in the days before a period. Wind down earlier and go easy on alcohol." },
};
export const PHASE_ORDER = ["period", "follicular", "ovulation", "luteal", "premenstrual"];

// Phase of every date that belongs to a cycle with a confirmed ovulation (the only ones where it is known),
// plus the early days of the current cycle. { "2026-12-01": "luteal", ... }
export function phaseMap(days, today) {
  const { finished, current } = buildCycles(days, today);
  const phases = {};
  for (const cycle of [...finished, current].filter(Boolean)) {
    const lastDay = cycle.isFinished ? addDays(cycle.start, cycle.length - 1) : today;
    const ovulationDate = cycle.ovulation && (!cycle.isFinished || cycle.ovulationPlausible) ? cycle.ovulation.ovulationDate : null;
    let inPeriod = true;
    for (let date = cycle.start; date <= lastDay; date = addDays(date, 1)) {
      inPeriod = inPeriod && Boolean(days[date]?.period);
      if (inPeriod) { phases[date] = "period"; continue; }
      if (!ovulationDate) { if (!cycle.isFinished && date <= today) phases[date] = "follicular"; continue; }
      const fromOvulation = daysBetween(ovulationDate, date);
      if (fromOvulation < -2) phases[date] = "follicular";
      else if (fromOvulation <= 1) phases[date] = "ovulation";
      else phases[date] = cycle.isFinished && daysBetween(date, lastDay) < 4 ? "premenstrual" : "luteal";
    }
    // Without a confirmed ovulation, the current cycle's later days are not known yet: drop them after day 10.
    if (!cycle.isFinished && !ovulationDate) {
      for (let date = addDays(cycle.start, 10); date <= lastDay; date = addDays(date, 1)) delete phases[date];
    }
  }
  return phases;
}

// Averages of sleep, heart rate and HRV in each phase, with a plain sentence for the clearest differences.
export function phasePatterns(days, today) {
  const phases = phaseMap(days, today);
  const fields = ["lowHr", "hrv", "sleepSec", "efficiency", "breath"];
  const rows = {};
  for (const phase of PHASE_ORDER) rows[phase] = Object.fromEntries(fields.map((field) => [field, []]));
  for (const [date, phase] of Object.entries(phases)) {
    const night = days[date];
    if (!night || night.badNight) continue;
    for (const field of fields) if (isNumber(night[field])) rows[phase][field].push(night[field]);
  }
  const table = PHASE_ORDER.map((phase) => {
    const nights = rows[phase].lowHr.length || rows[phase].sleepSec.length;
    const value = (field) => (rows[phase][field].length >= 3 ? average(rows[phase][field]) : null);
    return { phase, label: PHASES[phase].label, nights, lowHr: value("lowHr"), hrv: value("hrv"), sleepSec: value("sleepSec"), efficiency: value("efficiency"), breath: value("breath") };
  });
  const byPhase = Object.fromEntries(table.map((row) => [row.phase, row]));
  const notes = [];
  const follicular = byPhase.follicular, luteal = byPhase.luteal;
  if (follicular.lowHr !== null && luteal.lowHr !== null) {
    const difference = luteal.lowHr - follicular.lowHr;
    if (Math.abs(difference) >= 0.5) notes.push(`Resting heart rate runs ${Math.abs(difference).toFixed(1)} bpm ${difference > 0 ? "higher" : "lower"} after ovulation than before it.`);
  }
  if (follicular.hrv !== null && luteal.hrv !== null) {
    const difference = luteal.hrv - follicular.hrv;
    if (Math.abs(difference) >= 1) notes.push(`HRV is ${Math.abs(difference).toFixed(0)} ms ${difference < 0 ? "lower" : "higher"} in your luteal phase.`);
  }
  const sleepRows = table.filter((row) => row.sleepSec !== null);
  if (sleepRows.length >= 2) {
    const worst = sleepRows.reduce((low, row) => (row.sleepSec < low.sleepSec ? row : low));
    const best = sleepRows.reduce((high, row) => (row.sleepSec > high.sleepSec ? row : high));
    if (best.sleepSec - worst.sleepSec >= 15 * 60) notes.push(`You sleep longest in your ${best.label.toLowerCase()} phase and least ${worst.phase === "premenstrual" ? "before your period" : `in your ${worst.label.toLowerCase()} phase`} (${formatDuration(best.sleepSec - worst.sleepSec)} less).`);
  }
  const enough = table.some((row) => row.lowHr !== null || row.sleepSec !== null);
  return enough ? { table, notes } : null;
}

// Symptoms that cluster in one phase, or in the days before your period.
export function symptomPatterns(days, today, { minimumCount = 3, minimumShare = 0.6 } = {}) {
  const phases = phaseMap(days, today);
  const { finished } = buildCycles(days, today);
  const nextStartOf = (date) => finished.find((cycle) => cycle.start <= date && date < addDays(cycle.start, cycle.length));
  const tally = {};
  for (const [date, day] of Object.entries(days)) {
    for (const name of day.symptoms || []) {
      const entry = (tally[name] ||= { total: 0, phases: {}, beforePeriod: 0, withPeriodKnown: 0 });
      entry.total++;
      if (phases[date]) entry.phases[phases[date]] = (entry.phases[phases[date]] || 0) + 1;
      const cycle = nextStartOf(date);
      if (cycle) {
        entry.withPeriodKnown++;
        const daysUntilPeriod = daysBetween(date, addDays(cycle.start, cycle.length));
        if (daysUntilPeriod >= 1 && daysUntilPeriod <= 5) entry.beforePeriod++;
      }
    }
  }
  const patterns = [];
  for (const [name, entry] of Object.entries(tally)) {
    const placed = Object.values(entry.phases).reduce((sum, count) => sum + count, 0);
    if (placed < minimumCount) continue;
    const [topPhase, topCount] = Object.entries(entry.phases).sort((a, b) => b[1] - a[1])[0];
    const share = topCount / placed;
    const beforeShare = entry.withPeriodKnown >= minimumCount ? entry.beforePeriod / entry.withPeriodKnown : 0;
    if (beforeShare >= minimumShare && beforeShare >= share) {
      patterns.push({ name, phase: "premenstrual", share: beforeShare, count: entry.withPeriodKnown, text: `Usually 1 to 5 days before your period (${entry.beforePeriod} of ${entry.withPeriodKnown} times).` });
    } else if (share >= minimumShare) {
      const where = topPhase === "premenstrual" ? "just before your period" : topPhase === "period" ? "during your period" : `in your ${PHASES[topPhase].label.toLowerCase()} phase`;
      patterns.push({ name, phase: topPhase, share, count: placed, text: `Mostly ${where} (${topCount} of ${placed} times).` });
    }
  }
  return patterns.sort((a, b) => b.share - a.share || b.count - a.count);
}

// ---- Sleep ----

export function formatDuration(seconds) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
}

// "2026-12-18T23:04:00-08:00" -> minutes after 6pm (so bedtimes either side of midnight average correctly).
const clockMinutes = (iso) => (iso ? Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16)) : null);
const fromEvening = (minutes) => (minutes - 18 * 60 + 1440) % 1440;

export function formatClock(minutesOfDay) {
  const minutes = ((Math.round(minutesOfDay) % 1440) + 1440) % 1440;
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")}${hour < 12 ? "am" : "pm"}`;
}

function spreadOf(values) {
  const mean = average(values);
  return Math.sqrt(average(values.map((value) => (value - mean) ** 2)));
}

// Last night compared with your past two weeks, plus a short tip for the phase you are in.
export function sleepSummary(days, today, phase = null) {
  const lastDate = [today, addDays(today, -1)].find((date) => isNumber(days[date]?.sleepSec));
  if (!lastDate) return null;
  const night = days[lastDate];
  const recent = [];
  for (let back = 1; back <= 14; back++) {
    const earlier = days[addDays(lastDate, -back)];
    if (isNumber(earlier?.sleepSec)) recent.push(earlier);
  }
  const bedtimes = recent.map((entry) => clockMinutes(entry.bedStart)).filter(isNumber).map(fromEvening);
  const tonightBed = night.bedStart ? fromEvening(clockMinutes(night.bedStart)) : null;
  const usualBed = bedtimes.length >= 3 ? average(bedtimes) : null;
  const timingSpread = bedtimes.length >= 5 ? spreadOf(bedtimes) : null;
  const usualSleep = recent.length >= 3 ? average(recent.map((entry) => entry.sleepSec)) : null;
  const efficiencies = recent.map((entry) => entry.efficiency).filter(isNumber);
  const notes = [];
  if (usualSleep !== null && Math.abs(night.sleepSec - usualSleep) >= 30 * 60) {
    notes.push(`${formatDuration(Math.abs(night.sleepSec - usualSleep))} ${night.sleepSec > usualSleep ? "more" : "less"} than your two-week average.`);
  }
  if (tonightBed !== null && usualBed !== null && Math.abs(tonightBed - usualBed) >= 45) {
    notes.push(`Bedtime was ${Math.round(Math.abs(tonightBed - usualBed))} minutes ${tonightBed > usualBed ? "later" : "earlier"} than usual.`);
  }
  if (timingSpread !== null) {
    notes.push(timingSpread <= 30 ? "Your bedtime has been steady, which helps temperature readings too." : `Your bedtime has varied by about ${Math.round(timingSpread)} minutes; a steadier time makes temperature readings more reliable.`);
  }
  return {
    date: lastDate,
    sleepSec: night.sleepSec,
    inBedSec: night.inBedSec ?? null,
    efficiency: night.efficiency ?? null,
    bedtime: night.bedStart ? formatClock(clockMinutes(night.bedStart)) : null,
    wake: night.bedEnd ? formatClock(clockMinutes(night.bedEnd)) : null,
    deepSec: night.deepSec ?? null, remSec: night.remSec ?? null, latencySec: night.latencySec ?? null,
    usualSleepSec: usualSleep,
    usualEfficiency: efficiencies.length >= 3 ? average(efficiencies) : null,
    usualBedtime: usualBed !== null ? formatClock(usualBed + 18 * 60) : null,
    notes,
    tip: phase && PHASES[phase] ? PHASES[phase].tip : null,
  };
}

// ---- Clean temperature ----

export const DEFAULT_BASELINE_C = 36.5; // a typical resting body temperature, used until a thermometer reading calibrates it

// Your own baseline, when you have logged thermometer readings on nights that Oura also measured:
// thermometer minus Oura deviation, averaged. Returns null when there are fewer than 3 such nights.
export function calibrateBaseline(ouraDays, manualDays) {
  const offsets = [];
  for (const [date, manual] of Object.entries(manualDays)) {
    const deviation = ouraDays[date]?.temp;
    if (!isNumber(manual.temp) || !isNumber(deviation) || Math.abs(deviation) >= 5) continue;
    const celsius = manual.temp > 50 ? (manual.temp - 32) * 5 / 9 : manual.temp;
    if (celsius >= 34 && celsius <= 39) offsets.push(celsius - deviation);
  }
  return offsets.length >= 3 ? Number(median(offsets).toFixed(2)) : null;
}

// Any logged temperature as a body temperature in the unit you chose.
// Oura deviations become baseline + deviation and are marked as estimated when the baseline is not calibrated.
export function cleanTemperature(temp, { unit = "F", baselineC = DEFAULT_BASELINE_C, calibrated = false } = {}) {
  if (!isNumber(temp)) return null;
  let celsius, estimated = false, deviation = null;
  if (Math.abs(temp) < 5) { celsius = baselineC + temp; estimated = !calibrated; deviation = temp; }
  else celsius = temp > 50 ? (temp - 32) * 5 / 9 : temp;
  const value = unit === "F" ? celsius * 9 / 5 + 32 : celsius;
  const deviationInUnit = deviation === null ? null : unit === "F" ? deviation * 9 / 5 : deviation;
  return { value: Number(value.toFixed(unit === "F" ? 1 : 2)), unit, estimated, deviation: deviationInUnit };
}
