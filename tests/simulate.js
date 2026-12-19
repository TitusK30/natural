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

function gaussian(random) {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}

// cycleSpecs: [{ length, lutealDays, ovulates, shiftLag, riseDays, riseSize, fever, lhPositive, spottingOffset }]
//   lutealDays  days after ovulation before the next period (Bull 2019 definition)
//   shiftLag    where the temperature says ovulation was, relative to the true day (-2 = shift 2 days early)
//   riseDays    days the rise takes to reach full height (1 = sharp, 3 = slow climb)
//   fever       { startOffset, days, size, flagged } an illness that lifts temperatures; flagged = marked "ignore this night"
//   lhPositive  log a positive LH test the day before ovulation
//   spottingOffset  log mid-cycle spotting as a period on this cycle day offset
// wearable: also log Oura-style night signals (lowest heart rate, HRV, breathing rate, sleep). The luteal phase nudges
//   them a little (heart rate +2, HRV -4 ms, breathing +0.3); illness moves them a lot, and not always all of them.
// Returns { days, truth: [{ start, ovulationDate }], endDate }.
export function simulate({
  startDate, cycleSpecs, seed = 1, noise = 0.05, noiseSd = 0, spikeChance = 0, missingChance = 0, periodLength = 4,
  premenstrualDrop = false, wearable = false,
}) {
  const random = seededRandom(seed);
  const wearableRandom = seededRandom(seed + 991); // separate stream, so temperatures match runs without wearable data
  const days = {};
  const truth = [];
  let cycleStart = startDate;

  for (const spec of cycleSpecs) {
    const { length, lutealDays = 13, ovulates = true, shiftLag = 0, riseDays = 1, riseSize = 0.35, fever, lhPositive, spottingOffset } = spec;
    const ovulationOffset = length - lutealDays - 1; // zero-based offset of the true ovulation day
    const lastLowOffset = ovulationOffset + shiftLag;
    if (ovulates) truth.push({ start: cycleStart, ovulationDate: addDays(cycleStart, ovulationOffset) });
    for (let offset = 0; offset < length; offset++) {
      const date = addDays(cycleStart, offset);
      const stepsAfterShift = offset - lastLowOffset;
      let rise = 0;
      if (ovulates && stepsAfterShift >= 1) {
        rise = riseDays === 1 && stepsAfterShift === 1 ? 0.25 / 0.35 * riseSize : riseSize * Math.min(1, stepsAfterShift / riseDays);
        if (premenstrualDrop && offset === length - 1) rise *= 0.4;
      }
      let temp = rise + (random() - 0.5) * 2 * noise + (noiseSd ? gaussian(random) * noiseSd : 0);
      if (random() < spikeChance) temp += 0.5; // illness or alcohol, unflagged
      const feverToday = fever && offset >= fever.startOffset && offset < fever.startOffset + fever.days;
      if (feverToday) temp += fever.size;
      days[date] = {};
      if (feverToday && fever.flagged) days[date].badNight = true;
      if (random() >= missingChance) days[date].temp = temp;
      if (wearable) {
        const w = wearableRandom;
        const luteal = ovulates && stepsAfterShift >= 1;
        const illness = feverToday ? 0.5 + w() : 0; // how hard this illness hits tonight's signals
        Object.assign(days[date], {
          lowHr: Math.round(54 + (luteal ? 2 : 0) + gaussian(w) * 1.6 + illness * 7),
          hrv: Math.round(48 * (1 - illness * 0.3) - (luteal ? 4 : 0) + gaussian(w) * 5),
          breath: Number((14.6 + (luteal ? 0.3 : 0) + gaussian(w) * 0.3 + illness * 1.5).toFixed(1)),
          sleepSec: Math.round((7.2 + gaussian(w) * 0.6 - illness * 0.5) * 3600),
          efficiency: Math.round(Math.min(98, 89 + gaussian(w) * 3 - illness * 6)),
        });
      }
      if (offset < periodLength) days[date].period = true;
      if (offset === spottingOffset) days[date].period = true;
      if (lhPositive && ovulates && offset === ovulationOffset - 1) days[date].lhTest = "positive";
    }
    cycleStart = addDays(cycleStart, length);
  }
  days[cycleStart] = { period: true }; // the next period closes the final cycle
  return { days, truth, endDate: cycleStart };
}

// A random but realistic person: their own average cycle and variation, wearable-grade noise, missed nights,
// slow and early or late shifts, the odd fever and an occasional cycle without ovulation.
// Ranges follow Bull 2019 (cycle 29.3 ± 5.2, luteal 12.4 ± 2.4, within-woman SD about 2.6 days) and wearable
// validation studies (shift within about 2 days of true ovulation).
export function randomPerson(seed, { cycles = 10, feverChance = 0.1, anovulatoryChance = 0.05, lhChance = 0.3, flagFevers = false, wearable = false } = {}) {
  const random = seededRandom(seed * 7919 + 17);
  const pick = (low, high) => low + random() * (high - low);
  const meanLength = pick(24, 36);
  const lengthSd = pick(0.5, 4.5);
  const meanLuteal = Math.round(pick(10, 15));
  const cycleSpecs = Array.from({ length: cycles }, () => {
    const lutealDays = Math.max(8, Math.min(16, meanLuteal + Math.round(pick(-1.4, 1.4))));
    let length = Math.round(meanLength + gaussian(random) * lengthSd);
    length = Math.max(length, lutealDays + 10); // follicular phase of at least 9 days
    const ovulates = random() >= anovulatoryChance;
    const spec = {
      length: ovulates ? length : length + Math.round(pick(0, 12)),
      lutealDays,
      ovulates,
      shiftLag: [-2, -1, 0, 0, 0, 1, 1, 2][Math.floor(random() * 8)],
      riseDays: 1 + Math.floor(random() * 3),
      riseSize: pick(0.25, 0.55),
      lhPositive: random() < lhChance,
    };
    if (random() < feverChance) {
      spec.fever = { startOffset: Math.floor(pick(3, spec.length - 2)), days: 2 + Math.floor(random() * 4), size: pick(0.4, 1.3), flagged: flagFevers };
    }
    return spec;
  });
  return {
    seed: seed * 31 + 5,
    cycleSpecs,
    noiseSd: pick(0.04, 0.12),
    missingChance: pick(0, 0.2),
    spikeChance: pick(0, 0.04),
    premenstrualDrop: true,
    wearable,
  };
}
