# FSS-05 Addendum II: red-team findings, reproduced, then fixed

**Sources.** The independent competitive report (static review, nothing executed) and one additional finding
(rulesHash).

**Method.** Every finding below was executed on a local Solana validator (Agave 3.0.14) through the game's public
HTTP API: exactly what a browser can send. The chain was then read as any observer would read it.

**Driver.** [`repro.js`](repro.js). Raw results:
- [`repro-before.json`](repro-before.json): code at `3b832f9`, the M1 build, whose season and perp logic is
  unchanged since v0.4;
- [`repro-after.json`](repro-after.json): the FSS-05 fixes;
- [`onchain-crosscheck.json`](onchain-crosscheck.json): the fixed world account compared with its record.

"Reproduced" means the exploit was executed and its effect measured. "Confirmed by arithmetic" means it was
derived from published rules and executed payouts, without a dedicated exploit run.

| # | Finding | Before (3b832f9) | After (FSS-05) |
|---|---|---|---|
| 1 | `state()` sends all three full future curves | **Reproduced.** The first state response (0 days revealed) carried every scenario's 8-day demand curve with a `possible` flag | **Fixed.** No future path is served. `state()` carries `outlook` instead: the published model's 95 % ranges, conditioned only on revealed days. A per-response audit runs on every validation season (`scripts/leak-audit.js`) |
| 2 | Scenario identified after day 1 or 2 | **Reproduced.** After 2 reveals exactly one scenario stayed `possible` (`mild`). It follows from the fixed curves: day 1 separates lateSurge (0.55), day 2 separates heatwave (0.80) from mild (0.70) | **Mitigated.** Seasons are drawn from bounded procedural families (`app/worldgen.js`). Measured over 300 drawn seasons: the true family was more than 90 % likely after 1 day in 0 % of them, after 2 days in 0 %, after 3 days in 24 % |
| 3 | **rulesHash leak** (`sha256(JSON.stringify({...scenario, tick}))` on-chain) | **Reproduced.** Read from the world account with **0 days revealed**, the hash matched exactly one of the three public candidates (`mild`). Any observer could know the whole season before day 1 | **Fixed.** `rules_hash` now commits to the canonical public rules (generator version, parameters, timing). It is identical for every season with the same configuration. On-chain value = public value (`f2424e2b…`, cross-check). The salted Merkle commitment to the actual path is unchanged |
| 4 | Late speculative perp after identification | **Reproduced.** After day 2 the server accepted a **new** 200-unit short with 40 collateral, in the identified direction. Settled: **62.38 returned for 40 (+22.38, +56 %)** against the scripted market maker. The browser sends only `dir`, `units`, `collateral`; the execution price is the engine's current effective price, read by the server from chain state | **Fixed (hosted game rule).** After day 1 is revealed: no new deposits, no same-direction trades, no reversing trades. Reductions of at most the current position, and closes, are allowed. Executed: increase → 422, deposit → 422, reverse 30 vs 20 → 422. **Two concurrent reductions of 12 against 20: one 200, one 422; position 8, never reversed.** A valid reduce of 3 → 200 |
| 5 | Insurance mispriced (1:1 underwriter vs P(YES) = 2/3) | **Confirmed by arithmetic and executed payouts.** P(YES by day 5) was 2/3 under the uniform prior the UI implied. The underwriter matched only the first commit, 1:1. Executed: YES 25 → 50.00 (heatwave, M1 run), YES 25 → 0 (mild). EV of YES = +S/3 (+33 %); EV of NO = −S/3 | **Fixed.** The underwriter prices every commit from the published model's P(YES) = 0.558: YES S → NO S·(1−p)/p; NO S → YES S·p/(1−p). Expected return ≈ 0 under the model. One side per season. pm-AMM accounting checked in source: `payout = payout_pool × stake / winning_total`, minimum commit 1, no commit fee. Realised payouts per validation run are in the gate report |
| 6 | Initial perp price reveals the path | Not a leak: every fixed scenario started at index 1.000 | **Pinned.** The perp market is created at the public reference price 1.000 regardless of the draw |
| 7 | Building is solvable once the path is known | Follows from 1–3 | Mitigated with 2. Strategy analysis below |

## Strategy analysis (20,000 drawn seasons, `design/fss-05/balance/`)
Offline, using the published generator and the on-chain city rules. Approximations are stated in the script:
- hedge P&L = units × index move, with a loss capped at the lock;
- no EWMA mark, funding or fees.

| Strategy | Survived | No blackout | Survived: heat / mild / late | Mean repairs | Credits left p10 / p50 / p90 |
|---|---|---|---|---|---|
| Passive | 32 % | 0.5 % | 7 / 88 / 0 % | 239 | 0 / 0 / 83 |
| Reserve, react only | 59 % | 33 % | 22 / 100 / 54 % | 58 | 0 / 23 / 70 |
| Infrastructure-heavy | **75 %** | **62 %** | 47 / 100 / 78 % | 12 | 0 / 18 / 40 |
| Insurance-heavy | 27 % | 0.5 % | 19 / 59 / 2 % | 239 | 0 / 0 / 38 |
| Hedge-heavy (hold) | 33 % | 0.5 % | 7 / 91 / 0 % | 239 | 0 / 0 / 78 |
| Balanced | 61 % | 32 % | 46 / 100 / 36 % | 89 | 0 / **34** / 53 |
| Late speculative, old rules | 29 % | 0.5 % | 3 / 84 / 0 % | 239 | 0 / 0 / 88 |
| Late speculative, FSS-05 rules | refused (= passive) | | | | |

What this shows:
- **No strategy wins every time.** Infrastructure maximises survival; balanced keeps the most money in a typical
  season; reserve keeps the most flexibility.
- **Every strategy can lose.** Even infrastructure-heavy fails in 53 % of heat waves.
- **Insurance and hedges are risk transfer, not profit.** They cannot keep the lights on by themselves, because
  only capacity prevents blackouts. This is the intended lesson: prevention, event protection and price
  protection are different tools.
- **On this generator, late speculation has no reliable edge anyway.** The gate removes the option all the same,
  because the identification edge returns if families are ever narrowed.

## Limits that remain (disclosed)
- The server draws the season and knows it. There is no VRF and no player-contributed seed. The draw happens
  before the world exists and never reads player input, but it is not author-independent randomness.
- All counterparties (underwriter, perp market maker, keeper) are scripted local keys.
- The perp gate is an application rule of this hosted game. The Percolator program itself still accepts any
  trade the hosted server signs.
- Three families remain recognisable once a peak day is seen (usually day 3–5). The uncertainty is about the
  timing and size of the heat, not the whole path.
