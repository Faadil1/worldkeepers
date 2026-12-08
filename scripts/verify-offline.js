#!/usr/bin/env node
// Offline evidence verifier. No validator, no network, no dependencies beyond Node.
//   node scripts/verify-offline.js [season-record.json ...]
// It checks EVIDENCE-FILE INTEGRITY only:
//   1. every committed program binary and the IDL match their SHA256SUMS manifests;
//   2. for each recorded season: every revealed tick's Merkle leaf, recomputed from (world, tick, demand, index, salt),
//      folds up to the recorded Merkle root; and the revealed path in the record agrees with the city service the
//      record reports.
// It does NOT prove that any transaction landed on a chain, or that the recorded root is the one stored in the
// world account. For that, replay the signatures against a validator (see evidence/v0.4/VERIFICATION.md).
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const ROOT = path.join(__dirname, "..");
let pass = 0, fail = 0;
const ok = (c, msg) => { console.log(`${c ? "PASS" : "FAIL"}  ${msg}`); c ? pass++ : fail++; };
const sha = (...b) => crypto.createHash("sha256").update(Buffer.concat(b)).digest();

// 1. binaries and IDL
for (const dir of ["evidence/v0.4/binaries", "fixtures/programs"]) {
  const man = path.join(ROOT, dir, "SHA256SUMS"); if (!fs.existsSync(man)) { ok(false, `${dir}/SHA256SUMS missing`); continue; }
  for (const line of fs.readFileSync(man, "utf8").split("\n").filter(Boolean)) {
    const [hash, name] = line.trim().split(/\s+\*?/); const f = name.includes("/") ? path.join(ROOT, name) : path.join(ROOT, dir, name);
    ok(fs.existsSync(f) && crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex") === hash, `${dir}/${name} sha256 ${hash.slice(0, 12)}…`);
  }
}

// base58 decode (Solana public keys), so this script needs no packages
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58(s) { let n = 0n; for (const ch of s) { const v = B58.indexOf(ch); if (v < 0) throw new Error("bad base58"); n = n * 58n + BigInt(v); }
  const out = []; while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; } for (const ch of s) { if (ch === "1") out.unshift(0); else break; } return Buffer.from(out); }
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };

// 2. season records (default: every record under evidence/fss-05/ that carries a commitment)
function records() {
  if (process.argv.length > 2) return process.argv.slice(2);
  const out = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith(".json")) out.push(f); } };
  walk(path.join(ROOT, "evidence/fss-05")); return out;
}
let seasons = 0;
for (const f of records()) {
  let r; try { r = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { continue; }
  if (!r.commitment || !r.world) continue; seasons++;
  const c = r.commitment, world = b58(r.world), rel = path.relative(ROOT, f);
  const leaves = c.ticks.map(t => sha(Buffer.from(c.leafDomain), world, u16(t.tick), u64(t.demand), u64(t.indexE6), Buffer.from(t.salt, "hex")));
  let level = leaves.slice(); let n = 1; while (n < level.length) n <<= 1; while (level.length < n) level.push(Buffer.alloc(32));
  while (level.length > 1) { const nx = []; for (let i = 0; i < level.length; i += 2) nx.push(sha(Buffer.from(c.nodeDomain), level[i], level[i + 1])); level = nx; }
  ok(level[0].toString("hex") === c.merkleRoot, `${rel}: 8 leaves fold to the recorded Merkle root ${c.merkleRoot.slice(0, 16)}…`);
  ok(c.ticks.every(t => /^[0-9a-f]{64}$/.test(t.salt)), `${rel}: every tick has a 32-byte salt`);
  ok(c.ticks.every(t => t.demand <= 2_000_000 && t.indexE6 >= 500_000 && t.indexE6 <= 5_000_000), `${rel}: every tick is inside the world's bounds (demand <= 2.0 GW, index 0.5-5.0)`);
  const sv = r.finalView && r.finalView.city && r.finalView.city.service;
  if (sv) ok(sv.every((x, i) => Math.round(x.demand * 1e6) === c.ticks[i].demand), `${rel}: the revealed path matches the city service the record reports`);
  ok(c.ticks.every(t => t.revealSig), `${rel}: every tick names its reveal transaction (checkable on a validator, not here)`);
}
ok(seasons > 0, `${seasons} season record(s) with a commitment found`);
console.log(`\n${pass} passed, ${fail} failed. Evidence-file integrity only: this does not show that any transaction landed on-chain.`);
process.exit(fail ? 1 : 0);
