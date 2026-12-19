// Sick-night detection, cycle-phase patterns, sleep, clean temperature, backup encryption and the "why" checklist.
import test from "node:test";
import assert from "node:assert/strict";
import { addDays, dailyStatus } from "../algorithm.js";
import {
  calibrateBaseline, cleanTemperature, detectSickNights, formatClock, judgeNight, phaseMap, phasePatterns,
  sleepSummary, symptomPatterns, withAutoIgnored,
} from "../health.js";
import { decryptBackup, encryptBackup } from "../backup.js";
import { evaluatePeople } from "./evaluate.js";
import { simulate } from "./simulate.js";

const START = "2026-01-01";

// Ten calm nights, then whatever the test adds.
function calmNights(count = 10, extra = {}) {
  const days = {};
  for (let index = 0; index < count; index++) {
    days[addDays(START, index)] = { temp: (index % 3) * 0.03, lowHr: 54 + (index % 2), hrv: 48 + (index % 3), breath: 14.6, sleepSec: 7 * 3600, efficiency: 90, ...extra };
  }
  return days;
}

test("sick night: heart rate up and HRV down is flagged with plain reasons", () => {
  const days = calmNights();
  const date = addDays(START, 10);
  days[date] = { temp: 0.2, lowHr: 62, hrv: 30, breath: 14.7, sleepSec: 6.5 * 3600 };
  const verdict = judgeNight(days, date);
  assert.equal(verdict.sick, true);
  assert.equal(verdict.kind, "illness");
  assert.ok(verdict.signals.some((text) => text.startsWith("resting heart rate +")));
  assert.ok(verdict.signals.some((text) => text.startsWith("HRV −")));
});

test("sick night: one small luteal-sized nudge is not flagged", () => {
  const days = calmNights();
  const date = addDays(START, 10);
  days[date] = { temp: 0.35, lowHr: 57, hrv: 44, breath: 14.9, sleepSec: 7 * 3600 };
  assert.equal(judgeNight(days, date).sick, false);
});

test("sick night: the night after a sick night needs only one signal", () => {
  const days = calmNights();
  days[addDays(START, 10)] = { temp: 0.6, lowHr: 63, hrv: 30, breath: 16 };
  days[addDays(START, 11)] = { temp: 0.3, lowHr: 60, hrv: 46, breath: 14.6 };
  const verdicts = detectSickNights(days);
  assert.equal(verdicts[addDays(START, 11)].sick, true);
  assert.ok(verdicts[addDays(START, 11)].signals.includes("still recovering"));
});

test("short night is ignored, fever-level deviation alone is ignored", () => {
  const days = calmNights();
  days[addDays(START, 10)] = { temp: 0.1, sleepSec: 3 * 3600 };
  days[addDays(START, 11)] = { temp: 1.2 };
  const verdicts = detectSickNights(days);
  assert.equal(verdicts[addDays(START, 10)].kind, "short");
  assert.equal(verdicts[addDays(START, 11)].kind, "illness");
});

test("auto ignore: sick nights get badNight, keepNight overrides, manual ignore stays", () => {
  const days = calmNights();
  const sick = addDays(START, 10);
  days[sick] = { temp: 0.6, lowHr: 63, hrv: 30, breath: 16 };
  days[addDays(START, 3)].badNight = true;
  const result = withAutoIgnored(days);
  assert.equal(result[sick].badNight, true);
  assert.ok(result[sick].autoIgnored.length >= 2);
  assert.equal(result[addDays(START, 3)].badNight, true);
  assert.equal(result[addDays(START, 3)].autoIgnored, undefined);
  const kept = withAutoIgnored({ ...days, [sick]: { ...days[sick], keepNight: true } });
  assert.equal(kept[sick].badNight, undefined);
  assert.ok(kept[sick].autoKept.length);
});

test("population replay: frequent unmarked fevers found by Oura signals give zero false greens", () => {
  assert.deepEqual(evaluatePeople(40, { feverChance: 0.4, wearable: true, autoDetect: true }).falseGreens, []);
});

test("population: sick-night detection rarely ignores a healthy night", () => {
  let healthy = 0, ignored = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const sim = simulate({ startDate: START, seed, wearable: true, cycleSpecs: Array.from({ length: 6 }, () => ({ length: 29 })) });
    const verdicts = detectSickNights(sim.days);
    for (const date of Object.keys(sim.days)) if (sim.days[date].lowHr !== undefined) { healthy++; if (verdicts[date]?.sick) ignored++; }
  }
  assert.ok(ignored / healthy < 0.02, `ignored ${ignored} of ${healthy} healthy nights`);
});

test("phases: resting heart rate is higher in the luteal phase than the follicular phase", () => {
  const sim = simulate({ startDate: START, seed: 3, wearable: true, cycleSpecs: Array.from({ length: 5 }, () => ({ length: 28 })) });
  const patterns = phasePatterns(sim.days, sim.endDate);
  const row = (phase) => patterns.table.find((entry) => entry.phase === phase);
  assert.ok(row("luteal").lowHr > row("follicular").lowHr);
  assert.ok(row("luteal").hrv < row("follicular").hrv);
  assert.ok(patterns.notes.some((note) => note.startsWith("Resting heart rate runs")));
  const phases = phaseMap(sim.days, sim.endDate);
  assert.equal(phases[START], "period");
});

test("symptoms: a symptom logged two days before each period is found as a pattern", () => {
  const sim = simulate({ startDate: START, cycleSpecs: Array.from({ length: 5 }, () => ({ length: 28 })) });
  for (let cycle = 1; cycle <= 5; cycle++) {
    const date = addDays(START, cycle * 28 - 2);
    sim.days[date] = { ...sim.days[date], symptoms: ["Headache"] };
  }
  const days = addDays(START, 3);
  sim.days[days] = { ...sim.days[days], symptoms: ["Cramps"] };
  const patterns = symptomPatterns(sim.days, sim.endDate);
  const headache = patterns.find((pattern) => pattern.name === "Headache");
  assert.equal(headache.phase, "premenstrual");
  assert.ok(!patterns.some((pattern) => pattern.name === "Cramps"), "one entry is not a pattern");
});

test("sleep summary: duration, efficiency, timing and a phase tip", () => {
  const days = {};
  for (let back = 14; back >= 1; back--) {
    days[addDays("2026-12-19", -back)] = { sleepSec: 7 * 3600, efficiency: 90, bedStart: "2026-12-01T23:00:00-08:00", bedEnd: "2026-12-02T06:30:00-08:00" };
  }
  days["2026-12-19"] = { sleepSec: 6 * 3600, efficiency: 82, bedStart: "2026-12-19T00:30:00-08:00", bedEnd: "2026-12-19T07:00:00-08:00" };
  const summary = sleepSummary(days, "2026-12-19", "luteal");
  assert.equal(summary.bedtime, "12:30am");
  assert.equal(summary.wake, "7:00am");
  assert.equal(summary.usualBedtime, "11:00pm");
  assert.ok(summary.notes.some((note) => note.includes("less than your two-week average")));
  assert.ok(summary.notes.some((note) => note.includes("later than usual")));
  assert.match(summary.tip, /cool room/);
  assert.equal(formatClock(13 * 60 + 5), "1:05pm");
});

test("clean temperature: Oura deviation plus baseline, in °F or °C", () => {
  assert.deepEqual(cleanTemperature(0.3, { unit: "C" }), { value: 36.8, unit: "C", estimated: true, deviation: 0.3 });
  assert.equal(cleanTemperature(0.3, { unit: "F" }).value, 98.2);
  assert.equal(cleanTemperature(97.9, { unit: "F" }).value, 97.9);
  assert.equal(cleanTemperature(36.6, { unit: "F" }).value, 97.9);
  const oura = { "2026-12-01": { temp: 0.1 }, "2026-12-02": { temp: -0.1 }, "2026-12-03": { temp: 0.2 } };
  const manual = { "2026-12-01": { temp: 36.4 }, "2026-12-02": { temp: 97.2 }, "2026-12-03": { temp: 36.5 } };
  assert.equal(calibrateBaseline(oura, manual), 36.3);
  assert.equal(calibrateBaseline(oura, {}), null);
});

test("why explainer: green means every check passed, red means at least one failed", () => {
  const sim = simulate({ startDate: START, seed: 4, cycleSpecs: [28, 31, 27, 30, 29, 33].map((length) => ({ length })) });
  let greens = 0;
  for (let date = START; date < sim.endDate; date = addDays(date, 1)) {
    const known = Object.fromEntries(Object.entries(sim.days).filter(([day]) => day <= date));
    const status = dailyStatus(known, date);
    assert.ok(status.checks.length > 0, `checks on ${date}`);
    if (status.color === "green") { greens++; assert.ok(status.checks.every((item) => item.ok), `green on ${date} with a failed check`); }
    else assert.ok(status.checks.some((item) => !item.ok), `red on ${date} with every check passed`);
  }
  assert.ok(greens > 0);
});

test("backup: encrypts and decrypts with the same secret, refuses another", async () => {
  const data = { days: { "2026-12-19": { period: true, notes: "ok" } } };
  const sealed = await encryptBackup(data, "correct horse");
  assert.ok(!JSON.stringify(sealed).includes("2026-12-19"));
  assert.deepEqual(await decryptBackup(sealed, "correct horse"), data);
  await assert.rejects(decryptBackup(sealed, "wrong"), /Could not unlock/);
});
