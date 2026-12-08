# Human playtest protocol (owner + Benita)

Purpose: find out whether a first-time player understands what each tool does and why timing
matters, **without help**. It takes about 25 minutes per person. There are only two testers,
and both know the project, so the results are qualitative notes. They are not user metrics.
Report them as "two internal playtests", never as users or traction.

The automated browser playtests (`scripts/playtest.js`) are **not** playtests with people,
and their results must never be counted as such.

## Setup (facilitator, 5 minutes)
1. Start the validator and the server (README, "Play a season"). Leave `WK_SCENARIO` unset, so the
   season is random and the facilitator does not know it either.
2. Open `http://127.0.0.1:5180` in a fresh browser profile, so the briefing card shows.
3. Do not explain the game. If asked, say: "Do what you think is best; I'll explain afterwards."

## During the season (about 12 minutes)
The player thinks aloud. The facilitator writes down, without helping:

| Moment | Record |
|---|---|
| First 60 seconds | What did they read first? Did they open any "How it works"? |
| Planning | What did they buy, in which order? What reason did they say aloud for each? |
| Day 2–3 | Did they react (build, or not)? Did they notice that a unit protects only from the next day? |
| Blackout (if any) | What did they say? Did they look at the ledger's "repairs owed"? |
| Settlement | Did they find "close hedge", "bring credits home" and "pay repairs" without help? Where did they get stuck? |
| Report | What did they look at first? |

Note every place where they hesitated for more than 10 seconds, and every error message they saw.

## Questions after the report (5 minutes, ask in this order, write the answers down verbatim)
1. In one sentence, what was this game about?
2. What does the **grid** do that the **insurance** cannot?
3. What does the **insurance** do that the **price hedge** cannot?
4. Why could you not just wait to see the days and then decide?
5. What decided how your season ended?
6. What was the most confusing moment?
7. Would you play another season? Why or why not?
8. One thing you would change.

Scoring (facilitator, after the session): for questions 2–4, mark each answer
**correct / partly / wrong** against these:
- 2: the grid prevents blackouts; insurance only pays after the fact.
- 3: insurance pays on the heat-wave event; the hedge follows prices, heat wave or not.
- 4: units protect only later days, and insurance closes before day 1.

## FSS-06 comprehension checks (no coaching; write answers verbatim)

Ask at the marked moments. A check passes only if the player says it in their own words, without hints.

| When | Question | Passes if the player says |
|---|---|---|
| After the start screen (before any lesson) | "What are you trying to do?" | keep the lights on / avoid blackouts for eight days; repairs are paid from what is kept |
| After the lessons or the plan screen | "What is the difference between the three tools?" | units prevent blackouts; heat cover pays cash if heat comes (does not prevent); price protection gains when the price rises |
| Before confirming the plan | "If you confirm this, how much is left for repairs?" | the "kept for repairs" or "treasury after" figure, roughly |
| After the first blackout card | "What happens to your credits now?" | repairs are owed and paid at the end; the treasury must cover them |
| After the report | "Why did Halden survive or fail?" | names the decision the report shows as helping or draining the most |
| After the report | "Was the 'bet on no heat' protection?" (only if it came up) | no; it pays when repairs are low |

Also note: time from opening the page to confirming the plan; whether they opened the lessons; whether they read the
funding warning; whether they felt waiting, and when.

Automated tests do not establish comprehension. Until these are run, FSS-06 comprehension is NOT TESTED.

## Recording
- Save the notes as `evidence/playtests/<date>-<initials>.md`. Use initials only, no other
  personal data. Include the season type named in the report and the final standing.
- Do not edit answers into a better form. Quote them.
- If the facilitator had to intervene, say so and why.

## What to do with the results
- A question that both testers answered "wrong" points to a clarity problem in the UI copy.
  Fix the copy only. Do not add mechanics.
- Quotes may be used in the submission only as "internal playtest, project team member", with
  that person's consent.
