# V0.4 product verification (2026-12-07)

All runs used the verified V0.4 program binary (sha256 `8a1fc5c46e2c…9d9df599`) on a local
validator with test tokens. Seasons were played through the browser UI by
`scripts/playtest.js`, an automated player (Playwright, Chromium). These are **not human
testers** and not users. On every screen, desktop (1360 px) and phone (iPhone 13), the playtest
checks that the visible text contains no `NaN`, `undefined`, `Infinity`, `[object` or raw token
atom amounts. It also records page errors.

## Clean checkout
1. `git clone --branch v0.4 https://github.com/Faadil1/worldkeepers.git` at `25eec59`, in an
   empty directory.
2. Followed the README "Reproduce" steps with the pinned toolchain.
3. **The rebuilt `worldkeepers.so` is byte-identical to the verified binary**
   (sha256 `8a1fc5c4…df599`). The rebuilt IDL is identical too.
4. Found one problem: `anchor idl build -o target/idl/…` fails in a fresh clone because the
   directory does not exist. Fixed in the README with `mkdir -p target/idl`.
5. `scripts/localnet.sh start` verified all fixture hashes. Then `node app/server.js`, and a full
   heat-wave season ran from that clone with **0 errors**.

## Seasons played
| Run | Scenario | Player strategy | Outcome on-chain | Record |
|---|---|---|---|---|
| Clean checkout | heat wave | insure 25 · hedge rising prices 40/15 · 3 units, +1 after day 2 | day 3 dark (1.25 vs 1.00 GW); insurance 25 → 50.00; hedge 15 → 30.83; repairs 71.88 paid in full; 28.46 left | `playtest/ui2-season-heatwave-cleancheckout-…` |
| Product pass | heat wave | same | same numbers. This run found the "pay repairs" button bug; the season was finished after the fix | `playtest/ui2-season-heatwave-run-…` |
| Product pass | mild | bet against the heat wave 20 · hedge falling prices 30/15 · 2 units | day 5 dark (0.95 vs 0.90 GW); bet 20 → 40.00; hedge 15 → 19.12; repairs 11.25 paid; 92.87 left | `playtest/ui2-season-mild-run-…` |
| Refund path (**test mode**) | heat wave | insure 25 · hedge 40/15 · 3 units | event market could not launch; **stake refunded 1:1 (25.00, measured)**; repairs 85.83 of 86.25 paid; **city left dark**, standing −0.42 | `playtest/ui2-season-heatwave-refund-testmode-…` |

**Test mode**: with `WK_TEST_UNLAUNCHABLE=1`, the server opens the event market with a duration
that pm-AMM refuses at launch. This forces the real `refund_event_leg` path. The game prints
"TEST MODE" in its chronicle. Players never see this mode.

Every run also checked these, and they held:
- building is refused after the season ends;
- repairs are charged by `settle_city` on-chain;
- the ledger reconciles: starting credits + flows − repairs = credits available.

## Display checks
| Check | Result |
|---|---|
| No NaN / undefined / raw atom amounts, desktop and phone, at all six stages | pass (all four runs) |
| Token units: repairs and flows in credits with 2 decimals | pass |
| Liquidation notes only when the engine, not the player, changed the position | no liquidation occurred in these runs. The guard is in `season.js` (`playerActs`) |
| Refund shown as a refund, not as a payout | pass: "Insurance refund (market never opened) +25.00"; report: "Market never opened: 25.00 refunded" |
| Uncredited hedge profit shown but never counted | pass, **by injected-state render only**. See below |
| "Standing" not presented as profit | fixed in this pass: the report shows "Started with", "Credits left" and "Standing (credits left − unpaid repairs)" |
| Phone layout | pass: single column, readable chart (day numbers), full-width actions |

### Uncredited profit: how it was checked
None of these seasons left profit stuck in the perp engine, and that condition cannot be produced
on demand without a liquidation. So `INJECTED-uncredited-*.png` were made like this:
- take the **real** `/api/state` of the finished mild season;
- inject one change in the browser (`perp.pnl = perp.uncreditedClaim = 6.20`, `perp.capital = 0`).

Results:
- the ledger shows "Hedge profit still held by the engine (not credited) 6.20" in red;
- **credits available are unchanged** (92.87);
- the hedge card and the report say the profit is not counted.

This checks only the display. It does not show the engine condition itself, and it does not fix
the underlying issue (see Known limits in the README).

## Screens (`screens-final/`)
Unless the filename says otherwise, they come from the clean-checkout heat-wave run:
- `0-start`, `1-plan`, `2-planned`, `3-season`, `4-settle`, `5-report`: desktop;
- `1-plan`, `3-season`, `5-report`: phone;
- `mild-…`: the mild season run;
- `refund-testmode-…`: the refund run, in test mode;
- `INJECTED-…`: the display check above. These are not gameplay.

The earlier V0.4 screenshots were removed. They predate the display fixes.

## Demo recording (2026-12-07, submission sprint)
- **Two real heat-wave seasons were recorded** with `scripts/record-demo.js`, from a fresh
  server each time (`WK_SCENARIO=heatwave`, disclosed).
  - Take 1 ran 134.8 s, over the 2-minute target. It was discarded.
  - Take 2 is `media/archive/fss-02/worldkeepers-demo.mp4`: 114.3 s, 0 page errors.
  - Records: `playtest/demo-take1-…` and `playtest/demo-take2-…`. Take 2's shot log is in `media/archive/fss-02/demo-beats.json`.
- **Take 2 outcome on-chain**:
  - day 3 dark;
  - insurance 25 → 50.00;
  - hedge 15 → 30.83;
  - repairs 71.88 paid by `settle_city`;
  - 28.46 left.
  These are the same numbers as the clean-checkout run.
- **Bug found and fixed while recording.** The season report redrew every poll, which closed the
  five-strategy table a player had just opened. It now stays open.

## Final assurance (FSS-02, 2026-12-07)
Scripts A, S and I were rerun fresh (39/39, 31/31, 42/42; one earlier script I attempt under
parallel load failed and is recorded). The report-table fix has a browser regression test.
See [`FSS-02_RECEIPT.md`](FSS-02_RECEIPT.md).

## Experience elevation and hosted rehearsal (FSS-03, 2026-12-07)
- The interface was redesigned. Programs, fixtures, protocol IDs and economic rules are unchanged.
- Six seasons were played through the new interface (heat wave, mild, late surge, refund path
  on a phone, and two over HTTPS in hosted mode), with 0 page errors, each reconciled.
- Hosted mode passed 41/41 security and isolation checks. It is **not deployed**.
- The demo was re-recorded; the FSS-02 cut is archived in `media/archive/fss-02/`.

See [`FSS-03_RECEIPT.md`](FSS-03_RECEIPT.md).

## Live deployment attempt, polish and narration (FSS-04, 2026-12-07)
- **Not deployed.** The proposed host, the owner's OptiPlex, was not reachable from the build
  session.
- Two deployment-package defects were found by running it, and fixed:
  - the validator flag that stopped it starting;
  - the missing `WK_ROOT`.
  The hosted validator now serves the byte-identical verified build. Hosted checks passed
  41/41 again.
- Five small visual fixes. A narrated 118.6 s cut was made from the FSS-03 footage.

- **Deployment blocker correction:**
  - the V0.4 IDL is now committed and checksummed in `binaries/` (recovered from the verified
    build, and regenerated byte-identical);
  - it loads without Anchor;
  - Rust 1.99.0 is pinned for `wk_perp_tool`;
  - a clean clone without `target/` played a full season, settled on-chain, with no errors.

See [`FSS-04_RECEIPT.md`](FSS-04_RECEIPT.md), section 6.
