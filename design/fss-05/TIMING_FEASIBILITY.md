# FSS-05: timing feasibility (measured, localnet)

**Question.** What is the shortest robust season, without:
- changing the verified protocol binaries;
- moving the validator clock;
- faking transactions;
- bypassing market deadlines;
- revealing the future;
- changing a committed world's rules?

**Answer:** a season of about **7 minutes** instead of 10.4, with:
- an **≈ 77 s** planning window after setup;
- 8 days of **40 s**;
- **≈ 1 s** of dead time after the last day, instead of 112 s.

This was measured on full browser seasons, with every transaction on the local validator.

## The constraints and where each one lives
| # | Constraint | Source | Can it move? |
|---|---|---|---|
| 1 | The insurance (event) market accepts commitments for **≥ 60 s** | pm-AMM binary | No |
| 2 | The market launches only with **≥ 300 s** of market life left. Its end time is fixed when the vault is created (commit end + market duration). | pm-AMM binary | No |
| 3 | The event market must end **at or after** the event deadline (end of day 5) | Worldkeepers `bind_event` | No |
| 4 | The world resolves the market only after it has ended, and the city settles after that | pm-AMM + Worldkeepers | No |
| 5 | Day *i* is revealed no earlier than start + *i* × day length | Worldkeepers `reveal_tick`, chain clock | No |
| 6 | Day length (`tick_interval_secs`) is any value > 0, fixed **before** the world is created and committed in its rules hash | Worldkeepers `create_world` | **Yes, per new world.** It is a parameter, not a rule change. |
| 7 | Pre-season length (240 s) | `app/season.js` default | **Yes** |
| 8 | Market duration (`max(360, …)`: a 300 s floor plus 60 s of launch slack) | `app/season.js` | **Yes, down to 300 + slack** |

### Why V0.4 has a long dead tail
- The market's end is set at commit end + 360 s, but 8 days of 30 s end only 250 s after commit
  end.
- So after day 8 the city waits about 110 s for constraint 4. The waiting is real, but it is
  self-inflicted by the configuration, not by the protocol.

### The aligned configuration
- Choose the market duration so that the market ends exactly when day 8 ends:
  `market = start + 8·T − commit_end`.
- It must still be ≥ 300 + launch slack (constraint 2).
- With insurance closing 10 s before day 1, that gives **8·T ≥ 290 + slack**:

| Launch slack | Shortest day length with no dead tail | Season (8 days) |
|---|---|---|
| 60 s (V0.4's margin) | 43.75 s → **45 s** | 360 s |
| 30 s | **40 s** | 320 s |
| 10 s | 37.5 s | 300 s (not recommended: thin margin) |

- **Launch latency is measured:** the keeper launched the market **about 1 s** after commit end (within one keeper round) in
  every run. A 30 s slack is about 30 times that.
- Shorter days than 37.5 s cannot remove the tail. The 300 s pm-AMM floor then dominates, and
  the city waits after day 8.
- The planning window comes from constraint 1. Day 1 must be at least 70 s after the vault
  exists (a ≥ 60 s commit window, plus 10 s). With `preSeasonSecs = 80` (counted from world
  creation), the **visible planning window is 77 s**, and insurance stays open for the first
  ≈ 67 s of it.
- Setup takes **12.6 s**, measured: 11 transactions plus the perp market. The plan can be
  drafted during setup; only the confirm button waits for it.

## Measured seasons
Heat-wave scenario, the same scripted player (`scripts/playtest.js`: 3 units, insurance 25, hedge
40/15, one more unit after day 2, close-out). All times are seconds from pressing "start".

| | V0.4 today (30 s days, 240 s pre-season) | **Aligned, 40 s days, slack 30** | Aligned, 45 s days, slack 60 |
|---|---|---|---|
| Setup complete | 12.6 | 12.6 | 12.7 |
| Plan confirmed on-chain (scripted, immediate) | 25.2 | 25.2 | 25.3 |
| Insurance market launched | 240.5 | 80.9 | 81.1 |
| Day 1 revealed | 249.4 | 89.8 | 90.0 |
| **Planning window** (setup → day 1) | **236.8** | **77.2** | **77.3** |
| Day 8 revealed | 459.8 | 369.8 | 404.1 |
| End of day 8 | 489.8 | 409.8 | 449.1 |
| World resolves the market | 601.6 | 410.9 | 452.4 |
| **Dead tail after day 8** | **111.9** | **1.0** | **3.3** |
| Resolve → final report (includes the scripted close-out clicks) | 20.0 | 20.0 | 17.5 |
| **Total** | **621.7** (10 min 22 s) | **430.8** (7 min 11 s) | **469.9** (7 min 50 s) |
| Transactions with signatures | 44 | 44 | 44 |
| Failed transactions | 0 | 0 | 0 |
| Outcome | repaired; 28.46 left | repaired; 28.46 left | repaired; 28.46 left |

- **Sources:**
  - V0.4: `evidence/v0.4/playtest/ui2-season-heatwave-cleancheckout-run-2026-12-07T14-01-18.json`
    (two other V0.4 runs agree within 3 s).
  - Aligned runs: `timing/runs/`.
  - Computed by `timing/analyze.js`.
- **The outcome is identical** (repairs 71.875 paid, insurance 25 → 50, 28.459 left).
- **The hedge differs in the third decimal** (30.834 against 30.831): funding accrues per
  second, so a shorter season changes hedge P&L slightly. That is real, not an error.

### Other paths at 40 s days (aligned, slack 30)
| Path | Planning window | Day 8 revealed | Resolve | Dead tail | Report | Total | Result |
|---|---|---|---|---|---|---|---|
| **Refund** (test mode: an unlaunchable 300 s market) | 77.8 | 369.1 | n/a | 0 | 390.6 | **390.6** | The launch was refused at 81.1 s, as designed. `refund_event_leg` returned the 25 stake 1:1 0.3 s later. Settled; 11.21 left; no page errors. |
| **Late surge** scenario | 77.1 | 368.8 | 412.2 | 3.5 | 431.2 | **431.2** | Insurance paid 25 → 50. 2 blackout days, repairs 89.50 paid in full. Settled; 10.37 left; no page errors. |

- The refund season's report comes at 390.6 s. That is earlier than the end of day 8 (409.1 s),
  because with no live market there is nothing to wait for.
- Its one failed step is the market launch that this test mode is designed to make fail.


## Passive waiting, honestly
- **Before day 1:**
  - The idle time after confirming is at most **65 s** (against 224 s), if the player confirms
    at once.
  - A person who reads and plans uses that time. The goal is a window that is *enough*, not
    one that has to be filled.
- **After day 8:** **≈ 1 s** (against 112 s).
- **Settlement:**
  - The keeper's three settlement transactions take about 1 s.
  - The rest of the 20 s is the player closing the hedge, bringing credits home and paying
    repairs. Those are real actions, and the scripted player pauses between them.
  - What still needs explaining on screen: "The insurance market closes with day 8; the world
    settles it at once."
- **During the season (not removed by timing):**
  - Between reveals nothing on-chain changes for the player except funding.
  - After a player answers the day's question, they wait for the next reveal (up to ~35 s of a
    40 s day). The concepts fill this with the city reacting and the next question forming. A
    faster clock would be the only true fix, and it is forbidden.
  - 40 s is a deliberate compromise. It is short enough to keep momentum, and long enough to
    read one decision and act on it, including on a phone.

## Recommendation
- `tickSecs = 40`, `preSeasonSecs = 80`, market aligned to the end of day 8 with 30 s launch
  slack.
- Everything else stays as in V0.4, including the refund test mode (300 s market), the
  liveness grace and the deadline on day 5.
- **What is implemented on this branch:**
  - Only the switches used to measure this: `WK_PRESEASON_SECS`, `WK_ALIGN_MARKET`,
    `WK_LAUNCH_SLACK_SECS`.
  - Defaults are unchanged, so V0.4 behaviour is the default.
  - Making the aligned timing the default is a one-line decision for the owner.

## Still to validate before promotion (Mission 5)
- **Seasons:** the mild scenario, and the no-insurance path.
- **Devices:** phone and desktop in the new interface.
- **Checks:**
  - treasury reconciliation against vault balances;
  - transaction signatures;
  - no hidden-state leakage (`scripts/hosted-check.js`);
  - the full proof regression (scripts A, S and I).
