# How Natural decides red or green

Plain-language summary of `algorithm.js`. Every number is in `SETTINGS` at the top of that file.

## Finding ovulation (after the fact, from temperature)
- **Sensiplan "3 over 6"**: three readings above the highest of the six before (the coverline), the third at least 0.2 °C above. Sensiplan's two exceptions are supported: a 4th higher reading when the third is not 0.2 above, and one dip that is not counted.
- **Wearable noise guard**: the counted days must also average 0.15 °C above the coverline.
- **Disturbed nights**: nights marked "ignore", and a lone night 0.3 °C above both neighbours, are left out. Missed nights are skipped: the baseline looks back up to 10 days for its six readings, and one missed night is allowed inside the shift.
- **Fever**: readings 1 °C above the coverline, or (once two cycles are known) more than 0.35 °C above your usual luteal rise, do not count. A rise that falls back to the coverline on two readings in a row is rejected and the search continues past it.
- **Scales**: °F is converted to °C. Oura deviations and thermometer readings are never compared with each other.
- **Plausibility**: shifts giving a luteal phase outside 7 to 17 days are kept out of averages and predictions.

## Sick nights, found automatically (`health.js`)
- Each Oura night is compared with your own normal: the median of up to 30 earlier nights (sick nights left out).
- Signals: lowest heart rate 5+ bpm above normal, HRV 25%+ below, breathing 1+/min above, or temperature 0.5 °C above the previous week. Two signals together mark the night sick; while recovering, one is enough. A deviation of 1 °C or more is a fever on its own. Under 4 hours of sleep is too short for a reliable reading.
- A sick night is left out exactly like a night you mark "ignore". You can use it anyway from the log sheet; your own "ignore" always wins.
- Thresholds sit above the normal luteal changes (heart rate about +2, HRV a little lower, breathing +0.3). Sources: Mishra et al., Nat Biomed Eng 2020; Smarr et al., Sci Rep 2020; Alzueta et al., Psychoneuroendocrinology 2022.
- In simulation it catches 96% of sick nights and leaves out 0.5% of healthy ones.

## Green after ovulation
- Needs 2 finished cycles of history.
- Starts 2 days after the shift is confirmed, or 1 day if a positive LH test came 0 to 3 days before the rise.
- A positive LH test after the rise holds red until 4 days after that test.
- A shift earlier than your usual range must stay clearly raised for 7 days first (a real luteal phase lasts 7+ days; most fevers do not).
- If your latest temperature dips back to the coverline, it goes red until the rise holds again.

## Green before ovulation (cycle days 1 to 4 at most)
- Needs 3 finished cycles with ovulation found, a temperature in the last 3 days, and no recent positive LH test.
- The last cycle must have a confirmed ovulation, so bleeding after an anovulatory cycle or mid-cycle spotting does not count as a safe start.
- Stops at the earliest of: day 4, Sensiplan's minus-8 rule (earliest first high day in the last 12 cycles minus 8), and earliest ovulation minus 5 days of sperm survival minus your spread minus 1.

## Predictions
- Next period: weighted average of the last 6 cycles; once ovulation is confirmed, ovulation + your luteal phase + 1 (much more accurate).
- Ovulation day: weighted average of your past ovulation days (the follicular phase is what varies), falling back to cycle length minus luteal phase (default 12 days, Bull 2019).
- Spread: your own variation blended with a typical 3 days until your history outweighs it, so two similar cycles do not look falsely certain.
- Pregnancy: due date from confirmed ovulation + 266 days when available, else last period + 280 adjusted for your usual cycle length. Trimesters follow ACOG.

## Simulated results (`npm run evaluate`, 120 people x 10 cycles)
| | Before | Now |
|---|---|---|
| Ovulation found | 46% | 81% |
| Ovulation error (mean) | 1.6 days | 1.3 days |
| Green days | 15% | 19% |
| Green days in a true fertile window | 52 | **0** |
| Next-period error after ovulation | 2.3 days | 1.5 days |

Frequent fevers (40% of cycles), not marked by hand: 7 false green days without Oura signals, **0** with automatic sick-night detection.

## What this cannot prove
- The simulation proves the logic behaves safely on realistic fake data. It is not clinical accuracy: that needs real cycles with ovulation confirmed by LH tests or ultrasound.
- A fever that starts within a few days before ovulation and runs into the luteal phase looks the same as ovulation to any temperature method. In a stress test with a fever in 40% of cycles, 7 such days in 1,200 cycles came out green. Marking sick nights as "ignore", or letting Oura's heart rate, HRV and breathing signals mark them automatically, brings this to zero in simulation, and logging LH tests helps.
- Not FDA-cleared. Do not rely on it alone for birth control.

Sources: Frank-Herrmann et al., Hum Reprod 2007 (Sensiplan); Wilcox et al., NEJM 1995 (fertile window); Bull et al., npj Digit Med 2019 (612,613 cycles); Oura ovulation validation, JMIR 2025; Hurst et al., Front Bioeng Biotechnol 2022 (wearable timing error).
