// Builds fake cycles with a known ovulation day, so the logic can be checked against ground truth.
import { addDays } from "../algorithm.js";

// Small seeded random generator so test runs are repeatable.
export function seededRandom(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

// cycleSpecs: [{ length, lutealDays, ovulates }]. Returns { days, truth: [{ start, ovulationDate }] }.
export function simulate({ startDate, cycleSpecs, seed = 1, noise = 0.05, spikeChance = 0, missingChance = 0, periodLength = 4 }) {
  const random = seededRandom(seed);
  const days = {};
  const truth = [];
  let cycleStart = startDate;

  for (const { length, lutealDays = 13, ovulates = true } of cycleSpecs) {
    const ovulationOffset = length - lutealDays - 1; // zero-based offset of the last low day
    if (ovulates) truth.push({ start: cycleStart, ovulationDate: addDays(cycleStart, ovulationOffset) });
    for (let offset = 0; offset < length; offset++) {
      const date = addDays(cycleStart, offset);
      const stepsAfterOvulation = offset - ovulationOffset;
      let rise = 0;
      if (ovulates && stepsAfterOvulation >= 1) rise = stepsAfterOvulation === 1 ? 0.25 : 0.35;
      let temp = rise + (random() - 0.5) * 2 * noise;
      if (random() < spikeChance) temp += 0.5; // illness or alcohol, unflagged
      days[date] = {};
      if (random() >= missingChance) days[date].temp = temp;
      if (offset < periodLength) days[date].period = true;
    }
    cycleStart = addDays(cycleStart, length);
  }
  days[cycleStart] = { period: true }; // the next period closes the final cycle
  return { days, truth, endDate: cycleStart };
}
