#!/usr/bin/env node
// Builds a public replay file from a COMPLETED season record (written by app/season.js at the report):
//   node scripts/make-replay.js <evidence/.../run-*.json> <app/public/replays/name.json>
// Only data that was already public on the chain by the end of the season is copied: the revealed path with its
// salts and reveal signatures, the city service, treasury flows, the report and the player-facing log with signatures.
// Nothing here can send a transaction; the replay page only reads this file.
"use strict";
const fs = require("fs");
const [, , src, dst] = process.argv;
const r = JSON.parse(fs.readFileSync(src, "utf8"));
if (!r.commitment || !r.finalView || r.finalView.phase !== "reported") { console.error("Not a completed season record with a commitment."); process.exit(1); }
const v = r.finalView;
const out = {
  kind: "Recorded Season Replay", source: src.replace(/^.*?evidence\//, "evidence/"), recordedAt: r.finished, world: r.world, generator: r.generator || null,
  family: v.family || r.scenario, start: v.start, tickSecs: v.tickSecs, nTicks: v.nTicks, deadlineDay: v.event.deadlineDay, rules: v.rules,
  odds: v.odds || null, ticks: v.ticks, service: v.city.service, unitsTotal: v.city.units, treasury: v.treasury, event: v.event, perp: v.perp, report: v.report,
  repairsWithoutUnits: v.repairsWithoutUnits, merkleRoot: r.commitment.merkleRoot, reveals: r.commitment.ticks.map(t => ({ tick: t.tick, sig: t.revealSig })),
  log: (r.log || []).filter(e => ["you", "treasury", "world", "tick", "info", "perp"].includes(e.kind)).map(e => ({ t: e.t, kind: e.kind, text: e.text, sig: e.sig })),
};
fs.mkdirSync(require("path").dirname(dst), { recursive: true });
fs.writeFileSync(dst, JSON.stringify(out, null, 1));
console.log("replay written:", dst, `(${out.log.length} log entries, ${out.ticks.length} days)`);
