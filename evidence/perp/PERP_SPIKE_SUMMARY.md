# Percolator perp spike — localnet evidence summary (2026-12-06)

Everything here ran on a local `solana-test-validator` (Agave 3.0.14, rpc 127.0.0.1:18899, genesis `DaEaxFRMT3PXifjCqUq9BiUwwg1t4bev7YTm5N8GRBBE`). The validator used the devnet feature set, cloned read-only with `--clone-feature-set`. No devnet transactions were sent. All identities were disposable. The validator was stopped afterwards.

- **Percolator:**
  - percolator-prog `121d73ae4320e5539832b96e4b8eb1d0f6c7965d`
  - engine `7a712baa792667be0dc99bdba779effb97108508`
  - .so sha256 `f6316ec6…8a5a8c`
- **Relay probe:** `proofs/perp-relay`, .so sha256 `9491f51acf3b2f6cc7ece44a8542b3f9a2074dd20affbe395f1ff7e37c6127a8`, local id `BPQWdQxmTmZ3hxX6wn9kQQQF4iw4xyMERwtE8y6Q4pdy`.
- **Primary evidence:**
  - `run9.json` (sha256 `680c82b5…d33d`) holds the full lifecycle.
  - `cpi1.json` (sha256 `eb46e93f…cd2e`) holds the CPI probe.
  - `run6.json` shows the single-crank run where liquidation never fired.

## Market config that passes engine validation
- Margins: MM 1000 bps, IM 2000 bps.
- Price movement: max move 10 bps/slot, max_accrual_dt 8 slots.
- Funding: cap 10,000 e9/slot, min_funding_lifetime 20 slots.
- Liquidation fee 100 bps.
- `min_nonzero_mm_req` 1,000,000 and `min_nonzero_im_req` 2,000,000.

These were checked on the host first with `src/bin/cfgcheck.rs`. A funding cap above 10,000 is rejected, and so is a liquidation fee when `min_nonzero_mm_req` is 1. Either rejection surfaces on-chain as a bare `InvalidAccountData` with no logs.

## Findings that contradict or are missing from the README
1. Any engine-config error during InitMarket maps to `ProgramError::InvalidAccountData` (`map_account_wire_error`). Percolator emits no program logs.
2. A failed initial-margin check returns `EngineInvalidConfig` (14). There is no margin-specific error.
3. `Withdraw` is refused while **any** leg is open, with `EngineStale` (19), even when the withdrawal would stay above initial margin. Withdrawal only works on a flat portfolio. The README entry for Withdraw (tag 4) does not say this.
4. Favourable and authority actions on a stale market fail with `EngineStale`. A crank has to come first in the same transaction.
5. A second crank in the same slot when nothing is left to do fails with `EngineNonProgress` (22) and reverts the whole transaction.
6. **Liquidation:** in a market whose price is still moving, one crank per transaction only refreshes the health certificate. Across 150 cranks in run6, bob ended at capital 0 and pnl −14.17 tokens and was never liquidated. Two cranks of the same portfolio in one transaction (refresh, then liquidate) trigger partial liquidation. The source comment "F1" says this was fixed.
7. Liquidation is **partial**, back to the maintenance boundary. In run9, bob went from 100 units to about 35.39.
8. Positive PnL is a junior claim. It cannot be withdrawn (`LockActive`, 21) until it is converted with `ConvertReleasedPnl`, and that needs per-domain backing (`TopUpBackingBucket`).
9. Percolator's own tests run on LiteSVM / Solana 1.18. These localnet runs are the first observation of it on Agave 3.0.14 in this project.
10. The default market parameters in the test suite use 100% margin and zero funding.

## CPI layout (PushEwmaMark, tag 36; PushAuthMark, tag 63 has the same body)
- Data is 43 bytes, little-endian:
  - `u8 tag`
  - `u16 asset_index`
  - `u64 market_id`
  - `u64 now_slot`
  - `u64 mark_e6`
  - `u64 observation_sequence` (must be the stored value + 1)
  - `u64 authority_epoch` (must equal the stored value)
- Accounts: `[0] authority (signer)`, `[1] market (writable, owned by Percolator)`.
- The authority check is `is_signer` plus a byte match of the pubkey against the asset's oracle authority (`live_authority_matches`). There is no stack-height check and no instructions-sysvar check, so an `invoke_signed` PDA signer is accepted.
- Example from the run: `2400000100000000000000b70b000000000000900510000000000002000000000000000000000000000000`.
