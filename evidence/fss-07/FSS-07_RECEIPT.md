# FSS-07: final consumer experience polish: receipt

Branch `fss-07-polish`, built on `fss-06-comprehension` (`800e8ea`), which stays the fallback (FSS-05 on
`fss-05-experience`, `v0.4` untouched). Client-only changes: no server, protocol, program, timing or settlement
change. Local Solana validator (Agave 3.0.14), test tokens. No devnet, no mainnet, no real funds, no spending.

Input: the owner's written findings on the FSS-06 playtest (451 s). The recording itself did not reach this
session, so it was not reviewed frame by frame.

**Human playtests of FSS-07: 0.** Automated runs show that the paths work, not that people find the game clearer.

## What changed

| Problem (owner) | Change |
|---|---|
| Too much text while planning | Each tool shows what it does, what it costs and what happens if things go wrong. One "Left for emergencies" figure with a bar sets it against the typical and bad-season repairs ahead. Probabilities, the underwriter, size/exposure, margin, exact units and the estimate's method sit behind "Details" (open state kept across refreshes). Warnings are one sentence and still never block |
| Form-like interactions | "Your problem" comes first as demand-against-supply bars. Heat cover and price protection show their two outcomes side by side (e.g. heat comes +15.71 / no heat −20.00; price up 0.10 +3.00 / down 0.10 −3.00), with "Most you can lose" stated |
| Long passive waits | The Practice Challenge (about 1 min, off-chain) sits beside the Live World on the start screen, at equal weight, each labelled (off-chain simulation / real transactions on localnet). The pre-season wait is one line, with the reason and a Practice link under "Why the wait". The verified timing itself is unchanged (see FSS-06 TIMING) |
| Repeated confirmation screens | No "Done" screen after a successful action: a chip on the map ("✓ Building: recorded · 1 transaction on the local chain · City log") and the sheet returns to the city's next decision. A failed step keeps its list with Retry / Continue without it. A second tap while sending does nothing; action buttons disable on click |
| Weak day / blackout / recovery contrast | The stage's light follows the served share only. Daylight when every home is powered. On a blackout the town darkens, more for a larger unserved share, the lit windows glow, the banner turns red and the frame red. The next fully powered day after a blackout shows "Day N: lights back on" with a green frame and warm light. After settlement: "Repaired: lights back on" or "Still dark" (darkened). New grid units rise once when their build lands. Messages slide in once, countdowns do not; `prefers-reduced-motion` turns it all off |
| Ending on a receipt | Settlement goes straight to the debrief, headed by the outcome ("Halden made it: every repair paid" / "Halden ran out of money"). Next actions sit right after the decisions: Practice Challenge, New live season, Watch a recorded season. Ledger, day-by-day and signatures are under one "Details" |

Also fixed: on a phone the start screen was cut off halfway, and the report lost its map because a hidden status
row shifted the grid. Both are present in FSS-06 too.

## Verification

| Check | Result |
|---|---|
| Full live season through the new UI (heat wave, desktop driver; plan, build after day 2, reduce price protection after day 4, settle) | PASS: 4 / 4 actions landed with no Done screen (chip seen each time), 0 failures, 0 retries, 0 console errors. Survived with 1 blackout day (day 4), repairs 12.29 paid, heat cover 25 → 44.77, price protection 15 → 18.44, 71.10 left |
| Reconciliation to the vault | PASS: diff 0, `available` = vault balance |
| Leak audit over every response | PASS: 0 failures |
| Offline verifier on the season record | PASS: 11 / 11 |
| City states seen live (read-only observer) | day → blackout (day 4) → recovery (day 5) → day → reported "Repaired: lights back on". Screenshots 04–07 |
| Hosted-mode security check | PASS: 43 / 43 (loopback only) |
| Start, plan, report, practice, replay on desktop 1440 × 900 and phone 390 × 844 | PASS: no console errors |
| Underwriter against the model | 19.77 vs 19.80 |

Timing unchanged: plan → day 1 71.7 s, full season 433 s.

Not covered by the full season: the phone grid-row fix (CSS) and the start-screen layout. Both were checked by
screenshot after the change (01, 07-report-phone).

Records: `playtest/`, `validation/` (log, leak, verify, passive, gate, hosted-check). Screenshots: `screenshots/`.

## Not done

- FSS-07 with people (owner, Benita): needs a person.
- Remote deployment, video, submission: outside this session.
- Practice Challenge: copy and visuals unchanged apart from its closing actions.
- Licence: Apache-2.0 waits for both co-owners.
