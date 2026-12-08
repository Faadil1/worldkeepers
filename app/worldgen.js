// Worldkeepers season generator, version wk-seasons-v1.
// A season is drawn from three public climate families with bounded random variation. The draw happens on the
// server before the world is created, from 32 fresh random bytes; the path is then committed on-chain under a
// salted Merkle root and cannot change. The generator never sees the player's actions.
// What is public: this file (the families and their bounds) and a Monte Carlo outlook computed from it with a
// fixed public seed. What is secret until each day's reveal: the drawn seed, the family and the path.
// This is NOT author-independent randomness: the server draws the seed and knows the path (see the README).
"use strict";
const crypto = require("crypto");

const VERSION = "wk-seasons-v1";
const DAYS = 8, DEADLINE_DAYS = 5, THRESHOLD = 1.0;
const FAMILIES = ["heatwave", "mild", "lateSurge"];
// Public parameters (GW for demand, price index relative to 1.000 before day 1). Bounds are inclusive.
const PARAMS = {
  day1: [0.55, 0.70], day2Rise: [0.00, 0.15], noise: 0.03,
  heatwave: { peakDay: [3, 4], peak: [1.00, 1.35], decay: [0.06, 0.16] },
  mild: { peakDay: [4, 7], peak: [0.80, 0.97], decay: [0.03, 0.08] },
  lateSurge: { peakDay: [5, 7], peak: [1.00, 1.30], decay: [0.05, 0.12] },
  // prices: heat above the pivot pushes the index up; cooler days ease it back slowly towards 1.000
  index: { start: 1.0, heatSens: 0.45, pivot: 0.85, coolSens: 0.10, revert: 0.04, noise: 0.015, min: 0.75, max: 1.80 },
  demandStep: 0.005, indexStep: 0.0005,
};

// Deterministic stream of uniforms from a 32-byte seed (sha256 in counter mode).
function stream(seed) {
  let ctr = 0, buf = Buffer.alloc(0), off = 0;
  return () => {
    if (off + 6 > buf.length) { buf = crypto.createHash("sha256").update(seed).update(Buffer.from(String(ctr++))).digest(); off = 0; }
    const v = buf.readUIntBE(off, 6) / 2 ** 48; off += 6; return v;
  };
}
const round = (x, s) => Math.round(x / s) * s;

// Returns { family, demand: [GW x8], index: [x8] } for a seed. `family` may be forced only by test code.
function generate(seed, family) {
  const u = stream(seed), U = ([a, b]) => a + (b - a) * u(), I = ([a, b]) => a + Math.floor(u() * (b - a + 1));
  const fam = family || FAMILIES[Math.floor(u() * FAMILIES.length)];
  const P = PARAMS[fam];
  const d1 = U(PARAMS.day1), d2 = d1 + U(PARAMS.day2Rise);
  const peakDay = I(P.peakDay), peak = U(P.peak), decay = U(P.decay);
  const demand = [];
  for (let day = 1; day <= DAYS; day++) {
    let d;
    if (day === 1) d = d1; else if (day === 2) d = Math.min(d2, peak);
    else if (day < peakDay) d = d2 + (peak - d2) * (day - 2) / (peakDay - 2);
    else if (day === peakDay) d = peak;
    else d = peak - decay * (day - peakDay);
    if (day > 2 && day !== peakDay) d += (u() * 2 - 1) * PARAMS.noise;
    // a family's identity is its peak: no other day may cross it, and mild never reaches the heat line
    d = Math.min(d, day === peakDay ? peak : peak - 0.01);
    if (fam === "mild") d = Math.min(d, THRESHOLD - 0.03);
    demand.push(+round(Math.max(0.40, d), PARAMS.demandStep).toFixed(3));
  }
  const X = PARAMS.index, index = [X.start];
  for (let k = 1; k < DAYS; k++) {
    const prev = index[k - 1], d = demand[k];
    const v = prev + X.heatSens * Math.max(0, d - X.pivot) - X.coolSens * Math.max(0, X.pivot - d) - X.revert * (prev - X.start) + (u() * 2 - 1) * X.noise;
    index.push(+round(Math.min(X.max, Math.max(X.min, v)), PARAMS.indexStep).toFixed(4));
  }
  return { family: fam, demand, index };
}
const eventYes = path => Math.max(...path.demand.slice(0, DEADLINE_DAYS)) >= THRESHOLD;

// Public outlook: a Monte Carlo sample of the generator with a fixed PUBLIC seed. It describes the distribution,
// never the drawn season. Conditioning on revealed days uses only public observations.
let SAMPLE = null;
function sample(n = 20000) {
  if (SAMPLE && SAMPLE.length === n) return SAMPLE;
  SAMPLE = []; for (let i = 0; i < n; i++) SAMPLE.push(generate(crypto.createHash("sha256").update(`${VERSION}/outlook/${i}`).digest()));
  return SAMPLE;
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
function wq(pairs, p) { // weighted quantile of [value, weight]
  const s = [...pairs].sort((a, b) => a[0] - b[0]), tot = s.reduce((a, x) => a + x[1], 0); let acc = 0;
  for (const [v, w] of s) { acc += w; if (acc >= p * tot) return v; } return s[s.length - 1][0];
}
// observed: revealed demand values so far (GW). Returns per-day ranges and the chance the heat line is reached by the deadline.
function outlook(observed = []) {
  const S = sample(), h = 0.04;
  const w = S.map(p => observed.reduce((a, d, i) => a * Math.exp(-0.5 * ((p.demand[i] - d) / h) ** 2), 1));
  const W = w.reduce((a, x) => a + x, 0), ess = W * W / w.reduce((a, x) => a + x * x, 0);
  const days = [];
  for (let k = 0; k < DAYS; k++) {
    if (k < observed.length) { days.push({ day: k + 1, observed: observed[k] }); continue; }
    const pr = S.map((p, i) => [p.demand[k], w[i]]);
    days.push({ day: k + 1, low: +wq(pr, 0.05).toFixed(2), mid: +wq(pr, 0.5).toFixed(2), high: +wq(pr, 0.95).toFixed(2),
      overLine: +(S.reduce((a, p, i) => a + (p.demand[k] >= THRESHOLD ? w[i] : 0), 0) / W).toFixed(2) });
  }
  const heatByDeadline = observed.slice(0, DEADLINE_DAYS).some(d => d >= THRESHOLD) ? 1
    : +(S.reduce((a, p, i) => a + (eventYes(p) ? w[i] : 0), 0) / W).toFixed(2);
  return { model: VERSION, sampleSize: S.length, effectiveSample: Math.round(ess), days, heatByDeadline };
}
// The prior chance the heat line is reached by the deadline, used to price the scripted underwriter's stake.
function priorYes() { const S = sample(); return S.filter(eventYes).length / S.length; }

// rulesHash commits to the public rules only (identical for every season with the same configuration).
function rulesHash(cfg) {
  const canon = JSON.stringify({ game: "worldkeepers/halden", generator: VERSION, params: PARAMS, families: FAMILIES, days: DAYS, deadlineDays: DEADLINE_DAYS, threshold: THRESHOLD, ...cfg });
  return crypto.createHash("sha256").update(canon).digest();
}

module.exports = { VERSION, FAMILIES, PARAMS, DAYS, DEADLINE_DAYS, THRESHOLD, generate, eventYes, outlook, priorYes, sample, rulesHash, q };
