import test from "node:test";
import assert from "node:assert/strict";
import { SYMPTOM_GROUPS, SYMPTOM_INDEX, symptomEmoji } from "../symptoms.js";
import { periodForecast } from "../insights.js";
import { dailyStatus, addDays } from "../algorithm.js";
import { simulate } from "./simulate.js";

test("symptom library: over 100 unique items in the asked-for groups", () => {
  const names = SYMPTOM_GROUPS.flatMap((group) => group.items.map(([name]) => name));
  assert.ok(names.length >= 100, `only ${names.length}`);
  assert.equal(new Set(names).size, names.length, "names must be unique");
  for (const id of ["mood", "sexDrive", "skin", "pain", "body"]) assert.ok(SYMPTOM_GROUPS.some((group) => group.id === id), id);
  for (const mood of ["Happy", "Confident", "Calm", "Energetic", "Excited", "PMS", "Mood swings", "Irritable", "Anxious", "Stressed", "Tired", "Sensitive", "Numb", "Sad", "Angry"]) {
    assert.equal(SYMPTOM_INDEX.get(mood)?.group, "mood", mood);
  }
});

test("symptom library: names logged by older versions still exist", () => {
  for (const name of ["Cramps", "Headache", "Bloating", "Mood swings", "Tender breasts", "Spotting", "Sick", "Alcohol", "Poor sleep"]) {
    assert.ok(SYMPTOM_INDEX.has(name), name);
  }
  assert.equal(symptomEmoji("Something old"), "•");
});

test("period forecast: card shows in the last days before the predicted start", () => {
  const sim = simulate({ startDate: "2026-01-01", cycleSpecs: Array.from({ length: 4 }, () => ({ length: 28 })) });
  const status = dailyStatus(sim.days, sim.endDate);
  const start = status.prediction.nextPeriodStart;
  const twoBefore = addDays(start, -2);
  const card = periodForecast({ ...status, cycleDay: 26 }, twoBefore, {});
  assert.match(card.text, /predicted in two days\. Keep an eye out for a dip in your temperature\./);
  assert.match(periodForecast({ ...status, cycleDay: 27 }, addDays(start, -1), {}).text, /tomorrow/);
  assert.equal(periodForecast({ ...status, cycleDay: 20 }, addDays(start, -8), {}), null);
  assert.equal(periodForecast({ ...status, cycleDay: 26 }, twoBefore, { [twoBefore]: { period: true } }), null);
});
