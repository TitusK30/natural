// Checks for the research-based rules: Sensiplan's exceptions, disturbed readings, fever, LH, prediction and the
// population replay. Each scenario has a known true ovulation day.
import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "./simulate.js";
import { evaluatePeople } from "./evaluate.js";
import { SETTINGS, addDays, buildCycles, dailyStatus, daysBetween, detectOvulation, predictCycle } from "../algorithm.js";

const START = "2026-01-01";
const knownOn = (days, date) => Object.fromEntries(Object.entries(days).filter(([day]) => day <= date));
const statusOn = (days, date) => dailyStatus(knownOn(days, date), date);

// One cycle written out by hand: 14 low days (0.0), then the given readings, so offsets are easy to follow.
function handCycle(afterLowDays) {
  const days = {};
  const temps = [...Array(14).fill(0), ...afterLowDays];
  temps.forEach((temp, offset) => {
    days[addDays(START, offset)] = { ...(temp === null ? {} : { temp }), ...(offset < 4 ? { period: true } : {}) };
  });
  return { days, lastDay: addDays(START, temps.length - 1) };
}

test("Sensiplan main rule: three higher readings, the third 0.2 above", () => {
  const { days, lastDay } = handCycle([0.1, 0.12, 0.25, 0.3, 0.3]);
  const shift = detectOvulation(days, START, lastDay);
  assert.equal(shift.ovulationDate, addDays(START, 13));
  assert.equal(shift.confirmedOn, addDays(START, 16));
});

test("Sensiplan first exception: third reading not 0.2 above, a fourth higher reading confirms", () => {
  const { days, lastDay } = handCycle([0.15, 0.15, 0.18, 0.2, 0.3]);
  const shift = detectOvulation(days, START, lastDay);
  assert.match(shift.rule, /first exception/);
  assert.equal(shift.confirmedOn, addDays(START, 17));
});

test("Sensiplan second exception: one dip among the higher readings is not counted", () => {
  const { days, lastDay } = handCycle([0.2, -0.02, 0.25, 0.3, 0.3]);
  const shift = detectOvulation(days, START, lastDay);
  assert.match(shift.rule, /second exception/);
  assert.equal(shift.confirmedOn, addDays(START, 17));
});

test("one missed night inside the shift is skipped, two end it", () => {
  assert.ok(detectOvulation(handCycle([0.25, null, 0.3, 0.35, 0.3]).days, START, addDays(START, 18)));
  assert.equal(detectOvulation(handCycle([0.25, null, null, 0.35, 0.3]).days, START, addDays(START, 17)), null);
});

test("a lone spike in the six baseline days does not hide the real shift", () => {
  const { days, lastDay } = handCycle([0.3, 0.35, 0.35, 0.4, 0.35]);
  days[addDays(START, 11)].temp = 0.7; // one night after drinks, not flagged
  const shift = detectOvulation(days, START, lastDay);
  assert.equal(shift?.ovulationDate, addDays(START, 13));
});

test("missed nights before the shift: the baseline looks further back for six readings", () => {
  const { days, lastDay } = handCycle([0.3, 0.35, 0.35, 0.4]);
  [10, 12].forEach((offset) => delete days[addDays(START, offset)].temp);
  assert.equal(detectOvulation(days, START, lastDay)?.ovulationDate, addDays(START, 13));
});

test("a three-day fever that falls back is rejected and the real shift after it is found", () => {
  const { days, lastDay } = handCycle([0, 0, 0, 0, 0, 0, 0.3, 0.35, 0.4, 0.4, 0.35, 0.4]);
  [8, 9, 10].forEach((offset) => { days[addDays(START, offset)].temp = 0.6; });
  const shift = detectOvulation(days, START, lastDay);
  assert.equal(shift.ovulationDate, addDays(START, 19));
});

test("readings on another scale are ignored, and Fahrenheit is converted", () => {
  const { days, lastDay } = handCycle([0.3, 0.35, 0.35, 0.4]);
  days[addDays(START, 15)].temp = 36.9; // one thermometer reading among Oura deviations
  assert.equal(detectOvulation(days, START, lastDay)?.ovulationDate, addDays(START, 13));

  const fahrenheit = handCycle([]).days;
  for (let offset = 0; offset < 20; offset++) {
    fahrenheit[addDays(START, offset)] = { ...fahrenheit[addDays(START, offset)], temp: offset < 14 ? 97.7 : 98.4 };
  }
  assert.equal(detectOvulation(fahrenheit, START, addDays(START, 19))?.ovulationDate, addDays(START, 13));
});

// History of four regular 28-day cycles, then a fifth cycle built by the caller.
function withHistory(fifthCycleSpec, options = {}) {
  return simulate({ startDate: START, cycleSpecs: [...Array(4).fill({ length: 28 }), fifthCycleSpec], ...options });
}

test("after ovulation, green waits a day of margin without LH, and less with an LH test backing it", () => {
  const plain = withHistory({ length: 28 });
  const withLh = withHistory({ length: 28, lhPositive: true });
  const shift = buildCycles(plain.days, plain.endDate).finished[4].ovulation;
  assert.equal(statusOn(plain.days, addDays(shift.confirmedOn, 1)).color, "red");
  assert.equal(statusOn(plain.days, addDays(shift.confirmedOn, 2)).color, "green");
  assert.equal(statusOn(withLh.days, addDays(shift.confirmedOn, 1)).color, "green");
});

test("a positive LH test after the temperature shift holds red until ovulation has surely passed", () => {
  const sim = withHistory({ length: 28 });
  const shift = buildCycles(sim.days, sim.endDate).finished[4].ovulation;
  const lhDate = addDays(shift.confirmedOn, 1);
  sim.days[lhDate].lhTest = "positive";
  assert.equal(statusOn(sim.days, addDays(lhDate, SETTINGS.daysFromLhToSafe - 1)).color, "red");
  assert.equal(statusOn(sim.days, addDays(lhDate, SETTINGS.daysFromLhToSafe)).color, "green");
});

test("a temperature that dips back to the coverline turns green back to red", () => {
  const sim = withHistory({ length: 28 });
  const shift = buildCycles(sim.days, sim.endDate).finished[4].ovulation;
  const day = addDays(shift.confirmedOn, 3);
  assert.equal(statusOn(sim.days, day).color, "green");
  sim.days[day].temp = shift.coverline - 0.05;
  assert.equal(statusOn(sim.days, day).color, "red");
});

test("a shift far earlier than usual stays red until it has held for a week", () => {
  // Fever on cycle days 6-14 with real ovulation on day 15: the early rise must not open a green window.
  const sim = withHistory({ length: 28, fever: { startOffset: 5, days: 9, size: 0.4 } });
  const fifth = sim.truth[4].ovulationDate;
  for (let offset = -5; offset <= 1; offset++) assert.equal(statusOn(sim.days, addDays(fifth, offset)).color, "red", `offset ${offset}`);
});

test("before ovulation: Sensiplan minus-8 limit and never past day 4", () => {
  const sim = withHistory({ length: 28 });
  const fifthStart = sim.truth[4].start;
  assert.equal(statusOn(sim.days, addDays(fifthStart, 3)).color, "green");
  assert.equal(statusOn(sim.days, addDays(fifthStart, 4)).color, "red");
  const short = simulate({ startDate: START, cycleSpecs: [...Array(4).fill({ length: 22, lutealDays: 12 }), { length: 22, lutealDays: 12 }] });
  // Earliest ovulation on day 10: minus-8 allows up to day 3, the sperm-survival-plus-spread margin only day 2.
  assert.equal(statusOn(short.days, addDays(short.truth[4].start, 1)).color, "green");
  assert.equal(statusOn(short.days, addDays(short.truth[4].start, 2)).color, "red");
});

test("bleeding after a cycle with no confirmed ovulation gets no early green", () => {
  const sim = simulate({ startDate: START, cycleSpecs: [...Array(4).fill({ length: 28 }), { length: 35, ovulates: false }, { length: 28 }] });
  assert.equal(statusOn(sim.days, sim.truth[4].start).color, "red");
});

test("mid-cycle spotting logged as a period does not open a green window", () => {
  const sim = withHistory({ length: 28, spottingOffset: 11 });
  const fifth = sim.truth[4].ovulationDate;
  for (let offset = -5; offset <= 1; offset++) assert.equal(statusOn(sim.days, addDays(fifth, offset)).color, "red", `offset ${offset}`);
});

test("prediction: after ovulation the next period is ovulation plus your luteal phase", () => {
  const sim = simulate({ startDate: START, cycleSpecs: [...Array(4).fill({ length: 28 }), { length: 32 }] });
  const { finished } = buildCycles(sim.days, sim.endDate);
  const prediction = predictCycle(finished.slice(0, 4), finished[4]);
  assert.equal(Math.round(prediction.lutealDays), 13);
  assert.equal(prediction.nextPeriodStart, sim.endDate);
  assert.equal(predictCycle(finished.slice(0, 4), { start: finished[4].start }).nextPeriodStart, addDays(finished[4].start, 28));
});

test("prediction: few cycles get a cautious spread, which narrows as history grows", () => {
  const spreadAfter = (count) => {
    const sim = simulate({ startDate: START, cycleSpecs: Array(count).fill({ length: 28 }) });
    return predictCycle(buildCycles(sim.days, sim.endDate).finished, { start: sim.endDate }).ovulationSpread;
  };
  assert.ok(spreadAfter(2) >= 2);
  assert.ok(spreadAfter(12) < spreadAfter(2));
});

test("implausible luteal phases are kept out of predictions", () => {
  const sim = simulate({ startDate: START, cycleSpecs: [...Array(4).fill({ length: 28 }), { length: 28, lutealDays: 4 }] });
  const { finished } = buildCycles(sim.days, sim.endDate);
  assert.equal(finished[4].ovulationPlausible, false);
  assert.equal(Math.round(predictCycle(finished, { start: sim.endDate }).lutealDays), 13);
});

// The headline safety check: a realistic population of 60 people x 10 cycles with noise, missed nights, spikes,
// slow and early or late shifts, occasional fevers and cycles without ovulation. No green day may fall in the
// true fertile window. Usefulness is guarded too, so safety is not bought by showing red forever.
test("population replay: zero green days in any true fertile window", () => {
  const report = evaluatePeople(60);
  assert.deepEqual(report.falseGreens, []);
  assert.ok(report.detectionRate >= 0.75, `detection ${report.detectionRate}`);
  assert.ok(report.greenShare >= 0.15, `green share ${report.greenShare}`);
  assert.ok(report.ovulationMaeDays <= 1.6, `error ${report.ovulationMaeDays}`);
});

test("population replay: frequent fevers marked as ignored nights still give zero false greens", () => {
  assert.deepEqual(evaluatePeople(40, { feverChance: 0.4, flagFevers: true }).falseGreens, []);
});
