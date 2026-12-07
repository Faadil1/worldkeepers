# Demo video: storyboard and cut list

## Current cut (FSS-03 interface)
**Files**
- `media/worldkeepers-demo.mp4`: 1920×1080, 30 fps, H.264, **121.2 s**, no audio track,
  on-screen captions. Recorded on 2026-12-07 from the redesigned interface (see
  [`UX_AUDIT.md`](UX_AUDIT.md)).
- `media/demo-beats.json`: the shot log, with real timestamps and the season's final state.
- `media/thumbnail.png`: a real frame from this recording (day 3, the blackout).

**Source and editing.** These are the same as for the FSS-02 cut:
- One real heat-wave season was played in the running product on a local validator by
  `scripts/record-demo.js`, an **automated recorder script (Playwright), not a human player**.
- Inside each shot, every frame is a real screenshot taken at real speed.
- Waits between shots are cut, and a "time skipped" card shows the real time removed.
- Captions, the pointer and the highlight ring are recorder overlays.
- The **heat-wave season was chosen in advance** (`WK_SCENARIO=heatwave`).
- No narrated variant was made for this cut.

| # | Shot | What the viewer sees (real product) | Caption, in plain language |
|---|---|---|---|
| 0 | Title card | Worldkeepers, tagline | Keep a city's lights on through a season you cannot see ahead |
| — | Card | *Time skipped: world setup on the local validator (16 s)* | |
| 1 | Planning | Landing → "Start a season"; the eight sealed day tiles and the forecast (highlighted); insurance 25 committed; hedge on rising prices (size 40, deposit 15) opened; 3 grid units built. Each tool shows its cost preview before the click | One of three seasons was sealed on-chain before play; each day is revealed and checked against that seal. Three tools, three jobs |
| — | Card | *Time skipped: planning window, day 1 (3 min 50 s)* | |
| 2 | A day is revealed | Day 2 (0.80 GW) appears; the forecast crosses out the mild season; one more unit built | The new unit protects from day 3, not from yesterday |
| — | Card | *Time skipped: waiting for day 3 (18 s)* | |
| 3 | The heat wave | The sky turns red; "Blackout · Day 3" banner: 1.25 GW needed, 1.00 GW delivered, repairs 71.88; the HUD shows repairs owed; the chronicle shows the verified reveal transaction | Every day is a transaction checked against the sealed root |
| — | Card | *Time skipped: days 4–8 and the insurance market's minimum duration (4 min 40 s)* | |
| 4 | Settlement | Insurance settled by the world (25 staked → 50.00 paid); hedge closed and brought home (15 in → 30.83 back, measured); "Pay repairs and close the season" | Resolved by the world's program, not by a person. Closing the season charges the repair bill on-chain |
| 5 | Report | Dawn over a lit city: "Halden repaired"; "Halden went dark for 1 day, and you paid for every repair"; the decision tiles; the five-strategy table | What each decision did; in the integrated test, only the city with both insurance and hedge repaired everything |
| 6 | End card | Disclosures | Local validator, test tokens, season chosen in advance, scripted counterparties, time cut, captions added |

Final numbers (from `media/demo-beats.json`, identical to every heat-wave run with these choices):
- 4 units for 40.50;
- insurance 25 → 50.00;
- hedge 15 → 30.83;
- repairs 71.88 paid;
- 28.46 left.

The narrative-accuracy notes below still apply.

### Narrated variant of the current cut (FSS-04, primary submission candidate)
- `media/worldkeepers-demo-narrated.mp4`: **118.6 s**, 1920×1080, H.264 + AAC 48 kHz,
  loudness −16.1 LUFS (peak −1.4 dBFS).
- **Source:** built by `scripts/narrated-cut.py` with `scripts/narration-fss03.json` from the
  **same recorded frames** as `media/worldkeepers-demo.mp4`. No footage was re-recorded,
  regenerated or altered.
- **Edits:**
  - **Trims.** Waiting frames are removed in two places, and only where the screen does not
    change: 2.0 s of the "Day 3…" pause (0:53.2–0:55.2) and 3.0 s of the hedge-close
    transaction wait (1:21.6–1:24.6). Both times are in the silent cut.
  - **End card.** The 7 s card is replaced by a 9.5 s card
    (`media/narrated-end-card.png`). It keeps every disclosure and adds two lines: 5 s more of
    waiting was cut for the narration, and **the voice is synthesized**.
  - Nothing was sped up, and no frame is held longer.
- **Voice:**
  - Synthesized locally with **SVOX Pico** (`pico2wave`, en-US). Its code is Apache-2.0; its
    language data is declared Apache-2.0 and redistributable (Debian copyright file). No paid or
    online service was used.
  - Better free voices (Piper, Kokoro) could not be downloaded from this build environment.
  - **Not reviewed by ear.** Timing and level were checked by tooling only. The owner should
    listen before choosing it.
- **Footage date.** The footage is from the FSS-03 recording, so it does not show the four
  FSS-04 polish changes:
  - the header reads "Treasury" with a small red "repairs owed" line, instead of separate
    "Credits" and "Repairs owed" figures;
  - the blackout card repeats the banner instead of saying what to do next.

| Time (narrated cut) | Length | Line |
|---|---|---|
| 0:00.4 | 1.5 s | Worldkeepers. |
| 0:05.7 | 2.4 s | Halden needs power for eight days. |
| 0:08.6 | 4.8 s | One of three seasons is sealed on chain, and each day is checked against it. |
| 0:14.2 | 5.4 s | Insurance, a P M A M M prediction market, pays after a heat wave. |
| 0:21.0 | 5.1 s | The price hedge, a Percolator perpetual, follows energy prices. |
| 0:28.6 | 4.3 s | Grid units prevent blackouts, from the next day on. |
| 0:33.4 | 2.3 s | One treasury holds every credit. |
| 0:42.5 | 2.5 s | Day two rules out the mild season. |
| 0:45.9 | 3.5 s | One more unit. It protects from day three. |
| 0:52.3 | 1.2 s | Day three. |
| 0:56.9 | 4.8 s | The heat wave. Halden goes dark. Repairs go on the bill. |
| 1:02.4 | 2.9 s | Every reveal is checked against the sealed root. |
| 1:10.0 | 5.1 s | The world settles the insurance. Twenty five staked, fifty paid. |
| 1:15.6 | 4.1 s | Energy prices rose forty percent. The hedge gained. |
| 1:23.9 | 3.0 s | Fifteen in, almost thirty one back. |
| 1:28.1 | 3.0 s | Closing the season pays the repairs on chain. |
| 1:31.4 | 4.3 s | Halden went dark for one day. Every repair was paid. |
| 1:38.3 | 2.6 s | The report shows what each decision did. |
| 1:43.3 | 5.2 s | In the integrated test, only the city with insurance and hedge repaired everything. |
| 1:49.7 | 7.6 s | Recorded on a local validator, with test tokens and scripted counterparties. The voice is synthesized. |


## Archived: FSS-02 cut
The FSS-02 files are kept unchanged in `media/archive/fss-02/`. They show the earlier
interface.

**Files**
- `media/archive/fss-02/worldkeepers-demo.mp4`: the original cut. 1920×1080, 30 fps, H.264, **114.4 s**, no
  audio track, on-screen captions.
- `media/archive/fss-02/worldkeepers-demo-narrated.mp4`: a narrated variant made from the **same recorded
  frames** (see "Narrated variant" below). 119.7 s, H.264 + AAC mono 48 kHz. The original file
  is unchanged.

**Source:** one real heat-wave season, played in the running product on a local validator by
`scripts/record-demo.js`, an **automated recorder script (Playwright), not a human player**.
The script makes the same clicks a player would, with fixed choices. The shot log with real
timestamps is in `media/archive/fss-02/demo-beats.json`.

**How it was edited**
- Inside each shot, every frame is a real screenshot taken at real speed. Nothing was sped
  up, re-enacted or simulated.
- The waits between shots were cut. Each cut is replaced by a "time skipped" card that shows
  the real time removed.
- Captions and the pointer are overlays added by the recorder. They are not part of the product.
- The **heat-wave season was chosen in advance** (`WK_SCENARIO=heatwave`). In normal play the
  season is random.
- The footage predates one copy change. The briefing in the video reads "Nobody can see the
  days in advance". The product now reads "You cannot see the days in advance", because the
  world's author does know the season (the commitment is binding, not secret).

The disclosures are on the end card and in `docs/SUBMISSION.md`.

| # | Shot | What the viewer sees (real product) | Caption, in plain language |
|---|---|---|---|
| 0 | Title card | Worldkeepers, tagline | Keep a city's lights on through a season you cannot see ahead |
| — | Card | *Time skipped: world setup on the local validator* | |
| 1 | The uncertain world | Mission briefing; the forecast of three possible seasons, highlighted | Halden needs power for eight days. One of three seasons was **sealed on-chain** before play; each day will be revealed and checked against that seal |
| 2 | Decisions | Insurance 25 committed; hedge on rising prices (size 40, deposit 15) opened; 3 grid units built; the treasury ledger updates | Three tools, three jobs: insurance (pm-AMM) pays *after* a heat wave; the price hedge (Percolator) follows the price that sets building and repair costs; grid units prevent blackouts from the next day on. Every credit moves through one on-chain treasury, from measured transfers |
| — | Card | *Time skipped: planning window, day 1* | |
| 3 | A day is revealed | Day 2 (0.80 GW) appears; the forecast rules out the mild season; one more unit built | The player reacts, but the new unit only protects from day 3 |
| — | Card | *Time skipped: waiting for day 3 (18 s)* | |
| 4 | The heat wave | Day 3: 1.25 GW needed, 1.00 GW delivered. A red bar with the repair cost; the chronicle shows the verified reveal transaction | Blackout. Repairs are priced at that day's energy price. Every day is a transaction checked against the sealed root |
| — | Card | *Time skipped: days 4–8 and the insurance market's minimum duration* | |
| 5 | Settlement | Insurance settled by the world (25 staked → 50.00 paid); hedge closed and brought home (15 in → 30.83 back, measured); "Pay repairs and close the season" clicked | Resolved by the world's own program, not by a person or an outside oracle. The hedge gained because prices rose from 1.00 to 1.40. Closing the season charges the repair bill on-chain |
| 6 | Report | "Halden went dark for 1 day, and you paid for every repair"; the four tool tiles; the five-strategy table | What each decision did; in the integrated test, only the city with both insurance and hedge repaired everything |
| 7 | End card | Disclosures | Local validator, test tokens, season chosen in advance, scripted counterparties, time cut, captions added |

### Narrative accuracy
- **The hedge is not a matched hedge.** Avoid "exactly offsets".
  - In this season, rising prices added about **9.88** to costs. The repairs were 71.88 at
    index 1.15 instead of 62.50 at 1.00, and the unit built after day 2 cost 0.50 more.
  - The hedge returned **+15.83**. It more than covered that this time. With a different size
    or timing, it might not.
- **The insurance payout is not fixed.** In pm-AMM Bet Vault v2, the winners split the pot.
  Here the scripted underwriter matched the 25 stake, so the pot was 50.
- **The five-strategy table comes from a scripted integration test** (script I), not from players.

### Narrated variant
`scripts/narrated-cut.py` rebuilds the video from the take-2 frames. No footage was re-recorded,
regenerated or altered. The edits are:
- **Holds** (time slowed, never sped up): a frame is held longer where a caption was too fast to
  read: +2.5 s at 0:19 (three tools), +2.5 s at 1:04 (reveal transaction), +1.5 s at 1:10
  (insurance settled), +3.5 s at 1:29.5 (closing the season).
- **Trims**: identical frames during transaction waits are removed: 0:38.6–0:41.0,
  0:52.6–0:54.6, 1:18.2–1:21.4 and 1:31.3–1:33.3 (all times in the original cut).
- **End card**: replaced by a 12 s card with the same disclosures (the original card was 7 s,
  too short for its text).
- **Voice**: synthesized locally with Festival `text2wave` and the CMU ARCTIC "slt" HTS voice
  (Debian package `festvox-us-slt-hts` 0.2010.10.25-4; EST-style permissive license per its copyright file, which allows use and redistribution). No
  paid or online service was used. Loudness normalized to −16 LUFS.
- **Not reviewed by ear.** The audio was checked for timing and level only. A human should
  listen to it before choosing it over the silent cut.

### Voice-over script (synchronized to the narrated variant)
Times are in the narrated file. The same lines can be read over the original cut; the
original-cut times are given in brackets.

| Narrated time | Original | Line |
|---|---|---|
| 0:00.3 | 0:00.3 | Worldkeepers. |
| 0:05.8 | 0:05.8 | Halden needs power for eight days. |
| 0:09.4 | 0:09.4 | One of three seasons is sealed on chain. Each day is checked against it. |
| 0:15.1 | 0:15.1 | Three tools. Insurance, a pm-AMM prediction market, pays if a heat wave hits by day five. |
| 0:23.7 | 0:21.2 | The price hedge, a Percolator perpetual, follows the price of energy and materials. |
| 0:31.5 | 0:29.0 | Grid units prevent blackouts, but only from the next day. |
| 0:35.5 | 0:33.0 | One treasury holds every credit. |
| 0:42.1 | 0:42.0 | Day two rules out a mild season. |
| 0:46.1 | 0:46.0 | One more unit. It protects from day three. |
| 0:54.1 | 0:56.0 | Day three. The heat wave. Halden goes dark. |
| 1:00.1 | 1:02.0 | Every reveal is a transaction, checked against the sealed root. |
| 1:08.6 | 1:08.0 | The world settles the insurance. Twenty-five staked, fifty paid. |
| 1:14.3 | 1:12.2 | Energy prices rose by forty percent. The hedge closes with a gain. |
| 1:23.7 | 1:24.8 | Fifteen in, about thirty-one back. |
| 1:26.9 | 1:28.0 | Closing the season pays the repair bill on chain. A treasury that cannot pay leaves the city dark. |
| 1:34.4 | 1:34.0 | Fully repaired. |
| 1:36.6 | 1:36.2 | The report shows what each decision did. |
| 1:42.4 | 1:42.0 | In the integrated test, only the city with both insurance and hedge repaired everything. |
| 1:48.3 | end card | Recorded on a local validator, with test tokens and scripted counterparties. |

"About thirty-one back" is the measured 30.83. "Forty percent" is the index move from 1.00 to
1.40 shown on screen. "Fifty paid" is this pot only (25 staked, matched by the scripted
underwriter).
