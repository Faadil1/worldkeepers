# FSS-06: can a live season be faster?

Short answer: not meaningfully, under the verified protocol. The live season keeps its verified timing.
The faster experience is a separate, clearly labelled off-chain **Practice Challenge** (`app/public/practice.html`).

## Where the time goes (measured, FSS-05 validation seasons, 8 Dec 2026)

| Segment | Length | Set by |
|---|---|---|
| World setup | about 13 s | creating the world, markets and session on the local chain |
| Plan → day 1 | about 72 s | **pm-AMM: the commit window must last at least 60 s**, plus 10 s before day 1 |
| Day 1 → day 8 | 280 s (7 × 40 s) | owner-approved cadence (40 s days) |
| Day 8 → settlement available | about 42–44 s | **pm-AMM: a market must have at least 300 s of life at launch**; the market end is aligned with the end of day 8 |
| Full season, wall time | 380–436 s | |

The owner's recorded session: 427 s.

## The protocol floor

- The heat-cover market opens for commits when the world is created and must stay open at least 60 s.
- It launches when the commit window closes (day 1 − 10 s). Measured launch latency after the window
  closed: 2.7, 4.5, 4.9 and 3.0 s (four seasons with heat cover).
- At launch it needs at least 300 s of life left, so it cannot end before about day 1 + 290 s + latency.
- Settlement waits for the market's end.

So the shortest season the protocol allows is about 13 + 70 + 300 + 10 ≈ **393 s**, against about 430 s today.

- **Shorter days do not help.** With 30 s days, day 8 arrives at day 1 + 210 s, but the market still ends near day 1 + 300 s.
  The wait moves from the middle to the end.
- **Cutting the launch slack** from 30 s to 15 s, which is still 3× the worst measured latency, and ending the market at
  the day-8 reveal instead of one day later, would save about 15 s (4 %). Not worth re-validating the
  release for. Not applied.
- The validator clock is not touched, and no protocol constraint is bypassed.

## Active time against elapsed time

The live client now measures, per season, the seconds during which a decision was in front of the player:
- the plan was not yet sent;
- a day card asked for a choice;
- a tool panel was open;
- settlement was waiting.

The report shows this next to the elapsed time, e.g. "This season took 7:05; a decision was in front of you for
about 2:10". Waiting is the world's clock, and the report says so. No tasks or animations were added to disguise it.

Human measurements of active time: none yet (0 human playtests in this pass).
