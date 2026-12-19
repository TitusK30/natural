import test from "node:test";
import assert from "node:assert/strict";
import { simulate } from "./simulate.js";
import { addDays } from "../algorithm.js";
import { buildAlerts, cycleInsights, forecastAccuracy, pregnancyProgress, safetyAudit, toCsv } from "../insights.js";
import { dailyStatus } from "../algorithm.js";

const regular = (count, length = 28) => Array.from({ length: count }, () => ({ length }));
const START = "2026-01-01";

test("insights: averages match the simulated cycles", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(5, 29) });
  const insights = cycleInsights(sim.days, sim.endDate);
  assert.equal(insights.averageLength, 29);
  assert.equal(insights.regularity, "Very regular");
  assert.equal(Math.round(insights.averageLutealDays), 13);
  assert.equal(insights.averagePeriodLength, 4);
});

test("insights: no finished cycle gives null", () => {
  assert.equal(cycleInsights({ [START]: { period: true } }, START), null);
});

test("forecast accuracy: regular cycles are forecast exactly", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(6) });
  assert.equal(forecastAccuracy(sim.days, sim.endDate).averageErrorDays, 0);
});

test("safety audit: no green day inside the confirmed fertile window", () => {
  const sim = simulate({ startDate: START, seed: 4, cycleSpecs: [28, 31, 27, 30, 29, 33, 28].map((length) => ({ length })) });
  const audit = safetyAudit(sim.days, sim.endDate);
  assert.equal(audit.greenInFertileWindow, 0);
  assert.ok(audit.redDays > audit.greenDays, "most days should be red or fertile-adjacent for a cautious app");
});

test("alert: period late suggests a pregnancy test", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(4) });
  const today = addDays(sim.endDate, 31);
  const days = { ...sim.days };
  delete days[sim.endDate]; // the next period never came
  const status = dailyStatus(days, today);
  const alerts = buildAlerts({ days, today, status, mode: "tracking", isFertileDate: () => false });
  assert.ok(alerts.some((alert) => alert.text.includes("pregnancy test")));
});

test("alert: unprotected sex in the fertile window warns outside conceive mode only", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(4) });
  const today = addDays(sim.endDate, 3);
  const days = { ...sim.days, [addDays(today, -2)]: { sex: "unprotected" } };
  const status = dailyStatus(days, today);
  const args = { days, today, status, isFertileDate: () => true };
  assert.ok(buildAlerts({ ...args, mode: "tracking" }).some((alert) => alert.tone === "warn"));
  assert.ok(buildAlerts({ ...args, mode: "conceive" }).some((alert) => alert.text.startsWith("Good timing")));
});

test("pregnancy: due date is 280 days after the last period", () => {
  const progress = pregnancyProgress("2026-01-01", "2026-03-26");
  assert.equal(progress.dueDate, "2026-10-08");
  assert.equal(progress.week, 12);
  assert.equal(progress.trimester, 1);
});

test("csv: formulas are neutralised and quotes escaped", () => {
  const csv = toCsv({ [START]: { temp: 0.1, notes: '=HYPERLINK("x")' } });
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
});

test("pregnancy: dated from the confirmed ovulation when there is one (due 266 days after it)", () => {
  // Fifth cycle ovulates on day 21, so conception was a week later than a 28-day cycle assumes.
  const sim = simulate({ startDate: START, cycleSpecs: [...regular(4), { length: 34 }] });
  const lastPeriod = sim.truth[4].start;
  const days = { ...sim.days };
  delete days[sim.endDate]; // no period came: pregnant
  const today = addDays(lastPeriod, 60);
  const progress = pregnancyProgress(lastPeriod, today, days);
  assert.equal(progress.datedBy, "ovulation");
  assert.equal(progress.dueDate, addDays(sim.truth[4].ovulationDate, 266));
  assert.equal(progress.daysPregnant, 60 - 6);
});

test("pregnancy: without a confirmed ovulation, long usual cycles push the due date later", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(4, 35) });
  const days = { ...sim.days };
  for (let offset = 0; offset < 40; offset++) delete days[addDays(sim.endDate, offset)]?.temp;
  const progress = pregnancyProgress(sim.endDate, addDays(sim.endDate, 40), days);
  assert.equal(progress.datedBy, "cycle length");
  assert.equal(progress.dueDate, addDays(sim.endDate, 287));
});

test("pregnancy: trimesters follow ACOG (week 13 is still the first)", () => {
  assert.equal(pregnancyProgress("2026-01-01", addDays("2026-01-01", 13 * 7 + 6)).trimester, 1);
  assert.equal(pregnancyProgress("2026-01-01", addDays("2026-01-01", 14 * 7)).trimester, 2);
  assert.equal(pregnancyProgress("2026-01-01", addDays("2026-01-01", 28 * 7)).trimester, 3);
});

test("insights: luteal phase uses the same definition everywhere (day after ovulation to day before the period)", () => {
  const sim = simulate({ startDate: START, cycleSpecs: regular(5, 30).map((spec) => ({ ...spec, lutealDays: 12 })) });
  const insights = cycleInsights(sim.days, sim.endDate);
  const status = dailyStatus(sim.days, addDays(sim.endDate, 2));
  assert.equal(Math.round(insights.averageLutealDays), 12);
  assert.equal(Math.round(status.prediction.lutealDays), 12);
  assert.equal(Math.round(insights.averageOvulationDay), 18);
});
