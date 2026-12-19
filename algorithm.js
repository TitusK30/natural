// Natural cycle logic. Pure functions with no DOM access, so the browser and the tests share it.
//
// A "days" object maps an ISO date ("2026-12-19") to what was logged that day:
//   { temp: number, period: true, lhTest: "positive" | "negative", badNight: true }
// temp can be Oura's temperature deviation or a manual reading (°C or °F). Readings on a different scale from the
// rest of the cycle are ignored rather than compared, so mixing Oura and a thermometer cannot fake a shift.
//
// Where the numbers come from:
// - Temperature shift: Sensiplan "3 over 6" with its two exception rules (Frank-Herrmann et al., Hum Reprod 2007).
// - Fertile window: 5 days before ovulation to ovulation day (Wilcox et al., NEJM 1995); we add a day after.
// - Phase lengths: luteal 12.4 ± 2.4 days, within-woman cycle SD about 2.6 days (Bull et al., npj Digit Med 2019,
//   612,613 cycles). Luteal phase is counted from the day after ovulation to the day before the next period.
// - Plausible phases: luteal 7-17 days, as used by Oura's ovulation validation (JMIR 2025).
// - Wearable shifts can sit 1-2 days from true ovulation (Oura MAE 1.26 days; Hurst et al. 2022), so green after
//   ovulation starts the day after the shift is confirmed, which covers a shift up to 2 days early.

export const SETTINGS = {
  baselineDays: 6,              // "3 over 6": the shift must beat the six days before it
  minBaselineReadings: 5,
  baselineLookbackDays: 10,     // missed or disturbed nights are skipped, looking back at most this far for the six
  spikeRise: 0.3,               // a single night this far above both neighbours is treated as disturbed
  shiftDaysRequired: 3,
  minimumRise: 0.05,            // a "higher" reading must beat the coverline by more than measurement rounding
  thirdDayRise: 0.2,            // the last counted high day must beat the coverline by this much (Sensiplan)
  meanShiftRise: 0.15,          // the counted high days must average this far above the coverline (guards against noise)
  feverRise: 1.0,               // a reading this far above the coverline looks like fever, not progesterone
  feverExcess: 0.35,            // once your own luteal rise is known, this much above it also counts as fever
  minFeverRise: 0.6,            // never call a reading fever below this rise
  premenstrualDays: 2,          // temperatures may drop in the last days before a period, so the fall-back check skips them
  minLutealDays: 7,
  maxLutealDays: 17,
  newCycleGapDays: 7,           // period days further apart than this belong to different cycles
  fertileDaysBeforeOvulation: 5,    // sperm survival
  fertileDaysAfterOvulation: 1,     // egg survival
  defaultLutealDays: 12,        // population mean 12.4 (Bull 2019), rounded down so the predicted ovulation is later and the window wider
  recentCyclesUsed: 6,
  earliestOvulationCycles: 12,  // Sensiplan's minus-8 rule looks back over 12 cycles
  priorSpreadDays: 3,           // typical within-woman variation before your own history is known
  priorWeightCycles: 2,         // how many cycles' worth of weight that prior carries
  cyclesNeededForGreen: 3,
  cyclesNeededAfterShift: 2,
  safetyMarginDays: 1,
  absoluteSafeCycleDay: 4,      // before-ovulation green is never shown after this cycle day (Sensiplan allows 5)
  sustainedHighDaysForEarlyShift: 7, // a shift earlier than your usual range must stay clearly raised this long (a real luteal phase lasts 7+ days, most fevers less)
  maxDaysWithoutTemp: 3,
  lhFertileDays: 3,
  daysFromLhToSafe: 4,          // ovulation follows a positive LH test within about 2 days; the egg lives about 1 more
  extraDaysWithoutLh: 1,        // without a positive LH test backing the shift, wait one more day (covers a fever or a noisy start)
};

const MS_PER_DAY = 86400000;

export function addDays(isoDate, count) {
  return new Date(Date.parse(isoDate) + count * MS_PER_DAY).toISOString().slice(0, 10);
}

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / MS_PER_DAY);
}

// Converts a logged temperature to °C and tells which scale it is on: Oura-style deviation or a body temperature.
function readingOf(day) {
  if (!day || typeof day.temp !== "number" || !Number.isFinite(day.temp) || day.badNight) return null;
  const celsius = day.temp > 50 ? (day.temp - 32) * 5 / 9 : day.temp;
  if (Math.abs(celsius) < 5) return { value: celsius, scale: "deviation" };
  if (celsius >= 33 && celsius <= 43) return { value: celsius, scale: "absolute" };
  return null;
}

function usableTemp(day) {
  const reading = readingOf(day);
  return reading ? reading.value : null;
}

// First day of each period, in order.
export function findCycleStarts(days) {
  const periodDates = Object.keys(days).filter((date) => days[date].period).sort();
  const starts = [];
  periodDates.forEach((date, index) => {
    const isNewCycle = index === 0 || daysBetween(periodDates[index - 1], date) > SETTINGS.newCycleGapDays;
    if (isNewCycle) starts.push(date);
  });
  return starts;
}

// Finds a confirmed temperature shift inside one cycle, or null.
// ovulationDate is the last low day (the usual estimate of ovulation), firstHighDate the day after it,
// confirmedOn the day the rule was met. A shift whose temperatures fall back to the coverline is rejected as illness.
export function detectOvulation(days, cycleStart, lastDay, { cycleIsFinished = false, feverRise = SETTINGS.feverRise } = {}) {
  const s = SETTINGS;
  const totalDays = daysBetween(cycleStart, lastDay) + 1;
  const readings = Array.from({ length: Math.max(totalDays, 0) }, (_, offset) => readingOf(days[addDays(cycleStart, offset)]));

  // Compare like with like: only readings on the cycle's main scale count.
  const deviationCount = readings.filter((reading) => reading?.scale === "deviation").length;
  const absoluteCount = readings.filter((reading) => reading?.scale === "absolute").length;
  const scale = deviationCount >= absoluteCount ? "deviation" : "absolute";
  const tempAt = (offset) => (offset >= 0 && offset < totalDays && readings[offset]?.scale === scale ? readings[offset].value : null);
  const lastCheckableOffset = cycleIsFinished ? totalDays - 1 - s.premenstrualDays : totalDays - 1;

  // A lone night far above both neighbours (alcohol, a late night) is left out, as Sensiplan brackets out disturbed
  // readings. Today's reading has no later neighbour yet, so it is never called a spike.
  const neighbour = (offset, step) => {
    for (let distance = 1; distance <= 2; distance++) {
      const temp = tempAt(offset + step * distance);
      if (temp !== null) return temp;
    }
    return null;
  };
  const isSpike = (offset) => {
    const temp = tempAt(offset), before = neighbour(offset, -1), after = neighbour(offset, 1);
    return temp !== null && before !== null && after !== null && temp - Math.max(before, after) >= s.spikeRise;
  };
  const cleanTempAt = (offset) => (isSpike(offset) ? null : tempAt(offset));

  for (let offset = s.baselineDays; offset + s.shiftDaysRequired <= totalDays; offset++) {
    // The six most recent usable readings before this day, looking further back past missed or disturbed nights.
    const baseline = [];
    for (let back = 1; back <= s.baselineLookbackDays && baseline.length < s.baselineDays; back++) {
      const temp = cleanTempAt(offset - back);
      if (temp !== null) baseline.push(temp);
    }
    if (baseline.length < s.minBaselineReadings) continue;
    const coverline = Math.max(...baseline);

    const kind = (temp) => {
      if (temp === null) return "missing";
      if (temp >= coverline + feverRise) return "fever";
      if (temp > coverline + s.minimumRise) return temp >= coverline + s.thirdDayRise ? "strong" : "high";
      return "low";
    };
    const isHigh = (k) => k === "high" || k === "strong";

    // The next four readings from the first high day. One missed night is skipped rather than ending the run.
    const run = [];
    let missed = 0;
    for (let ahead = 0; ahead <= 4 && run.length < 4; ahead++) {
      const temp = cleanTempAt(offset + ahead);
      if (temp !== null) run.push({ offset: offset + ahead, temp, kind: kind(temp) });
      else if (ahead === 0 || ++missed > 1) break;
    }
    if (!run.length || !isHigh(run[0].kind)) continue;
    const kinds = [0, 1, 2, 3].map((index) => run[index]?.kind ?? "missing");

    let counted = null, rule = null;
    if (isHigh(kinds[1]) && kinds[2] === "strong") {
      counted = [0, 1, 2]; rule = "3 higher readings over the 6 before";
    } else if (isHigh(kinds[1]) && isHigh(kinds[2]) && isHigh(kinds[3])) {
      counted = [0, 1, 2, 3]; rule = "first exception: a 4th higher reading";
    } else if (kinds[3] === "strong" && ((kinds[1] === "low" && isHigh(kinds[2])) || (isHigh(kinds[1]) && kinds[2] === "low"))) {
      counted = [0, 1, 2, 3].filter((index) => kinds[index] !== "low"); rule = "second exception: one dip not counted";
    }
    if (!counted) continue;
    // Wearable readings are noisy, so the counted days must also be clearly raised on average, not just barely over.
    const meanRise = counted.reduce((sum, index) => sum + run[index].temp, 0) / counted.length - coverline;
    if (meanRise < s.meanShiftRise) continue;
    const confirmOffset = run[counted[counted.length - 1]].offset;

    // A real luteal rise holds until the days before the period. Two readings in a row back at the coverline
    // means it was something else (fever, a bad week), so the search goes on past it.
    const ovulationOffset = offset - 1;
    let lowsInARow = 0, fellBack = false;
    for (let check = confirmOffset + 1; check <= lastCheckableOffset; check++) {
      const temp = tempAt(check);
      if (temp === null) continue;
      lowsInARow = temp <= coverline ? lowsInARow + 1 : 0;
      if (lowsInARow >= 2) { fellBack = true; break; }
    }
    if (fellBack) continue;

    return {
      ovulationDate: addDays(cycleStart, ovulationOffset),
      firstHighDate: addDays(cycleStart, offset),
      confirmedOn: addDays(cycleStart, confirmOffset),
      coverline,
      rule,
      scale,
    };
  }
  return null;
}

// Splits history into finished cycles (with detected ovulation) and the cycle in progress.
// lutealDays and ovulationPlausible are set for finished cycles with a detected shift.
// How far your temperature usually sits above the coverline after ovulation, from finished cycles.
function lutealRiseOf(days, cycle) {
  const rises = [];
  for (let offset = daysBetween(cycle.start, cycle.ovulation.confirmedOn) + 1; offset < cycle.length - SETTINGS.premenstrualDays; offset++) {
    const reading = readingOf(days[addDays(cycle.start, offset)]);
    if (reading?.scale === cycle.ovulation.scale) rises.push(reading.value - cycle.ovulation.coverline);
  }
  return rises.length >= 3 ? rises.reduce((sum, rise) => sum + rise, 0) / rises.length : null;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// Splits history into finished cycles (with detected ovulation) and the cycle in progress.
// lutealDays and ovulationPlausible are set for finished cycles with a detected shift.
// Once two cycles show your usual luteal rise, readings far above it are treated as fever, not ovulation.
export function buildCycles(days, today) {
  const s = SETTINGS;
  const starts = findCycleStarts(days).filter((start) => start <= today);
  const lutealRises = [];
  const cycles = starts.map((start, index) => {
    const nextStart = starts[index + 1];
    const isFinished = Boolean(nextStart);
    const lastDay = isFinished ? addDays(nextStart, -1) : today;
    const length = isFinished ? daysBetween(start, nextStart) : null;
    const recentRises = lutealRises.slice(-s.recentCyclesUsed);
    const feverRise = recentRises.length >= 2
      ? Math.min(s.feverRise, Math.max(s.minFeverRise, median(recentRises) + s.feverExcess))
      : s.feverRise;
    const ovulation = detectOvulation(days, start, lastDay, { cycleIsFinished: isFinished, feverRise });
    const cycle = { start, isFinished, length, ovulation, feverRise };
    if (isFinished && ovulation) {
      cycle.ovulationDay = daysBetween(start, ovulation.ovulationDate) + 1;
      cycle.lutealDays = length - cycle.ovulationDay;
      cycle.ovulationPlausible = cycle.lutealDays >= s.minLutealDays && cycle.lutealDays <= s.maxLutealDays;
      const rise = cycle.ovulationPlausible ? lutealRiseOf(days, cycle) : null;
      if (rise !== null) lutealRises.push(rise);
    }
    return cycle;
  });
  return {
    finished: cycles.filter((cycle) => cycle.isFinished),
    current: cycles.length && !cycles[cycles.length - 1].isFinished ? cycles[cycles.length - 1] : null,
  };
}

function weightedAverage(values) {
  // Later values weigh more: 1, 2, 3, ...
  const weights = values.map((_, index) => index + 1);
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  return values.reduce((sum, value, index) => sum + value * weights[index], 0) / weightTotal;
}

function sampleVariance(values) {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
}

// Spread of a few cycles is unreliable, so it is blended with a typical spread until your own history outweighs it.
function cautiousSpread(values) {
  const { priorSpreadDays, priorWeightCycles } = SETTINGS;
  const freedom = Math.max(values.length - 1, 0);
  return Math.sqrt((freedom * sampleVariance(values) + priorWeightCycles * priorSpreadDays ** 2) / (freedom + priorWeightCycles));
}

// Predicts the next period and the fertile window of the current cycle from recent finished cycles.
// Pass a current cycle with an ovulation only when that shift is trusted.
export function predictCycle(finishedCycles, currentCycle) {
  const recent = finishedCycles.slice(-SETTINGS.recentCyclesUsed);
  if (!recent.length || !currentCycle) return null;

  const lengths = recent.map((cycle) => cycle.length);
  const meanLength = weightedAverage(lengths);
  const spread = Math.ceil(Math.sqrt(sampleVariance(lengths)));

  const ovulatory = recent.filter((cycle) => cycle.ovulation && cycle.ovulationPlausible);
  const lutealDays = ovulatory.length ? weightedAverage(ovulatory.map((cycle) => cycle.lutealDays)) : SETTINGS.defaultLutealDays;

  // Ovulation day varies more than the luteal phase, so predict it from past ovulation days when there are enough.
  const pastOvulationDays = ovulatory.map((cycle) => cycle.ovulationDay);
  const useOvulationDays = pastOvulationDays.length >= 2;
  const expectedOvulationDay = useOvulationDays ? weightedAverage(pastOvulationDays) : meanLength - lutealDays;
  const ovulationSpread = Math.ceil(cautiousSpread(useOvulationDays ? pastOvulationDays : lengths));
  const expectedOvulation = addDays(currentCycle.start, Math.round(expectedOvulationDay) - 1);

  const confirmed = currentCycle.ovulation;
  const predictedOvulation = confirmed ? confirmed.ovulationDate : expectedOvulation;
  const nextPeriodStart = confirmed
    ? addDays(confirmed.ovulationDate, Math.round(lutealDays) + 1)
    : addDays(currentCycle.start, Math.round(meanLength));

  return {
    meanLength,
    spread,
    ovulationSpread,
    lutealDays,
    nextPeriodStart,
    expectedOvulation,
    predictedOvulation,
    fertileStart: addDays(expectedOvulation, -SETTINGS.fertileDaysBeforeOvulation - ovulationSpread),
    fertileEnd: confirmed ? confirmed.confirmedOn : addDays(expectedOvulation, SETTINGS.fertileDaysAfterOvulation + ovulationSpread),
  };
}

function lhPositiveDates(days, fromDate, toDate) {
  const dates = [];
  for (let date = fromDate; date <= toDate; date = addDays(date, 1)) if (days[date]?.lhTest === "positive") dates.push(date);
  return dates;
}

function hasRecentTemp(days, today) {
  for (let back = 0; back < SETTINGS.maxDaysWithoutTemp; back++) {
    if (usableTemp(days[addDays(today, -back)]) !== null) return true;
  }
  return false;
}

function latestReading(days, today, scale) {
  for (let back = 0; back < SETTINGS.maxDaysWithoutTemp; back++) {
    const date = addDays(today, -back);
    const reading = readingOf(days[date]);
    if (reading?.scale === scale) return { date, value: reading.value };
  }
  return null;
}

// How well the rise has held since it began: the number of raised readings and their average height over the coverline.
function riseSoFar(days, ovulation, today, feverRise) {
  const raised = [];
  for (let date = ovulation.firstHighDate; date <= today; date = addDays(date, 1)) {
    const reading = readingOf(days[date]);
    if (reading?.scale !== ovulation.scale || reading.value >= ovulation.coverline + feverRise) continue;
    if (reading.value > ovulation.coverline + SETTINGS.minimumRise) raised.push(reading.value - ovulation.coverline);
  }
  const averageRise = raised.length ? raised.reduce((sum, rise) => sum + rise, 0) / raised.length : 0;
  return { raisedDays: raised.length, averageRise };
}

function fertilityLevel(today, prediction, trustedOvulation, lhPositive) {
  if (!prediction) return "unknown";
  if (trustedOvulation && daysBetween(trustedOvulation.ovulationDate, today) > SETTINGS.fertileDaysAfterOvulation) {
    return lhPositive ? "peak" : "low";
  }
  const daysToOvulation = daysBetween(today, prediction.predictedOvulation);
  if (lhPositive || (daysToOvulation >= 0 && daysToOvulation <= 2)) return "peak";
  if (today >= prediction.fertileStart && today <= prediction.fertileEnd) return "high";
  return "low";
}

// The daily answer. Every red carries the reasons, so the logic is never a black box.
// Green is only returned when the evidence is strong; anything uncertain is red.
// checks lists every condition the deciding rule needs, met or not, and rule names which rule decided,
// so the app can show exactly why today is red or green.
export function dailyStatus(days, today) {
  const s = SETTINGS;
  const { finished, current } = buildCycles(days, today);
  const reasons = [];
  const checks = [];
  let rule = "none";
  let prediction = null, fertility = "unknown", trustedOvulation = null;
  const cycleDay = current ? daysBetween(current.start, today) + 1 : null;
  const check = (ok, text) => { checks.push({ ok: Boolean(ok), text }); return Boolean(ok); };
  const result = (color) => ({
    color, reasons, checks, rule, cycleDay, cyclesOfHistory: finished.length,
    ovulation: trustedOvulation, prediction, fertility,
  });

  if (!current) {
    rule = "no-cycle";
    check(false, "A period start is logged, so the cycle day is known.");
    reasons.push("No period start logged yet, so the cycle day is unknown.");
    return result("red");
  }

  const lhDates = lhPositiveDates(days, current.start, today);
  const lastLh = lhDates[lhDates.length - 1];
  const lhPositive = Boolean(lastLh) && daysBetween(lastLh, today) < s.lhFertileDays;
  const historyOnly = predictCycle(finished, { start: current.start });

  // Decide whether this cycle's temperature shift can be trusted as ovulation.
  const shift = current.ovulation;
  let shiftTrusted = false;
  if (shift) {
    const daysEarly = historyOnly ? daysBetween(shift.ovulationDate, historyOnly.expectedOvulation) : 0;
    const isEarly = historyOnly && daysEarly > historyOnly.ovulationSpread;
    const { raisedDays, averageRise } = riseSoFar(days, shift, today, current.feverRise);
    const heldClearly = raisedDays >= s.sustainedHighDaysForEarlyShift && averageRise >= s.thirdDayRise;
    if (isEarly && !heldClearly) {
      rule = "early-shift";
      check(true, `Temperature shift found on ${shift.firstHighDate} (${shift.rule}).`);
      check(false, `A shift ${daysEarly} days earlier than usual must stay raised at least ${s.thirdDayRise}° for ${s.sustainedHighDaysForEarlyShift} days (${raisedDays} so far).`);
      reasons.push(`Temperature rise on ${shift.firstHighDate} is ${daysEarly} days earlier than your history suggests (illness?). ` +
        `It counts as ovulation once it holds clearly for ${s.sustainedHighDaysForEarlyShift} days (${raisedDays} so far).`);
    } else {
      shiftTrusted = true;
      trustedOvulation = shift;
    }
  }

  prediction = predictCycle(finished, shiftTrusted ? current : { start: current.start });
  fertility = fertilityLevel(today, prediction, trustedOvulation, lhPositive);

  // After a trusted shift the fertile phase is over, with a margin for the shift being a day or two early.
  if (shiftTrusted) {
    rule = "after-ovulation";
    const lhBacksShift = lhDates.some((date) => { const gap = daysBetween(date, shift.firstHighDate); return gap >= 0 && gap <= 3; });
    let safeFrom = addDays(shift.confirmedOn, 1 + (lhBacksShift ? 0 : s.extraDaysWithoutLh));
    let waitReason = lhBacksShift
      ? `Temperature shift confirmed on ${shift.confirmedOn}, backed by a positive ovulation test. Green from ${safeFrom}.`
      : `Temperature shift confirmed on ${shift.confirmedOn}. Green from ${safeFrom}, leaving margin in case the rise came early (a positive ovulation test before the rise shortens this).`;
    const afterLh = lastLh ? addDays(lastLh, s.daysFromLhToSafe) : null;
    if (afterLh && afterLh > safeFrom) {
      safeFrom = afterLh;
      waitReason = `Positive ovulation test on ${lastLh}, so ovulation may be later than the temperature shift. Green from ${safeFrom}.`;
    }
    const latest = latestReading(days, today, shift.scale);
    const dipped = Boolean(latest && latest.value <= shift.coverline + s.minimumRise);
    check(true, `Temperature shift confirmed on ${shift.confirmedOn} (${shift.rule}); ovulation around ${shift.ovulationDate}.`);
    const enoughHistory = check(finished.length >= s.cyclesNeededAfterShift, `At least ${s.cyclesNeededAfterShift} finished cycles of history (you have ${finished.length}).`);
    const waited = check(today >= safeFrom, `Today is on or after ${safeFrom}: ${lhBacksShift ? "1 day after confirmation, since an LH test backs the shift" : `${1 + s.extraDaysWithoutLh} days after confirmation`}${afterLh && afterLh === safeFrom ? `, and ${s.daysFromLhToSafe} days after your last positive LH test` : ""}.`);
    const held = check(!dipped, latest ? `Latest temperature (${latest.date}) still above the coverline.` : "Latest temperature still above the coverline (no reading in the last few days to re-check).");
    if (!enoughHistory) {
      reasons.push(`Temperature shift confirmed, but only ${finished.length} finished cycle(s) of history; need ${s.cyclesNeededAfterShift}.`);
      return result("red");
    }
    if (!waited) {
      reasons.push(waitReason);
      return result("red");
    }
    if (!held) {
      reasons.push(`Your latest temperature (${latest.date}) dipped back to the coverline, so the rise is being re-checked.`);
      return result("red");
    }
    reasons.push(`Ovulation confirmed around ${shift.ovulationDate} by a temperature shift (${shift.rule}); fertile phase has passed.`);
    return result("green");
  }
  if (shift) return result("red");

  // Before a confirmed shift we can only rely on past cycles (Sensiplan's 5-day and minus-8 rules, made stricter).
  rule = "before-ovulation";
  if (!check(finished.length >= s.cyclesNeededForGreen, `At least ${s.cyclesNeededForGreen} finished cycles of history (you have ${finished.length}).`)) {
    reasons.push(`Only ${finished.length} finished cycle(s) of history; need ${s.cyclesNeededForGreen} before showing green.`);
  }
  if (!check(hasRecentTemp(days, today), `A usable temperature in the last ${s.maxDaysWithoutTemp} days (ignored nights do not count).`)) {
    reasons.push(`No usable temperature in the last ${s.maxDaysWithoutTemp} days.`);
  }
  if (!check(!lhPositive, `No positive LH test in the last ${s.lhFertileDays} days.`)) {
    reasons.push("Positive ovulation test in the last few days.");
  }
  const previousCycle = finished[finished.length - 1];
  if (!check(!previousCycle || previousCycle.ovulationPlausible, "Your last cycle had a confirmed ovulation, so this bleed is a true period.")) {
    reasons.push("Your last cycle had no confirmed ovulation, so this bleed may not be a true period.");
  }

  // Shifts that look too late (luteal under 7 days) are left out, since a late estimate would make early days look safer.
  const pastOvulationDays = finished.slice(-s.earliestOvulationCycles)
    .filter((cycle) => cycle.ovulation && cycle.lutealDays >= s.minLutealDays)
    .map((cycle) => cycle.ovulationDay);
  if (!check(pastOvulationDays.length >= s.cyclesNeededForGreen, `Ovulation found in at least ${s.cyclesNeededForGreen} past cycles (found in ${pastOvulationDays.length}).`)) {
    reasons.push(`Ovulation was detected in only ${pastOvulationDays.length} past cycle(s); need ${s.cyclesNeededForGreen}.`);
  } else {
    const earliestOvulationDay = Math.min(...pastOvulationDays);
    const minusEight = earliestOvulationDay + 1 - 8; // earliest first higher reading minus 8
    const spreadRule = earliestOvulationDay - s.fertileDaysBeforeOvulation - prediction.ovulationSpread - s.safetyMarginDays;
    const lastSafeDay = Math.min(s.absoluteSafeCycleDay, minusEight, spreadRule);
    const inSafeDays = check(cycleDay <= lastSafeDay, `Cycle day ${cycleDay} is on or before the last safe early day, day ${Math.max(lastSafeDay, 0)}: the earliest of day ${s.absoluteSafeCycleDay}, ` +
      `the minus-8 rule (day ${minusEight}) and your earliest ovulation (day ${earliestOvulationDay}) minus ${s.fertileDaysBeforeOvulation} days of sperm survival, ` +
      `your spread of ${prediction.ovulationSpread} and ${s.safetyMarginDays} more (day ${spreadRule}).`);
    if (!inSafeDays) {
      reasons.push(`Cycle day ${cycleDay} is past the safe early days (up to day ${Math.max(lastSafeDay, 0)}) and ovulation is not confirmed yet.`);
    }
  }

  if (!reasons.length) {
    reasons.push(`Cycle day ${cycleDay}: early in the cycle, before the earliest ovulation seen in your history.`);
    return result("green");
  }
  return result("red");
}

// Cycle lengths of finished cycles, for the trend chart.
export function cycleLengthHistory(days, today) {
  return buildCycles(days, today).finished.map((cycle) => ({ start: cycle.start, length: cycle.length }));
}
