# FSS-06: Consumer Comprehension & Gameplay Depth: receipt and release gate

Branch `fss-06-comprehension`, built on `fss-05-experience` (`dd0b9f5`). The verified FSS-05 build stays the
release fallback on `fss-05-experience`; `v0.4` is untouched. Everything ran on a local Solana validator
(Agave 3.0.14) with test tokens. No devnet, no mainnet, no real funds, no new spending, no protocol binary changed.

**Human playtests in this pass: 0.** The one human session (the owner, FSS-05 build) is the reason for this
pass. Every season below was driven by a script through the real browser UI. Automated tests do not establish
human comprehension: every comprehension item is marked NOT TESTED until a person has played FSS-06.

## Release gate

| # | Requirement | Status | Evidence |
|---|---|---|---|
| P0-1a | Short, untimed, skippable introduction; does not start the season clock | PASS | "Try the three tools first" on the start screen and "How it works" in the menu. The lessons run in the browser, before any world exists. Skip at any step. Screenshots 01, 02 |
| P0-1b | Lesson 1, prevention: add capacity, see more of the city powered | PASS | stepper on the hottest likely day from the published model (1.25 GW). Shows homes powered %, repairs and cost. Screenshot 02-lesson1 |
| P0-1c | Lesson 2, event protection: covered vs uncovered | PASS | 2×2 table (heat or no heat × covered or not) at the published probability. Screenshot 02-lesson2 |
| P0-1d | Lesson 3, price protection: change the price, see the gain or loss | PASS | price stepper 0.80–1.50; gain or loss of the protection against the extra cost of units and repairs. Screenshot 02-lesson3 |
| P0-1e | Published model, labelled off-chain, no financial terms | PASS | `GET /api/model` serves the public outlook and 2,000 public-seed paths, not the sealed season (leak audit 0 on 7 seasons). Label: "Practice · calculated in your browser · off-chain, nothing is sent" |
| P0-1f | Mission explained without coaching | NOT TESTED | copy is in place; needs people |
| P0-2a | Each action shows the problem, cost, when effects start, benefit, risk, treasury after, repairs owed and possible shortfall | PASS | `impact()` box on the plan, build, price protection, heat cover and settlement sheets. Screenshot 03 |
| P0-2b | Warnings inform without forcing | PASS | "Funding warning" when the model's typical season leaves a shortfall; "Watch your reserve" when only a bad season does. Both end "You can still go ahead". Nothing is disabled. The owner-like plan (7 units, NO 23, protection 30/7) and the failing late-surge plan were both accepted |
| P0-2c | Terminology: "Your price protection is closed", "Credits reserved for protection", "Return available credits to your city"; GW shown visually | PASS | sheets, steps, city log, server errors (one leftover "hedge" error string fixed after the hosted check showed it). Power bar: supply fill, demand marker, likely range, heat line, units in GW. Screenshots 03, 04 |
| P0-2d | Heat protection told apart from the opposite bet | PASS | "Cover me if heat comes" / "Bet on no heat", "Protect against rising prices" / "Bet on falling prices", each with a note that the bet is not protection |
| P0-2e | A 95 % range is not a guaranteed maximum | PASS | forecast caption "the likely range (95 %), which is not a guaranteed maximum". Repairs ahead are given as typical (median) and bad season (one in ten costs more) from whole-season paths. Screenshot 04-season-phone |
| P0-3a | City status always visible; reserve and repairs owed kept visible | PASS | status row on every screen: power, treasury, reserved for protection, repairs owed, free after repairs. After settlement: credits left, paid / owed |
| P0-3b | Desktop, ultrawide, larger mobile targets | PASS (desktop 1360–1440 px and phone 390 px driven; ultrawide by CSS only) | steppers 46 × 44, segments ≥ 44 px, confirm 48 px. The ≥ 2000 px layout was not screenshotted |
| P0-3c | FSS-05 art kept; no redesign | PASS | same city art; pins renamed only |
| P0-4 | The world shows real state only: shortages, capacity, share served, repairs, reserves, recovery; blackouts unmistakable | PASS | banner from `S.city.service`: "Blackout on day N · X % of demand unserved · repairs owed", then "Repaired: lights back on" or "Still dark: X unpaid". Red stage on a blackout. No district state or made-up numbers. Screenshots 05, 06 |
| P0-5a | Debrief leads with survived/failed, blackout days, repairs paid vs owed, credits left | PASS | report tiles. Screenshots 06, 07 |
| P0-5b | Each decision's role, what helped, what caused the shortfall; gross vs net kept apart | PASS | "Why the money ran out" names the credits that did not come back. Prevention gives gross repairs avoided (a counterfactual on the revealed days at the same index) and net of the units' cost. Example from the late-surge season: 383.59 without units vs 76.34, 307.25 avoided gross, +257.79 net of 49.46 |
| P0-6a | Active vs elapsed time measured | PASS (instrumented; no human measurement) | client counts the seconds a decision was open. The report states both |
| P0-6b | Earlier market close evaluated within the protocol | PASS: keep the timing | `design/fss-06/TIMING.md`: protocol floor about 393 s against 390–435 s measured; at most about 15 s (4 %) to gain. Validator clock untouched |
| P0-6c | No meaningless tasks; a distinct faster experience | PASS | no filler added. The Practice Challenge (below) is the fast path |
| P1 | Quick Challenge: deterministic, labelled off-chain, no fabricated transactions | PASS | `app/public/practice.html`: "Practice Challenge · off-chain simulation", on the published Replay season. Three decisions, about 1 minute, no signatures, no claims of verification. Reference run: 60.11 left, repairs 10.68, no console errors (desktop and phone). Screenshots 08 |
| V-1 | Three tools told apart, credits understood | NOT TESTED | needs people |
| V-2 | Live season reconciles to the vault | PASS | 7 / 7 seasons: reconcile diff 0, `available` = vault balance |
| V-3 | Anti-leak, hedge gate, refund and margin protections intact | PASS | leak audit 0 failures on every response of 7 seasons; reduce-only gate exercised (late-phone trim); refund 25 → 25.00; the exchange cut a 95/20 short (20 → 2.49) |
| V-4 | Desktop and mobile | PASS | 6 seasons on desktop, 1 on phone (390 × 844), 0 retries, 0 console errors |
| V-5 | No hosted-mode security regression | PASS | hosted check 43 / 43 on the final code (`validation/hosted-check.json`). Loopback only: not evidence of remote access |
| G | Remote deployment, Benita's playtest, video, submission | NOT TESTED | outside this session |

## Validation seasons (browser UI, local validator, final FSS-06 code)

Reconciliation: `100 − grid − insurance stake − hedge lock + insurance proceeds + hedge proceeds − repairs paid = available`,
and `available = vault balance`.

| Run | Season | Driver | Plan | Result | Reconciles | Leak | Verify |
|---|---|---|---|---|---|---|---|
| heat-balanced (v1) | heat wave | desktop | 3 units, YES 25, rising 40/15, +1, reduce 10 | survived, repairs 23.20, 60.03 left | 0 diff | 0 | 11/11 |
| owner-like | heat wave | desktop | the owner's choices: 7 units, NO 23, rising 30/7 | survived, no repairs; NO 23 lost; protection 7 → 14.25; 14.25 left | 0 diff | 0 | 11/11 |
| late-phone | late surge | phone | 3 units, YES 20, rising 40/15, +2, reduce 10 | **failed**: 3 blackout days, repairs 76.34 owed, 41.79 paid; YES 20 lost; protection 15 → 26.25 | 0 diff | 0 | 11/11 |
| mild-noins-short | mild | desktop | 6 units, no cover, falling 30/10 | survived, no repairs; 10 → 10.08; 40.12 left | 0 diff | 0 | 11/11 |
| margin-loss | heat wave | desktop | 4 units, falling 95/20 | **failed**: exchange cut the position, 20 → 2.49; repairs 155.14 owed, 42.49 paid | 0 diff | 0 | 11/11 |
| refund | heat wave, market unlaunchable (test mode) | desktop | 6 units, YES 25, rising 40/15 | stake refunded 25 → 25.00; survived; 44.68 left | 0 diff | 0 | 11/11 |
| random-default | drawn (mild) | desktop | 4 units, YES 25, rising 40/15 | survived, no repairs; 36.53 left | 0 diff | 0 | 11/11 |

Underwriter against the published model: 29.08 vs 29.04 (NO 23), 15.82 vs 15.84 (YES 20), 19.77 vs 19.80 (YES 25).

Waits: plan → day 1 about 72 s; final day → settlement about 42–44 s. Full season wall time 390–435 s,
the same as FSS-05: timing unchanged.

Records: `playtest/`. Logs, audits, passive waits and the aggregate: `validation/v1`, `validation/v2`
(`gate.json`). Runner and aggregator: `validation/paths3.sh`, `validation/gate.js`. The runner writes
records under `evidence/fss-05/playtest`; they were moved here, and the verifier was rerun at the new path
(11/11 each).

Changes after the batch, not covered by a full season: 
- pins hide on a phone while the map banner shows. Seen overlapping in screenshot 04-season-phone, which was taken before this fix.
- the five remaining server messages that said "hedge" now say "price protection". The hosted check ran after this change.

## Screenshots (`screenshots/`)

01 start · 02 the three lessons · 03 plan with a funding warning · 04 mid-season · 05 blackout at settlement ·
06 failed city report with "Why the money ran out" · 07 survived report · 08 Practice Challenge.
Desktop 1360–1440 px; phone 390 × 844.

## Not done, and why

- Human comprehension (mission, three tools, credits): needs people. 0 sessions on FSS-06.
- Remote deployment, Benita's playtest, product video, submission: outside this session. Nothing shared before
  owner validation.
- Proof scripts A / S / I were not rerun: no protocol, program or settlement-path change (FSS-05 results stand).
- Ultrawide (≥ 2000 px) layout: CSS only, no screenshot.
- Licence: Apache-2.0 waits for both co-owners.
