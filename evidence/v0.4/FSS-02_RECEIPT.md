# FSS-02 receipt: final submission assurance (2026-12-07)

**Baseline:** `5f4cd5f6623ae521ecd6a288aeed24195d595686` (branch `v0.4`, PR #1, not merged).

**Exact provenance (corrected in FSS-03).** The tests below were executed on 2026-12-07 between
15:53 and 16:25 UTC in the working tree of `5f4cd5f` plus the uncommitted FSS-02 edits:
documentation, one line of briefing copy in `app/public/index.html`, and new scripts that the
tests do not load. They were committed afterwards as `c4b9960763f3815f149709daaf251d1775b2bc6c`.
Between the tested tree and `c4b9960`, only documentation, evidence files and
`scripts/regress-report-open.js` were added. `programs/`, `fixtures/`, `proofs/` and
`app/*.js` are identical in the tested tree, `5f4cd5f` and `c4b9960`. No test was run on the
committed `c4b9960` checkout itself. No program, fixture, protocol ID, economic rule or proof
script changed.

## Proof scripts, rerun fresh
Local validators (Agave 3.0.14) started with `scripts/localnet.sh`; fixture hashes verified at
start. Test tokens and scripted accounts only.

| Script | Result | Evidence (`evidence/v0.4/fss-02/`) |
|---|---|---|
| A (pm-AMM event leg) | **39/39 passed**, exit 0 | `script-a-run-2026-12-07T15-53-24-015Z.json`, `script-a-console.log` |
| S (session treasury) | **31/31 passed**, exit 0 | `script-s-run-2026-12-07T15-53-24-015Z.json`, `script-s-console.log` |
| I (integrated slice), attempt 1 | **FAILED**, exit 2, after 10 passing checks | `script-i-attempt1-FAILED-console.log` |
| I (integrated slice), attempt 2 | **42/42 passed**, exit 0 | `script-i-run-2026-12-07T16-06-09-815Z.json`, `script-i-attempt2-console.log` |

**Total fresh: 112/112 on the final attempts. One failed attempt is recorded, not hidden.**

**About the failed attempt.** Attempt 1 ran at the same time as scripts A and S on a 4-CPU
container. Ben's opening perp trade was refused by Percolator with custom error 21
(`EngineLockActive`): Percolator refuses all trades on an asset while any account on it is
stale. Attempt 2 ran alone on a freshly reset validator and passed every check. Our explanation
(an account went stale under load before the trade could crank it) is **likely but not proven**.
Script I is timing-sensitive under load; this is a test-harness fragility, not a change in
the program. The per-city order matched the earlier runs: only ana (both legs) repaired fully
(100.63 of 100.63); ben (lost both legs) was left darkest (30.20 paid).

## Report-table fix (`app/public/app.js`, 3 lines in `5f4cd5f`)
- **Review:** the fix reads whether `details.ref` is open before `report()` rewrites the box,
  and reopens it afterwards. The change is scoped to the report render. Nothing else changes.
- **Browser regression (`scripts/regress-report-open.js`):** a full heat-wave season was played
  through the browser by `scripts/playtest.js` (automated) on a fresh server: insurance
  25 → 50.00, hedge 15 → 30.83, 28.46 left, 0 page errors. With the table opened, the report
  re-rendered **5 times in 8 s and the table stayed open at all 8 samples: PASS.** The same check
  with the pre-fix `app.js` (25eec59) served in its place: 6 re-renders, **closed at all 8
  samples: FAIL**, as expected. So the test detects the bug, and the fix removes it.
  Record: `fss-02/report-open-regression.txt`.

## Static checks
- `node --check` on all 9 tracked JavaScript files, plus the new `scripts/regress-report-open.js`: 0 failures. Python parse check on
  `proofs/analysis/void-reconcile.py` and `scripts/narrated-cut.py`: ok. `bash -n` on the 3
  shell scripts: ok.
- `git diff 158dfa4` (the V0.4 program commit) to the FSS-02 tree shows no change in
  `programs/`, `fixtures/`, `Anchor.toml`, Cargo files or `proofs/lib/`. The only change under
  `proofs/` is a two-line **comment** in `proofs/integrated/script-i.js` (25eec59). Program
  IDs and fixture hashes match the README; fixture hashes were re-verified at each validator
  start. No economic rule changed.

## Secrets and sensitive disclosure
- No credentials, wallet secrets or private keys are tracked. Every `secretKey` reference writes
  disposable localnet keys to the git-ignored `keys/` directory.
- Media metadata contains only encoder tags.
- Console logs contain local paths (`/home/user/...`), as earlier evidence logs do.

## Demo review (`media/archive/fss-02/worldkeepers-demo.mp4`, 114.4 s)
| Check | Finding |
|---|---|
| Opening hook | Title card, then a "time skipped" card, then the mission briefing at about 0:05. The product is on screen from 0:05 on |
| Product visibility | Real UI throughout; the recorder's pointer and highlight ring show where to look |
| Captions at normal speed | Mostly readable. Too fast: "Three tools…" (about 4.7 words/s), "Every day is a transaction…" (about 5.7), insurance settlement (about 5), "Closing the season…" (about 6.7). "Insure 25" is on screen for under 1 s. The end card (7 s for about 65 words) is too short to read |
| Chronology | Coherent: plan → day 2 → day 3 blackout → settlement → report. Every cut is marked with the real time removed |
| Settlement evidence | Visible: insurance 25 → 50.00, hedge 15 → 30.83, repairs 71.88 paid on-chain, 28.46 left |
| Five-strategy comparison | Visible from 1:42 and stays open (it is the bug fixed in `5f4cd5f`) |
| Pacing | A dead wait at 1:18–1:21 (transaction confirmation) |
| Copy | The footage shows the earlier briefing line "Nobody can see the days in advance", now changed to "You cannot see…". Disclosed |
| Transient text | A "(not credited) 15.83" ledger line appears for a moment at about 1:22, while the hedge is being brought home, before the credit lands |
| Encoding | H.264 High, yuv420p, 1920×1080, 30 fps, `faststart`, **no audio track**. Decodes with no errors |

**Narrated variant** (`media/archive/fss-02/worldkeepers-demo-narrated.mp4`, 119.7 s; the original file is
byte-unchanged). It holds the four fastest captions longer, trims the four dead waits, uses a
12 s end card and adds a locally synthesized voice (Festival, CMU ARCTIC "slt"). Integrated
loudness is −16.1 LUFS. H.264 + AAC mono 48 kHz. **Not reviewed by ear.** No footage was
regenerated. Details and the synchronized script are in `docs/DEMO_STORYBOARD.md`.

## Human validation
**0 human playtests completed.** The protocol is in `docs/PLAYTEST_PROTOCOL.md`. Every season
in this repository was played by scripts.

## License
**Unchanged: no license applied.** Apache-2.0 is prepared (`docs/LICENSE_PROPOSAL.md`) and
awaits approval by both co-owners and confirmation of contributor rights.
