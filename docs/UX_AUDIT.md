# Product experience audit and redesign (FSS-03, 2026-12-07)

The audit was made on the **running product**, not the source. One full heat-wave season was
captured at every phase (landing, setup, planning, day 1, blackout, day 6, waiting for
settlement, settlement, report), plus a lost-server state. Widths: 320, 390, 768, 1280 and
1440 CSS px, each as the first screen and as the full page.
- Before: `evidence/v0.4/fss-03/screens/before/`
- After: `evidence/v0.4/fss-03/screens/after/`
- Tool: `scripts/capture-phases.js`

## Why it felt like a technical dashboard
| # | Finding (before) | Effect on the player |
|---|---|---|
| 1 | **The city was decoration.** A small skyline inside a card, above four metric tiles ("GRID CAPACITY", "HIGHEST DEMAND SO FAR"…) and a bar chart. The chart, not the city, carried the game | The player reads numbers instead of caring about a place |
| 2 | **No landing or mission moment.** The first screen was the full dashboard, with "Ready." and a three-column text briefing | No hook; the stakes are not felt before the first decision |
| 3 | **Every card looked the same.** One 14 px system font, 15 px headings, 11–12 px uppercase labels, the same grey panel for tools, treasury and chronicle | No hierarchy: the eye cannot find what matters now |
| 4 | **The budget was not persistent.** The treasury was the last card in the right column; on a phone it was 3–4 screens down | The player commits money without seeing what they have or owe |
| 5 | **Blackouts were quiet.** One red bar and a "1 blackout so far" pill. The skyline dimmed a few windows. The banner said "Day 3 of 8 revealed." | The central consequence of the game passes unnoticed |
| 6 | **No consequences before acting.** Build showed "you can afford 10"; insurance and the hedge showed nothing about cost, payout or sensitivity | Decisions feel like form fields, not choices |
| 7 | **Unavailable actions did not say why.** Buttons were greyed out with no reason, or a reason far from the button | Players think the game is broken |
| 8 | **Mobile was the desktop stacked.** City, tiles, chart, forecast, then the tools, then the treasury. The settlement button was in a banner at the top, away from the hedge controls the player had to use first | Too much scrolling to act; settlement needed guesswork |
| 9 | **The report was a card at the bottom of the dashboard**, scrolled into view. The city looked the same as during play | The ending has no weight |
| 10 | **Failure states were wrong.** When the server dropped, the page wiped all state, said "Setup failed. The local server is not reachable." and offered "Try a new season", which could not work | A network blip looks like a lost game |
| 11 | **Evidence was hard to use.** Signatures were cut to 10 characters, with no list of the season's accounts | The on-chain claim cannot be checked from the product |
| 12 | **Accessibility gaps.** No skip link, 30 px touch targets, native number spinners, no `aria-live` for blackouts, 11 px labels | Hard on phones and for assistive technology |

## Art direction: "Halden night grid"
The references were used as principles, not templates. No asset, layout or likeness is copied.
- **Responsibility and consequence (Frostpunk).** The city is the main surface, and it reacts:
  - the sky turns red and windows go dark on a blackout day;
  - a pulsing banner names the day and the repair bill;
  - at the end, dawn and full lights if every repair was paid, or a cold dark sky if not.
- **Systemic clarity (Mini Metro).**
  - Flat shapes and one colour per tool, everywhere: grid amber, insurance sky blue, hedge violet, damage red.
  - Each day is a tile with the same three marks: demand bar, yellow grid line, dashed heat-wave line.
- **Strategic anticipation (Into the Breach).**
  - The future is visible but sealed: eight day tiles, striped until revealed.
  - The forecast crosses out seasons as days rule them out.
  - Every action previews its exact cost and consequence before you commit.
- **Cohesive, accessible identity (Dorfromantik).**
  - One warm-on-night palette and one display face (Big Shoulders Display, SIL OFL 1.1, vendored with its licence).
  - Generous spacing; the same card, button and tab language throughout.

All artwork is original SVG drawn in code (`app/public/app.js`, `buildScene`). No images or
paid assets were used.

## What changed, and why
| Area | Now | Addresses |
|---|---|---|
| Landing | Full-scene title "Keep Halden's lights on", a one-paragraph mission, the three tools as three cards, one call to action, and the localnet disclosure. On a phone the call to action is above the fold | 2 |
| HUD (sticky on every screen) | Phase, eight day pips (sealed / lit / blackout, with the insurance window underlined), the next-day clock, the treasury and the repairs owed, and the city status (Lit / Blackout / Repaired / Dark) | 4, 5 |
| City scene | 380 px living skyline: the power plant, one visible unit per grid unit built (dashed until it is online, the day after it is built), a transmission line, windows lit by delivered ÷ needed power, and the sky mood by state | 1, 5, 9 |
| "Now" card | One sentence on what is happening and the one primary action. It turns red on a blackout. In settlement it walks through **Close the price hedge → Bring hedge credits home → Pay repairs and close the season** | 5, 8 |
| Season strip | Eight day tiles with demand, grid and threshold marks, the day's price, and the repair cost on dark days | 1, 3 |
| Decision cards | A stepper for every amount and a **preview from the current verified state**: cost, treasury after, grid from which day; stake, treasury after, what happens if right or wrong (the underwriter matches, so the pot is 2 × stake); hedge deposit, treasury after, result per ±0.10 price move. The reason an action is unavailable sits next to its button | 6, 7 |
| Treasury | Ledger of every measured flow, the repairs owed, and "if the season closed now" | 4 |
| Report | Its own state: the play area is replaced by a report hero, decision tiles, final numbers, the season's day strip, the five-strategy table (stays open across polls), and **On-chain evidence for this season** (settlement, report, world, session, vault, market and every reveal signature, in full) | 9, 11 |
| Phone | Compact sticky HUD (treasury and status always visible). Bottom dock: the primary action plus Build / Insure / Hedge tabs, each with a live badge (price, countdown, result). Tools show one at a time. The scene crops to the power plant so new units stay visible | 4, 8 |
| Desktop | Two columns; the season panel stays in view (sticky) while the player scrolls through the tools and the treasury. Added after the first demo take showed an empty left half during settlement | 1, 8 |
| Tablet | One column; tools as tabs | 8 |
| Loading / failure | Setup checklist built from the server's real log. "The season stopped" in plain language with a working restart. While the connection is lost: the last known state stays, an "offline, retrying" bar shows, and every action is disabled. Hosted mode: "your previous season was interrupted by a restart" | 10 |
| Accessibility | Skip link, 40–52 px touch targets, visible focus rings, `aria-live` "now" card, labelled steppers, day tiles and pips with text labels, `prefers-reduced-motion` honoured | 12 |

## FSS-04 polish (small fixes, no new mechanics)
Screenshots: `evidence/v0.4/fss-04/screens/`.
| Issue | Fix |
|---|---|
| **Blackout told twice.** The scene banner and the "now" card both said "Blackout on day 3" and the repair bill | The banner keeps the event. The card now says what to do next: "Day 4 in 0:25: protect it now. A unit built now protects from day 4. Repairs owed so far: 71.88, charged when the season closes" |
| **Credits and debts looked like one number.** The HUD showed "Treasury 19.50" with a small red "−71.88 repairs owed" under it | Two separate HUD figures: **Credits** and **Repairs owed** (red), on every screen size. Previews say "Credits after". The ledger still shows "If the season closed now" |
| **Low-contrast secondary text on phones** | Below 720 px, secondary text is brighter. `--muted` #8592ad → #a3aec6 raises contrast on panels from 5.5:1 to 7.8:1 (WCAG AAA for body text); `--sub` goes from 9.8:1 to 11.6:1 |
| **Moon behind the landing title on phones** | Hidden on the phone landing only |
| **No name on phones.** Only the logo mark showed | The wordmark is shown from 360 px up, at a smaller size. Below 360 px only the mark shows, so the numbers keep their room. Scene text is smaller at 320 px |

## Integrity rules kept
- Every number on screen is read from `GET /api/state`. That state comes from chain accounts and
  the measured flows, as before. The only computed values are **previews**, which are arithmetic on
  that state and labelled as such:
  - cost = units × today's unit cost;
  - treasury after = available − cost;
  - hedge sensitivity = size × 0.10.
- **No odds are shown.** Insurance says only what the mechanism does: the scripted underwriter
  matches the stake, and the winning side takes the pot.
- The sealed season is never sent to the browser before the report (`scenarioHidden`). The day
  tiles show "sealed" until a day is revealed.
- The five-strategy table is still labelled as scripted test data. The game does not suggest or
  hard-code a winning strategy.

## Known limits of this redesign
- **No human has used it yet** (0 playtests). These findings come from screenshots and
  automated play.
- The scene is decorative SVG; it is not a city simulation. Window light follows delivered ÷
  needed power on the latest day; it is not a per-district model.
- Sound and haptics were not added.
