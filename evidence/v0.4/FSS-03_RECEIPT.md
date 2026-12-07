# FSS-03 receipt: product experience elevation and hosted-playtest rehearsal (2026-12-07)

**Baseline:** `c4b9960`. **Result commit:** the commit that adds this file on branch `v0.4`
(see `git log -- evidence/v0.4/FSS-03_RECEIPT.md`).

**Unchanged:**
- `programs/`, `fixtures/`, `proofs/`, `Anchor.toml` and `app/season.js`;
- all protocol IDs and economic rules.

**Changed:** the browser UI (`app/public/`), the HTTP server (`app/server.js`, which gains a
hosted mode), test and recording scripts, `deploy/` (new) and the docs.

## 1. Experience audit and redesign
- Findings, art direction and rationale: [`docs/UX_AUDIT.md`](../../docs/UX_AUDIT.md).
- Screenshots: `fss-03/screens/before/` and `fss-03/screens/after/`.
  - Every phase was captured at 390 and 1280 px, and the key phases at 320, 768 and 1440 px.
  - Both sets include the lost-server state.
  - The "after" set also has setup and failed states.
- Captured with `scripts/capture-phases.js` from a real running season.
- Integrity:
  - every number on screen comes from `GET /api/state`;
  - previews are labelled arithmetic on that state;
  - no odds are shown;
  - the sealed season is not sent to the browser before the report;
  - no strategy is suggested.

## 2. Seasons played through the new interface (automated driver, not humans)
| Season | Driven as | Path | Result (all reconciled, 0 page errors) |
|---|---|---|---|
| Heat wave | desktop | insure YES 25, hedge long 40/15, build 3 + 1 | insurance 25 → 50.00; hedge 15 → 30.83; repairs 71.88 paid; 28.46 left |
| Mild | desktop | bet NO 20, hedge short 40/15, build 2 | 20 → 40.00; 15 → 19.12; repairs 11.25 paid; 92.87 left |
| Late surge | desktop | insure YES 25, hedge long, build 3 | 25 → 50.00; 15 → 19.93; 2 blackouts, 89.50 paid; 10.43 left |
| Heat wave, refund path (`WK_TEST_UNLAUNCHABLE=1`) | **phone (390 px, dock)** | insure 25, hedge long, build | stake refunded 25 → 25; 15 → 30.80; 43.13 paid; 11.18 left |
| Random (drew mild), **over HTTPS, hosted mode** | desktop and phone | insure YES 25, hedge long, build 3 | insurance lost; 15 → 9.51; 0 blackouts; 39.51 left |
| Random (drew late surge), **replay over HTTPS** | desktop and phone | bet NO 25, hedge short, build 2 | stake lost; 15 → 10.09; 3 blackouts; 50.09 of 133.63 paid; 0 left, city dark |

- Records are in `fss-03/playtest/` (driver console logs and server season records) and
  `fss-03/hosted/`.
- The pre-redesign baseline season (heat wave, the same numbers) is `playtest-before`.
- File index for `fss-03/playtest/`:
  - `run-…16-52-02…` is the baseline (old UI);
  - `17-07-49` is mild and `17-07-50` is heat wave;
  - `17-19-58-433` is the refund path on a phone, and `17-19-58-436` is late surge;
  - `17-34-31` and `17-46-20` are the two HTTPS seasons;
  - `demo-take1/2` are the two demo recordings.
- **Table persistence** (`scripts/regress-report-open.js`, new UI): the five-strategy table
  stayed open across 5 report re-renders (`samples 11111111`), exit 0
  (`fss-03/report-open-regression.txt`).

## 3. Hosted mode: rehearsal, not deployment
- **`scripts/hosted-check.js`: 41/41 passed** (`fss-03/hosted/hosted-check.json`). It covers:
  - unsafe-config refusals;
  - unauthenticated and forged-session rejection;
  - invite sign-in and cookie flags;
  - security headers and CSRF;
  - one season per tester, with isolation between testers and a capacity cap;
  - secrecy of the sealed season;
  - input validation (including oversized and malformed bodies) with no side effects;
  - sanitized chain errors;
  - re-login revocation;
  - restart with an "interrupted" notice;
  - logout, the login rate limit, and expiry with a clean exit.
- **Found and fixed during the rehearsal:** an oversized request body used to drop the
  connection. It now returns `413`.
- **The first check run failed 1 of 41**: the check's own stack-trace regex matched the word
  "That". The check was corrected and the full suite rerun.
- **Full seasons over HTTPS**, signed in with an invite cookie: two seasons, the second
  started from the report's replay button.
  - **Replay season:** all **32/32** signatures were confirmed on the validator as they
    appeared, with no errors (`https-replay-live-signature-check.json`).
  - **First season:** checked only after it ended. Only the 6 settlement and report
    signatures were still in the test validator's pruned ledger; all 6 were finalized. The
    25 earlier ones had been pruned and **could not be re-checked**.
  - **Both seasons:** the session vault, read directly on chain, equals the displayed
    treasury (39.508393 and 0). The program's report shows `unaccountedExternal = 0`.
- **What was not exercised:**
  - Caddy, systemd and nftables (`deploy/`), because the container has neither systemd nor
    inbound network;
  - any public URL.
- **Deployment status: NOT DEPLOYED.** No authorized zero-cost persistent host was available.
  See [`docs/DEPLOYMENT.md`](../../docs/DEPLOYMENT.md).
- **Known limitation:** `solana-test-validator` listens on 0.0.0.0 for RPC, websocket and
  faucet whatever `--bind-address` says. The package keeps those ports private with systemd
  IP rules and a default-drop firewall. This was not exercised here.

## 4. Demo
- New cut: `media/worldkeepers-demo.mp4` (121.2 s, 1920×1080) from the new interface.
  - Recorded by `scripts/record-demo.js` (automated, heat wave chosen in advance), 0 page errors.
  - The same final numbers as the heat-wave row above.
- The FSS-02 files are archived unchanged in `media/archive/fss-02/`.
- **Found while reviewing the first take:** on desktop, scrolling to the hedge and treasury
  left the left column empty. The season panel is now sticky on wide screens, and the demo was
  re-recorded.

## 5. Proof scripts
Rerun fresh on 2026-12-07 in the FSS-03 working tree. `programs/`, `fixtures/`, `proofs/`,
`Anchor.toml` and `app/season.js` are identical to `c4b9960`
(`git diff --stat c4b9960 -- programs fixtures proofs Anchor.toml app/season.js` is empty).
Validators were reset first and fixture hashes verified at start.

| Script | Result | Evidence (`fss-03/proofs/`) |
|---|---|---|
| A (pm-AMM event leg) | **39/39 passed**, exit 0 (validator 8899) | `predict-script-a-run-2026-12-07T18-24-18-911Z.json`, `script-a-console.log` |
| S (session treasury) | **31/31 passed**, exit 0 (validator 28899, after A) | `session-script-s-run-2026-12-07T18-36-47-565Z.json`, `script-s-console.log` |
| I (integrated slice) | **42/42 passed**, exit 0 (alone, on a freshly reset validator) | `integrated-script-i-run-2026-12-07T18-45-21-254Z.json`, `script-i-console.log` |

**Total fresh: 112/112. No failed attempts this time.**
- The first launch of S, meant to run in parallel with A, never started (a shell error before
  the script ran), so S was run on its own afterwards.
- I was run alone on purpose, after the FSS-02 load failure.

## 6. Documentation corrections
- **Deployment status:** README and SUBMISSION say no hosted playtest is live, and link to
  DEPLOYMENT.md.
- **Atomic composition wording:** atomicity is claimed per instruction (`perp_deposit`,
  `settle_event_leg`); a season as a whole is not atomic.
- **Test commit provenance:** FSS-02_RECEIPT now states the exact working tree the reruns used.

## 7. Still open (owner decisions)
- An authorized host, or approval of a zero-cost provider, before any hosted playtest.
- No URL exists; sharing with Benita follows owner review.
- License (Apache-2.0 proposal pending both co-owners).
- Team and contributor names.
- Human playtests: **0 completed**.
- Merge of PR #1. Choice of video. Hackathon submission.
