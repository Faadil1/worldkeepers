// Aggregate validation runs: reconciliation, insurance ratio, leak, verify, passive waits.
const fs = require("fs"), path = require("path");
const dir = process.argv[2], repo = "/home/user/worldkeepers/worldkeepers";
const lines = fs.readFileSync(path.join(dir, "runs.txt"), "utf8").split("\n").filter(l => /exit=/.test(l));
const out = [];
for (const l of lines) {
  const tag = l.split(" ")[0], kv = Object.fromEntries(l.split(" ").slice(1).map(x => x.split("=")));
  const row = { tag, exit: kv.exit, leak: kv.leak, verify: kv.verify, wall: kv.wall };
  try {
    const r = JSON.parse(fs.readFileSync(path.join(repo, kv.record), "utf8")), v = r.finalView || {}, t = v.treasury || {}, rep = v.report || {};
    const n = x => Number(x || 0);
    const repairsPaid = n(rep.repairPaid) / 1e6;
    const expect = 100 - n(t.infraSpent) - n(t.eventStake) - n(t.perpCollateral) + n(t.eventProceeds) + n(t.perpProceeds) - repairsPaid;
    row.available = n(t.available); row.reconcileDiff = +(expect - n(t.available)).toFixed(6);
    row.vaultMatches = rep.available === rep.vaultBalance && rep.unaccountedExternal === "0";
    row.survived = rep.survived; row.family = r.scenario || (r.generator && r.generator.family);
    row.ins = t.eventStake ? `${t.eventSide} ${t.eventStake} -> ${n(t.eventProceeds).toFixed(2)}` : "none";
    const mm = (r.log || []).find(e => /scripted underwriter staked/.test(e.text || ""));
    if (mm) { const m = /staked ([\d.]+) on (YES|NO) against your ([\d.]+)/.exec(mm.text); const p = 0.558;
      if (m) { const S = +m[3], got = +m[1], want = m[2] === "NO" ? S * (1 - p) / p : S * p / (1 - p); row.underwriter = `${got} vs model ${want.toFixed(2)}`; } }
    row.hedge = t.perpCollateral ? `${t.perpCollateral} -> ${n(t.perpProceeds).toFixed(2)}` : "none";
    row.unitsRepairs = `${rep.infraUnits} units, repairs ${repairsPaid.toFixed(2)}`;
  } catch (e) { row.err = e.message; }
  try { row.passive = JSON.parse(fs.readFileSync(path.join(dir, tag + "-passive.json"), "utf8")); } catch (e) {}
  out.push(row);
}
console.log(JSON.stringify(out, null, 1));
