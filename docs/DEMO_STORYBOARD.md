# Demo video: storyboard and cut list

**File:** `media/worldkeepers-demo.mp4`
- 1920×1080, 30 fps, about **114 s**, silent with on-screen captions.

**Source:** one real season, played in the running product by `scripts/record-demo.js` on a
local validator. The shot log with real timestamps is in `media/demo-beats.json`.

**How it was edited**
- Inside each shot, every frame is a real screenshot taken at real speed. Nothing was sped
  up, re-enacted or simulated.
- The waits between shots were cut. Each cut is replaced by a "time skipped" card that shows
  the real time removed.
- Captions and the pointer are overlays added by the recorder. They are not part of the product.
- The **heat-wave season was chosen in advance** (`WK_SCENARIO=heatwave`). In normal play the
  season is random.

The disclosures are on the end card and in `docs/SUBMISSION.md`.

| # | Shot | What the viewer sees (real product) | Caption, in plain language |
|---|---|---|---|
| 0 | Title card | Worldkeepers, tagline | Keep a city's lights on through a season you cannot see ahead |
| — | Card | *Time skipped: world setup on the local validator* | |
| 1 | The uncertain world | Mission briefing; the forecast of three possible seasons, highlighted | Halden needs power for eight days. One of three seasons was **sealed on-chain** before play; each day will be revealed and checked against that seal |
| 2 | Decisions | Insurance 25 committed; hedge on rising prices (size 40, deposit 15) opened; 3 grid units built; the treasury ledger updates | Three tools, three jobs: insurance (pm-AMM) pays *after* a heat wave; the price hedge (Percolator) follows the price that sets building and repair costs; grid units prevent blackouts from the next day on. Every credit moves through one on-chain treasury, from measured transfers |
| — | Card | *Time skipped: planning window, day 1* | |
| 3 | A day is revealed | Day 2 (0.80 GW) appears; the forecast rules out the mild season; one more unit built | The player reacts, but the new unit only protects from day 3 |
| — | Card | *Time skipped: waiting for day 3* | |
| 4 | The heat wave | Day 3: 1.25 GW needed, 1.00 GW delivered. A red bar with the repair cost; the chronicle shows the verified reveal transaction | Blackout. Repairs are priced at that day's energy price. Every day is a transaction checked against the sealed root |
| — | Card | *Time skipped: days 4–8 and the insurance market's minimum duration* | |
| 5 | Settlement | Insurance settled by the world (25 staked → 50.00 paid); hedge closed and brought home (15 in → 30.83 back, measured); "Pay repairs and close the season" clicked | No outside oracle. The hedge gained because prices rose from 1.00 to 1.40. Closing the season charges the repair bill on-chain |
| 6 | Report | "Halden went dark for 1 day, and you paid for every repair"; the four tool tiles; the five-strategy table | What each decision did; in the integrated test, only the city with both insurance and hedge repaired everything |
| 7 | End card | Disclosures | Local validator, test tokens, season chosen in advance, scripted counterparties, time cut, captions added |

## Narrative accuracy
- **The hedge is not a matched hedge.** Avoid "exactly offsets".
  - In this season, rising prices added about **9.88** to costs. The repairs were 71.88 at
    index 1.15 instead of 62.50 at 1.00, and the unit built after day 2 cost 0.50 more.
  - The hedge returned **+15.83**. It more than covered that this time. With a different size
    or timing, it might not.
- **The insurance payout is not fixed.** In pm-AMM Bet Vault v2, the winners split the pot.
  Here the scripted underwriter matched the 25 stake, so the pot was 50.
- **The five-strategy table comes from a scripted integration test** (script I), not from players.

## Optional voice-over (same order as the captions)
Leave it out, or record it over the finished cut without changing the picture:
> "Halden needs power for eight days, and nobody knows how much. One of three seasons is
> sealed on-chain before you play. You have three tools. Insurance pays after a heat wave. A
> price hedge follows the energy price. Grid units prevent blackouts, but only from tomorrow.
> Day two rules out a mild season, and your new unit can't help yesterday. Day three: the heat
> wave, a blackout, and a repair bill at today's prices. The world settles your insurance from
> its own days, no oracle. Your hedge gained because prices rose. Closing the season pays the
> repairs on-chain. If your treasury can't, the city stays dark. That's playable risk
> intelligence."
