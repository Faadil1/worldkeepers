# Run 6: post-liquidation dust blocks side finalization and PnL conversion

Localnet only. Scripted test identities, not users. The probes ran on the run6 ledger after script I stopped.

**Status: an unconfirmed integration observation, not a confirmed Percolator defect.** It may come from a keeper or
settlement step this integration does not perform. Percolator is published upstream as experimental and unaudited,
and not for use with real funds. The observation still needs an upstream answer.

## Sequence observed
1. Ben's session short (50u on 12 collateral) was partially liquidated by the keeper's double crank.
2. Percolator auto-deleveraged **every** long holder: a_long went to 0.618 and later 0.5.
3. Effective-size closes all succeeded (`console-run6-liquidation-dust.log`, T05 close attempts):
   - ana vs the MM: 30872175.
   - cara vs the MM: 19127825.
   - ben buys 11744350 from cara, via `perp_trade_sessions`.
4. After the closes, ana and cara each held basis 1 (effective 0 by floor), ben held -1, OI long = OI short = 1.
   The `position_q === 0` check failed.
5. Probe: ben bought 1 from ana. OI went to 0/0, and the long side entered `ResetPending` (epoch_long 1).
   Cara's 1-atom leg was left behind with `epoch_snap` 0, still counted in `stored_pos_count_long`.
6. Calls that did **not** detach the stale leg:
   - 5 keeper cranks on cara. Each succeeded, but only because of the market accrual: the engine returned NonProgress.
   - A 1-atom cara deposit.
7. `FinalizeResetSide(asset 0, long)` → `EngineStale` (19) while `stored_pos_count_long != 0`.
8. Winners' `ConvertReleasedPnl`:
   - ana (flat) → `EngineStale` (19). Her certificate is at risk_epoch 216, the market at 217. A crank on a flat account does not re-certify it.
   - cara → `EngineLockActive` (21).
   - A re-certifying round-trip trade for ana → `EngineLockActive` (21).
9. Capital withdrawal from a flat portfolio still worked: ana withdrew 20 to her session vault.
   Positive PnL (14.86 each for ana and cara) stays **stranded as a junior claim**.

Files:
- `run6-final-engine-state.json`: market and the three session portfolios at the end of the probes.
- `run6-market-sides.txt`: side modes and epochs.

## Consequence for Worldkeepers
In this Percolator build, a liquidation with two or more opposite-side holders can leave winners unable to convert profit into capital. That is a blocker for multiplayer sessions.
The integrated slice (run7 onward) therefore margins the losing short so it is not liquidated.
Liquidation itself is evidenced by the isolated spike (`evidence/perp/run9.json`) and by this run.
