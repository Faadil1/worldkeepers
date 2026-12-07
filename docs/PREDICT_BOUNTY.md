# Why pm-AMM is structurally central to Worldkeepers (PREDICT Spark bounty)

The labels below say where each claim comes from:
- **[verified]** means it was checked by our own localnet runs on the pm-AMM binary dumped from devnet. The run evidence is cited.
- **[docs]** means it comes from the pm-AMM SDK documentation (`@pm-amm/sdk` 0.2.0, `llms.txt` and the type docs) or the pm-AMM paper. We did not measure it.

We report no traction, volume, fees or users. Every account in our runs is a scripted test identity on localnet.

## The problem Worldkeepers has to solve
The event is "the city needs at least 1.0 GW on any day up to day 5". A sealed world creates
that question for **one season**, reveals the answer publicly **one day at a time**, and then
settles it from the world's own state. The market mechanism therefore has to meet five requirements:
1. **Open with no outside market maker.** Every world creates a fresh, one-off question that is unlikely to attract professional quoting.
2. **Find a starting price from the participants themselves.**
3. **Accept a program as the only resolver.** We want the world's PDA to be the resolver, so that no person or external oracle decides the outcome. Other mechanisms can be built this way too; pm-AMM supports it out of the box.
4. **Keep liquidity providers from being drained as the answer becomes public.** On day 3 of a heat wave, anyone can see the outcome before the market closes. This is about LP losses, not insolvency: a fully collateralized market stays solvent either way.
5. **Fail safely.** If the world stops revealing, or the market never launches, stakes must come back.

## How Worldkeepers uses pm-AMM (Bet Vault v2)
1. **Commit window = planning phase.** Before day 1, each side stakes into a bet vault
   (`bet_commit`). The stakes set the launch odds (`priceBps`). In the game, the player stakes
   and a scripted underwriter takes the other side.
2. **Launch.** After the window, `launch_bet_vault` creates a pm-AMM market. Part of the pot
   becomes its liquidity: `effectiveLpBps = min(lpBps, favourite's share)` [docs]. Anyone can
   trade it until the end (`swap`, 2% fee on the collateral leg) [docs].
3. **Resolution by the world.** The bet vault's `resolver` is set to the world's resolver PDA.
   `resolve_event` in Worldkeepers evaluates the predicate over the world's own verified ticks.
   It then signs the pm-AMM resolution through that PDA. No person can resolve.
4. **Settlement.** `settle_bet_vault` freezes the pot. Winners split it through `claim_bet`;
   outside traders use `claim_winnings`. The session treasury credits the **measured** token
   delta exactly once.
5. **Failure paths.**
   - If the world stops revealing, `void_bet_vault` refunds **committers** pro-rata. Outside traders who
     bought only one side on the launched market get nothing back (see Limits below).
   - If the market never launches, `refund_bet` returns stakes 1:1 (`refund_event_leg`).

### What our runs verified [verified]
Script A passed 39/39 checks on the V0.4 binary (`evidence/v0.4/predict-script-a/`):
- **Resolution.** Only the world can resolve. Direct resolution by the author or a stranger is
  rejected. A vault whose resolver is not the world PDA cannot be bound
  (`BIND.resolver_must_be_world_pda`). Cross-world resolution is refused.
- **Outcomes.** The outcome matches the world predicate in both the YES and the NO world. The
  deadline boundary holds. Double resolution is refused.
- **Claims.** Winners are paid and losers are not, for both committers and outside traders
  who swapped on the launched market. A second claim pays zero.
- **Liveness failure.** Committers (not outside traders) are refunded through the void path. No side wins by
  default.
- **Conservation.** Tokens are conserved, and every market and bet vault covers its remaining
  liabilities.
- **Mints.** A locally created SPL mint works as collateral. Token-2022 and foreign mints are
  refused.

Two further results:
- **Refund path.** Script S (31/31) and a browser season run in test mode both credited a
  1:1 refund through `refund_event_leg` when launch was impossible
  (`evidence/v0.4/VERIFICATION.md`).
- **The integrated slice.** Script I (42/42) runs the event leg next to the Percolator perp on
  one world and five sessions. The YES/NO legs change the cities' repair outcomes in the
  expected order.

### Limits we observed [verified]
- **Launch timing.** pm-AMM refuses to launch with less than 5 minutes of market left
  (`InvalidDuration`). A world must launch promptly, or it falls back to refunds.
- **Void and single-side traders.** After a void, outside traders who hold only one side
  receive nothing (`LIVE.void_single_side_traders_get_nothing`;
  `evidence/predict-script-a/void-reconciliation.json`). Committers are refunded.
- **No in-game trading.** The browser game does not show the launched market's live trading.
  The player's insurance is the committed stake. Outside swaps were exercised only by
  scripted traders in script A.

## Comparison with other mechanisms

| Requirement (what Worldkeepers needs) | Central limit order book | LMSR | Constant-product AMM | Parimutuel pool | pm-AMM Bet Vault v2 |
|---|---|---|---|---|---|
| 1. Open with no market maker | No: an empty book until someone quotes. A one-off world question is unlikely to attract makers | Yes, but the creator must fund a subsidy (bounded loss set by *b*) | Needs LPs to deposit both sides | Yes | Yes: the pot becomes the liquidity [docs; launch verified] |
| 2. Price from participants | Yes, once there are makers | No: the creator picks the start and *b* | The LP's deposit ratio sets it | Only at close: odds are unknown while committing | Yes: launch odds implied by the stakes [docs] |
| 3. Program as sole resolver | Possible, if the venue lets a program settle | Possible in a custom implementation | Possible in a custom implementation | Possible in a custom implementation | Yes: a `resolver` key, set here to the world PDA [verified] |
| 4. LPs not drained as the answer becomes public | Makers must pull quotes in time | The creator's loss is capped at the subsidy | Weak: as the price heads to 0 or 1, LPs lose to informed traders and nothing scales liquidity down near expiry. The pool stays solvent; the loss falls on LPs | No trading after close, so nothing to exploit, but also no price | Liquidity shrinks as `L0·√(T−t)`, designed for uniform loss-versus-rebalancing near expiry [docs, paper; not measured by us] |
| 5. Fail safely | Depends on the venue | Depends on the venue | Depends on the venue | Refund if voided | Void → **committers** refunded pro-rata, single-side outside traders get nothing; never launched → 1:1 refund [verified] |
| Trade or exit mid-season | Yes | Yes | Yes | No | Yes, after launch [docs; swaps verified in script A] |

**Why this matters for Worldkeepers.** A world is a one-off question whose answer arrives in
public, day by day. That combination makes the alternatives a poorer fit:
- order books, which have no makers for a one-off question;
- LMSR, where every world would need a funded subsidy;
- constant-product pools, where LPs lose to informed traders as the days reveal the answer;
- pure parimutuel pools, which give no price and no exit during the season.

Bet Vault v2 starts as a parimutuel commit, so a fresh question needs no market maker and no
subsidy. It then turns that pot into an AMM whose liquidity is designed to shrink as expiry
approaches. Its pluggable resolver lets the world settle the market from its own state, without
a person or external oracle at resolution time. Worldkeepers depends on all three properties.
Without pm-AMM, we would have to build or adapt a market whose resolver accepts the world PDA,
and then fund a subsidy or find a market maker for every season.

## What this does not claim
- **Solvency is not the issue.** We do not claim the alternatives are insolvent. The comparison is about
  cold start, price discovery, resolver control and who bears losses.
- **The outcome is not secret from the world's author.** The world's author committed the season and
  knows it. The commitment makes it binding, not secret (see `docs/SUBMISSION.md`).
- We did not measure pm-AMM's loss-versus-rebalancing or LP returns. The time-decaying
  liquidity property is the design stated by the pm-AMM documentation and paper.
- All results are on a local validator with test tokens and scripted accounts. The pm-AMM
  program binary is byte-identical to the devnet deployment as of 2026-12-07
  (`docs/DEVNET_PLAN.md`), but Worldkeepers has not run on devnet.
