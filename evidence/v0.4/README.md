# V0.4 evidence (localnet)

Binary: `binaries/worldkeepers-v0.4-8a1fc5c4.so` (sha256 in `binaries/SHA256SUMS`).
All accounts are disposable, scripted localnet identities. They are **not users**. Test tokens only.

## What changed from V0.3, and why

### 1. Consequence rule: no hindsight building
V0.3 (`v0.3c-83e3cd5d`) compared a city's **final** capacity with the season's revealed peak.
A player could wait for the peak and then build exactly enough. The playtest
`playtest/v0.3c-hindsight-build-exploit-run-2026-12-06T23-39-03.json` shows this: 5 units
built after the 1.15 GW peak was public turned the season into "lights on".

V0.4 rule (`programs/worldkeepers/src/treasury.rs`):
- The world stores each tick's verified demand and index.
- The session records how many ticks were revealed when each unit was built. A unit serves only
  later ticks. Building after the last tick is refused (`SeasonOver`).
- Every tick whose demand exceeds the capacity in service is a blackout. Its repair bill is
  `shortfall × 250 tokens/GW × that tick's index`.
- `settle_city` executes the consequence once the season is complete and the event leg is
  settled. It charges the bill against accounted credit, measured against the vault delta. A
  treasury that cannot pay in full leaves the city unrepaired (`survived = false`).

This gives each primitive a distinct role:
- Grid units **prevent** damage, but must be planned ahead.
- Event protection pays a **fixed amount for a discrete event**. It arrives after the deadline,
  so it funds recovery and cannot buy capacity in time.
- A long index position gains when the index rises. It can offset part or all of what a rising index adds to
  capacity and repairs, depending on its size and timing. It is not a matched hedge.

### 2. Event market launch window and refunds
pm-AMM refuses to launch a bet vault with less than 5 minutes of market left (`InvalidDuration`).
The first V0.4 playtest set the market duration to exactly 300 s. The launch failed after the
commit window, and the player's stake was stranded. Fixes:
- Worlds keep at least 60 s of launch slack.
- The keeper retries the launch.
- New permissionless `refund_event_leg` CPIs pm-AMM `refund_bet` when a bound vault can never
  launch. The session credits the measured 1:1 refund once.

## Runs
| Run | Result | File |
|---|---|---|
| Script A (PREDICT primitive, unchanged, rerun on the V0.4 binary) | 39/39 | `predict-script-a/` |
| Script S (session treasury, per-tick service, repairs, never-launch refund) | 31/31 | `session-script-s/` |
| Script I (both primitives, one world, five sessions) | 42/42 | `integrated-script-i/` |
| First browser playtests (V0.4 UI before the product pass) | mild and heat-wave seasons completed | `playtest/ui-season-*` |
| Product-pass playtests (current UI) | heat wave, mild, refund path, uncredited-profit render | see `VERIFICATION.md` |

The first playtests' screenshots were removed: they predate the display fixes and the current
UI, and must not be used as proof. Current, verified frames are in `screens-final/`.

Bugs found by the playtests and fixed in V0.4:
- report keys not normalized (verdict read "NaN"), and blackout repairs labelled in token atoms;
- the "pay repairs" button called itself instead of the action (found by the product-pass playtest);
- the event market launch window (above);
- the keeper loop stopped for good on one failed round. It now retries, makes reveals
  idempotent, and tracks a portfolio only after it is initialized;
- false "liquidated" notes when the player's own trade changed the position.

Script I standings. Every city pre-built the same 2 units, so all take the same blackout
(tick 3: 0.35 GW short at index 1.15, a repair bill of 100.625). "Standing" is credit left
after repairs minus repairs left unpaid.

| Player | Legs | Repairs paid / owed | Standing |
|---|---|---|---|
| Ana | YES 30 + long 50 | 100.625 / 100.625 (repaired) | +14.17 |
| Cara | long 50 only | 99.80 / 100.625 | −0.83 |
| Dev | YES 30 only | 95.00 / 100.625 | −5.63 |
| Eve | neither (control) | 80.00 / 100.625 | −20.63 |
| Ben | NO 30 + short 50 | 30.20 / 100.625 | −70.42 |

## Limits
- Localnet only. The counterparties (market maker, underwriter) and the keeper are scripted.
- The playtests were driven by a scripted browser session (Playwright), not by people.
- The scenario numbers and the repair price are tuning choices, not calibrated economics.
