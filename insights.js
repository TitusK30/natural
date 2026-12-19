// Statistics, self-checks and alerts built on top of algorithm.js. Pure functions, no DOM.
import { SETTINGS, addDays, buildCycles, dailyStatus, daysBetween, predictCycle } from "./algorithm.js";

const average = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);

function spreadOf(values) {
  const mean = average(values);
  return Math.sqrt(average(values.map((value) => (value - mean) ** 2)));
}

function periodLengthOf(days, cycle) {
  let length = 0;
  while (days[addDays(cycle.start, length)]?.period) length++;
  return length;
}

// Plain numbers about your own cycles.
export function cycleInsights(days, today) {
  const { finished } = buildCycles(days, today);
  if (!finished.length) return null;
  const lengths = finished.map((cycle) => cycle.length);
  // Implausible shifts (luteal phase outside 7-17 days) are left out of the averages but still counted as found.
  const withOvulation = finished.filter((cycle) => cycle.ovulation);
  const plausible = withOvulation.filter((cycle) => cycle.ovulationPlausible);
  const spread = lengths.length > 1 ? spreadOf(lengths) : 0;
  return {
    cycleCount: finished.length,
    averageLength: average(lengths),
    shortest: Math.min(...lengths),
    longest: Math.max(...lengths),
    regularity: spread <= 2 ? "Very regular" : spread <= 4 ? "Fairly regular" : "Irregular",
    averagePeriodLength: average(finished.map((cycle) => periodLengthOf(days, cycle))),
    averageLutealDays: average(plausible.map((cycle) => cycle.lutealDays)),
    averageOvulationDay: average(plausible.map((cycle) => cycle.ovulationDay)),
    ovulationDetectedIn: `${withOvulation.length} of ${finished.length}`,
  };
}

// How wrong were the cycle-length forecasts? Each finished cycle is forecast using only the cycles before it.
export function forecastAccuracy(days, today) {
  const { finished } = buildCycles(days, today);
  const errors = [];
  for (let index = 2; index < finished.length; index++) {
    const forecast = predictCycle(finished.slice(0, index), { start: finished[index].start });
    errors.push(Math.abs(Math.round(forecast.meanLength) - finished[index].length));
  }
  return errors.length ? { cyclesChecked: errors.length, averageErrorDays: average(errors) } : null;
}

// Replays your history day by day with only the data known on each day, and counts green days that fell in the
// fertile window (5 days before to 1 day after the ovulation your temperatures later confirmed). Zero is the goal.
// The replay filters the data once per day, so it is quadratic in history length; fine for years of one person's data.
export function safetyAudit(days, today) {
  const { finished } = buildCycles(days, today);
  let greenDays = 0, redDays = 0, greenInFertileWindow = 0;
  for (const cycle of finished) {
    const lastDay = addDays(cycle.start, cycle.length - 1);
    for (let date = cycle.start; date <= lastDay; date = addDays(date, 1)) {
      const knownSoFar = Object.fromEntries(Object.entries(days).filter(([day]) => day <= date));
      const isGreen = dailyStatus(knownSoFar, date).color === "green";
      isGreen ? greenDays++ : redDays++;
      if (isGreen && cycle.ovulation) {
        const offset = daysBetween(cycle.ovulation.ovulationDate, date);
        if (offset >= -SETTINGS.fertileDaysBeforeOvulation && offset <= SETTINGS.fertileDaysAfterOvulation) greenInFertileWindow++;
      }
    }
  }
  const totalDays = greenDays + redDays;
  return totalDays ? { totalDays, greenDays, redDays, greenInFertileWindow } : null;
}

const NUMBER_WORDS = ["zero", "one", "two", "three", "four", "five"];

// The "period predicted" card on Today, shown in the last few days before the predicted start.
// A drop in waking temperature back below the raised level is the usual sign the period is about to start.
export function periodForecast(status, today, days = {}) {
  const prediction = status.prediction;
  if (!prediction || !status.cycleDay || days[today]?.period) return null;
  const daysUntil = daysBetween(today, prediction.nextPeriodStart);
  if (daysUntil < 0 || daysUntil > 4) return null;
  const when = daysUntil === 0 ? "today" : daysUntil === 1 ? "tomorrow" : `in ${NUMBER_WORDS[daysUntil]} days`;
  return {
    daysUntil,
    title: daysUntil === 0 ? "Period predicted today" : "Period predicted",
    text: `Your next period is predicted ${when}. Keep an eye out for a dip in your temperature.`,
  };
}

// Short, human messages for the Today screen.
export function buildAlerts({ days, today, status, mode, isFertileDate }) {
  const alerts = [];
  const prediction = status.prediction;

  const recentPositiveTest = Array.from({ length: 7 }, (_, back) => days[addDays(today, -back)]).some((day) => day?.pregnancyTest === "positive");
  if (recentPositiveTest && mode !== "pregnant") {
    alerts.push({ tone: "info", text: "You logged a positive pregnancy test.", action: "pregnancy" });
  }

  if (prediction && status.cycleDay) {
    const daysUntilPeriod = daysBetween(today, prediction.nextPeriodStart);
    if (daysUntilPeriod <= -2) {
      alerts.push({ tone: "warn", text: `Your period is ${-daysUntilPeriod} days later than predicted. Consider taking a pregnancy test.` });
    }
    if (mode === "conceive" && status.fertility !== "low" && status.fertility !== "unknown") {
      alerts.push({ tone: "good", text: status.fertility === "peak" ? "Peak fertility: the best days to try." : "You are in your fertile window." });
    }
  }

  let daysWithoutTemp = 0;
  while (daysWithoutTemp < 14 && typeof days[addDays(today, -daysWithoutTemp)]?.temp !== "number") daysWithoutTemp++;
  if (status.cycleDay && daysWithoutTemp >= 2) {
    alerts.push({ tone: "warn", text: `No temperature for ${daysWithoutTemp} days. Status stays red until readings return.` });
  }

  const exposures = [];
  for (let back = 0; back < 7; back++) {
    const date = addDays(today, -back);
    if (days[date]?.sex === "unprotected" && isFertileDate(date)) exposures.push(date);
  }
  if (exposures.length && mode !== "conceive") {
    alerts.push({ tone: "warn", text: "Unprotected sex in the past week fell in your fertile window. If your period is late, take a pregnancy test." });
  }
  if (exposures.length && mode === "conceive") {
    alerts.push({ tone: "good", text: "Good timing: you had sex in your fertile window this week." });
  }
  return alerts;
}

// Pregnancy dates. Counted from the first day of the last period (Naegele: due 280 days later), but when the
// cycle's ovulation was confirmed by temperature the date is set from ovulation instead (due 266 days after it),
// and otherwise shifted by how much your usual cycle differs from 28 days. Ovulation dating is the more accurate one.
// Trimesters follow ACOG: first through week 13, second through week 27.
export function pregnancyProgress(lastPeriodStart, today, days = null) {
  let datingOffset = 0, datedBy = "last period";
  if (days) {
    const { finished, current } = buildCycles(days, today);
    const conceptionCycle = [...finished, current].find((cycle) => cycle?.start === lastPeriodStart);
    const ovulationDay = conceptionCycle?.ovulation && daysBetween(lastPeriodStart, conceptionCycle.ovulation.ovulationDate) + 1;
    const earlier = finished.filter((cycle) => cycle.start < lastPeriodStart).slice(-SETTINGS.recentCyclesUsed);
    if (ovulationDay && ovulationDay >= 8 && ovulationDay <= 60) {
      datingOffset = ovulationDay - 15; datedBy = "ovulation";
    } else if (earlier.length >= 2) {
      const usualLength = Math.round(average(earlier.map((cycle) => cycle.length)));
      if (usualLength >= 21 && usualLength <= 45) { datingOffset = usualLength - 28; datedBy = "cycle length"; }
    }
  }
  const daysPregnant = daysBetween(lastPeriodStart, today) - datingOffset;
  const week = Math.floor(daysPregnant / 7);
  return {
    daysPregnant, week, dayOfWeek: ((daysPregnant % 7) + 7) % 7, datedBy,
    dueDate: addDays(lastPeriodStart, 280 + datingOffset),
    trimester: week < 14 ? 1 : week < 28 ? 2 : 3,
    progress: Math.min(Math.max(daysPregnant / 280, 0), 1),
  };
}

// Daily rows for a doctor or for your own spreadsheet.
export function toCsv(days) {
  const header = "date,temperature,period,ovulation_test,sex,pregnancy_test,symptoms,notes";
  // A leading = + - @ would run as a formula in a spreadsheet, so those cells get a leading apostrophe.
  const quote = (text) => `"${String(text ?? "").replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
  const rows = Object.keys(days).sort().map((date) => {
    const day = days[date];
    return [date, day.temp ?? "", day.period ? "yes" : "", day.lhTest ?? "", day.sex ?? "", day.pregnancyTest ?? "", quote((day.symptoms || []).join("; ")), quote(day.notes)].join(",");
  });
  return [header, ...rows].join("\n");
}
