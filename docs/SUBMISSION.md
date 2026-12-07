# Worldkeepers: submission pack (V0.4)

## One line
Keep a city's lights on through a season you cannot see ahead. Build, insure, hedge, and live
with the consequences, all settled on-chain.

## What the player does
Halden needs power for eight days. One of three possible seasons (mild, early heat wave,
late surge) is sealed on-chain before play. Its days are revealed one at a time, each checked
against the seal. The player has 100 credits and three tools, each with a different job:

| Tool | What it does | What it cannot do |
|---|---|---|
| **Grid** (build units) | Prevents blackouts from the next day on | Help a day already revealed |
| **Insurance** (prediction market) | Pays out if a heat wave arrives by day 5, and funds repairs | Keep the lights on |
| **Price hedge** (perpetual) | Gains when energy and materials prices rise, offsetting what repairs and building cost | Pay for a heat wave as such: it follows prices, not demand |

Every day whose demand exceeds the grid in service is a blackout. When the season closes, its
repair bill, priced at that day's index, is charged to the treasury on-chain. A treasury that
cannot pay leaves the city dark. The final report shows what each decision did, which season it
really was, and how five reference strategies fared on the same kind of season.

## Why two financial primitives
- An **event** (did demand cross 1.0 GW by day 5?) is a yes/no fact with a deadline. A
  prediction-market bet vault fits it exactly: a fixed payout if it happens, nothing if not.
- A **price** (the energy and materials index) moves every day and affects every cost. A
  perpetual fits it: continuous exposure that can be opened, sized and closed at any time.
- Only the world itself can resolve the event market, and only from its own revealed days. Only
  the world can move the perp's mark, and only to the latest verified index. Neither has a
  human oracle.

## Architecture
See `docs/ARCHITECTURE.md`. In short:
- **One Anchor program.** It holds the world (sealed ticks, ordered reveals, resolver and oracle
  PDAs) and the per-player session treasury.
- **Two primitives, via CPI.** It drives pm-AMM bet vaults and a Percolator perpetual market,
  both unmodified binaries.
- **Local game.** `app/` runs the keeper, the scripted counterparties and the browser UI on a
  local validator.

## Evidence (what is proven, and how)
| Claim | Evidence |
|---|---|
| The pm-AMM primitive works on the fixture binary (resolve YES/NO, void, claims) | Script A 39/39 checks, `evidence/v0.4/predict-script-a/` |
| The session treasury credits only measured, settled flows; units serve only later days; repairs execute | Script S 31/31, `evidence/v0.4/session-script-s/` |
| Both primitives work on one world with five sessions; the five strategies compare as in the report | Script I 42/42, `evidence/v0.4/integrated-script-i/` |
| A full season plays through the browser UI on desktop and phone, with honest numbers (automated browser playtests, not human testers) | Playtests and screenshots, `evidence/v0.4/VERIFICATION.md`, `evidence/v0.4/screens-final/` |
| The verified program binary | sha256 `8a1fc5c4…df599`, `evidence/v0.4/binaries/` |

All accounts are scripted test identities on a local validator. Nothing here is user traction.

## Limitations (honest)
- **Localnet only.** Nothing has been deployed to devnet. See `docs/DEVNET_PLAN.md`.
- **Single-player against scripts.** One human per local server; the market maker, underwriter
  and keeper are scripted. No wallet integration.
- **Unaudited.** Worldkeepers has had no security review. Percolator is experimental and
  unaudited by its authors' own description.
- **Unconvertible profit after a liquidation.** In one localnet run, after a liquidation,
  winners could not convert their profit. This is unresolved and followed up privately. The game
  shows such profit as "not credited" and never counts it. That reports the problem; it does
  not fix it.
- **Launch window.** pm-AMM requires at least 5 minutes of market at launch. If the keeper
  misses it, stakes are refunded through `refund_event_leg` (verified in a playtest).
- **Slow season.** A season takes about 10 minutes, mostly waiting on the pm-AMM minimum market
  duration. The demo video cuts the waits and says so.

## Third-party licensing review
| Component | How it is used | License | Status |
|---|---|---|---|
| pm-AMM program (`GV1F…`) | Unmodified binary dumped from devnet, in `fixtures/` | MIT | Notice and full text included |
| Percolator (`percolator-prog@121d73a`) | Built unmodified from source, binary in `fixtures/` | Apache-2.0 | Notice and full text included |
| Metaplex Token Metadata | Unmodified binary in `fixtures/` (needed by pm-AMM) | Metaplex NFT Open Source License 1.0 | Redistribution of the unmodified binary is permitted; text included |
| `@pm-amm/sdk` | npm dependency, not vendored | MIT | OK |
| `@anchor-lang/core`, Anchor | npm/cargo dependency | MIT OR Apache-2.0 | OK |
| `@solana/web3.js`, `bn.js` | npm dependency | MIT | OK |
| `@solana/spl-token` | npm dependency | Apache-2.0 | OK |
| Playwright (scripts only) | Dev tool, not shipped | Apache-2.0 | OK |

No third-party art, fonts, music or game assets are used. The UI is plain HTML, CSS and SVG
with system fonts.

## Source license: recommendation (owner decision)
**Apache-2.0** for the Worldkeepers source. It is compatible with every dependency above. It
matches Percolator's license and includes a patent grant. It is standard for Solana programs.
MIT is an acceptable, simpler alternative. Until you choose, the repository states that no
license has been chosen. Once you approve, add `LICENSE` with the full Apache-2.0 text and
update the README licensing section.

## Remaining submission blockers
See the PR description and `evidence/v0.4/VERIFICATION.md`.
