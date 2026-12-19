// Natural cycle logic. Pure functions with no DOM access, so the browser and the tests share it.
//
// A "days" object maps an ISO date ("2026-12-19") to what was logged that day:
//   { temp: number, period: true, lhTest: "positive" | "negative", badNight: true }
// temp can be Oura's temperature deviation or a manual reading, as long as one source is used consistently.

export const SETTINGS = {
  baselineDays: 6,              // "3 over 6": the shift must beat the six days before it
  shiftDaysRequired: 3,
  minimumRise: 0.1,             // every shift day must beat the baseline's highest day by this much
  thirdDayRise: 0.2,            // third high day must beat the baseline's highest day by this much
  minBaselineReadings: 5,
  newCycleGapDays: 7,           // period days further apart than this belong to different cycles
  fertileDaysBeforeOvulation: 5,    // sperm survival
  fertileDaysAfterOvulation: 1,     // egg survival
  defaultLutealDays: 13,
  recentCyclesUsed: 6,
  cyclesNeededForGreen: 3,
  cyclesNeededAfterShift: 2,
  safetyMarginDays: 1,
  earlyShiftToleranceDays: 3,   // a shift this much earlier than expected (plus spread) may be illness, not ovulation
  absoluteSafeCycleDay: 4,      // before-ovulation green is never shown after this cycle day
  maxDaysWithoutTemp: 3,
  lhFertileDays: 3,
};

const MS_PER_DAY = 86400000;

export function addDays(isoDate, count) {
  return new Date(Date.parse(isoDate) + count * MS_PER_DAY).toISOString().slice(0, 10);
}

export function daysBetween(fromIso, toIso) {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / MS_PER_DAY);
}

function usableTemp(day) {
  return day && typeof day.temp === "number" && !day.badNight ? day.temp : null;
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

// Finds a "3 over 6" temperature shift inside one cycle. Returns null when there is no confirmed shift.
// ovulationDate is the last low day, confirmedOn is the third high day.
export function detectOvulation(days, cycleStart, lastDay) {
  const { baselineDays, shiftDaysRequired, minimumRise, thirdDayRise, minBaselineReadings } = SETTINGS;
  const totalDays = daysBetween(cycleStart, lastDay) + 1;
  const tempAt = (offset) => usableTemp(days[addDays(cycleStart, offset)]);

  for (let offset = baselineDays; offset + shiftDaysRequired <= totalDays; offset++) {
    const baseline = [];
    for (let back = 1; back <= baselineDays; back++) {
      const temp = tempAt(offset - back);
      if (temp !== null) baseline.push(temp);
    }
    if (baseline.length < minBaselineReadings) continue;
    const coverline = Math.max(...baseline);

    const shiftTemps = [];
    for (let ahead = 0; ahead < shiftDaysRequired; ahead++) shiftTemps.push(tempAt(offset + ahead));
    if (shiftTemps.includes(null)) continue;

    const allAboveCoverline = shiftTemps.every((temp) => temp >= coverline + minimumRise);
    const thirdIsClearlyHigher = shiftTemps[shiftDaysRequired - 1] >= coverline + thirdDayRise;
    if (allAboveCoverline && thirdIsClearlyHigher) {
      return {
        ovulationDate: addDays(cycleStart, offset - 1),
        confirmedOn: addDays(cycleStart, offset + shiftDaysRequired - 1),
        coverline,
      };
    }
  }
  return null;
}

// Splits history into finished cycles (with detected ovulation) and the cycle in progress.
export function buildCycles(days, today) {
  const starts = findCycleStarts(days).filter((start) => start <= today);
  const cycles = starts.map((start, index) => {
    const nextStart = starts[index + 1];
    const isFinished = Boolean(nextStart);
    const lastDay = isFinished ? addDays(nextStart, -1) : today;
    return {
      start,
      isFinished,
      length: isFinished ? daysBetween(start, nextStart) : null,
      ovulation: detectOvulation(days, start, lastDay),
    };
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

function standardDeviation(values) {
  if (values.length < 2) return 0;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length);
}

// Predicts the next period and the fertile window of the current cycle from recent finished cycles.
export function predictCycle(finishedCycles, currentCycle) {
  const recent = finishedCycles.slice(-SETTINGS.recentCyclesUsed);
  if (!recent.length || !currentCycle) return null;

  const lengths = recent.map((cycle) => cycle.length);
  const meanLength = weightedAverage(lengths);
  const spread = Math.ceil(standardDeviation(lengths));

  const lutealLengths = recent
    .filter((cycle) => cycle.ovulation)
    .map((cycle) => cycle.length - daysBetween(cycle.start, cycle.ovulation.ovulationDate));
  const lutealDays = lutealLengths.length ? weightedAverage(lutealLengths) : SETTINGS.defaultLutealDays;

  const nextPeriodStart = addDays(currentCycle.start, Math.round(meanLength));
  const expectedOvulation = addDays(nextPeriodStart, -Math.round(lutealDays));
  const predictedOvulation = currentCycle.ovulation ? currentCycle.ovulation.ovulationDate : expectedOvulation;

  return {
    meanLength,
    spread,
    lutealDays,
    nextPeriodStart,
    expectedOvulation,
    predictedOvulation,
    fertileStart: addDays(predictedOvulation, -SETTINGS.fertileDaysBeforeOvulation - spread),
    fertileEnd: addDays(predictedOvulation, SETTINGS.fertileDaysAfterOvulation + spread),
  };
}

function hasRecentLhPositive(days, today) {
  for (let back = 0; back < SETTINGS.lhFertileDays; back++) {
    if (days[addDays(today, -back)]?.lhTest === "positive") return true;
  }
  return false;
}

function hasRecentTemp(days, today) {
  for (let back = 0; back < SETTINGS.maxDaysWithoutTemp; back++) {
    if (usableTemp(days[addDays(today, -back)]) !== null) return true;
  }
  return false;
}

function fertilityLevel(today, prediction, ovulation, lhPositive) {
  if (!prediction) return "unknown";
  const ovulationDate = ovulation ? ovulation.ovulationDate : prediction.predictedOvulation;
  const daysToOvulation = daysBetween(today, ovulationDate);
  if (lhPositive || (daysToOvulation >= 0 && daysToOvulation <= 2)) return "peak";
  if (today >= prediction.fertileStart && today <= prediction.fertileEnd) return "high";
  return "low";
}

// The daily answer. Every red carries the reasons, so the logic is never a black box.
// Green is only returned when the evidence is strong; anything uncertain is red.
export function dailyStatus(days, today) {
  const { finished, current } = buildCycles(days, today);
  const reasons = [];
  const result = (color) => ({
    color, reasons, cycleDay, cyclesOfHistory: finished.length,
    ovulation: current?.ovulation ?? null, prediction, fertility,
  });

  const cycleDay = current ? daysBetween(current.start, today) + 1 : null;
  const prediction = predictCycle(finished, current);
  const lhPositive = hasRecentLhPositive(days, today);
  const fertility = fertilityLevel(today, prediction, current?.ovulation, lhPositive);

  if (!current) {
    reasons.push("No period start logged yet, so the cycle day is unknown.");
    return result("red");
  }

  // A shift far earlier than the history predicts is more likely fever or a bad stretch than ovulation.
  const shiftIsSuspiciouslyEarly = current.ovulation && prediction &&
    daysBetween(current.ovulation.ovulationDate, prediction.expectedOvulation) > SETTINGS.earlyShiftToleranceDays + prediction.spread;
  if (shiftIsSuspiciouslyEarly) {
    reasons.push(`Temperature rise on ${current.ovulation.ovulationDate} is much earlier than your history suggests (illness?), so it is not trusted as ovulation.`);
  }

  // After a confirmed temperature shift the fertile phase is over (egg lives about a day).
  if (current.ovulation && !shiftIsSuspiciouslyEarly) {
    const daysSinceOvulation = daysBetween(current.ovulation.ovulationDate, today);
    if (finished.length < SETTINGS.cyclesNeededAfterShift) {
      reasons.push(`Temperature shift confirmed, but only ${finished.length} finished cycle(s) of history; need ${SETTINGS.cyclesNeededAfterShift}.`);
      return result("red");
    }
    if (daysSinceOvulation <= SETTINGS.fertileDaysAfterOvulation) {
      reasons.push("Within a day of ovulation.");
      return result("red");
    }
    reasons.push(`Ovulation confirmed on ${current.ovulation.ovulationDate} by a temperature shift; fertile phase has passed.`);
    return result("green");
  }

  // Before a confirmed shift we can only rely on past cycles.
  if (finished.length < SETTINGS.cyclesNeededForGreen) {
    reasons.push(`Only ${finished.length} finished cycle(s) of history; need ${SETTINGS.cyclesNeededForGreen} before showing green.`);
  }
  if (!hasRecentTemp(days, today)) {
    reasons.push(`No usable temperature in the last ${SETTINGS.maxDaysWithoutTemp} days.`);
  }
  if (lhPositive) {
    reasons.push("Positive ovulation test in the last few days.");
  }

  const pastOvulationDays = finished
    .filter((cycle) => cycle.ovulation)
    .map((cycle) => daysBetween(cycle.start, cycle.ovulation.ovulationDate) + 1);
  if (pastOvulationDays.length < SETTINGS.cyclesNeededForGreen) {
    reasons.push(`Ovulation was detected in only ${pastOvulationDays.length} past cycle(s); need ${SETTINGS.cyclesNeededForGreen}.`);
  } else {
    const earliestSafeLimit = Math.min(
      SETTINGS.absoluteSafeCycleDay,
      Math.min(...pastOvulationDays) - SETTINGS.fertileDaysBeforeOvulation - prediction.spread - SETTINGS.safetyMarginDays,
    );
    if (cycleDay > earliestSafeLimit) {
      reasons.push(`Cycle day ${cycleDay} is past the safe early days (up to day ${Math.max(earliestSafeLimit, 0)}) and ovulation is not confirmed yet.`);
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
