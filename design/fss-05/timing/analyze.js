// FSS-05 timing analysis of recorded seasons (the season Recorder JSON: every transaction with its time).
// Usage: node analyze.js <tickSecs> <run.json> [<tickSecs> <run.json> ...]
// All times are seconds from season creation (the moment the player presses "start").
const fs = require("fs");
const rows = [];
for (let a = 2; a < process.argv.length; a += 2) {
  const T = Number(process.argv[a]), f = process.argv[a + 1], r = JSON.parse(fs.readFileSync(f, "utf8"));
  const t0 = Date.parse(r.started), at = x => (Date.parse(x.at) - t0) / 1000;
  const steps = r.steps.filter(x => !/keeper crank|liquidation keeper|warm-up crank/.test(x.label));
  const first = re => { const x = steps.find(y => re.test(y.label)); return x ? at(x) : null; };
  const last = re => { const x = [...steps].reverse().find(y => re.test(y.label)); return x ? at(x) : null; };
  const ready = first(/^bind_event$/), tick0 = first(/^reveal tick0$/), tick7 = first(/^reveal tick7$/);
  const PLAYER = /^(player commit_event|perp_open|perp_deposit|player perp_trade|build_infrastructure)$/;
  const prePlayer = steps.filter(x => PLAYER.test(x.label) && at(x) < tick0).map(at);
  const planDone = prePlayer.length ? Math.max(...prePlayer) : ready;
  const launch = first(/^launch event market$/), resolve = first(/^resolve_event$/), outcome = last(/^city_outcome$/);
  const fails = steps.filter(x => x.ok === false && !/expect/i.test(x.label)).length;
  const sigs = steps.filter(x => x.signature).length;
  const seasonEnd = tick7 + T;                                   // end of day 8's decision window
  rows.push({
    run: f.split("/").pop().replace(/\.json$/, ""), tickSecs: T,
    setup_s: ready, plan_confirmed_s: planDone, launch_s: launch, day1_s: tick0, day8_revealed_s: tick7,
    season_end_s: +seasonEnd.toFixed(1), resolve_s: resolve, report_s: outcome,
    planning_window_s: +(tick0 - ready).toFixed(1),
    wait_after_plan_s: +(tick0 - planDone).toFixed(1),             // scripted player confirms at once: upper bound of idle time
    dead_tail_s: resolve == null ? null : +Math.max(0, resolve - seasonEnd).toFixed(1),
    settlement_s: outcome == null || resolve == null ? null : +(outcome - resolve).toFixed(1),
    total_s: outcome, signatures: sigs, failed_steps: fails,
  });
}
console.log(JSON.stringify(rows, null, 2));
