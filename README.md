# Worldkeepers

### Playable risk intelligence

**Keep a city's lights on through a season you cannot see ahead.**

Build. Insure. Hedge. Survive.

Worldkeepers is a strategy game that turns prediction markets and perpetuals into tools for managing risk rather than an exercise in trading. You are responsible for Halden, a city facing eight uncertain days. With 100 test credits and three different tools, your decisions determine whether the city can recover when the lights go out.

Built for the **Solana Perps & Prediction Markets Hackathon** · PREDICT pm-AMM × Percolator.

**[Play Worldkeepers now — no account or wallet](https://worldkeepers.pages.dev/)**

[Practice Challenge](https://worldkeepers.pages.dev/practice.html) · [Recorded Season Replay](https://worldkeepers.pages.dev/replay.html) · [Submission pack](docs/SUBMISSION.md) · [Architecture](docs/ARCHITECTURE.md) · [FSS-09 verification](evidence/fss-09/FSS-09_RECEIPT.md) · [PREDICT bounty](docs/PREDICT_BOUNTY.md)

![Worldkeepers FSS-09 — public demo landing screen, captured in the development rehearsal](evidence/fss-09/static/with-live-link/static-start-1366x768.png)

## Judge in 3 minutes

**Worldkeepers is a playable laboratory for an uncertain future.** A city. Eight days. One uncertain future.
You keep Halden's lights on with three different tools: **prevention** (build grid capacity), **event protection**
(heat insurance on a PREDICT pm-AMM Bet Vault) and **price protection** (a Percolator perpetual on the city's power
price). The same committed world resolves the event market and drives the perpetual's price observations, and the
future cannot be substituted after it is committed.

1. **[Play the Practice Challenge](https://worldkeepers.pages.dev/practice.html)** (~1 min): three decisions, immediate consequences, off-chain simulation; no transactions.
2. **[Watch a recorded season](https://worldkeepers.pages.dev/replay.html)** at your own pace: historical localnet evidence, read-only. The [home page](https://worldkeepers.pages.dev/) also offers three untimed interactive lessons, calculated from the frozen public model.
3. **[Play Live World](https://worldkeepers.pages.dev/)** (~7–9 min when available): choose Live World from the home page. No account, invitation, email or wallet. Real transactions on the team's private Solana localnet with test tokens; one live player at a time. If busy or offline, Practice, Learn and Replay remain available. The [older video](media/worldkeepers-demo.mp4) shows FSS-03, not the deployed interface.

4. **What is on-chain:**
   - the world (Merkle root over 8 salted days, public `rules_hash`), each day's reveal with its proof, and the
     event market's resolution by the world's PDA;
   - the perpetual's mark updates from the world's oracle PDA;
   - the session treasury: build, repairs and settlement;
   - all on a **local** Solana validator.
5. **Verify the evidence offline** (seconds, no validator): `node scripts/verify-offline.js`. It checks the binary
   and IDL checksums and recomputes every recorded season's Merkle leaves and root. This is **evidence-file
   integrity, not proof that a transaction landed**: replaying the signatures needs a validator
   ([VERIFICATION](evidence/v0.4/VERIFICATION.md)).
6. **Honest limits:**
   - localnet only, with no real funds or fees and no independently validated adoption;
   - the server draws the season and knows it (no VRF);
   - every counterparty (underwriter, perp market maker, keeper) is a scripted key;
   - the perp risk gate is an application rule, not a protocol rule;
   - two human playtests so far, both by the owner (FSS-05: too hard to understand; FSS-06: clearer, but still read
     like a financial simulator); the FSS-07 polish and the FSS-08 responsive and accessibility pass are not yet
     tested with people, and no screen-reader user has tried the game.
7. **Red-team response:** an independent review found that the v0.4 season was identifiable early (and even from
   its on-chain `rules_hash`), that late perp bets were open, and that insurance was mispriced. Each finding was
   reproduced on chain and then fixed: [`evidence/fss-05/redteam/REPRODUCTION.md`](evidence/fss-05/redteam/REPRODUCTION.md).

No directly comparable implementation (one committed simulated world driving both a prediction-market resolution
and a perpetual's price) was found in the competitor sample we reviewed. Submissions are hidden, so that is
"not found", not "unique".

> **Release status:** FSS-09 (public deployment package: public guest mode, static site, quick-tunnel runbook) on
> branch `fss-09-public`; FSS-08 (`7ebc6cb`, branch `fss-08-responsive`) is its verified fallback, FSS-07 stays on
> `fss-07-polish`, FSS-06 on `fss-06-comprehension`, the verified FSS-05 candidate on
> `fss-05-experience`, and v0.4 remains the protocol fallback. Playable on a local Solana test validator.
> **Public demo: [worldkeepers.pages.dev](https://worldkeepers.pages.dev/).** Published on December 8, 2026: Cloudflare Pages is public at https://worldkeepers.pages.dev/. The owner launched the anonymous Live World on an OptiPlex through Cloudflare Quick Tunnel after the host gate passed (76/76 guest checks, 43/43 invite-only checks; browser checks performed separately in development). The owner's screenshot confirms the Live World link is enabled on Pages. A full independent external-network season and real-device validation remain pending. The initial live window expires December 11, 2026 at 15:53 UTC; the tunnel can change or go offline. Use the stable Pages URL, not the temporary tunnel, as the submission link.
> No devnet or mainnet deployment, no real funds.
> [PR #1](https://github.com/Faadil1/worldkeepers/pull/1) is open for review, not merged.
> Release gates (PASS / FAIL / NOT TESTED per requirement) and validation evidence:
> [`evidence/fss-09/FSS-09_RECEIPT.md`](evidence/fss-09/FSS-09_RECEIPT.md),
> [`evidence/fss-08/FSS-08_RECEIPT.md`](evidence/fss-08/FSS-08_RECEIPT.md),
> [`evidence/fss-07/FSS-07_RECEIPT.md`](evidence/fss-07/FSS-07_RECEIPT.md),
> [`evidence/fss-06/FSS-06_RECEIPT.md`](evidence/fss-06/FSS-06_RECEIPT.md),
> [`evidence/fss-05/FSS-05_RECEIPT.md`](evidence/fss-05/FSS-05_RECEIPT.md). Human playtests: two by the owner
> (FSS-05 and FSS-06). FSS-07 and FSS-08 are not yet tested with people.

## The game

Each season is drawn from three public climate families (mild, early heat wave, late surge), with bounded random variation in timing, peak and prices ([`app/worldgen.js`](app/worldgen.js)). The drawn path is committed on-chain under a salted Merkle root before you act. Days are revealed in order, with proofs checked against that commitment. The player sees only the revealed days and a published outlook: likely ranges and the odds of heat, computed from the public model, never from the drawn season. The server that draws the season does know it. The commitment is binding, not a guarantee of secrecy from the author.

| Tool | Your decision | What happens on-chain |
|---|---|---|
| **Build — Grid capacity** | Spend credits to prevent future blackouts | The session treasury buys capacity at the current world index; new units protect only later days |
| **Insure — Event risk** | Stake on whether demand reaches 1.0 GW by day 5 | A PREDICT pm-AMM Bet Vault v2 resolves from verified world state; winners split the pot |
| **Hedge — Price risk** | Choose exposure to rising or falling energy and materials prices | A Percolator perpetual receives world-driven price updates; settled proceeds return to the treasury |

Insurance cannot prevent a blackout. A hedge follows prices, not the heat-wave outcome, and may gain or lose depending on size, direction and timing. It is not a matched hedge.

If demand exceeds grid capacity, the city suffers a blackout. At the end of the season, repair costs are charged by the on-chain `settle_city` instruction. Unpaid repairs leave the city dark. The final report explains the consequences of each decision.

### A complete season, not just a trading interface

| Live season | Settlement and outcome |
|---|---|
| ![FSS-09 live season on mobile](evidence/fss-09/guest-season/3-season-phone.png) | ![FSS-09 guest season report on mobile](evidence/fss-09/guest-season/5-report-phone.png) |

The redesigned experience includes a mission introduction, reactive city skyline, sealed day tiles, evolving forecast, persistent treasury and city status, action cost previews, mobile action dock, guided settlement, and a dedicated final report. It also handles loading, failed seasons and lost connections without inventing balances.

[See all before/after screens](evidence/v0.4/fss-03/screens/) · [Read the UX audit](docs/UX_AUDIT.md)

## Why both primitives matter

A discrete event and a continuously moving price are different risks. Worldkeepers composes both on one canonical world state and one session treasury.

```mermaid
flowchart TD
    W["Committed world: ordered, verified reveals"]
    W --> E["PREDICT pm-AMM: event resolution"]
    W --> P["Percolator: price exposure"]
    E --> T["Session treasury: measured transfers"]
    P --> T
    T --> G["Grid construction"]
    T --> R["On-chain repair settlement"]
    R --> O["City outcome and season report"]
```

The world uses program-derived authorities to resolve the event and push verified price observations. Cross-program invocations compose the existing Solana programs; individual settlement and accounting operations are atomic, not the season as a whole.

In one controlled integration test, five scripted sessions had the same grid, blackout and repair bill. Their financial strategies differed.

| Strategy | Repairs paid (rounded) |
|---|---:|
| Insurance + hedge | 100% |
| Hedge only | 99.2% |
| Insurance only | 94.4% |
| Grid only | 79.5% |
| Both positions lost | 30.0% |

Only the combined strategy covered the entire bill **in this particular test**. This is not a universal strategy recommendation or a claim of user traction. [Inspect the integrated test evidence](evidence/v0.4/fss-03/proofs/).

## Demonstration

[**Watch Worldkeepers in action**](media/worldkeepers-demo.mp4)

The available video is an older FSS-03 recording; it does not show the current FSS-09 interface. It lasts approximately 121 seconds in the original recording, with captions and no audio. It shows a real localnet season driven by an automated browser recorder, with the heat-wave scenario selected in advance. Waiting periods are cut and disclosed. The original FSS-02 videos are [archived](media/archive/fss-02/).

A **narrated version** (118.6 s, English, synthesized voice disclosed on the end card, not yet reviewed by ear) is made from the same frames: [`media/worldkeepers-demo-narrated.mp4`](media/worldkeepers-demo-narrated.mp4).

| Heat-wave demo | Test credits |
|---|---:|
| Initial treasury | 100.00 |
| Grid construction | −40.50 |
| Net insurance gain | +25.00 |
| Net hedge gain | +15.83 |
| Repairs paid on-chain | −71.88 |
| Final treasury | **28.46** |

One blackout; all repairs paid. Figures rounded from measured on-chain flows. [Demo storyboard](docs/DEMO_STORYBOARD.md) · [Shot log](media/demo-beats.json)

## Verified engineering

FSS-03 fresh localnet proof runs and hosted-mode rehearsal (December 7, 2026):

| Verification | Result |
|---|---:|
| Script A — prediction market | 39/39 |
| Script S — session treasury | 31/31 |
| Script I — integrated primitives | 42/42 |
| **Total protocol checks** | **112/112** |
| Hosted-mode security and isolation checks | 41/41 |
| Replay transaction signatures confirmed live | 32/32 |
| HTTPS season vault reconciliation | 2/2 |

Automated browser runs covered heat wave, mild, late surge, mobile refund, hosted replay and report-table persistence. The protocol binaries, IDs and economic rules remain unchanged. A prior FSS-02 integrated run failed under concurrent load; the isolated rerun passed. FSS-03 ran the integrated suite alone. The first hosted season's earlier signatures were pruned before retrospective verification; the replay was checked live.

**Evidence:** [FSS-03 receipt](evidence/v0.4/FSS-03_RECEIPT.md) · [FSS-02 receipt](evidence/v0.4/FSS-02_RECEIPT.md) · [V0.4 verification](evidence/v0.4/VERIFICATION.md) · [Raw FSS-03 records](evidence/v0.4/fss-03/)

These are automated test results, not a security audit, human playtests, trading volume or production adoption.

## Public deployment — December 8, 2026

Published on December 8, 2026: Cloudflare Pages is public at https://worldkeepers.pages.dev/. The owner launched the anonymous Live World on an OptiPlex through Cloudflare Quick Tunnel after the host gate passed (76/76 guest checks, 43/43 invite-only checks; browser checks performed separately in development). The owner's screenshot confirms the Live World link is enabled on Pages. A full independent external-network season and real-device validation remain pending. The initial live window expires December 11, 2026 at 15:53 UTC; the tunnel can change or go offline. Use the stable Pages URL, not the temporary tunnel, as the submission link.

| Validation | Result |
|---|---|
| FSS-09 development guest gate (including abandoned-settlement test) | 86/86 |
| FSS-09 development static checks (with and without live link) | 31/31 each |
| FSS-09 development guest browser season | Exact vault reconciliation; 0 hidden-state audit findings |
| OptiPlex guest gate | 76/76; browser section skipped locally |
| OptiPlex invite-only regression | 43/43 |
| Host configuration | WSL NAT; systemd loopback restrictions configured; local validator healthy |
| Independent external season / real device checks | Pending |

[Deployment runbook](docs/PUBLIC_DEMO.md) · [Development receipt](evidence/fss-09/FSS-09_RECEIPT.md).

Only the guest HTTP application is routed through the temporary tunnel; the validator is not published. The public static experience is independent of the host. These checks are not a security audit or evidence of user traction.

## Play a season (local)
Build once (see "Reproduce" below), then:
```bash
scripts/localnet.sh start          # verifies fixture hashes, loads the four programs
node app/server.js                 # http://127.0.0.1:5180 (binds to localhost only)
```
Open the page and press **Start a season** (a season takes about seven minutes). You can draft
your plan while Halden is set up (about 13 s); nothing is sent until you confirm it.

1. **Plan** (80 s): build grid units, insure against the heat (or against it not coming) at the
   published odds, and open a price hedge. Each confirmed action shows its transactions as they land.
2. **Season**: one day is revealed every 40 seconds. The outlook narrows as days are revealed.
   Units you build protect from the next day. Hedges can only be reduced or closed once day 1 is
   revealed (a game rule of this version, not a protocol rule). A card appears only when a day
   needs a decision.
3. **Settle**: the world settles the insurance from its own days. Close the hedge, bring its
   credits home, then pay repairs to close the season.
4. **Report**: why it turned out that way, one line per tool, from settled numbers.

`/replay.html` steps through a recorded season without waiting (read-only). `/practice.html` is the Practice
Challenge (off-chain simulation, no transactions).

The season is random. For testing only (refused in hosted mode), `WK_SCENARIO=heatwave|mild|lateSurge`
forces the climate family, `WK_SEASON_SEED=<64 hex>` makes the draw reproducible, and
`WK_TICK_SECS` changes the day length. `node scripts/playtest.js <outDir>` plays a whole season
through the browser and captures desktop and phone screenshots (`WK_DRIVE=phone` plays it on the
phone layout). `node scripts/capture-phases.js <outDir>` captures every phase at five widths
while a season is played. `WK_HOSTED=1` turns on the invite-only hosted mode described in
[`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md); `node scripts/hosted-check.js <dir>` checks its
security controls. `WK_PUBLIC_GUEST=1` turns on public guest mode ([`docs/PUBLIC_DEMO.md`](docs/PUBLIC_DEMO.md));
`node scripts/guest-check.js <dir>` checks it. Neither protected mode can be combined with the testing switches, and
the plain local mode is never published.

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
| `deploy/` | hosted and public-guest service units, tunnel and firewall templates, launch gate, static-site builder and verifier, external checker |
| `media/` | current demo, thumbnail and archived recordings |

## Pinned versions
- Agave / solana-test-validator **3.0.14**, platform-tools **v1.52** (rustc 1.89), Anchor **1.0.1** (development only).
- Host Rust for `wk_perp_tool`: **1.99.0** with `--locked`. Rust 1.100.1 fails to compile `solana-client` 1.18.26.
- Committed V0.4 program binary and IDL: `evidence/v0.4/binaries/` (see `SHA256SUMS`). The app and scripts load that IDL by default; set `WK_IDL=target/idl/worldkeepers.json` to use a fresh `anchor idl build` instead.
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
(cd proofs && npm ci) && (cd proofs/perp && cargo +1.99.0 build --release --locked)
scripts/localnet.sh start                       # verifies fixture hashes, loads all four programs
(cd proofs && node predict/script-a.js)         # ~13 min (waits for pm-AMM market and void clocks)
(cd proofs && node session/script-s.js)         # ~7 min
(cd proofs && node integrated/script-i.js)      # ~9 min
```
Run the integrated Script I alone on a freshly reset validator to reduce timing-related failures under load. For separate validator instances, use `WK_LOCALNET_NAME=x WK_RPC_PORT=28899 scripts/localnet.sh start` with `WK_RPC=http://127.0.0.1:28899`.
Every script refuses non-local RPC and the devnet and mainnet genesis hashes.

## Known limits
- Localnet only. The devnet cluster itself is untested; a public web demo is published, not a public-chain deployment. See [devnet readiness](docs/DEVNET_PLAN.md).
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
- Single-player seasons against scripted counterparties; hosted mode isolates testers but is not multiplayer. No wallet integration or in-game live prediction-market trading. Two owner playtests on FSS-05/FSS-06; independent FSS-09 human playtest pending.
- The world author knows the selected season. A binding commitment does not guarantee secrecy from the author.
- The hosted validator and app restart with a fresh chain; in-progress seasons cannot resume. Host loopback restrictions are configured; independent external network validation remains pending.
- Worldkeepers and the experimental Percolator engine are unaudited and must not be used with real funds.
- V0.3 evidence (`evidence/*` before V0.4) was produced by binary `v0.3c-83e3cd5d`. That version
  priced the season against the final peak only, which let a player build capacity after the
  peak was revealed. V0.4 changes this rule. See `evidence/v0.4/`.

## Where Worldkeepers could go next

Our initial adoption hypothesis is that crypto-curious strategy players and educators can learn the difference between prevention, event protection and price exposure through play. This is not yet validated with people. Future work includes shared worlds, real player counterparties, in-game market trading, wallet integration and new risk scenarios in energy, agriculture or logistics, subject to further validation and authorization.

## Licensing
- Third-party binaries and their licenses are listed in `THIRD_PARTY_NOTICES.md`, with full texts in `licenses/`.
- The license for the Worldkeepers source has not been chosen yet. Apache-2.0 is proposed, pending co-owner approval: see `docs/LICENSE_PROPOSAL.md`.
