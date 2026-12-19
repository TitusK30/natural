import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "./simulate.js";
import { addDays, buildCycles, dailyStatus, daysBetween, detectOvulation } from "../algorithm.js";

const regular = (count, length = 28) => Array.from({ length: count }, () => ({ length }));
const START = "2026-01-01";

// Walks forward day by day using only data available on that day, and counts false greens
// inside the true fertile window (ovulation -5 .. +1). That is the failure that matters.
function falseGreenDays({ days, truth }, firstDayChecked) {
  const falseGreens = [];
  for (const { ovulationDate } of truth) {
    for (let offset = -5; offset <= 1; offset++) {
      const date = addDays(ovulationDate, offset);
      if (date < firstDayChecked) continue;
      const knownSoFar = Object.fromEntries(Object.entries(days).filter(([day]) => day <= date));
      if (dailyStatus(knownSoFar, date).color === "green") falseGreens.push(date);
    }
  }
  return falseGreens;
}

test("regular cycles: ovulation found on the true day", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(6) });
  const { finished } = buildCycles(sim.days, sim.endDate);
  finished.forEach((cycle, index) => {
    assert.ok(cycle.ovulation, `cycle ${index} has no detected ovulation`);
    assert.ok(Math.abs(daysBetween(cycle.ovulation.ovulationDate, sim.truth[index].ovulationDate)) <= 1);
  });
});

test("skipped ovulation is not invented", () => {
  const sim = simulate({ startDate: START, cycleSpecs: [{ length: 30, ovulates: false }] });
  assert.equal(detectOvulation(sim.days, START, addDays(START, 29)), null);
});

test("a single unflagged temperature spike is not a shift", () => {
  const sim = simulate({ startDate: START, cycleSpecs: [{ length: 30, ovulates: false }] });
  sim.days[addDays(START, 15)].temp = 0.8;
  assert.equal(detectOvulation(sim.days, START, addDays(START, 29)), null);
});

test("no history: red, with a reason", () => {
  const status = dailyStatus({ [START]: { period: true } }, START);
  assert.equal(status.color, "red");
  assert.ok(status.reasons.length > 0);
});

test("no period logged at all: red", () => {
  assert.equal(dailyStatus({}, START).color, "red");
});

test("thin history never shows green before ovulation", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(2) });
  for (let offset = 0; offset < 28; offset++) {
    const date = addDays(START, offset);
    const known = Object.fromEntries(Object.entries(sim.days).filter(([day]) => day <= date));
    const status = dailyStatus(known, date);
    if (date < addDays(sim.truth[0].ovulationDate, 3)) assert.equal(status.color, "red", date);
  }
});

test("regular cycles: no false green inside the fertile window", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(8) });
  assert.deepEqual(falseGreenDays(sim, START), []);
});

test("irregular cycles 24-40 days: no false green", () => {
  const lengths = [28, 35, 24, 40, 31, 26, 38, 29, 33, 25];
  const sim = simulate({ startDate: START, seed: 7, cycleSpecs: lengths.map((length) => ({ length })) });
  assert.deepEqual(falseGreenDays(sim, START), []);
});

test("noisy data (spikes, missing days): no false green", () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]) {
    const lengths = [28, 30, 27, 32, 29, 31, 26, 30];
    const sim = simulate({ startDate: START, seed, noise: 0.08, spikeChance: 0.06, missingChance: 0.15, cycleSpecs: lengths.map((length) => ({ length })) });
    assert.deepEqual(falseGreenDays(sim, START), [], `seed ${seed}`);
  }
});

test("mixed ovulating and skipped cycles: no false green", () => {
  const specs = [28, 29, 30, 45, 28, 31, 29, 28].map((length, index) => ({ length, ovulates: index !== 3 }));
  const sim = simulate({ startDate: START, seed: 11, cycleSpecs: specs });
  assert.deepEqual(falseGreenDays(sim, START), []);
});

test("green is shown after confirmed ovulation once there is history", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(5) });
  const lastOvulation = sim.truth[4].ovulationDate;
  const day = addDays(lastOvulation, 5);
  const known = Object.fromEntries(Object.entries(sim.days).filter(([date]) => date <= day));
  assert.equal(dailyStatus(known, day).color, "green");
});

test("predictions: regular 28-day cycles predict the next period", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(5) });
  const today = addDays(sim.endDate, 3);
  const status = dailyStatus(sim.days, today);
  assert.equal(status.prediction.nextPeriodStart, addDays(sim.endDate, 28));
});

test("predictions: fertile window widens when cycle length varies", () => {
  const steady = simulate({ startDate: START, cycleSpecs: regular(5) });
  const varied = simulate({ startDate: START, cycleSpecs: [24, 36, 27, 40, 30].map((length) => ({ length })) });
  const width = (sim) => {
    const { prediction } = dailyStatus(sim.days, addDays(sim.endDate, 2));
    return daysBetween(prediction.fertileStart, prediction.fertileEnd);
  };
  assert.ok(width(varied) > width(steady));
});
