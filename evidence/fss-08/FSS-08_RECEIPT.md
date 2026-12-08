# FSS-08: final responsive and accessibility gate: receipt

Branch `fss-08-responsive`, built on `fss-07-polish` (`c98e89d`), which stays the fallback (FSS-06 on
`fss-06-comprehension`, FSS-05 on `fss-05-experience`, `v0.4` untouched). Frontend only: `app/public/*` (HTML, CSS,
client JS). No server, protocol, program, timing or settlement change. Local Solana validator (Agave 3.0.14), test
tokens. No devnet, no mainnet, no real funds, no spending, no clock manipulation.

**People tested: 0.** No human playtest and no screen-reader user has tried FSS-08. Every result below comes from
automated browsers (Playwright and Chromium, axe-core 4.10) plus a scripted keyboard-only run and visual review of
the screenshots. Screenshots and scans alone are not treated as an accessibility PASS (see the release gate).

## What changed

### Adaptive layout (by available width and height, not device names)

| Space | Layout |
|---|---|
| Narrow (< 600 px wide): phones | Compact persistent status bar (power on one line with its bar; treasury, reserved, owed and free in one row of four). A small city (24–32 % of the dynamic viewport height; smaller on short phones). A bottom decision sheet with the primary action pinned to its bottom edge, safe-area insets (`viewport-fit=cover`, `env(safe-area-inset-*)`), `100dvh`. A "More room for decisions" handle hides the city for long decisions (`aria-expanded`). The sheet is the only scroller (`overscroll-behavior: contain`): no nested scroll traps |
| Short landscape (≥ 600 wide, ≤ 560 tall): phones on their side, laptops at 200 % zoom | City left; status and decisions right |
| Medium portrait (600–1023 wide) | City above; one centred decision column at a readable width; pinned primary action |
| Laptop and desktop (≥ 1024 wide) | City and decisions side by side, decisions `clamp(420px, 40vw, 620px)`, so the map no longer squeezes a narrow panel |
| Wide (≥ 1600 × 800) | A third column, "Season overview": the city in words, the days ahead, the latest five events and a link to the full log. The extra width carries strategy, not a bigger map |
| QHD and ultrawide (≥ 2400 × 1300, ≥ 3200) | Same three columns with larger type (panels zoom 1.22); fixed column widths so lines stay readable (72ch measure) |

Live resizing and rotation keep the season and the unsent draft (verified below).

### Cognitive accessibility

- The plan shows the problem first ("The hottest likely day could need 1.25 GW. You supply 0.80 GW.", as two bars),
  then a guide note, "Start here: press + on grid units below and watch the supply bar grow toward the demand bar",
  which updates as you act (the coverage percentage, then the optional tools).
- The decisions are numbered: 1 Prevention, 2 Event protection · optional, 3 Price protection · optional, 4 Your
  plan. Details stay behind "Details" (unchanged from FSS-07).
- The Practice Challenge stays one tap from the start screen and from the report. The risk disclosures are kept
  word for word: "Most you can lose", the off-chain and localnet labels, and "likely, not a guaranteed maximum".
- No crypto or derivatives vocabulary is needed to play (unchanged FSS-07 copy).

### WCAG 2.2 AA fundamentals

- **Names and roles:**
  - skip link "Skip to decisions";
  - landmarks: city status, the city, decisions, season overview, game menu;
  - every stepper is a labelled group with "Less / More <thing>" buttons;
  - toggles expose `aria-pressed`;
  - the City log and Learn dialogs are labelled.
- **Keyboard:**
  - visible 3 px focus ring;
  - logical order;
  - focus is restored to the same control after every re-render (steppers, choices, summaries);
  - the Learn dialog takes focus, makes the app `inert` and returns focus to its opener;
  - Escape closes it;
  - the City log drawer moves and returns focus.
- **Announcements:** one polite live region for meaningful changes only: an action recorded, a day revealed
  (blackout or powered, with the unserved share), the plan recorded, settlement ready, the season outcome, and the
  stepper value. Countdowns are never announced. `aria-live` was removed from the clock, the status bar and the sheet,
  which previously re-announced every second.
- **Visual-only map information:**
  - the city has a text alternative (`aria-describedby`) kept current;
  - the days strip has a spoken summary;
  - the wide layout shows the same text on screen.
- **Not colour alone:**
  - ⚠ on warnings and "!" on cautions;
  - a "!" badge on blackout days in the strip and outlook;
  - ⚡ / ✕ / ✓ on the map banner by state.
- **Contrast:** the blackout banner's small text moved from `#fbe6df` on `#b8442c` (4.48:1, fails) to white
  (5.38:1).
- **Targets:**
  - every control at least 44 × 44 CSS px: links, menu, summaries, steppers, segments, tools, map labels, confirm
    buttons, entry cards;
  - inline text links are exempt under 2.5.8 and are reported separately.
- **Motion:** `prefers-reduced-motion` turns transitions off (the global rule from FSS-07).

### Bugs found by this gate and fixed

| Bug | Present in | Fix |
|---|---|---|
| A choice made in the first moment after pressing "Live World" was wiped: the draft was reset when the start request returned, after the plan sheet had already appeared. It made the driver fail 2 of 3 runs under load, and a fast player could lose their first choices | FSS-07 and earlier | Reset the draft before the request |
| The decision sheet and the map labels were rebuilt every second whenever a bar or label moved with the clock: a tap that straddled a rebuild was lost | FSS-08 work in progress (FSS-07 skipped renders while a control had focus) | Clock-driven attributes are patched in place; buttons are only rebuilt when their structure changes |
| Map labels could be cut at the map's edge (1024 wide: "Heat cover committe…") and sat off their landmarks at ≥ 2400 px (panel zoom) | FSS-07 | Clamp by each label's measured width; divide by the panel zoom |
| Phone, 320 × 568, during the season: the status bar took about 300 px and left the decisions about 40 px | FSS-08 work in progress (FSS-07 hid the city instead) | Compact status row |
| Blackout banner contrast 4.48:1 | FSS-07 | 5.38:1 |

## Responsive test matrix

Nine viewports × eight states, captured from the real product: start, first lesson, Practice, and then planning, an
active season, a blackout, settlement and the report, all observed in one live season driven through the UI. Each
capture checks:

- horizontal overflow;
- overlapping controls;
- controls clipped by the viewport;
- targets under 44 × 44;
- whether the primary action can be reached and is not covered once scrolled to;
- nested scroll containers;
- axe-core (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`);
- console errors.

| | Before (FSS-07) | After (FSS-08) |
|---|---|---|
| Captures | 72 | 72 |
| Captures with axe violations | 40 (all `color-contrast`, the blackout banner) | **0** |
| Controls under 44 × 44 (total across captures) | 286 in 63 captures | **0** |
| Overlapping controls | 2 captures | **0** |
| Controls clipped horizontally | 1 | **0** |
| Horizontal overflow / nested scrollers / console errors | 0 / 0 / 0 | 0 / 0 / 0 |
| Primary action unreachable or covered | 0 | 0 |

Per viewport and state: [`matrix/TABLE_AFTER.md`](matrix/TABLE_AFTER.md) (72 / 72 clean) and
[`matrix/TABLE_BEFORE.md`](matrix/TABLE_BEFORE.md). The raw results are in `matrix/*.json`.

Notes on the method:

- **Checker refinements.** The before run used the checker as it stood mid-pass. Two refinements came later:
  - a pinned action bar over content that scrolls beneath it is not counted as an overlap;
  - content of a closed `<details>`, which Chromium still lays out, is ignored.

  Neither affects the before figures for target size or contrast.
- **Tests that failed and were fixed.** During the pass, the checker's live phase once photographed the previous
  season's report before the new season began. Two earlier live runs also stopped at planning because of the draft
  bug above. The final live run is one uninterrupted season: driver exit 0, 0 errors, all five live states captured.

Screenshots:

- [`screens/after/`](screens/after/): all 72 after captures (downscaled).
- [`screens/compare-*.jpg`](screens/): 10 before/after pairs, e.g.:
  - 320 × 568 season: before, the city disappeared; after, a compact status row and the city stays;
  - 390 × 844 lesson;
  - 1920 × 1080 blackout, with the season overview;
  - 3440 × 1440 settlement.

## Keyboard, resizing and announcements (scripted, real browser, real season)

[`keyboard/kb.log`](keyboard/kb.log): **36 / 36 passed** on the final build. The run covers:

- **Navigation and the dialog:**
  - the first Tab reaches the skip link;
  - the lessons open from the keyboard, and the dialog takes focus;
  - the dialog's stepper works with focus kept;
  - Tab cannot leave the dialog (the app is inert);
  - Escape closes it and returns focus.
- **Planning:**
  - a live season starts from the keyboard;
  - 4 grid units added with focus kept on the button;
  - heat cover chosen with Space, state exposed and focus kept;
  - details opened from the keyboard.
- **Resizing the draft:** across 12 sizes (including 844 × 390 landscape and 683 × 384, which stands in for a
  1366 × 768 laptop at 200 % zoom), the draft is kept, nothing overflows and the confirm button stays.
- **The season:**
  - the plan is confirmed from the keyboard and recorded, and the recording is announced;
  - a revealed day is announced ("Day 1: every home powered.");
  - the season survives four resizes and rotations;
  - **no countdown announcement in a 20 s window**.
- **Ending:**
  - settle is reached and pressed from the keyboard;
  - the outcome is announced ("Season settled. Halden ran out of money: 95.37 of repairs unpaid.");
  - the next action is reachable;
  - the Practice Challenge plays to its result from the keyboard;
  - no console errors.

Two test-script bugs were found and fixed along the way, both disclosed:

- reading the focused element by its text instead of its id;
- reading the live region during its 60 ms clear-then-set gap.

## Gameplay integrity (frontend change, so one full season re-verified)

| Check | Result |
|---|---|
| Full live season through the FSS-08 UI, driven (heat wave; plan with 3 units, heat cover 25, price protection 15; build after day 2; reduce protection after day 4; settle) | PASS: every action landed, 0 failures, 0 detached-button retries, 0 page errors ([`integrity/drive-final.log`](integrity/drive-final.log)) |
| Treasury reconciliation (start − spend − stakes + proceeds − repairs paid = available) | PASS: difference 0.000000; vault balance matches, no unaccounted external funds |
| Offline evidence verifier on the 11 season records of this pass ([`playtest/`](playtest/)) | PASS: 11 / 11 records, 11 checks each, 0 failed (file integrity only, as the tool states) |
| Hidden-state leak audit, two driven seasons ([`integrity/leak-*.json`](integrity/)) | PASS with disclosed tool noise. The tool reports 8 findings per season; all 8 are `/api/state` responses received 0.8–2.5 s **before that season started**, carrying the *previous* season's settled report (phase `reported`, where the climate family is public by design). 0 findings during a sealed season. The audit tool does not yet ignore responses that predate the season it audits |
| Hosted-mode security checks (`scripts/hosted-check.js`, output kept outside the repo) | PASS: 43 / 43 ([`integrity/hosted-check.txt`](integrity/hosted-check.txt)) |

## Release gate

| Requirement | Status | Basis |
|---|---|---|
| Layouts for small and large phones, tablet portrait and landscape, laptop, desktop, QHD and ultrawide | **PASS (automated + visual review)** | 72 / 72 clean captures; screenshots reviewed |
| Desktop balance (canvas and workspace), extra width used for strategy, readable lines | **PASS (visual review)** | Overview column at ≥ 1600 × 800; 72ch measure |
| Tablet orientation keeps city and controls | **PASS (automated)** | 768 × 1024, 1024 × 768 and rotation in the keyboard run |
| Phone: compact status, bottom sheet, reachable primary action, safe areas, dynamic viewport, no nested scroll | **PASS (automated)** / safe-area insets **NOT TESTED** on a notched device | 0 unreachable, 0 nested scrollers; insets verified in CSS only |
| Live resize and orientation keep the season and draft | **PASS (automated)** | 12 draft and 4 season resizes |
| Cognitive: problem first, guided first decision, progressive disclosure, Practice reachable, risk disclosures kept | **PASS (implemented)** / comprehension **NOT TESTED** with people | |
| Contrast, target size, names, roles (axe, WCAG 2.2 AA rules) | **PASS (automated)** | 0 violations in 72 captures |
| Keyboard operation, visible focus, logical order, focus management | **PASS (scripted keyboard run)** | 36 / 36 |
| Announcements for meaningful changes, none for countdowns | **PASS (scripted live-region checks)** / with a real screen reader **NOT TESTED** | |
| Reduced motion | **PASS (implemented)** / not separately exercised in a browser | |
| 200 % zoom and reflow | **PASS (emulated)** as 683 × 384 / browser zoom on a real device **NOT TESTED** | |
| Non-colour indicators; text alternative for the map | **PASS (implemented, visual review)** | |
| Gameplay unchanged and verified | **PASS** | Full season, reconciliation, verifier, leak audit |
| Accessibility for people with disabilities | **NOT TESTED** | No screen-reader, switch, magnifier or cognitive-disability user has tried it |

**Verdict:** ready for owner review as the responsive and accessibility candidate, with FSS-07 as the fallback.
Not "accessible" in the sense of having been validated by disabled users; that still needs people.

## Remaining limitations

- **Untested with people:**
  - no human playtest of FSS-08;
  - no screen reader (VoiceOver, TalkBack, NVDA) has been run: the announcements were checked in the DOM live region, not heard;
  - no real devices: safe-area insets, iOS Safari's dynamic toolbar and real browser zoom are untested.
- **Phone layout trade-offs:**
  - on a 320 × 568 phone, the map's day banner covers much of the small city during a blackout;
  - the season's next action sits one short scroll down, because the city and status are kept visible ("More room
    for decisions" hides the city).
- **Text alternatives:** the city has a text alternative, but the isometric picture itself carries no further
  detail beyond the summary.
- **Wide layout:** at ≥ 1600 × 800 the season sheet skips its days-ahead strip because the overview column shows it;
  between 1024 and 1599 wide it stays in the sheet.
- **Leak audit:** the tool needs a one-line change to ignore responses received before its season began (tool noise
  documented above; not changed here, to keep this pass frontend-only).
- **The before matrix:** it ran against the FSS-07 build on a parallel server in this container, with the
  checker as it stood mid-pass (see the method notes).

## Reproduce

```
bash scripts/localnet.sh start
WK_PLAY_PORT=5180 node app/server.js
# tools copied in evidence/fss-08/tools (axe-core 4.10 installed separately; set its path in capture.js)
node evidence/fss-08/tools/capture.js http://127.0.0.1:5180/ <out> .        # STATIC_ONLY=1 or LIVE_ONLY=1 to split
node evidence/fss-08/tools/kb.js http://127.0.0.1:5180/ <out>
node evidence/fss-08/tools/table.js <out>/matrix-static.json <out>/matrix-live.json
```
