# Demo storyboard (≈110 s)

**Footage source:** one real heat-wave season, recorded from the running product on a local
validator (`WK_SCENARIO=heatwave node app/server.js`, then played in the browser).
**Edits:** a real season takes about 10 minutes, mostly waiting: a 3-minute planning window,
8 days × 30 s, and the event market's 5-minute minimum before it can settle. Every cut is
shown on screen as a "time skipped" card with the real elapsed time. Nothing is re-enacted,
simulated or sped up inside a shot. The last beat shows recorded test evidence, labelled as such.

| # | Time | Screen | Voice-over (plain language) |
|---|---|---|---|
| 1 | 0:00–0:10 | Briefing card over the dark skyline of Halden | "You keep a city's lights on for one season. Eight days, each needing a certain amount of power. Nobody can see them in advance." |
| 2 | 0:10–0:22 | Forecast card: three possible seasons, one sealed | "One of three seasons has been sealed on-chain before you act: mild, an early heat wave, or a late surge. Each day you see narrows it down, but by then it may be too late." |
| 3 | 0:22–0:40 | Plan: build 3 grid units; insure 25 against a heat wave; open a 40-size hedge on rising prices with 15 deposit. Treasury ledger updates. | "You have 100 credits and three tools that do different jobs. Grid units **prevent** blackouts, but only from the next day on. Insurance **pays out** if a heat wave comes, after the fact. The price hedge **protects your budget**, because building and repairs get more expensive when energy prices rise." |
| — | card | *time skipped: 2 min 40 s (planning window)* | |
| 4 | 0:40–0:55 | Days 1–2 revealed; forecast rules out the mild season; player builds 1 more unit, "protects from day 3" | "Day two climbs faster than a mild season would. You add one more unit. It will count from tomorrow, not yesterday." |
| — | card | *time skipped: 25 s* | |
| 5 | 0:55–1:08 | Day 3: 1.25 GW against 1.00 GW of grid. The red bar shows its repair cost; the skyline dims; "repairs owed" appears in the ledger | "The heat wave hits. The city needs 1.25 gigawatts and your grid delivers 1.00. That's a blackout, and repairs are priced at today's energy price." |
| — | card | *time skipped: 6 min 10 s (remaining days; event market's minimum duration)* | |
| 6 | 1:08–1:20 | Insurance card: "Settled by the world: heat wave happened. 50.00 credited." Chronicle shows the resolve and settle transactions | "The world settles the insurance from its own revealed days: no outside oracle. Your 25 comes back as 50." |
| 7 | 1:20–1:32 | Close hedge → bring credits home: 15 in, about 30.8 back | "Prices rose all season, so the hedge paid off: 15 credits in, about 31 back. That's exactly what repairs and building got more expensive by." |
| 8 | 1:32–1:42 | "Pay repairs and close the season" → settle_city signature in the chronicle | "Closing the season pays the repair bill on-chain from your treasury. If you can't afford it, the city stays dark." |
| 9 | 1:42–1:52 | Season report: "went dark for 1 day, and you paid for every repair"; the grid, insurance, hedge and repairs tiles; the sealed season revealed | "Your report shows what each decision did. The grid saved you repairs, the insurance paid for the damage, and the hedge covered rising prices." |
| 10 | 1:52–2:00 | Report's "five reference strategies" table, labelled *integrated test, scripted players* | "In our integrated test, five scripted cities had the same grid and the same blackout. Only the one that used both tools repaired everything." |

## Shots to capture (from the actual product)
`evidence/v0.4/screens-final/` holds verified still frames from the clean-checkout heat-wave run:
- `1-plan`: beats 1–2;
- `2-planned`: beat 3;
- `3-season`: beats 4–5;
- `4-settle`: beats 6–8;
- `5-report`: beats 9–10.

See `evidence/v0.4/VERIFICATION.md`. The video recording
itself still has to be made. See the blockers in `docs/SUBMISSION.md`.

## Disclosure text (end card)
"Recorded on a local Solana validator with test tokens. The market maker, underwriter and keeper
are scripted. Time between days was cut; nothing else was altered."
