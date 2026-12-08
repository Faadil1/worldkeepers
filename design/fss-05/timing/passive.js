// FSS-05 passive-wait analysis: joins a season record (chain transactions with times) and the playtest's
// actions.json (the player's own timed actions) and measures waiting FROM THE PLAYER'S LAST MEANINGFUL ACTION.
// Usage: node passive.js <record.json> <actions.json> [<record.json> <actions.json> ...]
// A "meaningful action" is one that changes the world: a confirmed plan, a build, a hedge change, settling.
// Times are seconds from season creation. The scripted player acts the moment it decides, so these are the waits
// the world imposes on a decisive player; a human who reads longer waits less.
const fs = require("fs");
const out = [];
for (let a = 2; a < process.argv.length; a += 2) {
  const r = JSON.parse(fs.readFileSync(process.argv[a], "utf8")), A = JSON.parse(fs.readFileSync(process.argv[a + 1], "utf8"));
  const t0 = Date.parse(r.started), at = x => +((Date.parse(x.at) - t0) / 1000).toFixed(1);
  const steps = r.steps;
  const first = re => { const x = steps.find(y => re.test(y.label)); return x ? at(x) : null; };
  const reveals = [];
  for (let k = 0; k < 8; k++) reveals.push(first(new RegExp(`^reveal tick${k}$`)));
  const resolve = first(/^resolve_event$/), outcome = [...steps].reverse().find(y => /^city_outcome$/.test(y.label));
  // meaningful player actions = the moments the player's confirmed change landed on chain
  const acts = A.actions.filter(x => / landed$/.test(x.what)).map(x => ({ t: at(x), what: x.what.replace(/ landed$/, ""), failed: x.failed || 0 }));
  const settleClick = A.actions.find(x => x.what === "settle");
  // gaps: from each landed action to the next moment the world gives the player something new to act on
  // (a day reveal, the settlement becoming available) or to the next action, whichever comes first.
  const events = [...reveals.map((t, k) => ({ t, what: `day ${k + 1} revealed` })), { t: resolve, what: "settlement available" }].filter(e => e.t != null).sort((x, y) => x.t - y.t);
  const gaps = acts.map(x => { const nxt = events.find(e => e.t > x.t); return { after: x.what, at_s: x.t, next: nxt ? nxt.what : null, wait_s: nxt ? +(nxt.t - x.t).toFixed(1) : null }; });
  const lastInSeason = [...acts].filter(x => x.what !== "settle").pop();
  out.push({
    run: process.argv[a].split("/").pop(), scenario: r.scenario, strategy: A.strategy, drive: A.drive,
    player_actions: acts,
    day_reveals_s: reveals,
    wait_from_plan_to_day1_s: acts[0] && reveals[0] != null ? +(reveals[0] - acts[0].t).toFixed(1) : null,
    longest_wait_after_an_action_s: Math.max(...gaps.map(g => g.wait_s || 0)),
    final_reveal_s: reveals[7],
    settlement_available_s: resolve,
    final_reveal_to_settlement_available_s: resolve != null && reveals[7] != null ? +(resolve - reveals[7]).toFixed(1) : null,
    settle_clicked_s: settleClick ? at(settleClick) : null,
    report_s: outcome ? at(outcome) : null,
    last_in_season_action_s: lastInSeason ? lastInSeason.t : null,
    wait_from_last_in_season_action_to_settlement_s: lastInSeason && resolve != null ? +(resolve - lastInSeason.t).toFixed(1) : null,
    gaps,
  });
}
console.log(JSON.stringify(out, null, 2));
