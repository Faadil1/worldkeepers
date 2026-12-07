# Worldkeepers: submission pack

Solana Perps and Prediction Markets Hackathon · PREDICT Spark bounty · deadline 2026-12-08, 4 PM ET

## Title and tagline
**Worldkeepers: playable risk intelligence.**
*Keep a city's lights on through a season you cannot see ahead.*

## Short description (≈50 words)
Worldkeepers is a strategy game about deciding under uncertainty. A city's eight-day season is
sealed on-chain and revealed one day at a time. You build grid capacity, insure against a heat
wave with a pm-AMM prediction market, and hedge energy prices with a Percolator perpetual.
Blackout repairs are then charged to your treasury on-chain.

## Long description
**The experience.** Halden needs power for eight days. One of three possible seasons (mild, an
early heat wave or a late surge) is sealed before you act. You have 100 credits and three tools,
and each does a different job:
- **Grid units** prevent blackouts, but only from the day after you build them.
- **Insurance** pays out if a heat wave arrives by day 5. It pays after the damage; it cannot
  keep the lights on.
- **A price hedge** follows the energy and materials index that sets what building and repairs
  cost, heat wave or not.

As the days are revealed, a forecast rules out the seasons that no longer fit. Waiting tells you
more, but by then building is too late and the insurance window has closed. Every day that needs
more power than your grid delivers is a blackout. When the season closes, its repair bill is
charged to your treasury on-chain. A treasury that cannot pay leaves the city dark. The report
then shows what each decision did, and which season it really was.

**Why it matters: playable risk intelligence.** Three kinds of protection are easy to
confuse: preventing damage (capacity), getting paid when a discrete event happens (insurance),
and being exposed to a moving price (a hedge). Worldkeepers lets you *feel* the
difference, because each tool fails in a different way when used for the wrong job, and the
consequences are executed rather than narrated.

**Why on-chain.**
- **Sealed season.** It is a Merkle commitment. Each day is accepted only in order, on
  schedule and with a valid proof, so once the root is on-chain nobody, including the world's
  author, can change the season. The commitment is **binding, not secret**: the author (in this
  prototype, the local server that creates the world) knows the season. Hiding it from the
  author would need a different design, such as a commit-reveal between parties or verifiable randomness.
- **Insurance.** The insurance market can be resolved **only by the world itself**, from its own
  revealed days.
- **Price hedge.** The perpetual's mark can be moved **only by the world**, to its latest
  verified index. The human oracle role is burned.
- **Treasury.** One session treasury funds everything. It credits only **measured, settled**
  token transfers.
- **Repairs.** They are a transaction (`settle_city`), not a score.

## Target users and adoption hypothesis
**Who it is for, first:**
1. **Crypto-curious players and hackathon judges** who have heard of perps and prediction
   markets but never felt the difference between them. One 10-minute season shows it.
2. **Educators and teams who manage physical risk** (energy, logistics, agriculture): a short,
   replayable exercise in prevention versus insurance versus price exposure.
3. **Protocol teams** (pm-AMM, Percolator) looking for a non-financial front end that puts real
   positions in front of new people.

**Hypothesis, not evidence.** We believe a game that makes the consequences of a bad hedge
visible will teach risk instruments better than an explainer, and that seasons played in
shared worlds can give one-off event markets real counterparties. **This is untested.** No
human has completed a playtest yet (0 completed; protocol ready in
[`PLAYTEST_PROTOCOL.md`](PLAYTEST_PROTOCOL.md)). There are no users. The first test of the
hypothesis is the two-person playtest, then a shared-world pilot on devnet.

## Why Solana is structurally necessary
These are properties the design relies on, not branding:
- **Both primitives already live on Solana as programs we can compose.** pm-AMM Bet Vault v2
  and Percolator are deployed programs. Worldkeepers drives both by CPI from one transaction
  without modifying either. Building the same game elsewhere would mean re-implementing or
  porting one of them.
- **Program-derived signers.** The world resolves the event market and moves the perp mark
  through its own PDAs. No key held by a person can do either. This is what makes "only the
  world decides" checkable.
- **Many small transactions per season.** A season needs one reveal per day, cranks, trades
  and settlements for every player: many transactions per player. That is practical only
  with low fees and fast confirmation.
- **Atomic composition.** A perp deposit and its credit check, or a settlement and its
  measured token delta, happen in one transaction. Either both apply or neither does.

What this does **not** claim: that no other chain could host a version of the game. It claims
that this design, built from two existing programs and PDA-only authority, depends on Solana.

## Main-track positioning (perps + prediction markets)
Worldkeepers composes **both** primitives on **one canonical world state**, each for the job it
fits:
- an **event** with a deadline goes to the prediction market;
- a **continuously moving price** goes to the perpetual.

Neither can stand in for the other. The integrated test makes the difference measurable. Five
scripted cities with the same grid took the same blackout. Only the city that used both tools
repaired everything; the city that bet against both was left darkest (script I, 42/42 checks).

## PREDICT bounty
See [`PREDICT_BOUNTY.md`](PREDICT_BOUNTY.md).

In short: a world is a one-off question whose answer arrives in public, day by day. pm-AMM's
Bet Vault v2 serves it in three steps:
1. It starts as a stake-priced commit, so the question needs no market maker and no subsidy.
2. It turns the pot into an AMM whose liquidity is designed to shrink toward expiry.
3. It accepts the world's PDA as its only resolver.

The document compares this with order books, LMSR, constant-product AMMs and parimutuel pools.
It separates what we verified (script A, 39/39) from what the pm-AMM docs state.

## Demo video and thumbnail
- **Video (primary):** [`media/worldkeepers-demo.mp4`](https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo.mp4)
  (1920×1080, 114 s, no audio, captions). It is cut from one real heat-wave season played in the
  running product on a local validator. **The season was played by an automated recorder
  script (`scripts/record-demo.js`, Playwright), not by a human.** The heat-wave season was
  selected in advance with `WK_SCENARIO=heatwave`. The cut list is in
  [`DEMO_STORYBOARD.md`](DEMO_STORYBOARD.md) and the shot log in `media/demo-beats.json`.
- **Video (narrated variant):** [`media/worldkeepers-demo-narrated.mp4`](https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo-narrated.mp4)
  (119.7 s). The same recorded frames, with a few holds and trims and a locally synthesized
  voice. Every edit is listed in the storyboard. Not yet reviewed by ear.
- **Thumbnail:** `media/thumbnail.png`. A real frame from the demo recording: the city and the
  season chart at day 3, with the red blackout bar (−71.9). The recorder's highlight ring is
  visible around the chart, and the title text is overlaid on the left.
- **Disclosures, in the video's end card and here:**
  - local validator, test tokens;
  - the heat-wave season was **chosen in advance** for the demo (normally random);
  - market maker, underwriter and keeper are scripted;
  - waiting time is cut, and cards show how much;
  - captions, the pointer and the highlight ring were added;
  - the briefing in the footage says "Nobody can see the days in advance"; the product now
    says "You cannot see the days in advance", since the author knows the season;
  - the five-strategy table comes from a scripted test.

## Three strongest screenshots
1. `evidence/v0.4/screens-final/5-report-desktop.png`: the season report. Every decision's
   outcome, the sealed season revealed, and the repairs paid on-chain.
2. `evidence/v0.4/screens-final/3-season-desktop.png`: mid-season. A blackout on day 3, the
   forecast narrowed to one season, and repairs owed in the treasury.
3. `evidence/v0.4/screens-final/1-plan-desktop.png`: the first screen. The mission, the three
   tools and the sealed forecast.

## Architecture summary
See [`ARCHITECTURE.md`](ARCHITECTURE.md).
- One Anchor program holds the **world** (sealed ticks, ordered reveals, resolver and oracle
  PDAs) and each player's **session treasury**.
- It drives two unmodified third-party programs through CPI:
  - **pm-AMM** Bet Vault v2, for the event;
  - **Percolator**, for the price.
- A local Node server runs the keeper, the scripted counterparties and a browser UI that only
  renders chain state.

## Links
All links point at the `v0.4` branch of the public repository.
| What | Link |
|---|---|
| Repository | https://github.com/Faadil1/worldkeepers/tree/v0.4 |
| Pull request (V0.4, open, not merged) | https://github.com/Faadil1/worldkeepers/pull/1 |
| Demo video | https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo.mp4 |
| Demo video, narrated | https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo-narrated.mp4 |
| Thumbnail | https://github.com/Faadil1/worldkeepers/blob/v0.4/media/thumbnail.png |
| Architecture | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/ARCHITECTURE.md |
| PREDICT bounty | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/PREDICT_BOUNTY.md |
| Product verification | https://github.com/Faadil1/worldkeepers/blob/v0.4/evidence/v0.4/VERIFICATION.md |
| Final assurance receipt (FSS-02) | https://github.com/Faadil1/worldkeepers/blob/v0.4/evidence/v0.4/FSS-02_RECEIPT.md |
| Demo storyboard and voice-over script | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/DEMO_STORYBOARD.md |

## Evidence
The counts below are from the verified V0.4 runs. On 2026-12-07 (FSS-02) scripts A, S and I
were rerun on the latest commit; exact results are in
[`evidence/v0.4/FSS-02_RECEIPT.md`](../evidence/v0.4/FSS-02_RECEIPT.md).

| Claim | Evidence |
|---|---|
| The pm-AMM event leg is resolved only by the world. Winners are paid. A void refunds committers (single-side outside traders get nothing); a never-launched market refunds 1:1. | Script A 39/39, `evidence/v0.4/predict-script-a/` |
| The treasury credits only measured flows. Units serve only later days. Repairs execute on-chain. | Script S 31/31, `evidence/v0.4/session-script-s/` |
| Both primitives work on one world with five sessions, and the strategies separate as reported | Script I 42/42, `evidence/v0.4/integrated-script-i/` |
| A full season plays through the browser UI, on desktop and phone, with honest numbers | Automated browser playtests, `evidence/v0.4/VERIFICATION.md` |
| A clean clone rebuilds the verified binary byte for byte | sha256 `8a1fc5c4…df599`, `evidence/v0.4/VERIFICATION.md` |

There are no users, traction, volume or fees to report. Every account is a scripted test
identity on a local validator.

## Limitations
- **Localnet only.** Nothing is deployed to devnet; see [`DEVNET_PLAN.md`](DEVNET_PLAN.md).
- **Single-player against scripts.** One human per local server. The market maker, underwriter
  and keeper are scripted. No wallet integration.
- **No live trading in the game.** The game's insurance is the committed stake. Live trading
  on the launched pm-AMM market was exercised only by scripted traders in script A.
- **Unaudited.** Worldkeepers has had no security review. Percolator is experimental and
  unaudited, by its authors' own description.
- **Unconvertible profit after a liquidation.** In one localnet run, after a liquidation,
  winners could not convert their profit. This is unresolved. The game shows such profit as
  "not credited" and never counts it; that reports the problem, it does not fix it.
- **The hedge is not a matched hedge.** It offsets some or all of what higher prices add,
  depending on its size and timing. In the demo season, prices added about 9.88 to repairs and
  building, and the hedge returned +15.83.
- **Slow season.** A season takes about 10 minutes, mostly pm-AMM's minimum market duration.
- **Three fixed season shapes.** The forecast shows all three, so after two or three days a
  player can usually tell which one it is. This is by design: it teaches that information comes
  too late to act on.

## Post-hackathon vision
1. **Shared worlds.**
   - Many players in the same season.
   - The insurance market's other side and the perp's counterparties become real players
     instead of scripts.
   - The launched pm-AMM market becomes tradable in-game.
2. **Wallets and devnet.**
   - Wallet sign-in.
   - A devnet season, after a security review and the steps in `DEVNET_PLAN.md`.
3. **World authoring.**
   - The same three-tool structure fits droughts and harvests, shipping delays and
     floods: anything with discrete events, a moving price and capacity that takes time to
     build.
4. **Risk literacy.**
   - Seasons as short exercises for teams who manage physical risk.
   - The report shows whether a decision was a prevention, an insurance or an exposure
     problem.

## Team and contributors
*To be completed by the owners before submission.*
| Name | Role | Contact / handle |
|---|---|---|
| *[Co-owner 1]* | *[role]* | *[handle]* |
| *[Co-owner 2]* | *[role]* | *[handle]* |

**AI assistance.** Much of the code, documentation and the demo recording were produced with
Claude Code (Anthropic), under the owners' direction. The commit history shows this
(`Co-Authored-By` lines). Third-party programs (pm-AMM, Percolator, Metaplex Token Metadata)
are used unmodified, under their own licenses; see `THIRD_PARTY_NOTICES.md`.

## Final submission checklist
| Item | Status |
|---|---|
| Public repository, V0.4 branch with verification | done (PR #1, awaiting owner approval to merge) |
| Title, tagline, short and long descriptions | done (this file) |
| Main-track positioning; PREDICT bounty explanation | done |
| Demo video (90–120 s) from the real product, with disclosures | done: `media/worldkeepers-demo.mp4` (114 s) |
| Narrated variant | done: `media/worldkeepers-demo-narrated.mp4` (119.7 s). **Owner to listen** before choosing it |
| Thumbnail from real footage | done: `media/thumbnail.png` |
| Three screenshots | done (listed above) |
| Architecture, evidence, limitations, vision | done |
| Source license | **pending co-owner approval**: see [`LICENSE_PROPOSAL.md`](LICENSE_PROPOSAL.md) |
| Human playtests | **0 completed.** Protocol ready in [`PLAYTEST_PROTOCOL.md`](PLAYTEST_PROTOCOL.md) |
| Merge PR #1 to `main` | **pending owner approval** |
| Voice-over script | done: synchronized table in [`DEMO_STORYBOARD.md`](DEMO_STORYBOARD.md) |
| Team and contributor names | **owner action** (placeholders above) |
| Choose primary video (silent or narrated) | **owner action** |
| Submit on the hackathon platform (form, links, team) | **owner action** |
