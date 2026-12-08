# FSS-05: three experience concepts (for owner selection)

Branch `fss-05-experience`. **Nothing here is implemented in the game.** These are static mocks
(`design/fss-05/concepts/*.html`, rendered in `concepts/shots/`). The V0.4 release candidate on
branch `v0.4` is untouched and stays the submission fallback.

## Common ground (true for every concept)
These follow from the engine, the owner's feedback and the governance. They are not design choices.

- **Real numbers only.** The mocks show the heat-wave scenario, the engine constants (base grid
  0.80 GW, +0.05 GW per unit, a unit costs 10 × price index, repairs 250 × unserved GW × index,
  heat line 1.00 GW, insurance deadline day 5) and the measured clean-clone season of 2026-12-07.
- **No invented districts.** The engine models Halden as **one** load. Any picture of "part of
  the city going dark" shows the city-level unserved share (unserved ÷ demand; on day 3,
  0.25 ÷ 1.25 = 20 %). The far side from the plant is always drawn dark first. Each concept says
  so on screen.
- **Drafts until confirmed.**
  - The plan is drafted on the device while Halden is being set up (about 13 s, measured), and
    during the planning window.
  - Nothing is sent until the player presses the one confirm button. That sends the real
    transactions: build, commit insurance, open the hedge.
  - The confirm button names how many actions it sends.
- **Hedge exposure and hedge lock are separate controls**, in plain words: "each 0.10 rise in
  price pays 4.00; each 0.10 fall costs 4.00; locks 15".
- **Losing strategies stay possible.** Every choice has a real "no" (no insurance, no hedge, no
  units), and insuring "no" and going short stay available under advanced options. No
  recommended plan is pre-filled. The mocks show the playtest's plan only as an example.
- **One contextual action per day.** After each reveal, the game asks the one question that
  matters now: build before the next sealed day, or adjust or close the hedge. It shows the
  price at that moment.
- **Sealed future stays sealed.** Unrevealed days are drawn as blank or "sealed". Nothing hints
  at the scenario before its reveal.
- **The debrief** tells the season in sentences, with the real flows. It compares the result
  with the scripted reference players from the integrated test, labelled as scripted, and links
  every transaction signature.

## A · Lamplight: the city is the board
*Living City + Mini Motorways directness.* ![board A](concepts/shots/board-a.png)

- **What the player does:**
  - acts *on the map*: taps empty pads at Halden Works to add grid units, the weather mast to
    insure, the exchange to hedge;
  - sees signs pinned to those places in plain words;
  - sees one strip at the bottom split the 100 credits into grid, insurance, hedge and reserve.
    It is dashed while drafted and solid once on-chain.
- **Feedback:**
  - the feeder line thickens with capacity, and the pad count shows units;
  - after a reveal, the unserved share of buildings goes dark on the map;
  - the day strip shows each day's demand against the grid line.
- **Visual language:**
  - flat sand ground, white roads, cream buildings with lamp-yellow windows, river in grey-blue;
  - square black-bordered "wayfinding" signs, Public Sans with tabular figures;
  - no gradients, shadows or glow.
- **Strength:** the city literally dominates, and decisions sit where their consequence shows.
- **Risk:** the most new interaction code (map hit-targets, pinned signs on phone become a
  swipeable sheet).
- **Estimate:** about 8–10 h to implement well.

## B · Almanac: the season as an atlas plate
*World Atlas editorial and cartographic design.* ![board B](concepts/shots/board-b.png)

- **What the player does:**
  - reads and annotates a printed plate: the city as an engraved line plan on the left, an
    almanac of the 8 days in the margin;
  - writes the plan **in pencil** (grey italic, dashed scale bar) and "inks" it: the confirm
    button turns pencil into ink, and each inked entry carries its signature;
  - before each sealed day, sees a short marginal note with the one relevant action.
- **Feedback:**
  - almanac rows fill as days are revealed: demand bar, a dashed line for your grid, a red line
    for the heat line;
  - the unserved share is hatched on the plate, as a cartographer would;
  - the debrief is a paragraph of prose plus the reference table.
- **Visual language:**
  - warm paper, ink black, one vermilion for shortfall, slate blue (insurance), ochre (hedge);
  - Source Serif 4 with small caps, IBM Plex Mono for figures, hairline rules.
- **Strength:**
  - the most restrained and least "dashboard";
  - the draft/confirm distinction is self-explanatory (pencil vs ink);
  - it reads well in a submission video.
- **Risk:** calmer, so less "game feel"; it needs motion (rows inking in, hatching spreading) to
  feel alive.
- **Estimate:** about 6–8 h.

## C · Eight Days: one decision a day
*Reigns-style card decisions over a living skyline.* ![board C](concepts/shots/board-c.png)

- **What the player does:**
  - answers one card at a time;
  - before the season, 3 cards: grid, insurance, hedge, each with a real "no" and an amount;
  - each evening after a reveal, 1 card: build or not, with the hedge as a secondary line;
  - "Seal the plan" sends the drafted pre-season actions.
- **Feedback:**
  - four meters in words and numbers (treasury, grid against heat line, insurance, hedge);
  - the skyline lights or darkens by the served share; the sky changes per moment (calm, heat,
    night);
  - the debrief is a strip of 8 miniature skylines plus a ledger.
- **Visual language:**
  - flat sky colours, ink-black silhouettes, lamp-yellow windows;
  - Literata (book serif) for narration, Plex Mono for numbers;
  - cards are plain bordered paper.
- **Strength:** the simplest interaction (two choices per moment, one thumb on a phone), and it
  is the most "game".
- **Risk:** the city is a backdrop more than an interface, and the cards can feel like a survey
  if the copy is weak.
- **Estimate:** about 5–7 h.

## Recommendation (the owner decides)
**A, with C's card cadence only for the contextual daily choice:** the one question per day
appears as a sign pinned on the map, with two answers.

- **Reasons:**
  - A is the only concept where the city is truly the interface, which is the core of the
    owner's feedback ("the city must dominate");
  - Mini Motorways-style direct manipulation is what makes allocation feel like play rather than
    form filling.
- **If time is the constraint, C is the safest to finish today.**
- **Do not merge B and A.** Their visual languages conflict (paper plate against flat map).
  Pick one.

## What none of the concepts can fix (protocol and time facts)
- Insurance can only be committed before the season (the pm-AMM commit window). There is no
  mid-season insurance.
- Settlement waits for the event market to close (pm-AMM). See
  [`TIMING_FEASIBILITY.md`](TIMING_FEASIBILITY.md) for how that wait disappears with aligned
  timing.
