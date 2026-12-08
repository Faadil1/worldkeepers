// FSS-05 strategy analysis over generated seasons (offline; no chain). Uses the published generator (app/worldgen.js)
// and the on-chain city rules (programs/worldkeepers/src/treasury.rs): a unit costs 10 x the last revealed index and
// serves from the next revealed day; repairs = 250 x unserved GW x that day's index; the city survives if the treasury
// can pay the whole repair bill at settlement.
// APPROXIMATIONS (stated, not hidden): the hedge's P&L is units x (index on day 8 - 1.000), with a loss capped at the
// lock (liquidation takes the lock); Percolator's EWMA mark, funding and fees are ignored. The insurance pays
// stake + underwriter stake on a win (pm-AMM parimutuel, no commit fee), ignoring 1-atom rounding.
// Usage: node sim.js [seasons=5000] [seed-label=balance-v1]
"use strict";
const crypto = require("crypto");
const G = require("../../../app/worldgen.js");
const N = Number(process.argv[2] || 5000), LABEL = process.argv[3] || "balance-v1";
const BASE = 0.80, UNIT = 0.05, UNIT_COST = 10, REPAIR = 250, BUDGET = 100;
const p = G.priorYes();
const underwriter = (side, S) => side === "yes" ? S * (1 - p) / p : S * p / (1 - p);

// a strategy: plan (before day 1) + optional reaction after each revealed day
const react = (min) => (st, k, path) => { // after day k is revealed: keep ~0.1 GW of headroom over the latest demand if it is rising
  const cap = BASE + st.units * UNIT, d = path.demand[k], rising = k > 0 && d > path.demand[k - 1];
  if (rising && d > cap - 0.10) { const need = Math.ceil((d + 0.10 - cap) / UNIT), cost = UNIT_COST * path.index[k];
    const n = Math.max(0, Math.min(need, Math.floor((st.cash - min) / cost))); if (n > 0) { st.cash -= n * cost; st.units += n; st.unitsFrom[k + 1] = (st.unitsFrom[k + 1] || 0) + n; } }
};
const STRATS = {
  "passive (do nothing)": { plan: {} },
  "reserve-heavy (react only)": { plan: {}, react: react(40) },
  "infrastructure-heavy": { plan: { build: 6 }, react: react(10) },
  "insurance-heavy": { plan: { ins: ["yes", 50] } },
  "hedge-heavy (hold to day 8)": { plan: { hedge: ["long", 100, 40] } },
  "hedge-heavy (close after first blackout)": { plan: { hedge: ["long", 100, 40] }, closeOnBlackout: true },
  "balanced": { plan: { build: 3, ins: ["yes", 20], hedge: ["long", 40, 15] }, react: react(25), closeOnBlackout: true },
  "late speculative (old rules: bet after day 3)": { plan: {}, late: 3 },
  "late speculative (FSS-05 rules: refused)": { plan: {}, lateRefused: true },
};
function play(strat, path) {
  const st = { cash: BUDGET, units: 0, unitsFrom: {}, ins: null, hedge: null };
  const P = strat.plan;
  if (P.build) { st.cash -= P.build * UNIT_COST; st.units += P.build; st.unitsFrom[0] = P.build; }
  if (P.ins) { st.cash -= P.ins[1]; st.ins = { side: P.ins[0], S: P.ins[1], M: underwriter(P.ins[0], P.ins[1]) }; }
  if (P.hedge) { st.cash -= P.hedge[2]; st.hedge = { dir: P.hedge[0], u: P.hedge[1], lock: P.hedge[2], entry: 1.0 }; }
  let repairs = 0, blackouts = 0, units = 0;
  for (let k = 0; k < 8; k++) {
    units += st.unitsFrom[k] || 0;
    const short = Math.max(0, path.demand[k] - (BASE + units * UNIT));
    if (short > 1e-9) { blackouts++; repairs += short * REPAIR * path.index[k]; }
    if (strat.react && k < 7) strat.react(st, k, path);
    if (strat.closeOnBlackout && st.hedge && !st.hedge.closed && short > 1e-9) { const h = st.hedge, mv = (path.index[k] - h.entry) * (h.dir === "long" ? 1 : -1); h.closed = Math.max(-h.lock, h.u * mv); }
    if (strat.late === k + 1 && !st.hedge) { // old rules: a fresh max bet in the direction the revealed days suggest
      const dir = path.index[k] > 1.0 ? "long" : "short"; st.cash -= 40; st.hedge = { dir, u: 200, lock: 40, entry: path.index[k] };
    }
  }
  if (st.ins) { const yes = G.eventYes(path); if ((st.ins.side === "yes") === yes) st.cash += st.ins.S + st.ins.M; }
  let hedgePnl = 0;
  if (st.hedge) { const h = st.hedge, mv = (path.index[7] - h.entry) * (h.dir === "long" ? 1 : -1); hedgePnl = h.closed !== undefined ? h.closed : Math.max(-h.lock, h.u * mv); st.cash += h.lock + hedgePnl; }
  const survived = st.cash + 1e-9 >= repairs, final = Math.max(0, st.cash - repairs);
  return { survived, blackouts, repairs, final, hedgePnl, family: path.family };
}
const qs = (xs, f) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; };
const rows = [];
const paths = Array.from({ length: N }, (_, i) => G.generate(crypto.createHash("sha256").update(`${LABEL}/${i}`).digest()));
for (const [name, strat] of Object.entries(STRATS)) {
  const r = paths.map(pp => play(strat, pp));
  const fam = f => { const a = r.filter(x => x.family === f); return +(a.filter(x => x.survived).length / a.length * 100).toFixed(1); };
  rows.push({ strategy: name, survived_pct: +(r.filter(x => x.survived).length / N * 100).toFixed(1), no_blackout_pct: +(r.filter(x => x.blackouts === 0).length / N * 100).toFixed(1),
    survived_by_family_pct: { heatwave: fam("heatwave"), mild: fam("mild"), lateSurge: fam("lateSurge") },
    repairs_mean: +(r.reduce((a, x) => a + x.repairs, 0) / N).toFixed(1), repairs_p90: +qs(r.map(x => x.repairs), 0.9).toFixed(1),
    final_mean: +(r.reduce((a, x) => a + x.final, 0) / N).toFixed(1), final_p10: +qs(r.map(x => x.final), 0.1).toFixed(1), final_p50: +qs(r.map(x => x.final), 0.5).toFixed(1), final_p90: +qs(r.map(x => x.final), 0.9).toFixed(1),
    worst_family: ["heatwave", "mild", "lateSurge"].sort((a, b) => fam(a) - fam(b))[0] });
}
console.log(JSON.stringify({ seasons: N, label: LABEL, generator: G.VERSION, priorYes: +p.toFixed(3), approximations: "hedge P&L = units x (day-8 index - entry), loss capped at lock; no EWMA/funding/fees", rows }, null, 2));
