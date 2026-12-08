# FSS-05 Addendum II: receipt and release gate

Branch `fss-05-experience`. Build: see "Build" below. `v0.4` is untouched and remains the fallback.
Everything here ran on a local Solana validator (Agave 3.0.14) with test tokens. No devnet, no mainnet, no
real funds, no new protocol deployment, no protocol binary changed.

**Human playtests completed: 0.** Every season below was driven by a script through the real browser UI.
The remote (OptiPlex) playtest was not run: no access to that machine from this session.

## Release gate

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 1a | Reproduce: full curves in `state()` | PASS (reproduced, then fixed) | `redteam/REPRODUCTION.md` #1, `redteam/repro-before.json` |
| 1b | Reproduce: scenario identified after day 1 or 2 | PASS (reproduced, then mitigated) | REPRODUCTION #2 |
| 1c | Reproduce: late perp opens and increases | PASS (executed: +22.38 on 40, then refused after fix) | REPRODUCTION #4, `repro-after.json` |
| 1d | Reproduce: insurance EV imbalance | PASS (arithmetic plus executed payouts) | REPRODUCTION #5 |
| 1e | Reproduce: rulesHash leak (`JSON.stringify({...sc, tick})`) | PASS (read on-chain at 0 days revealed, matched one candidate) | REPRODUCTION #3, `onchain-crosscheck.json` |
| 1f | Browser-supplied vs server-computed prices distinguished | PASS | REPRODUCTION #4 |
| 2a | No unrevealed path in player-facing state; ranges and honest odds instead | PASS | `scripts/leak-audit.js` over every API response of 9 validation seasons: 0 failures |
| 2b | rulesHash commits to canonical public rules; salted Merkle commitment kept | PASS | on-chain value = public value; `scripts/verify-offline.js` |
| 2c | Seed, salts, unrevealed observations never served early; testing switches refused in hosted mode | PASS | leak audit; hosted check `season_seed_refused`, `scenario_switch_refused`, `test_mode_refused` (see Regression) |
| 2d | Rules not changed after world creation | PASS | rules hash fixed at world creation; `verify-offline` checks path against commitment |
| 3a | Hedge: open/increase only during planning; afterwards reduce/close only, no reversal; concurrency-safe | PASS | REPRODUCTION #4 (increase, deposit, reverse → 422; 12+12 against 20 concurrently → one 200, one 422, position 8) |
| 3b | Disclosed as app rule; protocol binaries unchanged | PASS | in-game note, README, REPRODUCTION limits |
| 3c | Insurance: neutral underwriter at the published probability | PASS | 5 executed matches in validation seasons: 19.77 vs model 19.80 (YES 25, three times), 25.29 vs 25.25 (NO 20, twice) |
| 3d | pm-AMM accounting checked; no payout guarantees | PASS | `payout_pool × stake / winning_total`, observed 44.77 for 25 against 19.77; UI says "about", never guaranteed |
| 3e | Hedge exposure cannot exceed what the exchange will accept | PASS (found and fixed during validation) | first margin run: 150 on lock 20 refused by the exchange (Custom 14, 20 % initial margin). Exposure now capped at 4.9 × lock in the UI |
| 4a | Bounded procedural seasons, committed before actions, player-independent | PASS | `app/worldgen.js` (`wk-seasons-v1`), commitment written before the first action |
| 4b | Multiple futures still possible after 2 days | PASS | 300 drawn seasons: true family > 90 % likely after 2 days in 0 % |
| 4c | Initial hedge price does not leak the path | PASS | market created at public reference 1.000 for every draw |
| 4d | Reproducible test seeds only outside hosted mode | PASS | `WK_SEASON_SEED` refused in hosted mode (hosted check) |
| 4e | Strategy analysis on a large sample | PASS | 20,000 seasons, 7 strategies (`design/fss-05/balance/`); infrastructure-heavy 75 % survival, balanced 61 % with the best median money; simplified model, disclosed |
| 4f | No VRF claim | PASS | README and SUBMISSION say the server draws and knows the season |
| 5 | Comprehension: objective in 10 s, three tools explained with costs and risks, debrief, no crypto vocabulary required | PASS for copy and debrief; NOT TESTED with people | start screen, plan rows (Prevention / Event protection / Price protection, each with a Risk line), "Why it turned out this way". Understanding in 10 s needs a human test: 0 done |
| 6 | Remote playtest on the OptiPlex (ngrok, HTTPS, auth, invites, rate limits, CSRF, full season, shutdown) | NOT TESTED | runbook only (`docs/REMOTE_PLAYTEST.md`); no access to the machine; no ngrok account authorised. Local hosted-mode checks are in Regression |
| 7a | "Judge in 3 minutes" README section | PASS | README |
| 7b | Offline verifier (checksums, IDL, Merkle leaf/root, revealed path) | PASS | `scripts/verify-offline.js`: 11/11 on every validation record; prints that it proves file integrity only |
| 8 | Recorded Season Replay, read-only, real season, labelled | PASS | `app/public/replay.html`, built from validation run `run-2026-12-08T02-15-44-827Z`; stepped through on desktop and phone, no console errors |
| 9 | Narrative (laboratory line, server knows the path, scripted counterparties, "no directly comparable implementation was found") | PASS | README "Judge in 3 minutes" and Limits |
| 10a | Validation: three families, no insurance, refund, margin loss, timing, concurrency, mobile, desktop, reconciliation | PASS | table below |
| 10b | Proofs A / S / I and hosted regression | PASS | A 39/39, S 31/31, I 42/42, hosted 43/43 (Regression) |
| 10c | Owner and Benita playtests, video, submission | NOT TESTED | outside this session; no sharing before owner validation |

## Validation seasons (browser UI, local validator)

Each run: fresh server, a full season driven through the UI, then the leak audit over every response the
browsers received, the offline verifier on the season record, and wait-time metrics. Reconciliation:
`100 − grid − insurance stake − hedge lock + insurance proceeds + hedge proceeds − repairs paid = available`,
and `available = vault balance` with nothing unaccounted.

| Run | Season | Driver | Plan | Result | Reconciles | Leak | Verify |
|---|---|---|---|---|---|---|---|
| heat-balanced | heat wave | desktop | 3 units, YES 25, long 40/15, +1 unit, reduce 10 | survived, 1 blackout day, repairs 24.02; insurance 25 → 44.77; hedge 15 → 16.51; 57.53 left | 0 diff | 0 | 11/11 |
| mild-noins-short | mild | desktop | 2 units, no insurance, short 30/10, +4 units | survived, no repairs; hedge 10 → 13.25; 44.63 left | 0 diff | 0 | 11/11 |
| late-phone-no | late surge | phone | 3 units, NO 20, long 40/15, +2, reduce 10 | survived, repairs 16.40; NO lost 20; hedge 15 → 24.10; 22.79 left | 0 diff | 0 | 11/11 |
| refund | heat wave, market unlaunchable (test mode) | desktop | 3 units, YES 25, long 40/15, +3 | stake refunded 25 → 25.00; city failed (bill 95.39, paid 60.40) | 0 diff | 0 | 11/11 |
| margin-loss | heat wave | desktop | 4 units, short 95/20 | exchange cut the short 95 → 46.3 as the price rose; lock 20 → 7.53; survived, repairs 19.00 | 0 diff | 0 | 11/11 |
| random-default | drawn (late surge) | desktop | 3 units, YES 25, long 40/15, +1 | survived, repairs 52.70; YES 25 → 44.77; hedge 15 → 29.58 | 0 diff | 0 | 11/11 |

Superseded runs, kept for the record:

- `a2-paths/late-phone-no` was driven on desktop: the runner passed `WK_DRIVE` only to the server. Rerun with
  the phone driver above (`a2-phone`).
- `a2-paths/refund` stopped in the test driver (a button re-rendered while it was read). The driver was fixed;
  the rerun (`a2-rerun`) passed.
- `a2-paths/margin-loss` asked for 150 exposure on a lock of 20. The exchange refused it, so no margin loss
  happened. This exposed a UI defect (fixed: exposure cap). `a2-rerun/margin-loss` showed the forced close
  as 45 separate notes; they are now folded into one running note (`a2-margin2`: 2 notes).
- Copy changes (plain wording) landed while the first batch ran, so early runs show the older wording in
  their logs. Logic was unchanged by those edits.

Waits (from the passive metric, every run): plan → day 1 about 72 s (the insurance market must stay open
at least 60 s: a pm-AMM rule); final day → settlement available about 42–44 s. Full season wall time
380–436 s.

Concurrency: two simultaneous reductions of 12 against a position of 20 → one accepted, one refused,
final position 8 (REPRODUCTION #4). Every action runs under a per-season lock.

Records: `evidence/fss-05/playtest/run-2026-12-08T*.json`. Logs, audits and per-run tables:
`evidence/fss-05/validation/`.

## Regression

Run on the release build after the last code change, against the local validator, sequentially.

| Suite | Checks | Wall time | Record |
|---|---|---|---|
| Hosted-mode check (`scripts/hosted-check.js`, loopback HTTPS, invites, CSRF, rate limits, testing switches refused, no future path in state) | 43 / 43 PASS | 24 s | `evidence/fss-05/validation/hosted-check.json` |
| Script S (session treasury) | 31 / 31 PASS | 498 s | `evidence/session-script-s/run-2026-12-08T03-22-12-746Z.json` |
| Script I (integrated, five sessions) | 42 / 42 PASS | 490 s | `evidence/integrated-script-i/run-2026-12-08T03-30-31-015Z.json` |
| Script A (pm-AMM primitive: YES / NO / void) | 39 / 39 PASS | 734 s | `evidence/predict-script-a/run-2026-12-08T03-38-41-038Z.json` |

The hosted check exercises hosted mode over loopback only. It is not evidence of remote access.

## Build

- Code: commit `1761139` on `fss-05-experience` (the proofs, the hosted check, the phone-driven season and
  the final margin-loss season ran on exactly this code; earlier validation seasons ran before the copy-only
  edits and the exposure cap, as listed above).
- Toolchain: Agave 3.0.14 local validator; Node 22; Chromium via Playwright.
- Protocol binaries: unchanged from v0.4 (checksums verified by `scripts/verify-offline.js`).
- Timeline (UTC, 8 Dec 2026): validation 02:15–03:22, regression 03:22–03:51.

## Not done, and why

- Remote playtest on the OptiPlex: needs the owner's machine and authorisation for an ngrok account.
- Human playtests (owner, Benita): none done; nothing shared before owner validation.
- Product video: not recorded in this pass.
- Licence: Apache-2.0 waits for both co-owners.
