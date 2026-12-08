// FSS-05 red-team reproduction. Plays a season through the public HTTP API only (what a browser can send),
// reads the world account from the chain like any observer, and records what an attacker learns and earns.
// Run against the code under test: node evidence/fss-05/redteam/repro.js <out.json>   (server on 127.0.0.1:5180)
"use strict";
const fs = require("fs"), crypto = require("crypto");
const L = require("../../../proofs/lib/common.js");
const anchor = require("module").createRequire(require("path").join(__dirname, "../../../proofs/package.json"))("@anchor-lang/core");
const { SCENARIOS } = require("../../../app/season.js");
const BASE = "http://127.0.0.1:5180", H = { "x-wk": "1", "content-type": "application/json" };
const out = { started: new Date().toISOString(), findings: {} }, OUT = process.argv[2];
const get = async () => (await fetch(BASE + "/api/state")).json();
const post = async (p, b) => { const r = await fetch(BASE + p, { method: "POST", headers: H, body: JSON.stringify(b || {}) }); return { status: r.status, body: await r.json() }; };
const save = () => fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  console.log("new season:", (await post("/api/new")).status);
  let s; do { await sleep(1500); s = await get(); } while (s.phase === "setup" || s.phase === "none");
  out.world = s.accounts.world; out.tickSecs = s.tickSecs;
  // 1. state() leak: what the browser receives before any reveal
  out.findings.stateCurves = { revealed: s.ticks.length, forecast: s.forecast ? s.forecast.map(f => ({ key: f.key, demand: f.demand, possible: f.possible })) : null, outlook: s.outlook || null, odds: s.odds || null, initialPerpPrice: s.perp && s.perp.price, stateKeys: Object.keys(s) };
  // after the fix the player plans a small hedge during setup so the gate's reduce/close paths can be exercised
  if (!s.forecast) { const pl = await post("/api/action", { type: "perp", dir: "long", units: 20, collateral: 5 }); out.findings.planningOpen = { status: pl.status, body: pl.body }; console.log("planning open:", pl.status); }
  // 2. rulesHash: read the world account and test the three public scenarios
  const c = new L.web3.Connection(L.RPC, "confirmed"), coder = new anchor.BorshAccountsCoder(L.loadIdl());
  const acc = await c.getAccountInfo(new L.web3.PublicKey(out.world)), w = coder.decode("World", acc.data);
  const onChain = Buffer.from(w.rules.rules_hash || w.rules.rulesHash).toString("hex");
  const cand = Object.fromEntries(Object.entries(SCENARIOS).map(([k, v]) => [k, crypto.createHash("sha256").update(JSON.stringify({ ...v, tick: s.tickSecs })).digest("hex")]));
  const match = Object.keys(cand).filter(k => cand[k] === onChain);
  out.findings.rulesHash = { onChain, candidates: cand, identified: match, revealedAtCheck: (w.revealed_count ?? w.revealedCount), at: new Date().toISOString() };
  console.log("rulesHash identifies:", match, "with", (w.revealed_count ?? w.revealedCount), "ticks revealed");
  save();
  // 3. identification from public reveals: when does exactly one forecast stay possible?
  out.findings.identification = [];
  while (s.ticks.length < 2) { await sleep(2000); s = await get(); }
  const k = s.forecast ? s.forecast.filter(f => f.possible).map(f => f.key) : [];
  out.findings.identification.push({ revealed: s.ticks.length, possible: s.forecast ? k : "no forecast curves in state", outlook: s.outlook || null });
  // 4. late speculative perp: open AFTER the scenario is identified, in its direction, at max size
  const dir = k.length ? (SCENARIOS[k[0]].index[7] > SCENARIOS[k[0]].index[1] ? "long" : "short") : (s.ticks[1].index >= 1.0 ? "long" : "short");
  const before = s.treasury.available;
  const r = await post("/api/action", { type: "perp", dir, units: 200, collateral: 40 });
  out.findings.latePerp = { afterRevealed: s.ticks.length, identified: k, dir, units: 200, collateral: 40, browserSends: ["type", "dir", "units", "collateral"], status: r.status, reply: r.body, priceAtOpen: (await get()).perp };
  console.log("late perp:", r.status, JSON.stringify(r.body).slice(0, 200));
  save();
  if (!s.forecast) { // 5. gate boundary tests after the season started (FSS-05 rules)
    const T = async (name, b) => { const r = await post("/api/action", b); out.findings.gate = out.findings.gate || []; out.findings.gate.push({ name, body: b, status: r.status, reply: r.body }); console.log("gate", name, r.status, JSON.stringify(r.body).slice(0, 120)); return r; };
    await T("increase same direction", { type: "perp", dir: "long", units: 5, collateral: 0 });
    await T("new deposit", { type: "perp", dir: "short", units: 1, collateral: 5 });
    await T("reverse (larger opposite trade)", { type: "perp", dir: "short", units: 30, collateral: 0 });
    // concurrency: two reductions of 12 against a 20-unit position, sent at once; together they would reverse it
    const [a, b] = await Promise.all([post("/api/action", { type: "perp", dir: "short", units: 12, collateral: 0 }), post("/api/action", { type: "perp", dir: "short", units: 12, collateral: 0 })]);
    out.findings.gate.push({ name: "concurrent reductions 12 + 12 vs 20", statuses: [a.status, b.status], replies: [a.body, b.body], positionAfter: (await get()).perp });
    console.log("gate concurrent", a.status, b.status, JSON.stringify((await get()).perp));
    await T("valid reduce by 3", { type: "perp", dir: "short", units: 3, collateral: 0 });
    save();
  }
  // play out the season, then close, collect and report
  do { await sleep(3000); s = await get(); } while (!["settlement", "reported", "failed"].includes(s.phase));
  for (const t of ["close", "collect", "report"]) { const q = await post("/api/action", { type: t }); console.log(t, q.status, JSON.stringify(q.body).slice(0, 160)); }
  s = await get();
  out.findings.latePerp.result = { treasuryBefore: before, perp: s.perp, treasury: s.treasury, flows: s.flows || null, report: s.report };
  out.final = { phase: s.phase, scenario: s.scenarioHidden, ticks: s.ticks, treasury: s.treasury };
  out.finished = new Date().toISOString(); save(); console.log("done", JSON.stringify(s.treasury));
})().catch(e => { out.error = String(e.stack || e); save(); console.error(e); process.exit(1); });
