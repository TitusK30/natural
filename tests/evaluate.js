// Scores the algorithm on simulated people with known ovulation days. Run with: npm run evaluate
// These numbers show how the logic behaves on realistic fake data. They are not clinical accuracy.
import { addDays, buildCycles, dailyStatus, daysBetween } from "../algorithm.js";
import { randomPerson, simulate } from "./simulate.js";
import { withAutoIgnored } from "../health.js";

export function evaluatePeople(personCount, options = {}) {
  const totals = {
    people: personCount, ovulatoryCycles: 0, detected: 0, absoluteErrors: [], anovulatoryCycles: 0, falseShifts: 0,
    days: 0, greenDays: 0, falseGreens: [], periodErrors: [], periodErrorsAfterOvulation: [],
  };
  for (let person = 1; person <= personCount; person++) {
    const spec = randomPerson(person, options);
    const sim = simulate({ startDate: "2026-01-01", ...spec });
    // Sick-night detection only looks at earlier nights, so running it once over the whole history is the same as
    // running it each morning.
    if (options.autoDetect) sim.days = withAutoIgnored(sim.days);
    const { finished } = buildCycles(sim.days, sim.endDate);
    const truthByStart = new Map(sim.truth.map((entry) => [entry.start, entry.ovulationDate]));

    finished.forEach((cycle) => {
      const trueOvulation = truthByStart.get(cycle.start);
      if (trueOvulation) {
        totals.ovulatoryCycles++;
        if (cycle.ovulation) {
          totals.detected++;
          totals.absoluteErrors.push(Math.abs(daysBetween(trueOvulation, cycle.ovulation.ovulationDate)));
        }
      } else {
        totals.anovulatoryCycles++;
        if (cycle.ovulation) totals.falseShifts++;
      }
    });

    // Replay every day with only the data known that day.
    const sortedDates = Object.keys(sim.days).sort();
    const fertileDates = new Set();
    for (const { ovulationDate } of sim.truth) for (let offset = -5; offset <= 1; offset++) fertileDates.add(addDays(ovulationDate, offset));
    let known = {}, index = 0;
    for (let date = "2026-01-01"; date < sim.endDate; date = addDays(date, 1)) {
      while (index < sortedDates.length && sortedDates[index] <= date) { known[sortedDates[index]] = sim.days[sortedDates[index]]; index++; }
      const status = dailyStatus(known, date);
      totals.days++;
      if (status.color === "green") {
        totals.greenDays++;
        if (fertileDates.has(date)) totals.falseGreens.push(`person ${person} ${date}`);
      }
      // Next-period forecast error, judged on the first day of each cycle and after ovulation was confirmed.
      const nextStart = sortedDates.find((day) => day > date && sim.days[day].period && !sim.days[addDays(day, -1)]?.period);
      const periodError = status.prediction && nextStart ? Math.abs(daysBetween(nextStart, status.prediction.nextPeriodStart)) : null;
      if (periodError !== null && status.cycleDay === 1) totals.periodErrors.push(periodError);
      if (periodError !== null && status.ovulation && daysBetween(status.ovulation.confirmedOn, date) === 2) totals.periodErrorsAfterOvulation.push(periodError);
    }
  }
  const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
  const share = (values, limit) => values.filter((value) => value <= limit).length / Math.max(values.length, 1);
  return {
    people: personCount,
    detectionRate: totals.detected / totals.ovulatoryCycles,
    ovulationMaeDays: mean(totals.absoluteErrors),
    withinOneDay: share(totals.absoluteErrors, 1),
    withinTwoDays: share(totals.absoluteErrors, 2),
    falseShiftRateInAnovulatoryCycles: totals.anovulatoryCycles ? totals.falseShifts / totals.anovulatoryCycles : null,
    greenShare: totals.greenDays / totals.days,
    falseGreens: totals.falseGreens,
    nextPeriodMaeDays: mean(totals.periodErrors),
    nextPeriodMaeAfterOvulationDays: mean(totals.periodErrorsAfterOvulation),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const people = Number(process.argv[2] || 60);
  for (const [label, options] of [["typical", {}], ["no fevers", { feverChance: 0 }], ["frequent fevers", { feverChance: 0.4 }], ["frequent fevers, marked as ignored", { feverChance: 0.4, flagFevers: true }],
    ["frequent fevers, found by Oura signals", { feverChance: 0.4, wearable: true, autoDetect: true }], ["no fevers, Oura signals on", { feverChance: 0, wearable: true, autoDetect: true }]]) {
    const report = evaluatePeople(people, options);
    console.log(label, JSON.stringify({ ...report, falseGreens: report.falseGreens.length, falseGreenDays: report.falseGreens.slice(0, 10) }, null, 1));
  }
}
