# Worldkeepers

**Keep a city's lights on through a season you cannot see ahead.**

Halden needs power for eight days. One of three possible seasons (mild, an early heat wave or a
late surge) is sealed on-chain before you act, and its days are revealed one at a time. You have
100 credits and three tools, each with its own job:

| Tool | What it does | On-chain |
|---|---|---|
| **Grid** | Prevents blackouts, but only from the day after you build | session treasury buys capacity priced in the world index |
| **Insurance** | Pays out if a heat wave arrives by day 5; the payout funds repairs | a pm-AMM (PREDICT) bet vault that only the world can resolve, from its own revealed days |
| **Price hedge** | Gains when energy and materials prices rise, so it can offset some or all of what higher prices add to building and repairs. How much depends on its size and timing: it is not a matched hedge | a Percolator perpetual whose mark only the world can move, to its latest verified index |

Every day whose demand exceeds the grid in service is a blackout. Closing the season charges
the repair bill to your treasury on-chain. If the treasury cannot pay, the city stays dark.
The season report shows what each decision did.

V0.4 is a **local prototype**: it runs on a local Solana validator with test tokens and disposable
keys. The market maker, the underwriter and the keeper are scripted accounts, **not users**.
No devnet or mainnet transaction has been made, and no hosted playtest is live.

- Demo video, narrated (118.6 s, real product footage, synthesized voice): [`media/worldkeepers-demo-narrated.mp4`](media/worldkeepers-demo-narrated.mp4). Silent captioned cut: [`media/worldkeepers-demo.mp4`](media/worldkeepers-demo.mp4). Played by an automated recorder script on localnet, not a human. The FSS-02 cuts are archived in [`media/archive/fss-02/`](media/archive/fss-02/)
- How it works: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Why pm-AMM (PREDICT bounty): [`docs/PREDICT_BOUNTY.md`](docs/PREDICT_BOUNTY.md)
- Submission pack (evidence, limits, licensing): [`docs/SUBMISSION.md`](docs/SUBMISSION.md)
- Demo storyboard: [`docs/DEMO_STORYBOARD.md`](docs/DEMO_STORYBOARD.md)
- Devnet readiness (plan only): [`docs/DEVNET_PLAN.md`](docs/DEVNET_PLAN.md)
- Human playtest protocol: [`docs/PLAYTEST_PROTOCOL.md`](docs/PLAYTEST_PROTOCOL.md)
- Verification of this build: [`evidence/v0.4/VERIFICATION.md`](evidence/v0.4/VERIFICATION.md)
- Product experience audit and redesign (FSS-03): [`docs/UX_AUDIT.md`](docs/UX_AUDIT.md)
- Hosted playtest package (not deployed; includes the OptiPlex/WSL2 plan): [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)

![Halden on a blackout day, final interface](evidence/v0.4/fss-04/screens/05-blackout-1280-fold.jpg)

## Play a season (local)
Build once (see "Reproduce" below), then:
```bash
scripts/localnet.sh start          # verifies fixture hashes, loads the four programs
node app/server.js                 # http://127.0.0.1:5180 (binds to localhost only)
```
Open the page and press **Start a season**. Setup takes about a minute. The card under the city
always says what to do next, and its button does it (on a phone, the button sits in the bottom
dock, next to the Build / Insure / Hedge tabs):

1. **Plan** (about 3 minutes): insure against the heat wave or bet against it, open a price
   hedge, and build grid units.
2. **Season**: one day is revealed every 30 seconds. The forecast rules out seasons that no
   longer fit. Units you build now protect from the next day.
3. **Settle**: the world settles the insurance from its own days. Close your hedge, bring its
   credits home, then pay repairs to close the season.
4. **Report**: the outcome of each tool, the sealed season revealed, and five reference
   strategies from the integrated test.

The season is random. For testing, `WK_SCENARIO=heatwave|mild|lateSurge` fixes it, and
`WK_TICK_SECS` changes the day length. `node scripts/playtest.js <outDir>` plays a whole season
through the browser and captures desktop and phone screenshots (`WK_DRIVE=phone` plays it on the
phone layout). `node scripts/capture-phases.js <outDir>` captures every phase at five widths
while a season is played. `WK_HOSTED=1` turns on the invite-only hosted mode described in
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md); `node scripts/hosted-check.js <dir>` checks its
security controls.

## Layout
| Path | What |
|---|---|
| `programs/worldkeepers/src/lib.rs` | world state: immutable rules, Merkle tick verification, ordered reveals, predicate resolution through a PDA CPI, liveness failure |
| `programs/worldkeepers/src/treasury.rs` | session treasury: event leg, idempotent measured settlement or never-launch refund, per-tick infrastructure service, executed repair settlement, city report |
| `programs/worldkeepers/src/perp.rs` | Percolator binding, world-driven mark push, session perp leg |
| `fixtures/programs/` | pm-AMM and Metaplex binaries dumped read-only from devnet, the pinned Percolator build, and `SHA256SUMS` |
| `proofs/predict/script-a.js` | PREDICT primitive proof: mint checks, ticks, resolution, YES/NO/void, claims |
| `proofs/session/script-s.js` | event leg plus session treasury plus infrastructure |
| `proofs/perp/` | Percolator primitive proof (Rust) and `wk_perp_tool` (market setup and state reader) |
| `proofs/integrated/script-i.js` | **integrated vertical slice**: both primitives on one world, five sessions |
| `proofs/analysis/void-reconcile.py` | void-scenario balance reconciliation from script A evidence |
| `app/` | local game: `season.js` (world, markets, scripted counterparties and keeper on localnet), `server.js` (localhost API), `public/` (browser UI) |
| `evidence/` | raw run JSON (every tx signature, error, balance), console logs, binary hashes |

## Pinned versions
- Agave / solana-test-validator **3.0.14**, platform-tools **v1.52** (rustc 1.89), Anchor **1.0.1**.
- pm-AMM program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`:
  - Proofs use the **binary dumped from devnet** (sha256 `f8c52a12…3460`).
  - The source build of `d5b407b` is **not** byte-identical to it.
- `@pm-amm/sdk` 0.2.0, `@solana/web3.js` 1.99.0, `@anchor-lang/core` 1.2.2.
- Percolator:
  - `aeyakovenko/percolator-prog@121d73ae`, engine `percolator@7a712baa`.
  - Built from source, sha256 `f6316ec6…8a5a8c`.
  - Unaudited.

## Reproduce (Linux or WSL2 Debian; toolchain under `$WK_ROOT/toolchain`)
```bash
. scripts/env.sh
scripts/build-sbf.sh programs/worldkeepers && mkdir -p target/idl && anchor idl build -p worldkeepers -o target/idl/worldkeepers.json
(cd proofs && npm ci) && (cd proofs/perp && cargo build --release)
scripts/localnet.sh start                       # verifies fixture hashes, loads all four programs
(cd proofs && node predict/script-a.js)         # ~13 min (waits for pm-AMM market and void clocks)
(cd proofs && node session/script-s.js)         # ~7 min
(cd proofs && node integrated/script-i.js)      # ~9 min
```
To run scripts in parallel, give each one its own validator:
`WK_LOCALNET_NAME=x WK_RPC_PORT=28899 scripts/localnet.sh start` with `WK_RPC=http://127.0.0.1:28899`.
Every script refuses non-local RPC and the devnet and mainnet genesis hashes.

## Known limits
- Localnet only. The devnet cluster itself is untested.
- The perp counterparty is a scripted market maker. The PREDICT counterparties are scripted
  accounts. This is not traction.
- Percolator needs a keeper (double-crank liquidation, crank before any action) and per-side
  backing before winners can convert profit.
- In one localnet run, after a session was liquidated, winners could not convert their profit
  into withdrawable credit. This is unresolved and is being followed up privately. The integrated
  slice margins its losing short so that it is not liquidated. The game shows any such profit
  as "not credited" rather than counting it. That reports the problem; it does not fix it.
- A pm-AMM void leaves single-side outside traders unable to claim. See
  `evidence/predict-script-a/void-reconciliation.json`.
- pm-AMM refuses to launch a bet vault with less than 5 minutes of market left. A world must
  launch promptly after the commit window. Otherwise its stakes go through `refund_event_leg`.
- The game is single-player: one human session against scripted counterparties on one
  machine. It is not multiplayer and has no wallet integration.
- V0.3 evidence (`evidence/*` before V0.4) was produced by binary `v0.3c-83e3cd5d`. That version
  priced the season against the final peak only, which let a player build capacity after the
  peak was revealed. V0.4 changes this rule. See `evidence/v0.4/`.

## Licensing
- Third-party binaries and their licenses are listed in `THIRD_PARTY_NOTICES.md`, with full texts in `licenses/`.
- The license for the Worldkeepers source has not been chosen yet. Apache-2.0 is proposed, pending co-owner approval: see `docs/LICENSE_PROPOSAL.md`.
