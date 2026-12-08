// Worldkeepers client (FSS-06). The city is the interface; the sheet holds one thing at a time.
// Everything shown comes from the server's chain read model (GET api/state). Drafts live only in this
// page until the player confirms; previews are arithmetic on public rules and are labelled as such.
"use strict";
const $ = id => document.getElementById(id);
const fmt = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? "—" : Number(x).toFixed(d));
const signed = x => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + fmt(Math.abs(x));
const mmss = s => (s <= 0 ? "0:00" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const short = sig => sig ? `${sig.slice(0, 5)}…${sig.slice(-4)}` : "";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The page's CSP forbids inline style attributes; layout values travel as data-css and are applied via the CSSOM.
function applyCss(root) { root.querySelectorAll("[data-css]").forEach(e => { for (const d of e.dataset.css.split(";")) { const i = d.indexOf(":"); if (i > 0) e.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); } }); }

// ---------------------------------------------------------------- accessibility helpers
// One polite live region for meaningful changes only (a day revealed, a blackout, an action recorded, settlement).
// Countdowns are never announced.
function announce(msg) { const a = $("announce"); if (!a || !msg || announce.last === msg) return; announce.last = msg; a.textContent = ""; setTimeout(() => (a.textContent = msg), 60); }
// Re-rendering replaces buttons; put keyboard focus back on the equivalent control so a keyboard or switch user
// never loses their place.
const FOCUS_KEYS = ["id", "data-d", "data-ins", "data-hedge", "data-hadj", "data-go", "data-tool", "data-retry", "data-dismiss", "data-prot", "data-close", "data-k"];
function focusKey(el, root) {
  if (!el || el === document.body || !root.contains(el)) return null;
  const parts = []; for (const k of FOCUS_KEYS) if (el.hasAttribute(k)) parts.push(`[${k}="${CSS.escape(el.getAttribute(k))}"]`);
  const st = el.closest(".stepper"), det = el.closest("details[data-k]");
  const own = el.tagName.toLowerCase() + parts.join("");
  return st ? `.stepper[data-id="${st.dataset.id}"] ${own}` : det && el.tagName === "SUMMARY" ? `details[data-k="${det.dataset.k}"] > summary` : parts.length ? own : null;
}
function keepFocus(root, fn) {
  const key = focusKey(document.activeElement, root); fn();
  if (key) { const t = root.querySelector(key); if (t && !t.disabled) t.focus({ preventScroll: true }); else if (t) { const alt = t.closest(".stepper") && t.closest(".stepper").querySelector("button:not(:disabled)"); (alt || root).focus({ preventScroll: true }); } }
}
const WIDE = matchMedia("(min-width: 1600px) and (min-height: 800px)"); // the overview column is shown (see style.css)
const STEP_NAMES = { units: "grid units", insAmt: "heat cover credits", hedgeSize: "price protection size", hedgeLock: "credits reserved for protection", buildN: "units to build", hSize: "size", hLock: "reserved credits to add", lUnits: "grid units", lAmt: "credits of cover", lPrice: "power price" };

// Public rules (also in app/season.js); used only before the server's read model exists (during setup).
const RULES0 = { threshold: 1.0, baseCapacity: 0.8, unitCapacity: 0.05, unitCostAtIndex1: 10, budget: 100, repairPerGwTick: 250 };
const SCEN = { heatwave: "an early heat wave", mild: "a mild season", lateSurge: "a late surge" };

// STATIC: the public static site (Cloudflare Pages) has no game server. It shows the start screen, the lessons (from a
// frozen copy of the published model) and links to the live world, which runs elsewhere and may be offline.
const STATIC = !!document.querySelector('meta[name="wk-static"]');
let LIVE = null; // static site: { url, note } from live.json, written at deploy time
let notice = null; // a message on the start screen: busy, paused, limit, session ended
let S = null, polledAt = 0, offline = false, MODEL = null; // MODEL: the published season model before any day (GET api/model)
let draft = { units: 0, insSide: null, insAmt: 20, hedgeDir: null, hedgeSize: 30, hedgeLock: 10 };
let run = null;           // { title, steps:[{label,type,body,status,txs,error}], done }
let panel = null;         // "build" | "hedge" | "insurance" | null (season tools)
let queued = false;       // the player confirmed during setup: send as soon as Halden is ready
let landSeq = 0, openDet = new Set(); // landSeq: count of actions that landed (the chip on the map); openDet: expanded details
let planSent = false, dismissed = {}, buildN = 1, hedgeAdj = { dir: "long", size: 20, lock: 10 }, world = null;

const R = () => (S && S.rules) || RULES0;
const now = () => (S && S.now ? S.now + (Date.now() - polledAt) / 1000 : 0);
const phase = () => (S ? S.phase : "none");
const ready = () => S && !["none", "setup", "failed", "unreachable"].includes(phase());

// The live world: a button on the game server; on the static site, a link to wherever the live world runs today.
function liveCard() {
  const what = `<span>About 7 minutes. The weather is sealed, then revealed one day every 40 s.</span><small>Real transactions on a local Solana validator (localnet, test tokens)${S && S.guest ? " · no account, no wallet · one player at a time" : S && S.static ? " · no account, no wallet" : ""}</small>`;
  if (!STATIC) return `<button class="entry-card" id="again"><b>Live World</b>${what}</button>`;
  if (!LIVE || !/^https:\/\//.test(LIVE.url || "")) return `<div class="entry-card off"><b>Live World</b><span>Not online right now. It runs on the team's machine during demo hours.</span><small>Practice and the recorded season work at any time</small></div>`;
  return `<a class="entry-card" id="liveGo" href="${esc(LIVE.url)}" rel="noopener"><b>Live World ↗</b>${what}<small>${esc(LIVE.note || "Runs on the team's machine: it can be offline or busy")}</small></a>`;
}
function toast(msg, ok) { const t = $("toast"); t.textContent = msg; t.className = "toast" + (ok ? " ok" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ok ? 2600 : 7000); }

// ---------------------------------------------------------------- server
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, credentials: "same-origin", headers: { "content-type": "application/json", "x-wk": "1", ...(opts.headers || {}) } });
  let j = {}; try { j = await r.json(); } catch (e) { j = { error: "Unexpected reply from the server." }; }
  if (r.status === 401) { if (!j.guest) { location.href = "login"; throw new Error("Please sign in again."); } S = { phase: "none", guest: true }; notice = j.error; }
  return { ok: r.ok, status: r.status, j };
}
async function poll() {
  if (STATIC) { S = { phase: "none", static: true }; render(); return; }
  try { const { ok, j } = await api("api/state"); if (ok) { S = j; polledAt = Date.now(); offline = false; } else { offline = true; if (j.paused) { S = { phase: "none", guest: true }; notice = j.error; } } }
  catch (e) { offline = true; if (!S) S = { phase: "unreachable" }; }
  if (S && S.accounts && S.accounts.world !== world) onNewWorld(S.accounts.world);
  if (queued && phase() === "pre-season" && !run) { queued = false; confirmPlan(); }
  render();
}
function onNewWorld(w) {
  world = w; const saved = JSON.parse(sessionStorage.getItem("wk:" + w) || "{}");
  planSent = !!saved.planSent; dismissed = saved.dismissed || {};
  // a reload after the plan was sent: anything already on-chain counts as sent
  if (S.treasury && (S.city.units > 0 || S.treasury.eventState > 0 || S.treasury.perpCollateral > 0)) planSent = true;
}
// Active time: seconds with a decision in front of the player, kept apart from elapsed time.
function activeTime() { return world ? JSON.parse(sessionStorage.getItem("wk:act:" + world) || "{}") : {}; }
function decisionOpen() { const p = phase(); return (!planSent && ["setup", "pre-season"].includes(p)) || !!currentCard() || (!!panel && ["pre-season", "season", "awaiting-resolution"].includes(p)) || p === "settlement"; }
function tickActive() {
  if (!world || !S) return; const a = activeTime(); if (!a.first) a.first = Date.now();
  if (phase() === "reported") { if (!a.end) a.end = Date.now(); } else if (decisionOpen()) a.secs = (a.secs || 0) + 1;
  sessionStorage.setItem("wk:act:" + world, JSON.stringify(a));
}
function remember() { if (world) sessionStorage.setItem("wk:" + world, JSON.stringify({ planSent, dismissed })); }

// Sequential transactions with per-step progress. A failed step does not stop the independent steps after it;
// the player then sees exactly what landed (with signatures) and can retry or drop what failed.
async function runSteps(title, steps, after) {
  if (run && !run.done) return; // one action at a time: a second tap while sending does nothing
  run = { title, steps: steps.map(s => ({ ...s, status: "waiting", txs: [], error: null })), done: false, after };
  render();
  for (const st of run.steps) await doStep(st);
  run.done = true; finishRun();
}
// Success: no receipt screen to dismiss. A small chip on the map says what landed (signatures stay in the City log)
// and the sheet goes straight back to the city's next decision. Failure: the step list stays, with Retry.
function finishRun() {
  const r = run; if (!r || !r.done) return;
  if (r.steps.every(s => s.status === "done")) {
    const n = r.steps.reduce((a, s) => a + (s.txs.length || 1), 0);
    landed(`${r.title}: recorded`, `${n} transaction${n === 1 ? "" : "s"} on the local chain · City log`);
    run = null; if (r.after) r.after();
  }
  render(); poll();
}
function landed(h, sub) {
  announce(`${h}. ${sub}.`);
  const L = $("landed"); L.dataset.seq = String(++landSeq); L.innerHTML = `<b>✓ ${esc(h)}</b><span>${esc(sub)}</span>`; L.hidden = false;
  L.classList.remove("in"); void L.offsetWidth; L.classList.add("in"); clearTimeout(landed.h); landed.h = setTimeout(() => (L.hidden = true), 6000);
}
async function doStep(st) {
  st.status = "sending"; st.error = null; render();
  try {
    const { ok, j } = await api("api/action", { method: "POST", body: JSON.stringify({ type: st.type, ...st.body }) });
    if (ok) { st.status = "done"; st.txs = j.txs || []; } else { st.status = "failed"; st.error = j.error || "Refused."; }
  } catch (e) { st.status = "failed"; st.error = String(e.message || e); }
  render();
}
async function retryStep(i) { const st = run.steps[i]; if (st.status === "sending") return; await doStep(st); finishRun(); }
async function newSeason() {
  // reset before the request: the plan sheet can appear while the request is still open, and a choice made
  // in that moment must not be wiped when it returns
  draft = { units: 0, insSide: null, insAmt: 20, hedgeDir: null, hedgeSize: 30, hedgeLock: 10 };
  run = null; panel = null; queued = false; planSent = false; dismissed = {}; world = null;
  const { ok, status, j } = await api("api/new", { method: "POST" }).catch(e => ({ ok: false, j: { error: String(e) } }));
  if (!ok) { if (j.busy || j.paused || status === 429 || status === 503) { notice = j.error; render(); announce(j.error); $("sheet").focus(); return; } return toast(j.error || "Could not start a season."); }
  notice = null; poll();
}

// ---------------------------------------------------------------- plan (draft until confirmed)
const planCost = () => draft.units * R().unitCostAtIndex1 + (draft.insSide ? draft.insAmt : 0) + (draft.hedgeDir ? draft.hedgeLock : 0);
const reserve = () => R().budget - planCost();
function planSteps() {
  const s = [];
  if (draft.units > 0) s.push({ label: `Build ${draft.units} grid unit${draft.units > 1 ? "s" : ""}`, type: "build", body: { units: draft.units } });
  if (draft.insSide) s.push({ label: draft.insSide === "yes" ? `Heat cover: ${draft.insAmt}` : `Bet on no heat: ${draft.insAmt}`, type: "commit", body: { side: draft.insSide, amount: draft.insAmt } });
  if (draft.hedgeDir) s.push({ label: `${draft.hedgeDir === "long" ? "Price protection (gains if prices rise)" : "Bet on falling prices"}: size ${draft.hedgeSize}, ${draft.hedgeLock} credits reserved`, type: "perp", body: { dir: draft.hedgeDir, units: draft.hedgeSize, collateral: draft.hedgeLock } });
  return s;
}
function confirmPlan() {
  if (phase() === "setup") { queued = true; render(); return; }
  const steps = planSteps();
  planSent = true; remember();
  if (!steps.length) { toast("No plan: Halden starts with its base grid only.", true); render(); return; }
  runSteps("Your plan", steps);
}

// ---------------------------------------------------------------- derived state
function lastDay() { return S && S.ticks ? S.ticks.length - 1 : -1; }
function servedShare(i) { const sv = S.city.service[i]; return sv && sv.demand ? 1 - sv.shortfall / sv.demand : 1; }
// The public outlook (published model, conditioned on revealed days only): the next day's 95 % high.
function nextDayOutlook() { const k = lastDay() + 1; return S && S.outlook && k < S.nTicks ? S.outlook.days[k] : null; }
function nextMax() { const d = nextDayOutlook(); return d && d.high !== undefined ? d.high : null; }
const pYes = () => (S && S.odds ? S.odds.heatByDeadlinePrior : 0.56);
// expected payout on a win under the neutral underwriter: stake / p (heat) or stake / (1 - p) (no heat)
const insWin = (side, amt) => side === "no" ? amt / (1 - pYes()) : amt / pYes();
function unitsBuiltBefore(i) { const sv = S.city.service; const prev = i ? sv[i - 1].capacity : R().baseCapacity; return Math.round((sv[i].capacity - prev) / R().unitCapacity); }
function insuranceState() {
  const t = S && S.treasury; if (!t || t.eventState === 0) return draft.insSide && !planSent ? "draft" : "none";
  if (S.event.refunded) return "refunded";
  if (!S.event.outcome) return "committed";
  return (S.event.outcome === "YES") === (t.eventSide === "YES") ? "paid" : "lost";
}
function hedgeState() { const p = S && S.perp; if (!p || !p.position_units) return { dir: "none" }; return { dir: p.position_units > 0 ? "long" : "short" }; }
function cityModel() {
  const p = phase(), m = { units: 0, draftUnits: 0, litShare: 1, repairedShare: 0, insurance: "none", hedge: "none", hedgeDraft: false };
  if (!S || !S.city) { m.draftUnits = draft.units; m.insurance = draft.insSide ? "draft" : "none"; m.hedge = draft.hedgeDir || "none"; m.hedgeDraft = !!draft.hedgeDir; return m; }
  m.units = S.city.units;
  if (!planSent) m.draftUnits = draft.units; else if (panel === "build") m.draftUnits = buildN;
  const k = lastDay();
  if (p === "reported" && S.report) {
    const worst = Math.max(0, ...S.city.service.map((_, i) => 1 - servedShare(i)));
    if (S.report.survived) { m.litShare = 1; m.repairedShare = worst; } else m.litShare = 1 - worst;
  } else if (k >= 0) m.litShare = servedShare(k);
  if (k >= 0 && S.city.service[k] && S.city.service[k].demand !== null) m.heat = S.city.service[k].demand >= R().threshold;
  m.insurance = insuranceState();
  const h = hedgeState(); m.hedge = h.dir;
  if (!planSent && draft.hedgeDir) { m.hedge = draft.hedgeDir; m.hedgeDraft = true; }
  return m;
}

// ---------------------------------------------------------------- decision support
// Arithmetic on public rules and the published model only (never the sealed season). Shown as estimates.
const REP = () => R().repairPerGwTick || 250;
function priceNow() { const k = lastDay(); return S && S.ticks && k >= 0 ? S.ticks[k].index : 1; }
function outlookNow() { return (S && S.outlook) || (MODEL && MODEL.outlook) || null; }
function daysAhead() { const o = outlookNow(); return o ? o.days.filter(d => d.observed === undefined) : []; }
// Repairs the remaining sealed days could cause with a supply of `cap`, at today's price, over whole seasons drawn
// from the published model (public seeds), weighted by how well each matches the days revealed so far (the
// server's outlook uses the same kernel). typical: half of those seasons cost more; bad: one in ten cost more.
function repairsAhead(cap) {
  const px = priceNow(), ahead = daysAhead().map(d => d.day - 1), obs = S && S.city ? S.city.service.filter(x => x.demand !== null).map(x => x.demand) : [];
  if (!MODEL || !MODEL.paths || !ahead.length) return { typ: 0, bad: 0 };
  const pairs = MODEL.paths.map(p => [ahead.reduce((a, k) => a + Math.max(0, p[k] - cap), 0) * REP() * px, obs.reduce((a, d, i) => a * Math.exp(-0.5 * ((p[i] - d) / 0.04) ** 2), 1)]);
  const tot = pairs.reduce((a, x) => a + x[1], 0); if (!(tot > 0)) return { typ: 0, bad: 0 };
  pairs.sort((a, b) => a[0] - b[0]); const wq = q => { let acc = 0; for (const [v, w] of pairs) { acc += w; if (acc >= q * tot) return v; } return pairs[pairs.length - 1][0]; };
  return { typ: wq(0.5), bad: wq(0.9) };
}
function problemText(cap) {
  const over = daysAhead().filter(d => d.high > cap + 1e-9);
  if (!over.length) return `No day ahead is likely to ask more than your supply of ${fmt(cap)} GW.`;
  const top = Math.max(...over.map(d => d.high)), a = over[0].day, b = over[over.length - 1].day;
  return `Day${a === b ? ` ${a}` : `s ${a}–${b}`} could ask for more power than your supply of ${fmt(cap)} GW (up to ${fmt(top)} GW, top of the likely range).`;
}
const owedNow = () => (S && S.city ? S.city.repairSoFar || 0 : 0);
// The money panel every action shows: what is left, what is owed, and whether that could fall short.
// A collapsible block whose open state survives re-rendering.
const det = (k, summary, body) => `<details class="more" data-k="${k}" ${openDet.has(k) ? "open" : ""}><summary>${summary}</summary>${body}</details>`;
// Credits left for emergencies against the repairs that could still come (typical and bad season), as one bar.
function reserveBar(free, ra) {
  const top = Math.max(free, ra.bad, 1) * 1.08, pc = v => clamp(v / top * 100, 0, 100).toFixed(1);
  return `<div class="rbar"><span class="free ${free < ra.typ ? "short" : ""}" data-css="width:${pc(Math.max(0, free))}%"></span><u data-css="left:${pc(ra.typ)}%"></u><s data-css="left:${pc(ra.bad)}%"></s></div>
  <div class="rleg"><span><i class="f"></i>Yours ${fmt(free)}</span><span><i class="t"></i>Typical repairs ahead ${fmt(ra.typ)}</span><span><i class="b"></i>Bad season ${fmt(ra.bad)}</span></div>`;
}
// What every action shows by default: what it does, what it costs, what happens if things go wrong, what is left
// for emergencies. Timing, the problem statement and the estimate's method sit behind "Details".
function impact(o) {
  const owed = owedNow(), ra = repairsAhead(o.capAfter), free = o.after - owed;
  const shortBad = ra.bad - free, shortTyp = ra.typ - free;
  const warn = shortTyp > 0.005 ? `<p class="warn"><b>Funding warning.</b> A typical season could still bring about ${fmt(ra.typ)} of repairs; you would keep ${fmt(free)}. Short by about ${fmt(shortTyp)}: unpaid repairs leave part of the city dark. You can still go ahead.</p>`
    : shortBad > 0.005 ? `<p class="caution"><b>Watch your reserve.</b> A bad season could bring about ${fmt(ra.bad)} of repairs; you would keep ${fmt(free)}. You can still go ahead.</p>` : "";
  const q = [["Does", o.benefit], ["Costs", o.cost], ["If it goes wrong", o.risk]].filter(x => x[1]);
  const more = [["Problem now", o.problem], ["Starts", o.starts]].filter(x => x[1]);
  return `<div class="quad">${q.map(([k, v]) => `<div><small>${k}</small><p>${v}</p></div>`).join("")}<div class="em"><small>Left for emergencies</small><b class="${free < 0 ? "bad" : ""}">${fmt(free)}</b>${owed > 0 ? `<em>after ${fmt(owed)} of repairs owed</em>` : ""}</div></div>
  ${reserveBar(free, ra)}${warn}
  ${det("impact", "Details", `<dl class="impact">${more.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}${o.more ? `<div><dt>How it works</dt><dd>${o.more}</dd></div>` : ""}<div><dt>Treasury after</dt><dd>${fmt(o.after)}</dd></div><div><dt>Repairs owed</dt><dd>${fmt(owed)}</dd></div></dl>
  <p class="fine">Repairs ahead: estimated over 2,000 seasons drawn from the published model, matched to the days revealed so far, at today's price ${fmt(priceNow(), 3)}; never from the sealed season. Typical: half of those seasons cost more. Bad season: one in ten cost more, so it is not a maximum.</p>`)}`;
}
// Always-visible status: power supply against demand, and where the credits are.
function statusModel() {
  const r = R(), drafting = !S || !S.city || (!planSent && ["setup", "pre-season"].includes(phase()));
  if (drafting) return { cap: r.baseCapacity + draft.units * r.unitCapacity, demand: null, served: 1, treasury: reserve(), reserved: (draft.insSide ? draft.insAmt : 0) + (draft.hedgeDir ? draft.hedgeLock : 0), owed: 0, draft: true };
  const t = S.treasury, k = lastDay(), sv = k >= 0 ? S.city.service[k] : null, pp = S.perp || {};
  const ins = insuranceState() === "committed" ? t.eventStake : 0, ex = Math.max(0, (pp.capital || 0) + (pp.position_units ? pp.pnl || 0 : 0) + (pp.uncreditedClaim || 0));
  const m = { cap: S.city.capacity, demand: sv ? sv.demand : null, served: sv && sv.demand ? 1 - sv.shortfall / sv.demand : 1, day: k + 1, treasury: t.available, reserved: ins + ex, ins, ex, owed: S.city.repairSoFar || 0 };
  if (phase() === "reported" && S.report) { m.paid = Number(S.report.repairPaid) / 1e6; m.owed = Number(S.report.repairCost) / 1e6; m.treasury = Number(S.report.available) / 1e6; m.reserved = 0; m.done = true; }
  return m;
}
function renderStatus() {
  const el = $("status"); if (!S || ["none", "unreachable"].includes(phase())) { el.hidden = true; return; } el.hidden = false;
  const m = statusModel(), top = 1.4, pc = v => clamp(v / top * 100, 0, 100).toFixed(1), nd = nextDayOutlook() || (m.draft && outlookNow() ? outlookNow().days[0] : null);
  const powerWord = m.demand === null ? (m.draft ? "Planned supply" : "Supply ready") : m.served >= 0.9999 ? `Day ${m.day}: every home powered` : `Day ${m.day}: blackout, ${Math.round(m.served * 100)} % powered`;
  const after = m.treasury - (m.done ? 0 : m.owed), unpaid = m.done ? m.owed - m.paid : 0;
  const html = `<div class="st power ${m.demand !== null && m.served < 0.9999 ? "bad" : ""}"><small>Power</small><b>${powerWord}</b>
    <div class="pw" title="Supply against demand, in GW"><span class="sup" data-css="width:${pc(m.cap)}%"></span>${nd ? `<span class="rng" data-css="left:${pc(nd.low)}%;width:${pc(nd.high - nd.low)}%"></span>` : ""}${m.demand !== null ? `<span class="dem" data-css="left:${pc(m.demand)}%"></span>` : ""}<span class="line" data-css="left:${pc(R().threshold)}%"></span></div>
    <em>Supply ${fmt(m.cap)} GW${m.demand !== null ? ` · demand ${fmt(m.demand)} GW` : ""}${nd ? ` · next day likely ${fmt(nd.low)}–${fmt(nd.high)}` : ""}</em></div>
  <div class="st"><small><span class="lf">${m.draft ? "Treasury after plan" : m.done ? "Credits left" : "Treasury"}</span><span class="ls">${m.done ? "Left" : "Treasury"}</span></small><b>${fmt(m.treasury)}</b></div>
  ${m.done ? "" : `<div class="st"><small><span class="lf">Reserved for protection</span><span class="ls">Reserved</span></small><b>${fmt(m.reserved)}</b>${!m.draft && m.reserved > 0 ? `<em>${m.ins ? `heat cover ${fmt(m.ins)}` : ""}${m.ins && m.ex ? " · " : ""}${m.ex ? `price ${fmt(m.ex)}` : ""}</em>` : ""}</div>`}
  <div class="st ${(m.done ? unpaid > 0.005 : m.owed > 0) ? "bad" : ""}"><small><span class="lf">${m.done ? "Repairs paid / owed" : "Repairs owed"}</span><span class="ls">${m.done ? "Paid / owed" : "Owed"}</span></small><b>${m.done ? `${fmt(m.paid)} / ${fmt(m.owed)}` : fmt(m.owed)}</b>${m.done && unpaid > 0.005 ? `<em>${fmt(unpaid)} unpaid</em>` : ""}</div>
  ${m.done ? "" : `<div class="st ${after < 0 ? "bad" : ""}" title="Treasury minus repairs owed. Credits reserved for protection are not counted until they come back."><small><span class="lf">Free after repairs</span><span class="ls">Free</span></small><b>${fmt(after)}</b></div>`}`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; applyCss(el); }
}
// The map says what happened, from real state only.
function renderBanner() {
  const b = $("banner"), p = phase(), st = $("stage"); let cls = "", h = "", sub = "", state = "day", unserved = 0;
  const k = lastDay();
  if (p === "reported" && S.report) {
    const unpaid = (Number(S.report.repairCost) - Number(S.report.repairPaid)) / 1e6;
    if (unpaid > 0.005) { cls = "bad"; h = "Still dark"; sub = `${fmt(unpaid)} of repairs unpaid`; state = "dark"; unserved = Math.max(...S.city.service.map((_, i) => 1 - servedShare(i))); }
    else if (Number(S.report.blackoutTicks) > 0) { cls = "ok"; h = "Repaired: lights back on"; sub = `${fmt(Number(S.report.repairPaid) / 1e6)} paid for repairs`; state = "recovered"; }
    else { cls = "ok"; h = "Never went dark"; }
  } else if (S && S.city && k >= 0 && ["season", "awaiting-resolution", "settlement"].includes(p)) {
    const sv = S.city.service[k];
    if (sv.shortfall > 0) { cls = "bad"; h = `Blackout on day ${k + 1}`; sub = `${Math.round((sv.shortfall / sv.demand) * 100)} % of demand unserved · repairs owed ${fmt(S.city.repairSoFar)}`; state = "blackout"; unserved = sv.shortfall / sv.demand; }
    else if (k > 0 && S.city.service[k - 1].shortfall > 0) { cls = "ok"; h = `Day ${k + 1}: lights back on`; sub = `every home powered · repairs owed ${fmt(S.city.repairSoFar)}, paid at the end`; state = "recovery"; }
    else { h = `Day ${k + 1}: every home powered`; sub = S.city.repairSoFar > 0 ? `repairs owed ${fmt(S.city.repairSoFar)}` : ""; }
  } else if (p === "pre-season" && planSent) { h = `Day 1 in ${mmss(S.start - now())}`; sub = "the world reveals each day on its own clock"; }
  const html = h ? `<b>${esc(h)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}` : "";
  if (b.dataset.h !== h) { b.classList.remove("in"); void b.offsetWidth; b.dataset.h = h; if (h) b.classList.add("in"); } // a new message slides in once; countdowns do not
  b.hidden = !h; b.className = cls + (b.classList.contains("in") ? " in" : ""); if (b.innerHTML !== html) b.innerHTML = html;
  st.classList.toggle("blackout", cls === "bad");
  // The stage's light follows the real served share: daylight, a darkened town in a blackout (darker the larger
  // the unserved share), warm light on recovery. No other source.
  st.dataset.state = state; st.style.setProperty("--u", unserved.toFixed(3));
}

// ---------------------------------------------------------------- the city and its pins
const city = City.mount($("city"));
$("city").addEventListener("pan", () => placePins());
function placePins() {
  const svg = $("city"), ctm = svg.getScreenCTM(), box = $("stage").getBoundingClientRect(); if (!ctm) return;
  const pt = svg.createSVGPoint(), p = phase();
  const pins = [
    { id: "works", label: "Grid", sub: S && S.city ? `${fmt(S.city.capacity)} GW` : `${fmt(R().baseCapacity + draft.units * R().unitCapacity)} GW`, tool: "build" },
    { id: "mast", label: "Heat cover", sub: { none: "none", draft: "draft", committed: "committed", paid: "paid out", lost: "lost", refunded: "refunded" }[insuranceState()], tool: "insurance" },
    { id: "exchange", label: "Price protection", sub: S && S.perp && S.perp.position_units ? signed(S.perp.pnl) : !planSent && draft.hedgeDir ? "draft" : "none", tool: "hedge" },
  ];
  const host = $("pins"), html = pins.map(q => `<button class="pin pin-${q.id}" data-tool="${q.tool}"><b>${q.label}</b><span>${esc(q.sub)}</span></button>`).join("");
  if (host.dataset.html !== html) { // rebuild only when a label changes: a tap must not land on a button replaced mid-press
    host.innerHTML = html; host.dataset.html = html; host.querySelectorAll(".pin").forEach(b => b.onclick = () => openTool(b.dataset.tool)); }
  const z = host.offsetWidth ? host.getBoundingClientRect().width / host.offsetWidth : 1; // the panels' zoom on very large screens
  pins.forEach(q => { const a = city.anchors[q.id], b = host.querySelector(`.pin-${q.id}`); if (!b) return; pt.x = a.x; pt.y = a.y; const s = pt.matrixTransform(ctm);
    const half = b.offsetWidth / 2 + 8; // keep the whole label inside the map, whatever its width
    const W = box.width / z, H = box.height / z, x = Math.min(W - half, Math.max(half, (s.x - box.left) / z)), y = Math.min(H - 8, Math.max(44, (s.y - box.top) / z));
    b.style.setProperty("left", `${x}px`); b.style.setProperty("top", `${y}px`); });
  document.body.dataset.pins = ["none", "unreachable"].includes(p) || box.height < 260 || (box.width < 600 && !$("banner").hidden) ? "off" : "on"; // a map too small for labels shows none; on a phone the banner wins
}
function openTool(t) {
  if (!planSent && ["setup", "pre-season", "none"].includes(phase())) { const r = document.querySelector(`[data-row="${t}"]`); if (r) r.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
  panel = panel === t ? null : t; render();
}

// ---------------------------------------------------------------- header: days and clock
function renderHud() {
  const p = phase(), n = (S && S.nTicks) || 8, k = lastDay();
  $("days").innerHTML = Array.from({ length: n }, (_, i) => {
    const sv = S && S.city && S.city.service[i];
    const dl = S && S.event && i === S.event.deadlineDay - 1 ? " deadline" : "";
    if (!sv || sv.demand === null) return `<span class="day sealed${dl}${i === k + 1 && p === "season" ? " next" : ""}" title="Day ${i + 1}: sealed"><em>${i + 1}</em></span>`;
    const top = 1.4, out = sv.shortfall > 0;
    return `<span class="day${out ? " out" : ""}${dl}" title="Day ${i + 1}: ${fmt(sv.demand)} GW asked, grid ${fmt(sv.capacity)} GW"><i data-css="height:${sv.demand / top * 100}%"></i><s data-css="bottom:${sv.capacity / top * 100}%"></s><em>${i + 1}${out ? "<b aria-hidden=\"true\">!</b>" : ""}</em></span>`;
  }).join("");
  const sum = Array.from({ length: n }, (_, i) => { const sv = S && S.city && S.city.service[i]; return !sv || sv.demand === null ? `day ${i + 1} sealed` : `day ${i + 1} ${sv.shortfall > 0 ? "blackout" : "powered"}`; }).join(", ");
  $("days").setAttribute("role", "img"); $("days").setAttribute("aria-label", `The eight days: ${sum}`);
  applyCss($("days"));
  let c = "", mode = "";
  const t = now();
  if (p === "setup") { c = "Setting up Halden"; mode = "world"; }
  else if (p === "pre-season") { c = `Day 1 in ${mmss(S.start - t)}`; mode = planSent ? "world" : "you"; }
  else if (p === "season") { c = k + 1 < S.nTicks ? `Day ${k + 2} in ${mmss(S.start + (k + 1) * S.tickSecs - t)}` : "Last day"; mode = currentCard() ? "you" : "world"; }
  else if (p === "awaiting-resolution") { c = S.marketEnd ? `Settling in ${mmss(S.marketEnd - t)}` : "Settling"; mode = "world"; }
  else if (p === "settlement") { c = "Your move: close the season"; mode = "you"; }
  else if (p === "reported") { c = "Season settled"; mode = "done"; }
  $("clock").innerHTML = c ? `<span class="mode ${mode}">${mode === "you" ? "Your move" : mode === "world" ? "World's turn" : ""}</span> ${esc(c)}` : "";
  $("subtitle").textContent = p === "reported" && S.scenarioLabel ? `the season of ${S.scenarioLabel}` : "a city that buys its own power";
  $("newBtn").hidden = !["reported", "failed"].includes(p);
}

// ---------------------------------------------------------------- the sheet
function stepper(id, v, min, max, step = 1, unit = "") {
  const n = STEP_NAMES[id] || id;
  return `<span class="stepper" role="group" aria-label="${n}" data-id="${id}" data-min="${min}" data-max="${max}" data-step="${step}"><button data-d="-1" ${v <= min ? "disabled" : ""} aria-label="Less ${n}">−</button><output aria-label="${n}">${v}${unit}</output><button data-d="1" ${v >= max ? "disabled" : ""} aria-label="More ${n}">+</button></span>`;
}
function budgetBar(grid, ins, hedge, total, label, isDraft) {
  const pct = x => `${clamp(x / total * 100, 0, 100)}%`, rest = Math.max(0, total - grid - ins - hedge);
  return `<div class="budget ${isDraft ? "draft" : ""}"><span class="g" data-css="width:${pct(grid)}"></span><span class="i" data-css="width:${pct(ins)}"></span><span class="h" data-css="width:${pct(hedge)}"></span><span class="r" data-css="width:${pct(rest)}"></span></div>
    <div class="budget-legend"><span><i class="g"></i>Grid ${fmt(grid)}</span><span><i class="i"></i>Heat cover ${fmt(ins)}</span><span><i class="h"></i>Price protection ${fmt(hedge)}</span><span><i class="r"></i>${label} ${fmt(rest)}</span></div>`;
}
// The exchange asks for an initial margin of 20 % of notional; at the reference price 1.000 a lock covers
// up to 5 × its size. 4.9 × keeps a small safety margin. Exposure moves in steps of 5.
const maxExposure = (lock, held = 0) => Math.max(0, Math.floor((lock * 4.9 - held) / 5) * 5);
function hedgeWords(size, lock) {
  const per = size * 0.1, wipe = size ? lock / size : 0;
  return `Each 0.10 move in the power price changes its result by <b>${fmt(per)}</b>. ${lock > 0 ? `The ${fmt(lock)} reserved credits absorb a move of about ${fmt(wipe)} the wrong way; the exchange closes it a little before that, to keep a safety margin.` : "With nothing reserved, the exchange refuses it."} The exchange needs at least one reserved credit for every five of size.`;
}

// The public outlook as eight columns: revealed days solid, sealed days as the published model's 95 % range.
function outlookStrip() {
  if (!S || !S.outlook) return "";
  const top = 1.4, y = v => (v / top * 100).toFixed(1), r = R();
  const cols = S.outlook.days.map(d => d.observed !== undefined
    ? `<span class="ol-day seen${d.observed >= r.threshold ? " hot" : ""}" title="Day ${d.day}: ${fmt(d.observed)} GW"><i data-css="height:${y(d.observed)}%"></i><em>${d.day}</em></span>`
    : `<span class="ol-day" title="Day ${d.day}: likely ${fmt(d.low)}–${fmt(d.high)} GW, ${Math.round(d.overLine * 100)} % chance over the heat line"><b data-css="bottom:${y(d.low)}%;height:${y(d.high - d.low)}%"></b><u data-css="bottom:${y(d.mid)}%"></u><em>${d.day}</em></span>`).join("");
  return `<figure class="outlook"><div class="ol-plot"><s data-css="bottom:${y(r.threshold)}%"></s><s class="grid" data-css="bottom:${y(r.baseCapacity)}%"></s>${cols}</div>
  <figcaption>Power each day could ask for. Bars: likely range (95 %, not a guaranteed maximum). Red dashes: heat line. Heat by day 5: <b>${Math.round(pYes() * 100)} %</b> before day 1${S.outlook.days[0].observed !== undefined ? `, <b>${Math.round(S.outlook.heatByDeadline * 100)} %</b> now` : ""}. From the published model; nobody shown here knows the sealed season.</figcaption></figure>`;
}
// Two outcomes side by side: the visual form of "what happens if".
const cmp = (a, b) => `<div class="cmp2"><div class="${a[2] || ""}"><small>${a[0]}</small><b>${a[1]}</b></div><div class="${b[2] || ""}"><small>${b[0]}</small><b>${b[1]}</b></div></div>`;
function sheetPlan() {
  const r = R(), cap = r.baseCapacity + draft.units * r.unitCapacity, left = reserve(), p = phase();
  const maxUnits = Math.floor((r.budget - (draft.insSide ? draft.insAmt : 0) - (draft.hedgeDir ? draft.hedgeLock : 0)) / r.unitCostAtIndex1);
  const commitLeft = S && S.commitEnd ? S.commitEnd - now() : null, ol = outlookNow(), peak = ol ? Math.max(...ol.days.map(d => d.high)) : null;
  const btn = p === "setup" ? (queued ? "Queued: sends when Halden is ready" : `Confirm when Halden is ready · ${planSteps().length || "no"} action${planSteps().length === 1 ? "" : "s"}`)
    : `Confirm plan · ${planSteps().length || "no"} action${planSteps().length === 1 ? "" : "s"}`;
  const pc = v => clamp(v / 1.4 * 100, 0, 100).toFixed(1);
  const insC = draft.insSide === "no" ? cmp(["No heat by day 5", `+${fmt(insWin("no", draft.insAmt) - draft.insAmt)}`, "good"], ["Heat comes", `−${fmt(draft.insAmt)}`, "bad"])
    : draft.insSide === "yes" ? cmp(["Heat comes", `+${fmt(insWin("yes", draft.insAmt) - draft.insAmt)} toward repairs`, "good"], ["No heat by day 5", `−${fmt(draft.insAmt)}`, "bad"]) : "";
  const per = draft.hedgeSize * 0.1, up = draft.hedgeDir === "long";
  const hedC = draft.hedgeDir ? cmp(["Price up 0.10", `${up ? "+" : "−"}${fmt(per)}`, up ? "good" : "bad"], ["Price down 0.10", `${up ? "−" : "+"}${fmt(per)}`, up ? "bad" : "good"]) : "";
  return `<h2>Plan the season <span class="tag draft">draft · nothing sent yet</span></h2>
  <div class="problem"><small>Your problem</small><b>${peak ? `The hottest likely day could need ${fmt(peak)} GW. You supply ${fmt(cap)} GW.` : `You supply ${fmt(cap)} GW.`}</b>
    <div class="vs"><div><small>Demand</small><span class="b dem" data-css="width:${pc(peak || 1)}%"></span><em>${fmt(peak || 1)} GW</em></div><div><small>Supply</small><span class="b sup" data-css="width:${pc(cap)}%"></span><em>${fmt(cap)} GW</em></div></div>
    <p class="fine">Short days go partly dark and cost repairs, paid at the end from what you kept.</p>
    <p class="guide" role="note">${!peak ? "" : draft.units === 0 && !planSent ? `<b>Start here:</b> press <b>+</b> on grid units below and watch the supply bar grow toward the demand bar.` : cap + 1e-9 >= peak ? `Supply now covers the hottest likely day. Next: check what is left for emergencies, then confirm.` : `Supply covers ${Math.round(cap / peak * 100)} % of the hottest likely day. More units close the gap; what you keep pays any repairs.`}</p>
    ${det("outlook", "The eight days ahead", outlookStrip() || `<p class="fine">The forecast appears when Halden is ready.</p>`)}</div>
  <div class="row" data-row="build"><div class="row-head"><b><small><span class="num">1</span> Prevention</small> Grid units</b> ${stepper("units", draft.units, 0, Math.max(draft.units, maxUnits))}</div>
    <div class="quad q3"><div><small>Does</small><p>${draft.units ? `+${fmt(draft.units * r.unitCapacity)} GW, every day` : "More supply, every day"}</p></div><div><small>Costs</small><p>${fmt(draft.units * r.unitCostAtIndex1)}${draft.units ? "" : ` (${fmt(r.unitCostAtIndex1)} each)`}</p></div><div><small>If it goes wrong</small><p>Spent even if no day needs it</p></div></div>
    ${det("u", "Details", `<p class="fine">${fmt(r.unitCostAtIndex1)} credits per unit now; later 10 × that day's power price. Each unit adds ${fmt(r.unitCapacity)} GW from day 1. Supply ${fmt(r.baseCapacity)} → ${fmt(cap)} GW.</p>`)}</div>
  <div class="row" data-row="insurance"><div class="row-head"><b><small><span class="num">2</span> Event protection · optional</small> Heat cover</b>
      <span class="seg"><button data-ins="" class="${!draft.insSide ? "on" : ""}">None</button><button data-ins="yes" class="${draft.insSide === "yes" ? "on" : ""}">Cover me if heat comes</button><button data-ins="no" class="${draft.insSide === "no" ? "on" : ""}">Bet on no heat</button></span></div>
    ${draft.insSide ? `<div class="row-head sub"><span>Credits</span>${stepper("insAmt", draft.insAmt, 1, Math.max(draft.insAmt, Math.min(100, draft.insAmt + left)), 1)}</div>${insC}` : `<p class="fine">Cash toward repairs if a day 1–5 crosses the heat line. It does not stop a blackout.</p>`}
    ${draft.insSide === "no" ? `<p class="note"><b>A bet, not protection:</b> it loses exactly when heat brings repairs.</p>` : ""}
    ${det("i", "Details", `<p class="fine">Published chance of heat by day 5: <b>${Math.round(pYes() * 100)} %</b>. ${draft.insSide ? `If it pays: about ${fmt(insWin(draft.insSide, draft.insAmt))} back for ${fmt(draft.insAmt)} (your stake included). ` : ""}The other side is a scripted underwriter priced so neither side is favoured on average. Settles after day 8. ${commitLeft !== null ? `Closes in ${mmss(commitLeft)}.` : "Closes 10 s before day 1."}</p>`)}</div>
  <div class="row" data-row="hedge"><div class="row-head"><b><small><span class="num">3</span> Price protection · optional</small> Power price</b>
      <span class="seg"><button data-hedge="" class="${!draft.hedgeDir ? "on" : ""}">None</button><button data-hedge="long" class="${draft.hedgeDir === "long" ? "on" : ""}">Protect against rising prices</button><button data-hedge="short" class="${draft.hedgeDir === "short" ? "on" : ""}">Bet on falling prices</button></span></div>
    ${draft.hedgeDir ? `<div class="row-head sub"><span>Credits reserved for protection</span>${stepper("hedgeLock", draft.hedgeLock, 2, Math.max(draft.hedgeLock, Math.min(100, draft.hedgeLock + left)), 1)}</div>${hedC}<p class="fine">Most you can lose: the ${fmt(draft.hedgeLock)} reserved.</p>` : `<p class="fine">Rising prices make new units and repairs dearer; this gains when they rise.</p>`}
    ${draft.hedgeDir === "short" ? `<p class="note"><b>A bet, not protection:</b> it loses when prices rise and repairs get dearer.</p>` : ""}
    ${det("h", "Details: size, margin, rules", `${draft.hedgeDir ? `<div class="row-head sub"><span>Size</span>${stepper("hedgeSize", draft.hedgeSize, 5, Math.max(5, Math.min(200, maxExposure(draft.hedgeLock))), 5)}</div><p class="fine">${hedgeWords(draft.hedgeSize, draft.hedgeLock)}</p>` : ""}<p class="fine">Open it now; once day 1 is revealed you can only reduce or close it (a rule of this game, not of the exchange).</p>`)}</div>
  <h3><span class="num">4</span> Your plan</h3>
  ${budgetBar(draft.units * r.unitCostAtIndex1, draft.insSide ? draft.insAmt : 0, draft.hedgeDir ? draft.hedgeLock : 0, r.budget, "Kept for repairs", true)}
  ${impact({ benefit: `Supply ${fmt(cap)} GW from day 1${draft.insSide ? `; ${draft.insSide === "yes" ? "heat cover" : "bet on no heat"} ${fmt(draft.insAmt)}` : ""}${draft.hedgeDir ? `; ${up ? "price protection" : "bet on falling prices"}` : ""}.`, cost: `${fmt(planCost())} of ${fmt(r.budget, 0)} credits`, risk: draft.insSide || draft.hedgeDir ? "Credits in protection come back only with its result." : "Days above your supply cost repairs.", problem: problemText(r.baseCapacity), starts: "Units serve from day 1; heat cover settles after day 8; price protection runs until you close it.", after: left, capAfter: cap })}
  <div class="confirm"><button id="confirm" class="primary" ${queued || left < -0.001 ? "disabled" : ""}>${btn}</button>
    <span class="muted">${p === "setup" ? "Halden is being set up on the local chain (about 13 s). Plan meanwhile." : `Kept for repairs: ${fmt(left)}`}</span></div>`;
}

function sheetRun() {
  const r = run, failed = r.steps.filter(s => s.status === "failed");
  const icon = s => ({ waiting: "○", sending: "◐", done: "●", failed: "✕" })[s.status];
  return `<h2>${esc(r.title)} <span class="tag ${r.done ? (failed.length ? "warn" : "ok") : ""}">${r.done ? (failed.length ? `${r.steps.length - failed.length} of ${r.steps.length} landed` : "recorded") : "sending"}</span></h2>
  <ol class="steps">${r.steps.map((s, i) => `<li class="${s.status}"><span class="ic">${icon(s)}</span><div><b>${esc(s.label)}</b>
    ${s.txs.map(t => `<div class="tx"><code>${short(t.sig)}</code> ${esc(t.text)}</div>`).join("")}
    ${s.status === "failed" ? `<div class="err">${esc(s.error)}</div><button class="small" data-retry="${i}">Retry</button>` : ""}</div></li>`).join("")}</ol>
  ${r.done ? `<div class="confirm"><button id="runOk" class="${failed.length ? "" : "primary"}">${failed.length ? "Continue without it" : "Done"}</button></div>` : ""}`;
}
const vsBars = (dem, cap, dl = "Demand") => { const pc = v => clamp(v / 1.4 * 100, 0, 100).toFixed(1); return `<div class="vs"><div><small>${dl}</small><span class="b dem" data-css="width:${pc(dem)}%"></span><em>${fmt(dem)} GW</em></div><div><small>Supply</small><span class="b sup" data-css="width:${pc(cap)}%"></span><em>${fmt(cap)} GW</em></div></div>`; };
function currentCard() {
  if (!S || phase() !== "season") return null;
  const k = lastDay(), r = R(); if (k < 0) return null;
  const key = "d" + k; if (dismissed[key]) return null;
  const sv = S.city.service[k], nm = nextMax(), cap = S.city.capacity, over = !S.city.seasonOver;
  if (sv.shortfall > 0) return { key, title: `Day ${k + 1}: part of Halden went dark`, text: `${vsBars(sv.demand, sv.capacity)}<p>${Math.round((1 - servedShare(k)) * 100)} % of the power needed went unserved. Repairs owed so far: <b>${fmt(S.city.repairSoFar)}</b>.${over && nm !== null ? ` Tomorrow could need up to ${fmt(nm)} GW.` : ""}</p>`, acts: over ? ["build"].concat(S.perp && S.perp.position_units ? ["hedge"] : []) : (S.perp && S.perp.position_units ? ["hedge"] : []) };
  if (over && nm !== null && nm > cap + 1e-9) return { key, title: `Day ${k + 2} could need more power than you supply`, text: `${vsBars(nm, cap, "Could need")}<p>Likely range ${fmt(nextDayOutlook().low)}–${fmt(nm)} GW (likely, not a guaranteed maximum). Units built now work from day ${k + 2}, ${fmt(S.city.unitCost)} each.</p>`, acts: ["build"] };
  const pp = S.perp; if (pp && pp.position_units && S.treasury.perpCollateral && Math.abs(pp.pnl) >= 0.25 * S.treasury.perpCollateral)
    return { key, title: `Your price protection is ${pp.pnl > 0 ? "up" : "down"} ${fmt(Math.abs(pp.pnl))}`, text: `The power price is ${fmt(S.ticks[k].index, 3)}. Keep it, reduce it or close it; closing turns the result into credits you can return to your city.`, acts: ["hedge"] };
  return null;
}
function sheetBuild() {
  const r = R(), uc = S.city.unitCost, max = Math.floor(S.treasury.available / uc), k = lastDay(), nm = nextMax();
  buildN = clamp(buildN, 1, Math.max(1, Math.min(20, max)));
  if (S.city.seasonOver) return `<h3>Grid</h3><p>The season is over: new units can no longer serve a day.</p>`;
  const capAfter = S.city.capacity + buildN * r.unitCapacity;
  return `<h3>Build grid units <small class="kind">Prevention</small></h3><div class="row-head sub"><span>Units</span>${stepper("buildN", buildN, 1, Math.max(1, Math.min(20, max)))}</div>
  <div class="meter"><span data-css="width:${capAfter / 1.4 * 100}%"></span><s data-css="left:${r.threshold / 1.4 * 100}%"></s>${nm !== null ? `<u data-css="left:${nm / 1.4 * 100}%"></u>` : ""}</div>
  <p class="fine">Supply ${fmt(S.city.capacity)} → <b>${fmt(capAfter)} GW</b>${nm !== null ? `; next day likely up to ${fmt(nm)} GW (dashed)` : ""}.</p>
  ${impact({ problem: problemText(S.city.capacity), cost: `${fmt(buildN * uc)} (${fmt(uc)} each: 10 × today's price ${fmt(k >= 0 ? S.ticks[k].index : 1, 3)})`, starts: `From day ${k + 2}, every remaining day.`, benefit: `+${fmt(buildN * r.unitCapacity)} GW of supply.`, risk: "Credits spent on days that may not need them.", after: S.treasury.available - buildN * uc, capAfter })}
  <div class="confirm"><button class="primary" data-go="build" ${max < 1 ? "disabled" : ""}>Build ${buildN} · ${fmt(buildN * uc)}</button></div>`;
}

function sheetHedge() {
  const pp = S.perp || {}, open = !!pp.position_units, planning = phase() === "pre-season" || phase() === "setup";
  const kind = d => d > 0 ? "protection against rising prices" : "a bet on falling prices";
  const head = open ? `<p>You hold <b>${kind(pp.position_units)}</b>, size ${fmt(Math.abs(pp.position_units), 0)}, with ${fmt(pp.capital)} credits reserved. Result so far <b>${signed(pp.pnl)}</b> at price ${fmt(pp.price, 3)}.</p>`
    : pp.capital > 0 || pp.uncreditedClaim > 0 ? `<p>Your price protection is closed. ${fmt(pp.capital + (pp.uncreditedClaim || 0))} credits wait at the exchange: return them to your city to use them for repairs.</p>` : `<p>No price protection. The power price now: ${fmt(pp.price, 3)}.</p>`;
  const rule = `<p class="fine">A rule of this game (not of the exchange): price protection is opened during planning; after day 1 is revealed it can only be reduced or closed.</p>`;
  const cap = S.city.capacity;
  if (planning && now() < S.start) { // before day 1: open, add or reduce freely
    const avail = Math.floor(S.treasury.available); hedgeAdj.lock = clamp(hedgeAdj.lock, 0, Math.min(100, avail));
    const same = !open || Math.sign(pp.position_units) === (hedgeAdj.dir === "long" ? 1 : -1);
    const mx = same ? Math.min(200, maxExposure(hedgeAdj.lock + (pp.capital || 0), open ? Math.abs(pp.position_units) : 0)) : Math.abs(pp.position_units) - 1;
    if (mx >= 5) hedgeAdj.size = clamp(hedgeAdj.size, 5, mx);
    return `<h3>Price protection</h3>${head}
  <div class="row-head sub"><span>Direction</span><span class="seg"><button data-hadj="long" class="${hedgeAdj.dir === "long" ? "on" : ""}">Protect against rising prices</button><button data-hadj="short" class="${hedgeAdj.dir === "short" ? "on" : ""}">Bet on falling prices</button></span></div>
  <div class="row-head sub"><span>Size</span>${stepper("hSize", hedgeAdj.size, 5, Math.max(5, mx), 5)}</div>
  <div class="row-head sub"><span>Add reserved credits</span>${stepper("hLock", hedgeAdj.lock, 0, Math.max(hedgeAdj.lock, Math.min(100, avail)), 1)}</div>
  ${impact({ problem: "Units and repairs are priced in the power price, which moves every day.", cost: `${fmt(hedgeAdj.lock)} credits reserved (returned with the result)`, starts: "Now. After day 1: reduce or close only.", benefit: `Each 0.10 rise in the power price: ${hedgeAdj.dir === "long" ? "+" : "−"}${fmt(hedgeAdj.size * 0.1)}.`, more: hedgeWords(hedgeAdj.size, hedgeAdj.lock + (pp.capital || 0)), risk: hedgeAdj.dir === "short" ? "A bet, not protection: it loses when prices rise and repairs get dearer." : "If the price falls you lose up to the reserved credits.", after: S.treasury.available - hedgeAdj.lock, capAfter: cap })}
  <div class="confirm"><button class="primary" data-go="hedge" ${mx < 5 ? "disabled" : ""}>${open ? (same ? "Add" : "Reduce") : "Open"} ${hedgeAdj.size}</button>${open ? `<button data-go="close">Close price protection</button>` : ""}</div>`;
  }
  if (!open) return `<h3>Price protection</h3>${head}${planning ? "" : rule}${pp.capital > 0 || pp.uncreditedClaim > 0 ? `<div class="confirm"><button class="primary" data-go="collect">Return available credits to your city</button></div>` : ""}`;
  const max = Math.abs(Math.round(pp.position_units)); hedgeAdj.dir = pp.position_units > 0 ? "short" : "long"; hedgeAdj.lock = 0;
  hedgeAdj.size = clamp(hedgeAdj.size, 1, Math.max(1, max - 1));
  return `<h3>Price protection</h3>${head}
  ${max > 1 ? `<div class="row-head sub"><span>Reduce size by</span>${stepper("hSize", hedgeAdj.size, 1, Math.max(1, max - 1), max > 20 ? 5 : 1)}</div>
  <p class="fine">Size ${max} → ${max - hedgeAdj.size}. ${hedgeWords(max - hedgeAdj.size, pp.capital || 0)}</p>` : ""}${rule}
  <p class="fine">Closing turns the current result into credits at the exchange; then return them to your city so they can pay repairs.</p>
  <div class="confirm">${max > 1 ? `<button class="primary" data-go="hedge">Reduce by ${hedgeAdj.size}</button>` : ""}<button data-go="close">Close price protection</button></div>`;
}

function sheetInsurance() {
  const t = S.treasury, open = now() < S.commitEnd && t.eventState === 0;
  const side = x => x === "YES" ? "heat cover" : "the bet on no heat";
  if (!open) return `<h3>Heat cover <small class="kind">Event protection</small></h3><p>${t.eventState ? `${fmt(t.eventStake)} on ${side(t.eventSide)}: ${({ committed: "waiting; the world settles it after day 8", paid: `paid out ${fmt(t.eventProceeds)}`, lost: "lost", refunded: `refunded ${fmt(t.eventProceeds)}` })[insuranceState()]}.` : "None this season."} The window ${t.eventState ? "" : "has "}closed 10 s before day 1.</p>`;
  if (t.eventState) draft.insSide = t.eventSide === "YES" ? "yes" : "no";
  const yes = draft.insSide !== "no";
  return `<h3>Heat cover <small class="kind">Event protection</small></h3>${t.eventState ? `<p>You hold ${fmt(t.eventStake)} on ${side(t.eventSide)}. You can add to it.</p>` : `<div class="row-head sub"><span>Choice</span><span class="seg"><button data-ins="yes" class="${yes ? "on" : ""}">Cover me if heat comes</button><button data-ins="no" class="${!yes ? "on" : ""}">Bet on no heat</button></span></div>`}
  <div class="row-head sub"><span>Credits</span>${stepper("insAmt", draft.insAmt, 1, Math.max(1, Math.min(100, Math.floor(t.available))))}</div>
  ${impact({ problem: `Published chance that a day 1–5 crosses the heat line: ${Math.round(pYes() * 100)} %.`, cost: `${fmt(draft.insAmt)} credits, kept until after day 8`, starts: `Closes in ${mmss(S.commitEnd - now())}; settles after day 8.`, benefit: yes ? `If heat comes: about ${fmt(insWin("yes", draft.insAmt))} back, toward repairs. It does not stop a blackout.` : `If no heat comes: about ${fmt(insWin("no", draft.insAmt))} back.`, risk: yes ? `If no heat comes, the ${fmt(draft.insAmt)} is lost.` : "A bet, not protection: it loses exactly when heat brings repairs.", after: t.available - draft.insAmt, capAfter: S.city.capacity })}
  <div class="confirm"><button class="primary" data-go="commit">${yes ? "Cover" : "Bet"} ${draft.insAmt}</button></div>`;
}

function tools() {
  const p = phase(), over = S.city.seasonOver, insOpen = now() < S.commitEnd && S.treasury.eventState === 0;
  const b = (t, label, dis) => `<button class="tool ${panel === t ? "on" : ""}" data-tool="${t}" ${dis ? "disabled" : ""}>${label}</button>`;
  return `<div class="tools">${b("build", "Build", over || p === "settlement")}${b("hedge", "Price protection")}${b("insurance", insOpen ? "Heat cover" : S.treasury.eventState ? `Heat cover · ${insuranceState()}` : "Heat cover · closed", false)}</div>
  ${panel === "build" ? sheetBuild() : panel === "hedge" ? sheetHedge() : panel === "insurance" ? sheetInsurance() : ""}`;
}
function sheetSeason() {
  const p = phase(), k = lastDay(), card = currentCard(), t = now();
  let head;
  if (p === "pre-season") head = `<h2>Plan recorded <span class="tag ok">day 1 in ${mmss(S.start - t)}</span></h2><p class="lead">Nothing needs you until day 1. You can still build or add price protection.</p>${det("wait", "Why the wait", `<p class="fine">The heat-cover market must stay open at least a minute (a rule of the market program), and the chain clock reveals day 1; it cannot be hurried. ${S.treasury.eventState === 0 && t < S.commitEnd ? `Heat cover is still open for ${mmss(S.commitEnd - t)}.` : ""} Short on time? The <a class="link" href="practice.html">Practice Challenge</a> plays a whole season in about a minute, off-chain.</p>`)}`;
  else if (card) head = `<div class="card"><h2>${card.title}</h2>${card.text.startsWith("<") ? card.text : `<p>${card.text}</p>`}<div class="confirm">${card.acts.map(a => `<button class="primary" data-tool="${a}">${a === "build" ? "Build…" : "Price protection…"}</button>`).join("")}<button data-dismiss="${card.key}">Not now</button></div></div>`;
  else {
    const sv = k >= 0 && S.city.service[k];
    head = `<h2>${k < 0 ? "Day 1 is coming" : `Day ${k + 1}: ${sv.shortfall > 0 ? "part of Halden went dark" : "every home powered"}`}</h2>${k >= 0 ? `<p class="fine">Demand ${fmt(sv.demand)} GW · supply ${fmt(sv.capacity)} GW</p>` : ""}
      <p class="lead">${S.city.seasonOver ? "All eight days are in." : `Nothing needs you. Day ${k + 2} in ${mmss(S.start + (k + 1) * S.tickSecs - t)}.`}</p>`;
  }
  return head + (p === "season" && !card && !S.city.seasonOver && !WIDE.matches ? outlookStrip() : "") + tools(); // wide screens show it in the overview column
}
function sheetSettle() {
  const p = phase(), t = S.treasury, ev = S.event, pp = S.perp || {};
  const evLine = t.eventState === 0 ? "No heat cover this season." : ev.refunded ? `The heat-cover market never launched; your ${fmt(t.eventStake)} was refunded.`
    : ev.outcome ? `The world settled heat cover: ${ev.outcome === "YES" ? "heat came" : "no heat"}. ${insuranceState() === "paid" ? `Your ${fmt(t.eventStake)} returned ${fmt(t.eventProceeds)}.` : `Your ${fmt(t.eventStake)} is lost.`}` : "The heat-cover market is closing.";
  if (p === "awaiting-resolution") return `<h2>All eight days are in</h2><p class="lead">The heat-cover market must stay open at least five minutes from launch (a rule of the market program); the world settles it in ${mmss((S.marketEnd || now()) - now())}. You can close price protection meanwhile.</p>${tools()}`;
  const steps = [];
  if (pp.position_units) steps.push({ label: "Close price protection", type: "close", body: {} });
  if (pp.position_units || pp.capital > 0 || pp.uncreditedClaim > 0) steps.push({ label: "Return available credits to your city", type: "collect", body: {} });
  steps.push({ label: `Pay repairs (${fmt(S.city.repairSoFar)}) and close the season`, type: "report", body: {} });
  sheetSettle.steps = steps;
  const back = Math.max(0, (pp.capital || 0) + (pp.position_units ? pp.pnl || 0 : 0) + (pp.uncreditedClaim || 0)), have = t.available + back, owed = S.city.repairSoFar, short = owed - have;
  return `<h2>Close the season</h2><p class="lead">${evLine}</p>
  <dl class="impact"><div><dt>Treasury now</dt><dd>${fmt(t.available)}</dd></div>${back > 0.005 ? `<div><dt>Coming back from price protection</dt><dd>about ${fmt(back)}</dd></div>` : ""}<div><dt>Repairs owed</dt><dd><b class="${owed > 0 ? "bad" : ""}">${fmt(owed)}</b></dd></div><div><dt>Left after paying</dt><dd><b>${fmt(Math.max(0, have - owed))}</b></dd></div></dl>
  ${short > 0.005 ? `<p class="warn"><b>Not enough to pay every repair.</b> You can pay about ${fmt(have)} of ${fmt(owed)}; about ${fmt(short)} stays unpaid and part of Halden stays dark.</p>` : ""}
  <ol class="steps plain">${steps.map(s => `<li><span class="ic">○</span><div>${esc(s.label)}</div></li>`).join("")}</ol>
  <div class="confirm"><button class="primary" id="settleGo">Settle Halden · ${steps.length} step${steps.length > 1 ? "s" : ""}</button></div>`;
}

function sheetReport() {
  const t = S.treasury, rep = S.report, r = R();
  const bt = Number(rep.blackoutTicks), paid = Number(rep.repairPaid) / 1e6, cost = Number(rep.repairCost) / 1e6, left = Number(rep.available) / 1e6, unpaid = Math.max(0, cost - paid);
  const ok = unpaid <= 0.005;
  const tiles = `<div class="tiles">
    <div class="tile ${ok ? "good" : "bad"}"><small>Halden</small><b>${ok ? "Survived" : "Failed"}</b><em>${ok ? (bt ? "every repair paid" : "never went dark") : "repairs left unpaid"}</em></div>
    <div class="tile ${bt ? "bad" : ""}"><small>Blackout days</small><b>${bt} of ${S.nTicks}</b></div>
    <div class="tile ${unpaid > 0.005 ? "bad" : ""}"><small>Repairs paid / owed</small><b>${fmt(paid)} / ${fmt(cost)}</b><span class="bar"><i data-css="width:${cost > 0 ? clamp(paid / cost * 100, 0, 100) : 100}%"></i></span>${unpaid > 0.005 ? `<em>${fmt(unpaid)} unpaid</em>` : ""}</div>
    <div class="tile"><small>Credits left</small><b>${fmt(left)}</b><em>of ${fmt(r.budget, 0)}</em></div></div>`;
  const tag = v => v > 0.005 ? `<span class="tag ok">helped +${fmt(v)}</span>` : v < -0.005 ? `<span class="tag warn">cost ${fmt(-v)}</span>` : `<span class="tag">even</span>`;
  const avoided = Math.max(0, (S.repairsWithoutUnits || 0) - cost), unitNet = avoided - t.infraSpent;
  const insNet = t.eventState ? t.eventProceeds - t.eventStake : 0, hedNet = t.perpCollateral ? t.perpProceeds - t.perpCollateral : 0;
  const sv = S.city.service, heatDay = sv.findIndex((x, i) => i < S.event.deadlineDay && x.demand >= r.threshold);
  const idx = S.ticks.map(x => x.index), idx8 = idx[idx.length - 1];
  const cards = [
    [`Prevention · ${S.city.units} grid unit${S.city.units === 1 ? "" : "s"}`, S.city.units ? unitNet : 0, S.city.units
      ? `They cost ${fmt(t.infraSpent)}. Without them the same days would have owed ${fmt(S.repairsWithoutUnits)} of repairs instead of ${fmt(cost)}: ${fmt(avoided)} of repairs avoided (gross). Net of their cost: ${signed(unitNet)}.${avoided > 0 && unitNet < 0 ? " They still kept homes lit; they just cost more than the repairs they saved." : ""}`
      : `No units: every GW above ${fmt(r.baseCapacity)} became repairs (${fmt(cost)}).`],
    [`Event protection · ${t.eventState ? (t.eventSide === "YES" ? "heat cover" : "bet on no heat") : "none"}`, insNet, t.eventState
      ? `${heatDay >= 0 ? `The heat line was crossed on day ${heatDay + 1}` : `No day 1–${S.event.deadlineDay} crossed the heat line`}. ${S.event.refunded ? `The market never launched: ${fmt(t.eventStake)} refunded.` : `${fmt(t.eventStake)} in, ${fmt(t.eventProceeds)} back.`}${t.eventSide === "NO" ? " A bet on no heat is not protection: it can only pay when repairs are low." : ""} Published chance of heat before day 1: ${Math.round(pYes() * 100)} %.`
      : `No heat cover. ${heatDay >= 0 ? `Heat came on day ${heatDay + 1}.` : "No heat came by day 5."}`],
    [`Price protection · ${t.perpCollateral ? "used" : "none"}`, hedNet, `The power price went from 1.000 to ${fmt(idx8, 3)}: units and repairs ${idx8 >= 1 ? `${Math.round((idx8 - 1) * 100)} % dearer` : `${Math.round((1 - idx8) * 100)} % cheaper`} by the end. ${t.perpCollateral ? `${fmt(t.perpCollateral)} reserved, ${fmt(t.perpProceeds)} returned.` : ""}`],
  ];
  // what created a funding shortfall: the decisions whose credits did not come back, largest first
  let fund = "";
  if (!ok) {
    const drains = [["Grid units (net of repairs they avoided)", -unitNet], ["Heat cover / bet", -insNet], ["Price protection", -hedNet]].filter(x => x[1] > 0.005).sort((a, b) => b[1] - a[1]);
    fund = `<div class="card shortfall"><h3>Why the money ran out</h3><p>At settlement Halden owed ${fmt(cost)} of repairs and could pay ${fmt(paid)}. ${fmt(unpaid)} stayed unpaid, so part of the city stays dark.</p>${drains.length ? `<p>Credits that did not come back:</p><ul>${drains.map(([l, v]) => `<li>${l}: <b>${fmt(v)}</b></li>`).join("")}</ul>` : ""}<p class="fine">Keeping a reserve at least as large as the likely repairs is what pays them.</p></div>`;
  }
  const a = activeTime(), el = a.first && a.end ? (a.end - a.first) / 1000 : null;
  const rows = [[`Grid · ${S.city.units} unit${S.city.units === 1 ? "" : "s"}`, -t.infraSpent]];
  if (t.eventState) rows.push([`Heat cover · ${fmt(t.eventStake)} in, ${fmt(t.eventProceeds)} back`, t.eventProceeds - t.eventStake]);
  if (t.perpCollateral) rows.push([`Price protection · ${fmt(t.perpCollateral)} in, ${fmt(t.perpProceeds)} back`, t.perpProceeds - t.perpCollateral]);
  rows.push([`Repairs paid · ${bt} blackout day${bt === 1 ? "" : "s"}`, -paid]);
  const days = sv.map((x, i) => `<li class="${x.shortfall > 0 ? "out" : ""}"><b>Day ${i + 1}</b> ${fmt(x.demand)} GW asked, supply ${fmt(x.capacity)}${unitsBuiltBefore(i) ? ` <span class="mark">+${unitsBuiltBefore(i)} unit${unitsBuiltBefore(i) > 1 ? "s" : ""}</span>` : ""}${x.shortfall > 0 ? ` · ${fmt(x.shortfall)} GW unserved · repairs ${fmt(x.repair)}` : ""}</li>`).join("");
  const next = `<div class="next"><a class="btn primary" href="practice.html">Try the Practice Challenge · 1 min</a><button id="again">New live season</button><a class="btn" href="replay.html">Watch a recorded season</a></div>`;
  return `<h2 class="outcome ${ok ? "good" : "bad"}">${ok ? (bt ? "Halden made it: every repair paid" : "Halden never went dark") : "Halden ran out of money"}</h2>${tiles}
  <p class="lead">The sealed season was <b>${esc(S.scenarioLabel || "")}</b>. Every day was checked against its seal when it was revealed.</p>
  ${fund}
  <h3>What each decision did</h3><div class="decisions">${cards.map(([h, v, txt]) => `<div class="dcard"><div class="row-head"><b>${h}</b>${tag(v)}</div><p>${txt}</p></div>`).join("")}</div>
  ${next}
  ${det("ledger", "Ledger, day by day and transactions", `<table class="ledger">${rows.map(([l, v]) => `<tr><td>${esc(l)}</td><td>${signed(v)}</td></tr>`).join("")}<tr class="t"><td>Credits left, of ${fmt(r.budget, 0)}</td><td>${fmt(left)}</td></tr></table>
  ${el ? `<p class="muted">This season took ${mmss(el)}; a decision was in front of you for about ${mmss(a.secs)}. The rest is the world's clock: one day every ${S.tickSecs} s, and the heat-cover market's five-minute minimum.</p>` : ""}
  <h3>Day by day</h3><ol class="daylist">${days}</ol>
  <p class="muted">Settled on the local chain: <code>${short(rep.settleSig)}</code> · report <code>${short(rep.sig)}</code>. All transactions are in the city log.</p>`)}`;
}

function renderSheet() {
  const p = phase(), sh = $("sheet");
  let html;
  if (p === "unreachable") html = `<h2>The game server is not answering</h2><p class="lead">Check that the local validator and <code>node app/server.js</code> are running.</p>`;
  else if (p === "failed") html = `<h2>The season stopped</h2><p class="lead">${esc(S.error || "A keeper round failed repeatedly.")}</p><div class="confirm"><button class="primary" id="again">Start a new season</button></div>`;
  else if (p === "none") html = `<h2>Keep Halden's lights on for eight days</h2><p class="lead mission">When the city needs more power than you supply, part of it goes dark and repairs are owed. You have <b>100 credits</b> and three tools: <b>grid units</b>, <b>heat cover</b> and <b>price protection</b>.</p>
  ${notice ? `<p class="notice" role="status">${esc(notice)}</p>` : ""}
  <div class="entry"><a class="entry-card primary" id="practiceGo" href="practice.html"><b>Practice Challenge</b><span>About 1 minute. Three decisions, a whole season.</span><small>Off-chain simulation in your browser · nothing is sent</small></a>
  ${liveCard()}</div>
  ${S && S.interrupted ? `<p class="muted">Your previous season was interrupted by a server restart.</p>` : ""}
  ${S && S.reclaimed === "stopped" ? `<p class="muted">Your previous season was stopped after a few minutes without a visit, so the next player could start.</p>` : ""}
  <p class="links"><button class="link" id="learnGo">Learn the three tools first (untimed)</button><span><a class="link" href="replay.html">Watch a recorded season</a> <span class="fine">(a past live season, replayed from its record)</span></span></p>`;
  else if (run && (!run.done || run.steps.some(s => s.status === "failed") || !run.ack)) html = sheetRun();
  else if (!planSent && ["setup", "pre-season"].includes(p)) html = sheetPlan();
  else if (["pre-season", "season"].includes(p)) html = sheetSeason();
  else if (["awaiting-resolution", "settlement"].includes(p)) html = sheetSettle();
  else if (p === "reported" && S.report) html = sheetReport();
  else html = `<h2>Reading Halden…</h2>`;
  if (sh.dataset.html === html) return;
  // When only text changed (a countdown, a figure), patch the text in place: replacing the buttons every second
  // would drop a tap that starts on the old button and ends on the new one.
  const skel = h => h.replace(/>[^<]*</g, "><").replace(/ (data-css|aria-label|title)="[^"]*"/g, ' $1=""');
  if (sh.dataset.skel === skel(html) && patchText(sh, html)) { sh.dataset.html = html; return; }
  keepFocus(sh, () => { sh.innerHTML = html; sh.dataset.html = html; sh.dataset.skel = skel(html); wire(sh); });
}
function textNodes(root) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), a = []; while (w.nextNode()) a.push(w.currentNode); return a; }
function patchText(root, html) {
  const t = document.createElement("template"); t.innerHTML = html;
  const now = textNodes(root), next = textNodes(t.content); if (now.length !== next.length) return false;
  now.forEach((n, i) => { if (n.nodeValue !== next[i].nodeValue) n.nodeValue = next[i].nodeValue; });
  // bars and labels that move with the clock: update their attributes in place, keep the buttons
  const a = root.querySelectorAll("*"), b = t.content.querySelectorAll("*");
  if (a.length === b.length) a.forEach((e, i) => { for (const k of ["data-css", "aria-label", "title"]) { const v = b[i].getAttribute(k); if (v !== null && v !== e.getAttribute(k)) { e.setAttribute(k, v); if (k === "data-css") { e.removeAttribute("style"); applyCss(e.parentElement); } } } });
  return true;
}
function wire(root) {
  applyCss(root);
  root.querySelectorAll(".stepper button").forEach(b => b.onclick = () => {
    const s = b.parentElement, id = s.dataset.id, d = Number(b.dataset.d) * Number(s.dataset.step), min = Number(s.dataset.min), max = Number(s.dataset.max);
    const set = { units: v => draft.units = v, insAmt: v => draft.insAmt = v, hedgeSize: v => draft.hedgeSize = v, hedgeLock: v => draft.hedgeLock = v, buildN: v => buildN = v, hSize: v => hedgeAdj.size = v, hLock: v => hedgeAdj.lock = v };
    const get = { units: draft.units, insAmt: draft.insAmt, hedgeSize: draft.hedgeSize, hedgeLock: draft.hedgeLock, buildN, hSize: hedgeAdj.size, hLock: hedgeAdj.lock };
    set[id](clamp(get[id] + d, min, max)); announce(`${STEP_NAMES[id] || id}: ${clamp(get[id] + d, min, max)}`);
    if (draft.hedgeSize > maxExposure(draft.hedgeLock)) draft.hedgeSize = Math.max(5, maxExposure(draft.hedgeLock));
    render();
  });
  root.querySelectorAll("[data-ins]").forEach(b => b.onclick = () => { draft.insSide = b.dataset.ins || null; render(); });
  root.querySelectorAll("[data-hedge]").forEach(b => b.onclick = () => { draft.hedgeDir = b.dataset.hedge || null; render(); });
  root.querySelectorAll("[data-hadj]").forEach(b => b.onclick = () => { hedgeAdj.dir = b.dataset.hadj; render(); });
  root.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => { panel = panel === b.dataset.tool ? null : b.dataset.tool; render(); });
  root.querySelectorAll("[data-dismiss]").forEach(b => b.onclick = () => { dismissed[b.dataset.dismiss] = true; remember(); render(); });
  root.querySelectorAll(".seg button, .tools button").forEach(b => b.setAttribute("aria-pressed", String(b.classList.contains("on"))));
  root.querySelectorAll("details[data-k]").forEach(d => d.ontoggle = () => { if (d.open) openDet.add(d.dataset.k); else openDet.delete(d.dataset.k); });
  root.querySelectorAll("[data-go], #confirm, #settleGo").forEach(b => b.addEventListener("click", () => { b.disabled = true; }));
  root.querySelectorAll("[data-retry]").forEach(b => b.onclick = () => retryStep(Number(b.dataset.retry)));
  const on = (id, f) => { const e = root.querySelector("#" + id); if (e) e.onclick = f; };
  on("confirm", confirmPlan);
  on("runOk", () => { run.ack = true; run = null; render(); });
  on("again", newSeason);
  on("learnGo", () => Learn.open());
  on("settleGo", () => runSteps("Closing the season", sheetSettle.steps));
  root.querySelectorAll("[data-go]").forEach(b => b.onclick = () => {
    const g = b.dataset.go, pp = S.perp || {};
    if (g === "build") runSteps("Building", [{ label: `Build ${buildN} unit${buildN > 1 ? "s" : ""}`, type: "build", body: { units: buildN } }], () => { panel = null; });
    if (g === "commit") runSteps("Heat cover", [{ label: draft.insSide === "no" ? `Bet ${draft.insAmt} on no heat` : `Heat cover: ${draft.insAmt}`, type: "commit", body: { side: draft.insSide === "no" ? "no" : "yes", amount: draft.insAmt } }], () => { panel = null; });
    if (g === "hedge") runSteps("Price protection", [{ label: pp.position_units && now() >= S.start ? `Reduce price protection by ${hedgeAdj.size}` : `${pp.position_units ? "Trade" : "Open"} ${hedgeAdj.size} (${hedgeAdj.dir === "long" ? "protection against rising prices" : "bet on falling prices"})${hedgeAdj.lock ? `, +${hedgeAdj.lock} reserved` : ""}`, type: "perp", body: { dir: hedgeAdj.dir, units: hedgeAdj.size, collateral: hedgeAdj.lock } }], () => { panel = null; });
    if (g === "close") runSteps("Price protection", [{ label: "Close price protection", type: "close", body: {} }]);
    if (g === "collect") runSteps("Price protection", [{ label: "Return available credits to your city", type: "collect", body: {} }], () => { panel = null; });
  });
}
function renderLog() {
  if ($("drawer").hidden || !S || !S.log) return;
  $("logList").innerHTML = [...S.log].reverse().map(e => `<li class="${esc(e.kind)}"><span>${new Date(e.t).toLocaleTimeString()}</span> ${esc(e.text)}${e.sig ? ` <code title="${esc(e.sig)}">${short(e.sig)}</code>` : ""}</li>`).join("");
}
// Meaningful state changes, spoken once: a revealed day, settlement opening, the season's end.
function announceEvents() {
  if (!S) return; const p = phase(), k = lastDay(), key = `${p}:${k}`; if (announceEvents.key === key) return; const first = announceEvents.key === undefined; announceEvents.key = key; if (first) return;
  if (["season", "awaiting-resolution"].includes(p) && k >= 0 && S.city) { const sv = S.city.service[k];
    announce(sv.shortfall > 0 ? `Day ${k + 1}: blackout. ${Math.round((1 - servedShare(k)) * 100)} percent of the power needed went unserved. Repairs owed ${fmt(S.city.repairSoFar)}.` : `Day ${k + 1}: every home powered.${S.city.repairSoFar > 0 ? ` Repairs owed ${fmt(S.city.repairSoFar)}.` : ""}`); }
  else if (p === "pre-season" && planSent) announce("Plan recorded. Day 1 is coming.");
  else if (p === "settlement") announce("All days are in. Close the season to pay repairs.");
  else if (p === "reported" && S.report) { const unpaid = (Number(S.report.repairCost) - Number(S.report.repairPaid)) / 1e6; announce(unpaid > 0.005 ? `Season settled. Halden ran out of money: ${fmt(unpaid)} of repairs unpaid.` : "Season settled. Halden made it: every repair paid."); }
}
// The map in words: the same real state the picture shows (supply, demand, served share, units, protection, repairs).
function cityWords() {
  const r = R(); if (!S || !S.city) return `Halden, before the season. Planned supply ${fmt(r.baseCapacity + draft.units * r.unitCapacity)} gigawatts.`;
  const k = lastDay(), sv = k >= 0 ? S.city.service[k] : null, ins = insuranceState(), h = hedgeState().dir;
  return [`Supply ${fmt(S.city.capacity)} gigawatts from ${S.city.units} grid unit${S.city.units === 1 ? "" : "s"} plus the base grid.`,
    sv ? (sv.shortfall > 0 ? `Day ${k + 1}: demand ${fmt(sv.demand)}, ${Math.round(servedShare(k) * 100)} percent of homes powered, the rest dark.` : `Day ${k + 1}: demand ${fmt(sv.demand)}, every home powered.`) : "No day revealed yet.",
    `Heat cover: ${ins}.`, `Price protection: ${h === "none" ? "none" : h === "long" ? "against rising prices" : "a bet on falling prices"}.`,
    `Repairs owed: ${fmt(S.city.repairSoFar || 0)}.`].join(" ");
}
// Wide screens: the extra width carries the season overview (the map in words, the days ahead, the latest events).
function renderRail() {
  const el = $("rail"); if (!el) return; const show = !!(S && S.city) && !["none", "unreachable"].includes(phase()); el.hidden = !show; if (!show) return;
  const log = (S.log || []).slice(-5).reverse().map(e => `<li>${esc(e.text)}</li>`).join("");
  const html = `<h2>Season overview</h2><section><h3>The city now</h3><p>${esc(cityWords())}</p></section>
  ${S.outlook && !["reported"].includes(phase()) ? `<section><h3>The days ahead</h3>${outlookStrip()}</section>` : ""}
  <section><h3>Latest on the chain</h3><ol class="rail-log">${log}</ol><button class="link" id="railLog">Open the full city log</button></section>`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; applyCss(el); const b = el.querySelector("#railLog"); if (b) b.onclick = () => openDrawer(b); }
}
function render() {
  document.body.dataset.phase = phase();
  $("citytext").textContent = cityWords(); announceEvents();
  document.body.classList.toggle("offline", offline);
  city.draw(cityModel());
  renderHud(); renderStatus(); renderBanner(); renderSheet(); placePins(); renderLog(); renderRail(); syncToggle();
}

// ---------------------------------------------------------------- three practice lessons (off-chain, untimed)
// Calculated in this page from public rules and the published model. Nothing is sent; no season clock runs.
const Learn = (() => {
  let step = 0, units = 2, amt = 20, price = 1.2, cityL = null;
  const el = () => $("learn");
  function hotDay() { const o = MODEL && MODEL.outlook; return o ? o.days.reduce((b, d) => (d.high > b.high ? d : b)) : { day: 4, high: 1.25 }; }
  function bars(dem, cap) { const pc = v => clamp(v / 1.4 * 100, 0, 100).toFixed(1); return `<div class="vs"><div><small>Demand</small><span class="b dem" data-css="width:${pc(dem)}%"></span><em>${fmt(dem)} GW</em></div><div><small>Supply</small><span class="b sup" data-css="width:${pc(cap)}%"></span><em>${fmt(cap)} GW</em></div></div>`; }
  function body() {
    const r = R(), hd = hotDay(), p = pYesModel();
    if (step === 0) {
      const cap = r.baseCapacity + units * r.unitCapacity, served = Math.min(1, cap / hd.high), rep = Math.max(0, hd.high - cap) * REP();
      cityL.draw({ units, draftUnits: 0, litShare: served, repairedShare: 0, insurance: "none", hedge: "none", heat: true });
      return `<h2><small>1 of 3 · Prevention</small>Add supply, light more homes</h2>
      <p>On a hot day the published model says Halden could ask for up to <b>${fmt(hd.high)} GW</b> of power (day ${hd.day}, top of its likely range). GW is just “how much power”: supply has to reach demand.</p>
      ${bars(hd.high, cap)}
      <div class="row-head sub"><span>Grid units</span>${stepper("lUnits", units, 0, 12)}</div>
      <dl class="impact"><div><dt>Homes powered</dt><dd><b>${Math.round(served * 100)} %</b></dd></div><div><dt>Repairs for this one day</dt><dd><b class="${rep > 0 ? "bad" : ""}">${fmt(rep)}</b></dd></div><div><dt>Cost of the units</dt><dd>${fmt(units * r.unitCostAtIndex1)}</dd></div></dl>
      <p class="fine">Each unit: ${fmt(r.unitCostAtIndex1)} credits, +${fmt(r.unitCapacity)} GW, working every day after it is built. Repairs: ${REP()} credits per GW short, per day, at price 1.00.</p>`;
    }
    if (step === 1) {
      const win = amt / p, cell = v => `<b class="${v < 0 ? "bad" : v > 0 ? "good" : ""}">${v > 0 ? "+" : ""}${fmt(v)}</b>`;
      cityL.draw({ units: 2, draftUnits: 0, litShare: 0.85, repairedShare: 0, insurance: amt > 0 ? "committed" : "none", hedge: "none", heat: true });
      return `<h2><small>2 of 3 · Event protection</small>Cover the heat, compare both futures</h2>
      <p>Heat cover pays cash if any day 1–5 crosses the heat line. It does not stop a blackout: it helps pay the repairs. The published chance of heat by day 5 is <b>${Math.round(p * 100)} %</b>.</p>
      <div class="row-head sub"><span>Credits of cover</span>${stepper("lAmt", amt, 0, 50, 5)}</div>
      <table class="cmp"><tr><th></th><th>Without cover</th><th>With ${fmt(amt, 0)} of cover</th></tr>
        <tr><td>Heat comes (${Math.round(p * 100)} %)</td><td>${cell(0)}</td><td>${cell(win - amt)} <span class="fine">you get ${fmt(win)} back</span></td></tr>
        <tr><td>No heat (${Math.round((1 - p) * 100)} %)</td><td>${cell(0)}</td><td>${cell(-amt)} <span class="fine">the cover is lost</span></td></tr></table>
      <p>On average it is roughly even; what it buys is cash on the bad days. The opposite choice, <b>betting on no heat</b>, pays only on the good days: that is a bet, not protection.</p>`;
    }
    const size = 70, res = 15, gain = Math.max(-res, size * (price - 1)), extra = (5 * r.unitCostAtIndex1 + 0.1 * REP()) * (price - 1);
    cityL.draw({ units: 2, draftUnits: 0, litShare: 1, repairedShare: 0, insurance: "none", hedge: "long", heat: price > 1.1 });
    return `<h2><small>3 of 3 · Price protection</small>Move the price, watch both sides</h2>
    <p>Units and repairs are priced in the power price. Say you will need 5 more units and one day of 0.1 GW repairs. Move the price:</p>
    <div class="row-head sub"><span>Power price</span>${stepper("lPrice", price.toFixed(2), 0.8, 1.5, 0.05)}</div>
    <dl class="impact"><div><dt>Extra cost of those units and repairs</dt><dd><b class="${extra > 0 ? "bad" : "good"}">${extra >= 0 ? "+" : "−"}${fmt(Math.abs(extra))}</b> vs price 1.00</dd></div>
    <div><dt>Price protection, size ${size}, ${res} credits reserved</dt><dd><b class="${gain >= 0 ? "good" : "bad"}">${gain >= 0 ? "+" : "−"}${fmt(Math.abs(gain))}</b></dd></div>
    <div><dt>Together</dt><dd><b>${gain - extra >= 0 ? "+" : "−"}${fmt(Math.abs(gain - extra))}</b></dd></div></dl>
    <p>When the price rises, the protection gains while your costs rise. When it falls, it loses (at most the ${res} reserved) while your costs fall. <b>Betting on falling prices</b> is the opposite: it is not protection.</p>
    <p class="fine">Simplified: the live exchange also charges for its price moves and closes a position a little before the reserve runs out.</p>`;
  }
  function pYesModel() { return MODEL ? MODEL.heatByDeadlinePrior : pYes(); }
  function render() {
    const e = el();
    const key = focusKey(document.activeElement, e);
    e.innerHTML = `<div class="learn-city"><svg id="learnCity" role="img" aria-label="Halden, practice view"></svg><span class="offchain">Practice · calculated in your browser · off-chain, nothing is sent</span></div><div class="learn-text"></div>`;
    cityL = City.mount($("learnCity"));
    e.querySelector(".learn-text").innerHTML = `${body()}<div class="confirm">${step > 0 ? `<button id="lBack">Back</button>` : ""}${step < 2 ? `<button class="primary" id="lNext">Next</button>` : `<button class="primary" id="lStart">${["none", "reported", "failed", "unreachable"].includes(phase()) ? "Start the live season" : "Back to the season"}</button>`}<button class="link" id="lSkip">${step < 2 ? "Skip" : "Close"}</button></div>
    <p class="dots">${[0, 1, 2].map(i => `<i class="${i === step ? "on" : ""}"></i>`).join("")}</p>`;
    applyCss(e);
    if (key) { const t = e.querySelector(key); if (t && !t.disabled) t.focus({ preventScroll: true }); else if (key.includes("lNext") || key.includes("lBack")) { const h = e.querySelector("h2"); h.tabIndex = -1; h.focus(); } }
    e.querySelectorAll(".stepper button").forEach(b => b.onclick = () => {
      const st = b.parentElement, d = Number(b.dataset.d) * Number(st.dataset.step), min = Number(st.dataset.min), max = Number(st.dataset.max);
      if (st.dataset.id === "lUnits") units = clamp(units + d, min, max);
      if (st.dataset.id === "lAmt") amt = clamp(amt + d, min, max);
      if (st.dataset.id === "lPrice") price = Math.round(clamp(price + d, min, max) * 100) / 100;
      render(); const res = e.querySelector(".impact dd b"); announce(`${STEP_NAMES[st.dataset.id]}: ${st.dataset.id === "lUnits" ? units : st.dataset.id === "lAmt" ? amt : price.toFixed(2)}${res ? `. ${e.querySelector(".impact dt").textContent}: ${res.textContent}` : ""}`);
    });
    const on = (id, f) => { const x = e.querySelector("#" + id); if (x) x.onclick = f; };
    on("lNext", () => { step++; render(); }); on("lBack", () => { step--; render(); });
    on("lSkip", close); on("lStart", () => { close(); if (phase() === "none" || ["reported", "failed"].includes(phase())) newSeason(); });
  }
  function open() { opener = document.activeElement; step = 0; el().hidden = false; $("app").inert = true; render(); const h = el().querySelector("h2"); if (h) { h.tabIndex = -1; h.focus(); } }
  function close() { if (el().hidden) return; el().hidden = true; el().innerHTML = ""; $("app").inert = false; if (opener && document.contains(opener)) opener.focus(); else $("sheet").focus(); }
  let opener = null;
  return { open, close };
})();

function openDrawer(from) { $("drawer").hidden = false; openDrawer.from = from || $("logBtn"); renderLog(); $("drawerClose").focus(); }
function closeDrawer() { $("drawer").hidden = true; if (openDrawer.from) openDrawer.from.focus(); }
$("logBtn").onclick = () => ($("drawer").hidden ? openDrawer($("logBtn")) : closeDrawer());
$("drawerClose").onclick = closeDrawer;
addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  if (!$("learn").hidden) { Learn.close(); e.preventDefault(); } else if (!$("drawer").hidden) { closeDrawer(); e.preventDefault(); }
});
// Phones: the decision sheet can take the whole screen (the city stays one tap away).
$("sheetToggle").onclick = () => { const on = !document.body.classList.contains("sheet-full"); document.body.classList.toggle("sheet-full", on);
  $("sheetToggle").setAttribute("aria-expanded", String(on)); $("sheetToggle").textContent = on ? "Show the city" : "More room for decisions"; placePins(); };
function syncToggle() { $("sheetToggle").hidden = !(innerWidth < 600 && S && !["none", "unreachable"].includes(phase())); if ($("sheetToggle").hidden) document.body.classList.remove("sheet-full"); }
$("newBtn").onclick = newSeason;
if (!STATIC) fetch("healthz").then(r => r.json()).then(h => { if (h.mode === "hosted") { $("logout").hidden = false; $("logout").onclick = async () => { await fetch("logout", { method: "POST", headers: { "x-wk": "1" } }); location.href = "login"; }; } }).catch(() => {});
addEventListener("resize", () => { placePins(); syncToggle(); });
if (STATIC) { fetch("model.json").then(r => r.json()).then(j => { MODEL = j; render(); }).catch(() => {}); fetch("live.json", { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(j => { LIVE = j; render(); }).catch(() => {}); $("logBtn").hidden = true; }
else api("api/model").then(({ ok, j }) => { if (ok) { MODEL = j; render(); } }).catch(() => {});
$("learnBtn").onclick = () => Learn.open();
poll(); if (!STATIC) setInterval(poll, 1500); setInterval(() => { tickActive(); renderHud(); renderStatus(); renderBanner(); renderSheet(); placePins(); renderRail(); }, 1000);
