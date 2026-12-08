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
**The experience.** Halden needs power for eight days. A season drawn from three public climate
families (mild, an early heat wave or a late surge, each with bounded random variation) is sealed
before you act. You have 100 credits and three tools,
and each does a different job:
- **Grid units** prevent blackouts, but only from the day after you build them.
- **Insurance** pays out if a heat wave arrives by day 5. It pays after the damage; it cannot
  keep the lights on.
- **A price hedge** follows the energy and materials index that sets what building and repairs
  cost, heat wave or not.

As the days are revealed, a published outlook (likely ranges and the odds of heat, computed from the
public model, never from the sealed season) narrows. Waiting tells you more, but by then building
costs more, the insurance window has closed and hedges can only be reduced. Every day that needs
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
- **Both primitives exist as Solana programs we can compose, unmodified.** pm-AMM (Bet Vault
  v2) is deployed on devnet; we run its byte-identical binary on a local validator. Percolator
  is open source; we build it at a pinned commit and load it locally under its placeholder
  program ID (it is not a deployed program we call). Worldkeepers calls each one by CPI from
  its own instructions. Building the same game elsewhere would mean re-implementing or porting
  one of them.
- **Program-derived signers.** The world resolves the event market and moves the perp mark
  through its own PDAs. No key held by a person can do either. This is what makes "only the
  world decides" checkable.
- **Many small transactions per season.** A season needs one reveal per day, cranks, trades
  and settlements for every player: many transactions per player. That is practical only
  with low fees and fast confirmation.
- **Atomic accounting per instruction.** Inside one Worldkeepers instruction, the CPI into
  pm-AMM or Percolator and the session treasury's accounting either both take effect or both
  revert. Examples: `perp_deposit` checks the session's credit, moves the tokens into
  Percolator and debits the credit; `settle_event_leg` claims from pm-AMM and credits the
  token delta it measures in the session vault. A season as a whole is many separate
  transactions and is not atomic.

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
- **Video, narrated (proposed primary):**
  [`media/worldkeepers-demo-narrated.mp4`](https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo-narrated.mp4)
  (1920×1080, 118.6 s, English narration, captions).
  - It is made from the same frames as the silent cut. 5 s of waiting is trimmed, and the end
    card is extended.
  - The voice is **synthesized locally** (SVOX Pico) and is disclosed on the end card.
  - **Not yet reviewed by ear.** The owner should listen before choosing it.
- **Video, silent with captions:** [`media/worldkeepers-demo.mp4`](https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo.mp4)
  (1920×1080, 121.2 s, no audio). It shows the FSS-03 interface and is cut from one real
  heat-wave season, played in the running product on a local validator.
  - **The season was played by an automated recorder script (`scripts/record-demo.js`,
    Playwright), not by a human.**
  - The heat-wave season was selected in advance with `WK_SCENARIO=heatwave`.
  - The cut list is in [`DEMO_STORYBOARD.md`](DEMO_STORYBOARD.md), and the shot log in
    `media/demo-beats.json`.
  - Both cuts predate four small FSS-04 polish fixes (see [`UX_AUDIT.md`](UX_AUDIT.md)).
- **Archived FSS-02 cut:** `media/archive/fss-02/` holds the earlier interface's video
  (114.4 s), its narrated variant (119.7 s), thumbnail and shot log, unchanged.
- **Thumbnail:** `media/thumbnail.png`. A real frame from the recording: Halden on day 3, the
  blackout, with the recorder's caption. No other overlay.
- **Disclosures, in the video's end card and here:**
  - local validator, test tokens;
  - the heat-wave season was **chosen in advance** for the demo (normally random);
  - market maker, underwriter and keeper are scripted;
  - waiting time is cut, and cards show how much;
  - captions, the pointer and the highlight ring were added;
  - the five-strategy table comes from a scripted test.

## Three strongest screenshots
All are from the final interface (FSS-04), in `evidence/v0.4/fss-04/screens/`.
1. `05-blackout-1280-fold.jpg`: a blackout day. The red sky and banner, the repair bill in the
   HUD, the day strip and the build preview.
2. `09-reported-1280-fold.jpg`: the season report. The city at the end, the headline result, and
   what each decision did.
3. `03-pre-season-390-fold.jpg`: planning on a phone. Treasury, the eight sealed days and the
   action dock on one screen.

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
| Demo video, narrated | https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo-narrated.mp4 |
| Demo video, silent | https://github.com/Faadil1/worldkeepers/blob/v0.4/media/worldkeepers-demo.mp4 |
| Archived FSS-02 demo (and narrated variant) | https://github.com/Faadil1/worldkeepers/tree/v0.4/media/archive/fss-02 |
| Thumbnail | https://github.com/Faadil1/worldkeepers/blob/v0.4/media/thumbnail.png |
| Architecture | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/ARCHITECTURE.md |
| PREDICT bounty | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/PREDICT_BOUNTY.md |
| Product verification | https://github.com/Faadil1/worldkeepers/blob/v0.4/evidence/v0.4/VERIFICATION.md |
| Final assurance receipt (FSS-02) | https://github.com/Faadil1/worldkeepers/blob/v0.4/evidence/v0.4/FSS-02_RECEIPT.md |
| Experience and hosted-rehearsal receipt (FSS-03) | https://github.com/Faadil1/worldkeepers/blob/v0.4/evidence/v0.4/FSS-03_RECEIPT.md |
| Polish, narration and deployment receipt (FSS-04) | https://github.com/Faadil1/worldkeepers/blob/v0.4/evidence/v0.4/FSS-04_RECEIPT.md |
| UX audit | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/UX_AUDIT.md |
| Hosted playtest package (not deployed) | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/DEPLOYMENT.md |
| Public demo runbook (FSS-09, branch `fss-09-public`; not deployed) | https://github.com/Faadil1/worldkeepers/blob/fss-09-public/docs/PUBLIC_DEMO.md |
| Public demo: stable Practice and Replay site | **fill in after Part A of PUBLIC_DEMO.md** (e.g. `https://worldkeepers.pages.dev`) |
| Public demo: Live World (temporary) | **fill in after Part B**; the quick-tunnel URL changes on every restart |
| Demo storyboard and voice-over script | https://github.com/Faadil1/worldkeepers/blob/v0.4/docs/DEMO_STORYBOARD.md |

## Evidence
The counts below are from the verified V0.4 runs. Scripts A, S and I were rerun fresh twice on
2026-12-07, each time with 112/112 on the final attempts:
- FSS-02: in the working tree that became `c4b9960`, with one failed attempt of I recorded. See
  [`evidence/v0.4/FSS-02_RECEIPT.md`](../evidence/v0.4/FSS-02_RECEIPT.md).
- FSS-03: with program and proof code identical to `c4b9960`. See
  [`evidence/v0.4/FSS-03_RECEIPT.md`](../evidence/v0.4/FSS-03_RECEIPT.md).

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
- **Localnet only.** Worldkeepers is not deployed to devnet or mainnet, and no hosted playtest is
  live. The FSS-09 public demo ([`PUBLIC_DEMO.md`](PUBLIC_DEMO.md)) is prepared, not published.
  When it runs:
  - its Live World is one season at a time on the owner's machine, with no uptime guarantee;
  - its Practice and Replay site is static. Every transaction so far ran on a local test validator. The hosted-playtest package in
  [`DEPLOYMENT.md`](DEPLOYMENT.md) also runs a local validator, on the host; see
  [`DEVNET_PLAN.md`](DEVNET_PLAN.md) for devnet.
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
- **Season length.** A season takes about seven minutes (FSS-05 timing: 80 s planning, 40 s days,
  the event market aligned with day 8).
- **Three recognisable families.** Seasons now vary within three public families (FSS-05). After two
  days the family is never more than 90 % certain in our measurement; once a peak is seen (usually
  day 3 to 5) the family is recognisable, but its size and timing still vary. The v0.4 seasons were
  three fixed paths and could be identified early, even from the on-chain `rules_hash`: see
  `evidence/fss-05/redteam/REPRODUCTION.md`.
- **The server draws and knows the season.** There is no VRF and no player-contributed seed.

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
| Demo video (90–120 s) from the real product, with disclosures | done: `media/worldkeepers-demo.mp4` (121.2 s, FSS-03 interface) |
| FSS-02 demo and narrated variant | archived unchanged in `media/archive/fss-02/` |
| Thumbnail from real footage | done: `media/thumbnail.png` |
| Three screenshots | done (listed above) |
| Architecture, evidence, limitations, vision | done |
| Source license | **pending co-owner approval**: see [`LICENSE_PROPOSAL.md`](LICENSE_PROPOSAL.md) |
| Human playtests | **2, both by the owner: FSS-05 (too hard for a first-time player) and FSS-06 (clearer, still read like a financial simulator). FSS-07 responds; FSS-08 adds the responsive and accessibility pass (automated and keyboard checks only, no screen-reader user).** No external tester yet. Protocol ready in [`PLAYTEST_PROTOCOL.md`](PLAYTEST_PROTOCOL.md) |
| Merge PR #1 to `main` | **pending owner approval** |
| Voice-over script | done: synchronized table in [`DEMO_STORYBOARD.md`](DEMO_STORYBOARD.md) |
| Team and contributor names | **owner action** (placeholders above) |
| Narrated video from the FSS-03 footage | done: `media/worldkeepers-demo-narrated.mp4` (118.6 s). **Owner to listen** |
| Choose primary video (narrated or silent) | **owner action** |
| Hosted playtest (HTTPS, invited testers) | **not deployed**: the OptiPlex plan is ready; the machine was not reachable from the build session ([`DEPLOYMENT.md`](DEPLOYMENT.md)) |
| Public demo for judges (no account) | **prepared, not deployed** ([`PUBLIC_DEMO.md`](PUBLIC_DEMO.md)). Owner steps, in order: (1) publish the static site (Part A, free Cloudflare account); (2) on the OptiPlex, run the security gate and `public-up.sh` (Part B); (3) run the phone-on-cellular checks (B6); (4) only then put both URLs in the form. If (2) or (3) cannot pass in time, submit the static site URL alone and keep the invite-only hosted mode as a labelled secondary option |
| Share with outside testers (e.g. Benita) | **owner review first** |
| Submit on the hackathon platform (form, links, team) | **owner action** |
