# Worldkeepers — V0.4 localnet prototype

A playable strategic world in which a city must keep its lights on through a season. One
canonical world state (Merkle-committed ticks, revealed in order) drives:

- **Conditional event protection**: a pm-AMM (PREDICT) Bet Vault v2 that only the world's
  resolver PDA can resolve, from the world's own revealed demand predicate.
- **Continuous exposure**: a Percolator perpetual whose mark only the world's oracle PDA can
  push, and only from the latest verified tick index. The human oracle and asset-admin roles
  are handed over and burned at bind time.
- **Consequences**: each player's session treasury funds both legs from one budget. It credits
  only measured, settled token deltas, and buys grid capacity priced in the same world index.
  A grid unit serves only the ticks revealed **after** it is built. Every tick whose demand
  exceeds the capacity in service is a blackout, and its repair bill (priced in that tick's
  index) is charged to the treasury on-chain by `settle_city`. Grid units prevent damage,
  event protection pays a fixed amount for a discrete event, and a long index position hedges
  what building and repairs cost.

Everything here runs on a local validator with disposable keys. All accounts in the proofs are
scripted test identities, **not users**. No devnet or mainnet transactions are made.

## Play a season (local)
```bash
scripts/localnet.sh start          # after the build steps in "Reproduce" below
node app/server.js                 # http://127.0.0.1:5180 (binds to localhost only)
```
Open the page and press **New season**. Setup takes about a minute. Then:

1. **Before the season** (about 3 minutes): commit heat-wave protection (YES or NO), open a long
   or short on the city index, and build grid units ahead of the heat.
2. **During the season**: eight ticks are revealed, one every 30 seconds. Each verified tick
   moves the perp mark. Units you build serve from the next tick on. The chart shows demand
   against the capacity you had in service, and the repairs each blackout will cost.
3. **After the last tick**: the world resolves the event market from its own ticks. Close your
   perp, collect it to the treasury, then **close the season**: repairs are paid on-chain, and
   a city whose treasury cannot cover them stays dark.

The scenario (heat wave, mild or late surge) is chosen at random and stays hidden until the
report. The market maker, the underwriter that takes the other side of your protection, and
the keeper are scripted accounts. The server holds a disposable localnet key for you.
`WK_TICK_SECS` changes the tick length.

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
scripts/build-sbf.sh programs/worldkeepers && anchor idl build -p worldkeepers -o target/idl/worldkeepers.json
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
- The license for the Worldkeepers source in this repository has not been chosen yet.
