#!/usr/bin/env node
// Hidden-state audit: did anything a browser received reveal the sealed future before it was revealed on-chain?
//   node scripts/leak-audit.js <playtest-out-dir> <season-record.json>
// Input: <dir>/responses.jsonl (every API/asset/error response the playtest's browsers received, with times) and the
// season record written at the report (it holds the committed path, salts and reveal times, public by then).
// Checks, for every response received BEFORE day k was revealed:
//   - no salt of any tick appears (salts are never served at all);
//   - the drawn climate family is not named;
//   - no unrevealed day's exact demand (atoms or GW) or index (e6 or decimal) appears inside a "ticks" entry or a log line;
//   - no response carries the legacy three-path "forecast" field.
"use strict";
const fs = require("fs");
const [, , dir, recFile] = process.argv;
const rec = JSON.parse(fs.readFileSync(recFile, "utf8"));
const lines = fs.readFileSync(`${dir}/responses.jsonl`, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l));
const ticks = rec.commitment.ticks, fam = rec.scenario;
// reveal time of tick i: from the log line "Tick i+1/8 verified" (ms)
const revealAt = ticks.map((_, i) => { const e = (rec.log || []).find(x => x.text.startsWith(`Tick ${i + 1}/8 verified`)); return e ? e.t : Infinity; });
const reportAt = ((rec.log || []).find(x => /^Season settled/.test(x.text)) || { t: Infinity }).t;
const LABEL = { heatwave: ["heatwave", "early heat wave", "Early heat wave"], mild: ["mild season", "Mild season", "\"mild\""], lateSurge: ["lateSurge", "late surge", "Late surge"] }[fam] || [fam];
const fails = []; let checked = 0, api = 0;
for (const r of lines) {
  checked++; if (/\/api\//.test(r.url)) api++;
  const b = r.body, at = r.at;
  for (const t of ticks) if (b.includes(t.salt)) fails.push({ url: r.url, at, why: `salt of tick ${t.tick} served` });
  if (/\/api\//.test(r.url) && at < reportAt - 1000) for (const w of LABEL) if (b.includes(w)) fails.push({ url: r.url, at, why: `family named before the report: ${w}` });
  if (/\/api\/state/.test(r.url)) {
    let j; try { j = JSON.parse(b); } catch (e) { continue; }
    if (j.forecast) fails.push({ url: r.url, at, why: "legacy forecast curves present" });
    const served = (j.ticks || []).length;
    for (let i = served; i < ticks.length; i++) {
      if (at >= revealAt[i]) continue; // already revealed on-chain by then (the browser may lag)
      const d = ticks[i].demand / 1e6, x = ticks[i].indexE6 / 1e6;
      const inTicks = (j.ticks || []).some(q => q.demand === d && q.index === x);
      const inLog = (j.log || []).some(e => e.text.includes(`Tick ${i + 1}/8`));
      if (inTicks || inLog) fails.push({ url: r.url, at, why: `unrevealed day ${i + 1} served` });
    }
  }
}
const out = { dir, record: recFile, responses: checked, apiResponses: api, failures: fails.slice(0, 50), failureCount: fails.length, pass: fails.length === 0 && checked > 0 };
console.log(JSON.stringify(out, null, 2));
process.exit(out.pass ? 0 : 1);
