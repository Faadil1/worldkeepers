// Worldkeepers client (FSS-05). The city is the interface; the sheet holds one thing at a time.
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

// Public rules (also in app/season.js); used only before the server's read model exists (during setup).
const RULES0 = { threshold: 1.0, baseCapacity: 0.8, unitCapacity: 0.05, unitCostAtIndex1: 10, budget: 100, repairPerGwTick: 250 };
const SCEN = { heatwave: "an early heat wave", mild: "a mild season", lateSurge: "a late surge" };

let S = null, polledAt = 0, offline = false;
let draft = { units: 0, insSide: null, insAmt: 20, hedgeDir: null, hedgeSize: 30, hedgeLock: 10 };
let run = null;           // { title, steps:[{label,type,body,status,txs,error}], done }
let panel = null;         // "build" | "hedge" | "insurance" | null (season tools)
let queued = false;       // the player confirmed during setup: send as soon as Halden is ready
let planSent = false, dismissed = {}, buildN = 1, hedgeAdj = { dir: "long", size: 20, lock: 10 }, world = null;

const R = () => (S && S.rules) || RULES0;
const now = () => (S && S.now ? S.now + (Date.now() - polledAt) / 1000 : 0);
const phase = () => (S ? S.phase : "none");
const ready = () => S && !["none", "setup", "failed", "unreachable"].includes(phase());

function toast(msg, ok) { const t = $("toast"); t.textContent = msg; t.className = "toast" + (ok ? " ok" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ok ? 2600 : 7000); }

// ---------------------------------------------------------------- server
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, credentials: "same-origin", headers: { "content-type": "application/json", "x-wk": "1", ...(opts.headers || {}) } });
  if (r.status === 401) { location.href = "login"; throw new Error("Please sign in again."); }
  let j = {}; try { j = await r.json(); } catch (e) { j = { error: "Unexpected reply from the server." }; }
  return { ok: r.ok, status: r.status, j };
}
async function poll() {
  try { const { ok, j } = await api("api/state"); if (ok) { S = j; polledAt = Date.now(); offline = false; } else offline = true; }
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
function remember() { if (world) sessionStorage.setItem("wk:" + world, JSON.stringify({ planSent, dismissed })); }

// Sequential transactions with per-step progress. A failed step does not stop the independent steps after it;
// the player then sees exactly what landed (with signatures) and can retry or drop what failed.
async function runSteps(title, steps, after) {
  run = { title, steps: steps.map(s => ({ ...s, status: "waiting", txs: [], error: null })), done: false, after };
  render();
  for (const st of run.steps) await doStep(st);
  run.done = true; render(); poll();
  if (run.steps.every(s => s.status === "done") && after) after();
}
async function doStep(st) {
  st.status = "sending"; st.error = null; render();
  try {
    const { ok, j } = await api("api/action", { method: "POST", body: JSON.stringify({ type: st.type, ...st.body }) });
    if (ok) { st.status = "done"; st.txs = j.txs || []; } else { st.status = "failed"; st.error = j.error || "Refused."; }
  } catch (e) { st.status = "failed"; st.error = String(e.message || e); }
  render();
}
async function retryStep(i) { const st = run.steps[i]; await doStep(st); poll(); if (run.steps.every(s => s.status === "done") && run.after) run.after(); }
async function newSeason() {
  const { ok, j } = await api("api/new", { method: "POST" }).catch(e => ({ ok: false, j: { error: String(e) } }));
  if (!ok) return toast(j.error || "Could not start a season.");
  draft = { units: 0, insSide: null, insAmt: 20, hedgeDir: null, hedgeSize: 30, hedgeLock: 10 };
  run = null; panel = null; queued = false; planSent = false; dismissed = {}; world = null; poll();
}

// ---------------------------------------------------------------- plan (draft until confirmed)
const planCost = () => draft.units * R().unitCostAtIndex1 + (draft.insSide ? draft.insAmt : 0) + (draft.hedgeDir ? draft.hedgeLock : 0);
const reserve = () => R().budget - planCost();
function planSteps() {
  const s = [];
  if (draft.units > 0) s.push({ label: `Build ${draft.units} grid unit${draft.units > 1 ? "s" : ""}`, type: "build", body: { units: draft.units } });
  if (draft.insSide) s.push({ label: `Insurance: ${draft.insAmt} on ${draft.insSide === "yes" ? "“heat comes”" : "“no heat”"}`, type: "commit", body: { side: draft.insSide, amount: draft.insAmt } });
  if (draft.hedgeDir) s.push({ label: `Hedge: ${draft.hedgeDir === "long" ? "gain if the price rises" : "gain if the price falls"}, exposure ${draft.hedgeSize}, lock ${draft.hedgeLock}`, type: "perp", body: { dir: draft.hedgeDir, units: draft.hedgeSize, collateral: draft.hedgeLock } });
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

// ---------------------------------------------------------------- the city and its pins
const city = City.mount($("city"));
$("city").addEventListener("pan", () => placePins());
function placePins() {
  const svg = $("city"), ctm = svg.getScreenCTM(), box = $("stage").getBoundingClientRect(); if (!ctm) return;
  const pt = svg.createSVGPoint(), p = phase();
  const pins = [
    { id: "works", label: "Grid", sub: S && S.city ? `${fmt(S.city.capacity)} GW` : `${fmt(R().baseCapacity + draft.units * R().unitCapacity)} GW`, tool: "build" },
    { id: "mast", label: "Insurance", sub: { none: "none", draft: "draft", committed: "committed", paid: "paid out", lost: "lost", refunded: "refunded" }[insuranceState()], tool: "insurance" },
    { id: "exchange", label: "Hedge", sub: S && S.perp && S.perp.position_units ? signed(S.perp.pnl) : !planSent && draft.hedgeDir ? "draft" : "none", tool: "hedge" },
  ];
  $("pins").innerHTML = pins.map(q => { const a = city.anchors[q.id]; pt.x = a.x; pt.y = a.y; const s = pt.matrixTransform(ctm);
    const x = Math.min(box.width - 56, Math.max(56, s.x - box.left)), y = Math.min(box.height - 8, Math.max(44, s.y - box.top));
    return `<button class="pin pin-${q.id}" data-tool="${q.tool}" data-css="left:${x}px;top:${y}px"><b>${q.label}</b><span>${esc(q.sub)}</span></button>`; }).join("");
  applyCss($("pins"));
  $("pins").querySelectorAll(".pin").forEach(b => b.onclick = () => openTool(b.dataset.tool));
  document.body.dataset.pins = ["none", "unreachable"].includes(p) ? "off" : "on";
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
    return `<span class="day${out ? " out" : ""}${dl}" title="Day ${i + 1}: ${fmt(sv.demand)} GW asked, grid ${fmt(sv.capacity)} GW"><i data-css="height:${sv.demand / top * 100}%"></i><s data-css="bottom:${sv.capacity / top * 100}%"></s><em>${i + 1}</em></span>`;
  }).join("");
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
  return `<span class="stepper" data-id="${id}" data-min="${min}" data-max="${max}" data-step="${step}"><button data-d="-1" ${v <= min ? "disabled" : ""} aria-label="less">−</button><output>${v}${unit}</output><button data-d="1" ${v >= max ? "disabled" : ""} aria-label="more">+</button></span>`;
}
function budgetBar(grid, ins, hedge, total, label, isDraft) {
  const pct = x => `${clamp(x / total * 100, 0, 100)}%`, rest = Math.max(0, total - grid - ins - hedge);
  return `<div class="budget ${isDraft ? "draft" : ""}"><span class="g" data-css="width:${pct(grid)}"></span><span class="i" data-css="width:${pct(ins)}"></span><span class="h" data-css="width:${pct(hedge)}"></span><span class="r" data-css="width:${pct(rest)}"></span></div>
    <div class="budget-legend"><span><i class="g"></i>Grid ${fmt(grid)}</span><span><i class="i"></i>Insurance ${fmt(ins)}</span><span><i class="h"></i>Hedge lock ${fmt(hedge)}</span><span><i class="r"></i>${label} ${fmt(rest)}</span></div>`;
}
// The exchange asks for an initial margin of 20 % of notional; at the reference price 1.000 a lock covers
// up to 5 × its size. 4.9 × keeps a small safety margin. Exposure moves in steps of 5.
const maxExposure = (lock, held = 0) => Math.max(0, Math.floor((lock * 4.9 - held) / 5) * 5);
function hedgeWords(size, lock) {
  const per = size * 0.1, wipe = size ? lock / size : 0;
  return `Each 0.10 move in the power price changes it by <b>${fmt(per)}</b>. ${lock > 0 ? `The lock of ${fmt(lock)} absorbs a move of about ${fmt(wipe)} against you; the exchange closes it earlier, because it keeps a safety margin.` : "With no lock, the exchange refuses the position."} The exchange needs a lock of at least a fifth of the exposure.`;
}

// The public outlook as eight columns: revealed days solid, sealed days as the published model's 95 % range.
function outlookStrip() {
  if (!S || !S.outlook) return "";
  const top = 1.4, y = v => (v / top * 100).toFixed(1), r = R();
  const cols = S.outlook.days.map(d => d.observed !== undefined
    ? `<span class="ol-day seen${d.observed >= r.threshold ? " hot" : ""}" title="Day ${d.day}: ${fmt(d.observed)} GW"><i data-css="height:${y(d.observed)}%"></i><em>${d.day}</em></span>`
    : `<span class="ol-day" title="Day ${d.day}: likely ${fmt(d.low)}–${fmt(d.high)} GW, ${Math.round(d.overLine * 100)} % chance over the heat line"><b data-css="bottom:${y(d.low)}%;height:${y(d.high - d.low)}%"></b><u data-css="bottom:${y(d.mid)}%"></u><em>${d.day}</em></span>`).join("");
  return `<figure class="outlook"><div class="ol-plot"><s data-css="bottom:${y(r.threshold)}%"></s><s class="grid" data-css="bottom:${y(r.baseCapacity)}%"></s>${cols}</div>
  <figcaption>What the weather could do, from the published season model: bars are likely ranges (95 %), the dashed line is the heat line, the thin line today's grid. Heat by day 5: <b>${Math.round(pYes() * 100)} %</b> before day 1${S.outlook.days[0].observed !== undefined ? `, <b>${Math.round(S.outlook.heatByDeadline * 100)} %</b> given the days so far` : ""}. Nobody shown here knows the sealed season.</figcaption></figure>`;
}
function sheetPlan() {
  const r = R(), cap = r.baseCapacity + draft.units * r.unitCapacity, cost = planCost(), left = reserve(), p = phase();
  const maxUnits = Math.floor((r.budget - (draft.insSide ? draft.insAmt : 0) - (draft.hedgeDir ? draft.hedgeLock : 0)) / r.unitCostAtIndex1);
  const commitLeft = S && S.commitEnd ? S.commitEnd - now() : null;
  const btn = p === "setup" ? (queued ? "Queued: sends when Halden is ready" : `Confirm when Halden is ready · ${planSteps().length || "no"} action${planSteps().length === 1 ? "" : "s"}`)
    : `Confirm plan · ${planSteps().length || "no"} action${planSteps().length === 1 ? "" : "s"}`;
  return `<h2>Plan the season <span class="tag draft">draft · nothing sent yet</span></h2>
  <p class="lead"><b>Keep Halden's lights on for eight days.</b> The weather is already sealed on-chain; you see one day at a time. The grid serves ${fmt(r.baseCapacity)} GW. Demand above that is a blackout, and repairs come out of what you keep.</p>
  ${outlookStrip()}
  ${budgetBar(draft.units * r.unitCostAtIndex1, draft.insSide ? draft.insAmt : 0, draft.hedgeDir ? draft.hedgeLock : 0, r.budget, "Reserve", true)}
  <div class="row" data-row="build"><div class="row-head"><b><small>Prevention</small> Grid units</b> ${stepper("units", draft.units, 0, Math.max(draft.units, maxUnits))}</div>
    <p>Stops blackouts before they happen. Each unit adds ${fmt(r.unitCapacity)} GW for ${fmt(r.unitCostAtIndex1)} now (later, 10 × that day's price). Grid: <b>${fmt(r.baseCapacity)} → ${fmt(cap)} GW</b>; the heat line is ${fmt(r.threshold)} GW. <i>Risk:</i> money spent on days that never needed it.</p>
    <div class="meter"><span data-css="width:${cap / 1.4 * 100}%"></span><s data-css="left:${r.threshold / 1.4 * 100}%"></s></div></div>
  <div class="row" data-row="insurance"><div class="row-head"><b><small>Event protection</small> Heat insurance</b>
      <span class="seg"><button data-ins="" class="${!draft.insSide ? "on" : ""}">None</button><button data-ins="yes" class="${draft.insSide === "yes" ? "on" : ""}">Heat comes</button><button data-ins="no" class="${draft.insSide === "no" ? "on" : ""}">No heat</button></span></div>
    ${draft.insSide ? `<div class="row-head sub"><span>Amount</span>${stepper("insAmt", draft.insAmt, 1, Math.max(draft.insAmt, Math.min(100, draft.insAmt + left)), 1)}</div>` : ""}
    <p>Pays cash if the heat comes; it does not prevent a blackout. ${draft.insSide === "no" ? "“No heat” pays if <b>no</b> day 1–5 reaches the heat line." : "Pays if any of days 1–5 reaches the heat line."} Published odds of heat by day 5: <b>${Math.round(pYes() * 100)} %</b>. ${draft.insSide ? `A win returns about <b>${fmt(insWin(draft.insSide, draft.insAmt))}</b> for your ${fmt(draft.insAmt)}; otherwise the ${fmt(draft.insAmt)} is lost.` : ""} The scripted underwriter prices its side so neither side is favoured on average. ${commitLeft !== null ? `Closes in ${mmss(commitLeft)}.` : "Closes 10 s before day 1."}</p></div>
  <div class="row" data-row="hedge"><div class="row-head"><b><small>Price protection</small> Price hedge</b>
      <span class="seg"><button data-hedge="" class="${!draft.hedgeDir ? "on" : ""}">None</button><button data-hedge="long" class="${draft.hedgeDir === "long" ? "on" : ""}">Price rises</button><button data-hedge="short" class="${draft.hedgeDir === "short" ? "on" : ""}">Price falls</button></span></div>
    ${draft.hedgeDir ? `<div class="row-head sub"><span>Exposure</span>${stepper("hedgeSize", draft.hedgeSize, 5, Math.max(5, Math.min(200, maxExposure(draft.hedgeLock))), 5)}</div><div class="row-head sub"><span>Lock</span>${stepper("hedgeLock", draft.hedgeLock, 2, Math.max(draft.hedgeLock, Math.min(100, draft.hedgeLock + left)), 1)}</div><p>${hedgeWords(draft.hedgeSize, draft.hedgeLock)} Grid units cost 10 × the price index, and repairs scale with it too. <i>Risk:</i> the price moves the other way and you lose up to the lock.</p>` : `<p>Offsets rising costs: repairs and new units are priced in the city's power price index. Open it now; once day 1 is revealed you can only reduce or close it.</p>`}</div>
  <div class="confirm"><button id="confirm" class="primary" ${queued || left < -0.001 ? "disabled" : ""}>${btn}</button>
    <span class="muted">${p === "setup" ? "Halden is being set up on the local chain (about 13 s). Plan meanwhile." : `Reserve after the plan: ${fmt(left)}`}</span></div>`;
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
function currentCard() {
  if (!S || phase() !== "season") return null;
  const k = lastDay(), r = R(); if (k < 0) return null;
  const key = "d" + k; if (dismissed[key]) return null;
  const sv = S.city.service[k], nm = nextMax(), cap = S.city.capacity, over = !S.city.seasonOver;
  if (sv.shortfall > 0) return { key, title: `Day ${k + 1}: ${fmt(sv.demand)} GW asked, ${fmt(sv.capacity)} served`, text: `${Math.round((1 - servedShare(k)) * 100)} % of the load went unserved. Repairs so far: <b>${fmt(S.city.repairSoFar)}</b>, paid at settlement.${over && nm !== null ? ` Day ${k + 2} could ask up to ${fmt(nm)} GW.` : ""}`, acts: over ? ["build"].concat(S.perp && S.perp.position_units ? ["hedge"] : []) : (S.perp && S.perp.position_units ? ["hedge"] : []) };
  if (over && nm !== null && nm > cap + 1e-9) return { key, title: `Day ${k + 2} could ask up to ${fmt(nm)} GW`, text: `Your grid serves ${fmt(cap)} GW. Units built now serve from day ${k + 2} and cost ${fmt(S.city.unitCost)} each at today's price. The public outlook gives day ${k + 2} a range of ${fmt(nextDayOutlook().low)}–${fmt(nm)} GW, with a ${Math.round(nextDayOutlook().overLine * 100)} % chance of crossing the heat line.`, acts: ["build"] };
  const pp = S.perp; if (pp && pp.position_units && S.treasury.perpCollateral && Math.abs(pp.pnl) >= 0.25 * S.treasury.perpCollateral)
    return { key, title: `Your hedge is ${pp.pnl > 0 ? "up" : "down"} ${fmt(Math.abs(pp.pnl))}`, text: `The price index is ${fmt(S.ticks[k].index)}. Keep it, change it or close it.`, acts: ["hedge"] };
  return null;
}
function sheetBuild() {
  const r = R(), uc = S.city.unitCost, max = Math.floor(S.treasury.available / uc), k = lastDay(), nm = nextMax();
  buildN = clamp(buildN, 1, Math.max(1, Math.min(20, max)));
  if (S.city.seasonOver) return `<h3>Grid</h3><p>The season is over: new units can no longer serve a day.</p>`;
  return `<h3>Build grid units</h3><div class="row-head sub"><span>Units</span>${stepper("buildN", buildN, 1, Math.max(1, Math.min(20, max)))}</div>
  <p>Grid <b>${fmt(S.city.capacity)} → ${fmt(S.city.capacity + buildN * r.unitCapacity)} GW</b> from day ${k + 2}. Cost <b>${fmt(buildN * uc)}</b> (${fmt(uc)} each at price index ${fmt(k >= 0 ? S.ticks[k].index : 1)}). Available ${fmt(S.treasury.available)}.${nm !== null ? ` Next day: up to ${fmt(nm)} GW.` : ""}</p>
  <div class="meter"><span data-css="width:${(S.city.capacity + buildN * r.unitCapacity) / 1.4 * 100}%"></span><s data-css="left:${r.threshold / 1.4 * 100}%"></s>${nm !== null ? `<u data-css="left:${nm / 1.4 * 100}%"></u>` : ""}</div>
  <div class="confirm"><button class="primary" data-go="build" ${max < 1 ? "disabled" : ""}>Build ${buildN} · ${fmt(buildN * uc)}</button></div>`;
}
function sheetHedge() {
  const pp = S.perp || {}, open = !!pp.position_units, planning = phase() === "pre-season" || phase() === "setup";
  const head = open ? `<p>Position: <b>${pp.position_units > 0 ? "gains if the price rises" : "gains if the price falls"}</b>, exposure ${fmt(Math.abs(pp.position_units), 0)}, lock ${fmt(pp.capital)}. Profit and loss now <b>${signed(pp.pnl)}</b> at price ${fmt(pp.price, 3)}.</p>`
    : pp.capital > 0 || pp.uncreditedClaim > 0 ? `<p>Flat. ${fmt(pp.capital)} of your lock${pp.uncreditedClaim > 0 ? ` and ${fmt(pp.uncreditedClaim)} of profit` : ""} wait at the exchange.</p>` : `<p>No position. The price index now: ${fmt(pp.price, 3)}.</p>`;
  const rule = `<p class="muted">Game rule of this hosted version (not a protocol limit): hedges are opened during planning; after day 1 is revealed they can only be reduced or closed.</p>`;
  if (planning && now() < S.start) { // before day 1: open, add or reduce freely (new collateral allowed)
    const avail = Math.floor(S.treasury.available); hedgeAdj.lock = clamp(hedgeAdj.lock, 0, Math.min(100, avail));
    const same = !open || Math.sign(pp.position_units) === (hedgeAdj.dir === "long" ? 1 : -1);
    const cap = same ? Math.min(200, maxExposure(hedgeAdj.lock + (pp.capital || 0), open ? Math.abs(pp.position_units) : 0)) : Math.abs(pp.position_units) - 1;
    if (cap >= 5) hedgeAdj.size = clamp(hedgeAdj.size, 5, cap);
    return `<h3>Price hedge</h3>${head}
  <div class="row-head sub"><span>Direction</span><span class="seg"><button data-hadj="long" class="${hedgeAdj.dir === "long" ? "on" : ""}">Price rises</button><button data-hadj="short" class="${hedgeAdj.dir === "short" ? "on" : ""}">Price falls</button></span></div>
  <div class="row-head sub"><span>Exposure</span>${stepper("hSize", hedgeAdj.size, 5, Math.max(5, cap), 5)}</div>
  <div class="row-head sub"><span>Add lock</span>${stepper("hLock", hedgeAdj.lock, 0, Math.max(hedgeAdj.lock, Math.min(100, avail)), 1)}</div>
  <p class="muted">${hedgeWords(hedgeAdj.size, hedgeAdj.lock + (pp.capital || 0))} Until day 1 you can open or add; after that, only reduce or close.</p>
  <div class="confirm"><button class="primary" data-go="hedge" ${cap < 5 ? "disabled" : ""}>${open ? (Math.sign(pp.position_units) === (hedgeAdj.dir === "long" ? 1 : -1) ? "Add" : "Reduce") : "Open"} ${hedgeAdj.size}</button>${open ? `<button data-go="close">Close the hedge</button>` : ""}</div>`;
  }
  if (!open) return `<h3>Price hedge</h3>${head}${planning ? "" : rule}${!open && (pp.capital > 0 || pp.uncreditedClaim > 0) ? `<div class="confirm"><button data-go="collect">Bring it home</button></div>` : ""}`;
  const max = Math.abs(Math.round(pp.position_units)); hedgeAdj.dir = pp.position_units > 0 ? "short" : "long"; hedgeAdj.lock = 0;
  hedgeAdj.size = clamp(hedgeAdj.size, 1, Math.max(1, max - 1));
  return `<h3>Price hedge</h3>${head}
  ${max > 1 ? `<div class="row-head sub"><span>Reduce by</span>${stepper("hSize", hedgeAdj.size, 1, Math.max(1, max - 1), max > 20 ? 5 : 1)}</div>
  <p class="muted">Exposure ${max} → ${max - hedgeAdj.size}. ${hedgeWords(max - hedgeAdj.size, pp.capital || 0)}</p>` : ""}${rule}
  <div class="confirm">${max > 1 ? `<button class="primary" data-go="hedge">Reduce by ${hedgeAdj.size}</button>` : ""}<button data-go="close">Close the hedge</button></div>`;
}
function sheetInsurance() {
  const t = S.treasury, open = now() < S.commitEnd && t.eventState === 0;
  if (!open) return `<h3>Heat insurance</h3><p>${t.eventState ? `${fmt(t.eventStake)} on “${t.eventSide === "YES" ? "heat comes" : "no heat"}”: ${({ committed: "committed; the world settles it after day 8", paid: `paid out ${fmt(t.eventProceeds)}`, lost: "lost", refunded: `refunded ${fmt(t.eventProceeds)}` })[insuranceState()]}.` : "None this season."} The window ${t.eventState ? "" : "has "}closed 10 s before day 1.</p>`;
  if (t.eventState) draft.insSide = t.eventSide === "YES" ? "yes" : "no";
  return `<h3>Heat insurance</h3>${t.eventState ? `<p>You hold ${fmt(t.eventStake)} on “${t.eventSide === "YES" ? "heat comes" : "no heat"}”. You can add to that side.</p>` : `<div class="row-head sub"><span>Side</span><span class="seg"><button data-ins="yes" class="${draft.insSide !== "no" ? "on" : ""}">Heat comes</button><button data-ins="no" class="${draft.insSide === "no" ? "on" : ""}">No heat</button></span></div>`}
  <div class="row-head sub"><span>Amount</span>${stepper("insAmt", draft.insAmt, 1, Math.max(1, Math.min(100, Math.floor(t.available))))}</div>
  <p>A win returns about ${fmt(insWin(draft.insSide || "yes", draft.insAmt))}. Closes in ${mmss(S.commitEnd - now())}.</p><div class="confirm"><button class="primary" data-go="commit">Insure ${draft.insAmt}</button></div>`;
}
function tools() {
  const p = phase(), over = S.city.seasonOver, insOpen = now() < S.commitEnd && S.treasury.eventState === 0;
  const b = (t, label, dis) => `<button class="tool ${panel === t ? "on" : ""}" data-tool="${t}" ${dis ? "disabled" : ""}>${label}</button>`;
  return `<div class="tools">${b("build", "Build", over || p === "settlement")}${b("hedge", "Hedge")}${b("insurance", insOpen ? "Insurance" : S.treasury.eventState ? `Insurance · ${insuranceState()}` : "Insurance · closed", false)}</div>
  ${panel === "build" ? sheetBuild() : panel === "hedge" ? sheetHedge() : panel === "insurance" ? sheetInsurance() : ""}`;
}
function sheetSeason() {
  const p = phase(), k = lastDay(), card = currentCard(), t = now();
  let head;
  if (p === "pre-season") head = `<h2>Plan recorded <span class="tag ok">day 1 in ${mmss(S.start - t)}</span></h2><p class="lead">This wait is the world’s, not yours: the heat-insurance market has to stay open to every player for at least a minute, and day 1 is revealed by the chain clock, which cannot be hurried. You can still build, and add to your hedge until day 1. ${S.treasury.eventState === 0 && t < S.commitEnd ? `Insurance is still open for ${mmss(S.commitEnd - t)}.` : ""}</p>`;
  else if (card) head = `<div class="card"><h2>${card.title}</h2><p>${card.text}</p><div class="confirm">${card.acts.map(a => `<button class="primary" data-tool="${a}">${a === "build" ? "Build…" : "Hedge…"}</button>`).join("")}<button data-dismiss="${card.key}">Not now</button></div></div>`;
  else {
    const sv = k >= 0 && S.city.service[k];
    head = `<h2>${k < 0 ? "Day 1 is coming" : `Day ${k + 1}: ${sv.shortfall > 0 ? `${fmt(sv.demand)} GW asked, ${fmt(sv.capacity)} served` : `${fmt(sv.demand)} GW asked, all served`}`}</h2>
      <p class="lead">${S.city.seasonOver ? "All eight days are in." : `Nothing needs you right now. Day ${k + 2} is revealed in ${mmss(S.start + (k + 1) * S.tickSecs - t)} by the chain clock.`} You can still build, or reduce your hedge.</p>`;
  }
  return head + (p === "season" && !card && !S.city.seasonOver ? outlookStrip() : "") + tools();
}
function sheetSettle() {
  const p = phase(), t = S.treasury, ev = S.event, pp = S.perp || {};
  const evLine = t.eventState === 0 ? "You had no insurance this season." : ev.refunded ? `The insurance market never launched; your ${fmt(t.eventStake)} was refunded.`
    : ev.outcome ? `The world resolved the heat insurance: ${ev.outcome === "YES" ? "heat came" : "no heat"}. ${insuranceState() === "paid" ? `Your ${fmt(t.eventStake)} returned ${fmt(t.eventProceeds)}.` : `Your ${fmt(t.eventStake)} is lost.`}` : "The insurance market is closing.";
  if (p === "awaiting-resolution") return `<h2>All eight days are in</h2><p class="lead">The insurance market closes with the season; the world settles it in ${mmss((S.marketEnd || now()) - now())}. This wait is set by the market's on-chain end time.</p>${tools()}`;
  const steps = [];
  if (pp.position_units) steps.push({ label: "Close the hedge", type: "close", body: {} });
  if (pp.position_units || pp.capital > 0 || pp.uncreditedClaim > 0) steps.push({ label: "Bring hedge credits home", type: "collect", body: {} });
  steps.push({ label: `Pay repairs (${fmt(S.city.repairSoFar)}) and close the season`, type: "report", body: {} });
  sheetSettle.steps = steps;
  return `<h2>Close the season</h2><p class="lead">${evLine} Repairs owed: <b>${fmt(S.city.repairSoFar)}</b>. Treasury now: ${fmt(t.available)}.</p>
  <ol class="steps plain">${steps.map(s => `<li><span class="ic">○</span><div>${esc(s.label)}</div></li>`).join("")}</ol>
  <div class="confirm"><button class="primary" id="settleGo">Settle Halden · ${steps.length} step${steps.length > 1 ? "s" : ""}</button></div>`;
}
function sheetReport() {
  const t = S.treasury, rep = S.report, r = R();
  const bt = Number(rep.blackoutTicks), paid = Number(rep.repairPaid) / 1e6, cost = Number(rep.repairCost) / 1e6, left = Number(rep.available) / 1e6;
  const head = bt === 0 ? "Halden never went dark" : rep.survived ? `Halden went dark ${bt === 1 ? "for one day" : `for ${bt} days`}, and you paid every repair` : `Halden went dark for ${bt} day${bt > 1 ? "s" : ""}; ${fmt(cost - paid)} of repairs stayed unpaid`;
  const rows = [[`Grid · ${S.city.units} unit${S.city.units === 1 ? "" : "s"}`, -t.infraSpent]];
  if (t.eventState) rows.push([`Insurance · ${fmt(t.eventStake)} in, ${fmt(t.eventProceeds)} back`, t.eventProceeds - t.eventStake]);
  if (t.perpCollateral) rows.push([`Hedge · ${fmt(t.perpCollateral)} in, ${fmt(t.perpProceeds)} back`, t.perpProceeds - t.perpCollateral]);
  rows.push([`Repairs · ${bt} blackout day${bt === 1 ? "" : "s"}`, -paid]);
  const days = S.city.service.map((sv, i) => `<li class="${sv.shortfall > 0 ? "out" : ""}"><b>Day ${i + 1}</b> ${fmt(sv.demand)} GW asked, grid ${fmt(sv.capacity)}${unitsBuiltBefore(i) ? ` <span class="mark">+${unitsBuiltBefore(i)} unit${unitsBuiltBefore(i) > 1 ? "s" : ""} before this day</span>` : ""}${sv.shortfall > 0 ? ` · ${fmt(sv.shortfall)} GW unserved · repairs ${fmt(sv.repair)}` : ""}</li>`).join("");
  // why: one line per kind of protection, each from settled numbers
  const sv = S.city.service, peakI = sv.reduce((b, x, i) => (x.demand > sv[b].demand ? i : b), 0), heatDay = sv.findIndex((x, i) => i < S.event.deadlineDay && x.demand >= r.threshold);
  const idx = S.ticks.map(x => x.index), idx8 = idx[idx.length - 1], idxMax = Math.max(...idx);
  const why = [
    S.city.units ? `<b>Prevention.</b> ${S.city.units} unit${S.city.units === 1 ? "" : "s"} cost ${fmt(t.infraSpent)} and cut the repair bill from ${fmt(S.repairsWithoutUnits)} to ${fmt(cost)}${S.repairsWithoutUnits - cost > t.infraSpent ? ": worth more than they cost" : S.repairsWithoutUnits - cost > 0 ? ": they saved less than they cost this time" : ": this season never needed them"}.`
      : `<b>Prevention.</b> No units: every GW above ${fmt(r.baseCapacity)} became repairs (${fmt(cost)}).`,
    `<b>Event protection.</b> ${heatDay >= 0 ? `The heat line was crossed on day ${heatDay + 1}` : `No day 1–${S.event.deadlineDay} reached the heat line`} (peak ${fmt(sv[peakI].demand)} GW on day ${peakI + 1}). ${t.eventState ? (S.event.refunded ? `Your ${fmt(t.eventStake)} was refunded: the market never opened.` : `Your ${fmt(t.eventStake)} on “${t.eventSide === "YES" ? "heat comes" : "no heat"}” returned ${fmt(t.eventProceeds)}.`) : "You had no insurance."}${S.odds ? ` Before day 1 the published odds of heat were ${Math.round(S.odds.heatByDeadlinePrior * 100)} %.` : ""}`,
    `<b>Price protection.</b> The price index went from 1.000 to ${fmt(idx8, 3)} (high ${fmt(idxMax, 3)}), making repairs and units ${idx8 >= 1 ? `${Math.round((idx8 - 1) * 100)} % dearer` : `${Math.round((1 - idx8) * 100)} % cheaper`} by the end. ${t.perpCollateral ? `Your hedge returned ${fmt(t.perpProceeds)} for a lock of ${fmt(t.perpCollateral)}.` : "You had no hedge."}`,
  ];
  return `<h2>${head}</h2><p class="lead">The sealed season was <b>${esc(S.scenarioLabel || "")}</b>. Every day was checked against its seal when it was revealed.</p>
  <h3>Why it turned out this way</h3><ul class="why">${why.map(w => `<li>${w}</li>`).join("")}</ul>
  <table class="ledger">${rows.map(([l, v]) => `<tr><td>${esc(l)}</td><td>${signed(v)}</td></tr>`).join("")}<tr class="t"><td>Credits left, of ${fmt(r.budget, 0)}</td><td>${fmt(left)}</td></tr></table>
  ${S.city.units ? `<p class="muted">Without your units the repairs would have been ${fmt(S.repairsWithoutUnits)}.</p>` : ""}
  <h3>Every decision left a mark</h3><ol class="daylist">${days}</ol>
  <p class="muted">Settled on-chain: <code>${short(rep.settleSig)}</code> · report <code>${short(rep.sig)}</code>. All transactions are in the city log.</p>
  <div class="confirm"><button class="primary" id="again">Another season · new sealed weather</button></div>`;
}

function renderSheet() {
  const p = phase(), sh = $("sheet");
  let html;
  if (p === "unreachable") html = `<h2>The game server is not answering</h2><p class="lead">Check that the local validator and <code>node app/server.js</code> are running.</p>`;
  else if (p === "failed") html = `<h2>The season stopped</h2><p class="lead">${esc(S.error || "A keeper round failed repeatedly.")}</p><div class="confirm"><button class="primary" id="again">Start a new season</button></div>`;
  else if (p === "none") html = `<h2>Keep Halden's lights on</h2><p class="lead">Eight days of weather are sealed on the chain. You get 100 credits and three tools, then watch the days arrive. Blackouts are repaired from what you kept. A season takes about seven minutes.</p>
  <ul class="three"><li><b>Build grid</b> prevents blackouts.</li><li><b>Heat insurance</b> pays cash if the heat comes.</li><li><b>Price hedge</b> offsets rising costs.</li></ul>${S && S.interrupted ? `<p class="muted">Your previous season was interrupted by a server restart.</p>` : ""}<div class="confirm"><button class="primary" id="again">Start a season</button><a class="link" href="replay.html">Watch a recorded season</a></div>`;
  else if (run && (!run.done || run.steps.some(s => s.status === "failed") || !run.ack)) html = sheetRun();
  else if (!planSent && ["setup", "pre-season"].includes(p)) html = sheetPlan();
  else if (["pre-season", "season"].includes(p)) html = sheetSeason();
  else if (["awaiting-resolution", "settlement"].includes(p)) html = sheetSettle();
  else if (p === "reported" && S.report) html = sheetReport();
  else html = `<h2>Reading Halden…</h2>`;
  if (sh.dataset.html === html) return;
  // When only text changed (a countdown, a figure), patch the text in place: replacing the buttons every second
  // would drop a tap that starts on the old button and ends on the new one.
  const skel = h => h.replace(/>[^<]*</g, "><");
  if (sh.dataset.skel === skel(html) && patchText(sh, html)) { sh.dataset.html = html; return; }
  sh.innerHTML = html; sh.dataset.html = html; sh.dataset.skel = skel(html); wire(sh);
}
function textNodes(root) { const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), a = []; while (w.nextNode()) a.push(w.currentNode); return a; }
function patchText(root, html) {
  const t = document.createElement("template"); t.innerHTML = html;
  const now = textNodes(root), next = textNodes(t.content); if (now.length !== next.length) return false;
  now.forEach((n, i) => { if (n.nodeValue !== next[i].nodeValue) n.nodeValue = next[i].nodeValue; }); return true;
}
function wire(root) {
  applyCss(root);
  root.querySelectorAll(".stepper button").forEach(b => b.onclick = () => {
    const s = b.parentElement, id = s.dataset.id, d = Number(b.dataset.d) * Number(s.dataset.step), min = Number(s.dataset.min), max = Number(s.dataset.max);
    const set = { units: v => draft.units = v, insAmt: v => draft.insAmt = v, hedgeSize: v => draft.hedgeSize = v, hedgeLock: v => draft.hedgeLock = v, buildN: v => buildN = v, hSize: v => hedgeAdj.size = v, hLock: v => hedgeAdj.lock = v };
    const get = { units: draft.units, insAmt: draft.insAmt, hedgeSize: draft.hedgeSize, hedgeLock: draft.hedgeLock, buildN, hSize: hedgeAdj.size, hLock: hedgeAdj.lock };
    set[id](clamp(get[id] + d, min, max));
    if (draft.hedgeSize > maxExposure(draft.hedgeLock)) draft.hedgeSize = Math.max(5, maxExposure(draft.hedgeLock));
    render();
  });
  root.querySelectorAll("[data-ins]").forEach(b => b.onclick = () => { draft.insSide = b.dataset.ins || null; render(); });
  root.querySelectorAll("[data-hedge]").forEach(b => b.onclick = () => { draft.hedgeDir = b.dataset.hedge || null; render(); });
  root.querySelectorAll("[data-hadj]").forEach(b => b.onclick = () => { hedgeAdj.dir = b.dataset.hadj; render(); });
  root.querySelectorAll("[data-tool]").forEach(b => b.onclick = () => { panel = panel === b.dataset.tool ? null : b.dataset.tool; render(); });
  root.querySelectorAll("[data-dismiss]").forEach(b => b.onclick = () => { dismissed[b.dataset.dismiss] = true; remember(); render(); });
  root.querySelectorAll("[data-retry]").forEach(b => b.onclick = () => retryStep(Number(b.dataset.retry)));
  const on = (id, f) => { const e = root.querySelector("#" + id); if (e) e.onclick = f; };
  on("confirm", confirmPlan);
  on("runOk", () => { run.ack = true; run = null; render(); });
  on("again", newSeason);
  on("settleGo", () => runSteps("Closing the season", sheetSettle.steps));
  root.querySelectorAll("[data-go]").forEach(b => b.onclick = () => {
    const g = b.dataset.go, pp = S.perp || {};
    if (g === "build") runSteps("Building", [{ label: `Build ${buildN} unit${buildN > 1 ? "s" : ""}`, type: "build", body: { units: buildN } }], () => { panel = null; });
    if (g === "commit") runSteps("Insurance", [{ label: `Insure ${draft.insAmt} on “${draft.insSide === "no" ? "no heat" : "heat comes"}”`, type: "commit", body: { side: draft.insSide === "no" ? "no" : "yes", amount: draft.insAmt } }], () => { panel = null; });
    if (g === "hedge") runSteps("Hedge", [{ label: pp.position_units && now() >= S.start ? `Reduce the hedge by ${hedgeAdj.size}` : `${pp.position_units ? "Trade" : "Open"} ${hedgeAdj.size} (${hedgeAdj.dir === "long" ? "price rises" : "price falls"})${hedgeAdj.lock ? `, lock +${hedgeAdj.lock}` : ""}`, type: "perp", body: { dir: hedgeAdj.dir, units: hedgeAdj.size, collateral: hedgeAdj.lock } }], () => { panel = null; });
    if (g === "close") runSteps("Hedge", [{ label: "Close the hedge", type: "close", body: {} }]);
    if (g === "collect") runSteps("Hedge", [{ label: "Bring hedge credits home", type: "collect", body: {} }], () => { panel = null; });
  });
}
function renderLog() {
  if ($("drawer").hidden || !S || !S.log) return;
  $("logList").innerHTML = [...S.log].reverse().map(e => `<li class="${esc(e.kind)}"><span>${new Date(e.t).toLocaleTimeString()}</span> ${esc(e.text)}${e.sig ? ` <code title="${esc(e.sig)}">${short(e.sig)}</code>` : ""}</li>`).join("");
}
function render() {
  document.body.dataset.phase = phase();
  document.body.classList.toggle("offline", offline);
  city.draw(cityModel());
  renderHud(); renderSheet(); placePins(); renderLog();
}

$("logBtn").onclick = () => { $("drawer").hidden = !$("drawer").hidden; renderLog(); };
$("drawerClose").onclick = () => { $("drawer").hidden = true; };
$("newBtn").onclick = newSeason;
fetch("healthz").then(r => r.json()).then(h => { if (h.mode === "hosted") { $("logout").hidden = false; $("logout").onclick = async () => { await fetch("logout", { method: "POST", headers: { "x-wk": "1" } }); location.href = "login"; }; } }).catch(() => {});
addEventListener("resize", () => placePins());
poll(); setInterval(poll, 1500); setInterval(() => { renderHud(); if (!document.activeElement || document.activeElement === document.body) renderSheet(); placePins(); }, 1000);
