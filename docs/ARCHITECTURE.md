# Architecture

Worldkeepers is one Anchor program, `programs/worldkeepers`, plus a local game server and UI
(`app/`). The program composes two third-party primitives that already exist as Solana programs:
- **pm-AMM** (PREDICT) bet vaults, for conditional event protection;
- **Percolator**, a perpetual engine, for continuous exposure.

Both are driven by one canonical world state.

```
            sealed season (Merkle root, committed at create_world)
                                   │ reveal_tick (proof checked, in order, on schedule)
                                   ▼
   ┌──────────────────────── World (PDA) ────────────────────────┐
   │ rules · revealed_count · demands[i] · indices_e6[i] · peak   │
   │ event_status · bound bet vault · bound perp market           │
   └──────┬───────────────────────────┬──────────────────────────┘
          │ resolver PDA (CPI)        │ oracle PDA (CPI)
          ▼                           ▼
   pm-AMM bet vault           Percolator perp market
   resolved only from the     mark pushed only from the latest
   world's own ticks          verified tick index
          ▲                           ▲
          │ commit / claim / refund   │ open / deposit / trade / convert / withdraw
          │ (CPI, session signer)     │ (CPI, session signer)
   ┌──────┴───────────────────────────┴──────────────────────────┐
   │ Session (PDA per world × player) + vault owned by a signer PDA │
   │ budget · available · event leg · perp leg · units_by_reveal    │
   │ repair_cost · repair_paid · city_settled                       │
   └──────────────────────────────┬────────────────────────────────┘
                                  │ build_infrastructure / settle_city
                                  ▼
                     infrastructure sink (world PDA)
```

## World (`lib.rs`)
- `create_world` stores immutable rules: the Merkle root of the season's (demand, index) ticks,
  the start time, the tick interval, the event deadline, the demand threshold and the bounds.
- `reveal_tick` accepts ticks only in order, only once each is eligible by time, and only with a
  valid Merkle proof. It records the demand and the index of every tick.
- `bind_event` binds a pm-AMM bet vault whose resolver is the world's PDA and whose market ends
  after the event deadline.
- `resolve_event` (permissionless) evaluates the predicate "any tick up to the deadline has
  demand ≥ threshold" and resolves the bet vault through the resolver PDA.
- `declare_liveness_failure` freezes a world whose reveals stopped. The event then settles
  through the pm-AMM void path.
- `bind_perp` takes over a Percolator market's oracle and admin roles, which burns the human
  oracle. `push_world_mark` moves the mark only to the latest verified index.

## Session treasury (`treasury.rs`, `perp.rs`)
- One budget funds everything. `available` is the accounted liability to the player.
  External top-ups to the vault are never credited, and are reported as unaccounted.
- **Event leg**:
  - `commit_event` stakes through a CPI from the session signer.
  - `settle_event_leg` claims after resolution.
  - `refund_event_leg` claims pm-AMM's 1:1 refund when the vault can never launch.
  - Each credits the **measured** vault delta exactly once.
- **Perp leg**:
  - `perp_open`, `perp_deposit`, `perp_trade` and `perp_convert_pnl` act on a Percolator
    portfolio owned by the session.
  - `perp_withdraw` returns capital, credited at the measured delta.
  - The player cannot bypass the session to withdraw to their own wallet.
- **Grid**:
  - `build_infrastructure` spends credit at 10 × the latest verified index per unit.
  - It records the number of ticks revealed at build time. A unit serves only later ticks.
  - It is refused after the last tick (`SeasonOver`).
- **Consequence**:
  - `city_outcome` (read-only) evaluates every tick against the capacity in service at that tick.
  - `settle_city` (once, after the full season, with the event leg settled) charges the repair
    bill to accounted credit. The bill is unserved demand × 250 × that tick's index. Whatever
    cannot be paid stays unpaid (`survived = false`).

## Local game (`app/`)
- `season.js` creates a world, a perp market (via `proofs/perp`'s `wk_perp_tool`), a bet vault
  and the player's session on a **local validator**. It then runs the keeper loop: reveal ticks
  on schedule, push the mark, crank and liquidate, launch, resolve and settle the event market.
- The scripted market maker (perp) and underwriter (bet vault) take the other side of the
  player's trades. They are labelled as scripted in the UI and are not counted as players.
- `server.js` binds to 127.0.0.1 and exposes a read model and six actions:
  - `commit`, `perp`, `close`, `collect`, `build`;
  - `report`, which runs `settle_city` and then `city_outcome`.
- `public/` renders only what the server reads from chain state. The "without your grid"
  comparison in the report is arithmetic over the revealed ticks, and is labelled as such.

## Evidence
`proofs/` holds three scripted proofs:
- `predict/script-a.js`: the pm-AMM primitive;
- `session/script-s.js`: the session treasury;
- `integrated/script-i.js`: both primitives on one world, five sessions.

Each writes a JSON record of every signature, balance and check to `evidence/`.
`scripts/playtest.js` plays one season through the browser UI.
