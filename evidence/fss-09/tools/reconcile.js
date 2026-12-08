// Treasury reconciliation from a season record's final view: start - spend - stakes + proceeds - repairs paid = available,
// and the available figure equals the session vault's balance on chain at the report.
const r = JSON.parse(require("fs").readFileSync(process.argv[2], "utf8")); const v = r.finalView || {}, t = v.treasury || {}, rep = v.report || {};
const n = x => Number(x || 0);
const expect = 100 - n(t.infraSpent) - n(t.eventStake) - n(t.perpCollateral) + n(t.eventProceeds) + n(t.perpProceeds) - n(rep.repairPaid) / 1e6;
const out = { record: process.argv[2].split("/").pop(), phase: v.phase, start: 100, infraSpent: n(t.infraSpent), eventStake: n(t.eventStake), perpCollateral: n(t.perpCollateral),
  eventProceeds: n(t.eventProceeds), perpProceeds: n(t.perpProceeds), repairPaid: n(rep.repairPaid) / 1e6, expected: +expect.toFixed(6), available: n(t.available),
  difference: +(n(t.available) - expect).toFixed(6), reportAvailable: rep.available, vaultBalance: rep.vaultBalance, vaultMatches: rep.available === rep.vaultBalance };
out.pass = v.phase === "reported" && Math.abs(out.difference) < 1e-6 && out.vaultMatches;
console.log(JSON.stringify(out, null, 1)); process.exit(out.pass ? 0 : 1);
