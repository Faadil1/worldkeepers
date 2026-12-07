// Worldkeepers client: renders only what the local server reads from chain state.
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
let S = null, busy = false;

const PHASE = {
  none: "No season", setup: "Building the world…", failed: "Setup failed", "pre-season": "Before the season",
  season: "Season in progress", "awaiting-resolution": "Waiting for the event market to close", settlement: "Settle and close the season", reported: "Season report",
};
const fmt = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? "—" : Number(x).toFixed(d));
const mmss = s => (s <= 0 ? "0:00" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };

function toast(msg, ok) { const t = $("toast"); t.textContent = msg; t.className = "toast" + (ok ? " ok" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ok ? 2500 : 7000); }

async function act(type, extra = {}, label) {
  if (busy) return; busy = true; render();
  try {
    const r = await fetch("/api/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type, ...extra }) });
    const j = await r.json();
    if (!r.ok) toast(j.error || "Refused."); else toast(label || "Done.", true);
  } catch (e) { toast(String(e)); }
  busy = false; poll();
}

// ---------------------------------------------------------------- city skyline
function skyline() {
  const svg = $("skyline"); svg.innerHTML = "";
  el("rect", { x: 0, y: 0, width: 520, height: 220, fill: "#0b0e13" }, svg);
  // lit share follows the latest tick: capacity in service against that tick's demand
  const sv = S.city && S.city.service ? S.city.service.filter(x => x.demand !== null) : [];
  const lastSv = sv[sv.length - 1];
  let litShare = lastSv ? Math.min(1, lastSv.capacity / lastSv.demand) : 1;
  let mood = "#f2b84b";
  if (S.report) { const bt = Number(S.report.blackoutTicks); litShare = bt === 0 || S.report.survived ? 1 : 0.06; mood = bt === 0 || S.report.survived ? "#f2b84b" : "#5a3b3b"; }
  // stars
  for (let i = 0; i < 28; i++) el("circle", { cx: (i * 97) % 520, cy: 8 + ((i * 53) % 70), r: 0.8, fill: "#3a4250" }, svg);
  // deterministic buildings; one block per grid unit beyond the base
  const blocks = [[10, 90], [56, 140], [100, 70], [136, 160], [186, 110], [232, 180], [270, 95], [318, 150], [360, 120], [404, 170], [450, 100], [486, 130]];
  const extra = Math.min(12, S.city ? S.city.units : 0);
  blocks.forEach(([x, h], bi) => {
    const built = bi < 6 + Math.ceil(extra / 2);
    const g = el("g", { opacity: built ? 1 : 0.25 }, svg);
    el("rect", { x, y: 210 - h, width: 34, height: h, fill: built ? "#1c232d" : "#141a21", stroke: "#2a313c" }, g);
    let w = 0;
    for (let yy = 210 - h + 8; yy < 204; yy += 12) for (let xx = x + 5; xx < x + 30; xx += 9) {
      const seed = (bi * 131 + w * 17) % 100 / 100; w++;
      el("rect", { x: xx, y: yy, width: 5, height: 6, fill: built && seed < litShare ? mood : "#252c36" }, g);
    }
  });
  el("rect", { x: 0, y: 210, width: 520, height: 10, fill: "#151a20" }, svg);
}

// ---------------------------------------------------------------- season chart
function seasonChart() {
  const svg = $("season"); svg.innerHTML = "";
  const n = S.nTicks || 8, left = 44, right = 510, y0 = 14, y1 = 140;
  const cap = S.city ? S.city.capacity : 0.8, thr = S.rules ? S.rules.threshold : 1.0;
  const service = (S.city && S.city.service) || [];
  const maxV = Math.max(1.4, cap * 1.1, ...(S.ticks || []).map(t => t.demand * 1.15));
  const y = v => y1 - (v / maxV) * (y1 - y0), band = (right - left) / n;
  [0, 0.5, 1.0, 1.5].filter(v => v <= maxV).forEach(v => {
    el("line", { x1: left, x2: right, y1: y(v), y2: y(v), stroke: "#222a35" }, svg);
    const t = el("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end", fill: "#8b949e", "font-size": 10 }, svg); t.textContent = `${v.toFixed(1)}`;
  });
  const gw = el("text", { x: 4, y: 12, fill: "#8b949e", "font-size": 10 }, svg); gw.textContent = "GW";
  const deadlineTick = Math.round((S.deadline + 1 - S.start) / S.tickSecs);
  // threshold (behind the bars)
  el("line", { x1: left, x2: right, y1: y(thr), y2: y(thr), stroke: "#8b949e", "stroke-dasharray": "5 4" }, svg);

  for (let i = 0; i < n; i++) {
    const t = (S.ticks || [])[i], s = service[i] || { capacity: cap }, x = left + i * band + band * 0.2, w = band * 0.6;
    if (t) {
      const dark = s.shortfall > 0;
      const r = el("rect", { x, y: y(t.demand), width: w, height: y1 - y(t.demand), fill: dark ? "#e5534b" : "#5b6573", rx: 2 }, svg);
      const tt = el("title", {}, r); tt.textContent = `Tick ${i + 1}: demand ${t.demand.toFixed(2)} GW, capacity in service ${s.capacity.toFixed(2)} GW, index ${t.index.toFixed(2)}` + (dark ? `. Blackout: repair ${s.repair.toFixed(2)}` : "");
      const v = el("text", { x: x + w / 2, y: y(t.demand) - 4, "text-anchor": "middle", fill: dark ? "#ff9b94" : "#c9d1d9", "font-size": 10 }, svg); v.textContent = dark ? `−${s.repair.toFixed(0)}` : t.demand.toFixed(2);
    } else el("rect", { x, y: y1 - 2, width: w, height: 2, fill: "#2a313c" }, svg);
    // capacity in service at this tick (a step: units count only for ticks revealed after they were built)
    el("line", { x1: left + i * band, x2: left + (i + 1) * band, y1: y(s.capacity), y2: y(s.capacity), stroke: "#f2b84b", "stroke-width": 2, opacity: t ? 1 : 0.5 }, svg);
    if (i > 0 && service[i - 1] && service[i - 1].capacity !== s.capacity) el("line", { x1: left + i * band, x2: left + i * band, y1: y(service[i - 1].capacity), y2: y(s.capacity), stroke: "#f2b84b", "stroke-width": 2, opacity: t ? 1 : 0.5 }, svg);
    const lab = el("text", { x: x + w / 2, y: y1 + 14, "text-anchor": "middle", fill: i < deadlineTick ? "#c9d1d9" : "#6e7681", "font-size": 10 }, svg); lab.textContent = `t${i + 1}`;
  }
  const dx = left + deadlineTick * band;
  el("line", { x1: dx, x2: dx, y1: y0, y2: y1, stroke: "#6e7681", "stroke-dasharray": "2 3" }, svg);
  const dl = el("text", { x: dx + 4, y: y1 + 28, fill: "#8b949e", "font-size": 10 }, svg); dl.textContent = "event deadline";
  el("rect", { x: left + 2, y: y(thr) + 3, width: 124, height: 13, rx: 3, fill: "#161b22", opacity: 0.92 }, svg);
  const tl = el("text", { x: left + 6, y: y(thr) + 13, fill: "#8b949e", "font-size": 10 }, svg); tl.textContent = `heat-wave threshold ${thr.toFixed(1)}`;
  const cl = el("text", { x: right - 4, y: y(cap) - 6, "text-anchor": "end", fill: "#f2b84b", "font-size": 11 }, svg); cl.textContent = `capacity in service ${cap.toFixed(2)}`;
}

// ---------------------------------------------------------------- panels
function ledger() {
  const t = S.treasury, b = S.rules.budget;
  const rows = [["Budget", b], ["Event stake", -t.eventStake], ["Event proceeds (settled)", t.eventProceeds], ["Perp collateral out", -t.perpCollateral], ["Perp proceeds back", t.perpProceeds], ["Grid built", -t.infraSpent]];
  if (S.report) rows.push(["Blackout repairs paid", -Number(S.report.repairPaid) / 1e6]);
  const claim = S.perp && S.perp.uncreditedClaim;
  $("ledger").innerHTML = rows.map(([k, v]) => `<span class="k">${k}</span><span>${v === 0 ? "—" : (v > 0 && k !== "Budget" ? "+" : "") + fmt(v)}</span>`).join("")
    + `<span class="k tot">Available credit</span><span class="tot">${fmt(t.available)}</span>`
    + (!S.report && S.city.repairSoFar > 0 ? `<span class="k owed">Repairs owed at season close</span><span class="owed">−${fmt(S.city.repairSoFar)}</span>` : "")
    + (claim > 0 ? `<span class="k owed" title="The perp engine has not released this profit yet. It is not counted in your treasury.">Perp profit still held by the engine (not credited)</span><span class="owed">${fmt(claim)}</span>` : "");
}

function render() {
  const p = S ? S.phase : "none";
  $("phase").textContent = PHASE[p] || p;
  const ready = S && !["none", "setup", "failed"].includes(p);
  document.querySelectorAll("main button, main input, main select").forEach(e => (e.disabled = !ready || busy));
  $("newSeason").disabled = busy || (S && !["none", "reported", "failed"].includes(p));
  if (!ready) {
    $("clock").textContent = p === "setup" ? "creating the world, both markets and your treasury on the local validator…" : p === "failed" ? (S.error || "").slice(0, 160) : "Start a season to play.";
    $("log").innerHTML = (S && S.log || []).slice().reverse().map(e => `<li><span class="k ${e.kind}">${e.kind}</span><span>${e.text}</span></li>`).join("");
    return;
  }
  const now = S.now, nextTick = S.start + S.ticks.length * S.tickSecs;
  $("clock").textContent = S.ticks.length < S.nTicks
    ? (now < S.start ? `Season starts in ${mmss(S.start - now)}` : `Tick ${S.ticks.length}/${S.nTicks} · next in ${mmss(nextTick - now)}`)
    : (p === "awaiting-resolution" && S.marketEnd ? `All ticks revealed · event market closes in ${mmss(S.marketEnd - now)}` : `All ${S.nTicks} ticks revealed`);
  const last = S.ticks[S.ticks.length - 1];
  $("cap").textContent = `${fmt(S.city.capacity)} GW`; $("peak").textContent = S.ticks.length ? `${fmt(S.city.peakSoFar)} GW` : "—";
  $("units").textContent = S.city.units; $("index").textContent = last ? fmt(last.index) : "1.00"; $("index").title = last ? "" : "reference price until the first tick is revealed";
  $("thr").textContent = fmt(S.rules.threshold, 1); $("rep").textContent = S.rules.repairPerGwTick; $("ucap").textContent = fmt(S.rules.unitCapacity);
  $("unitCost").textContent = `${fmt(S.city.unitCost)} per unit now`;
  const v = $("verdict");
  if (S.report) { const bt = Number(S.report.blackoutTicks);
    v.textContent = bt === 0 ? "Every tick served" : S.report.survived ? `${bt} blackout${bt > 1 ? "s" : ""}, repaired` : `${bt} blackout${bt > 1 ? "s" : ""}, left dark`;
    v.className = "pill " + (bt === 0 ? "good" : S.report.survived ? "" : "bad"); }
  else if (S.ticks.length) { const bt = S.city.blackoutsSoFar; v.textContent = bt === 0 ? "Every tick served so far" : `${bt} blackout tick${bt > 1 ? "s" : ""} so far`; v.className = "pill " + (bt === 0 ? "good" : "bad"); }
  else { v.textContent = "Waiting for the first tick"; v.className = "pill"; }

  // event card
  const t = S.treasury, open = now < S.commitEnd && t.eventState === 0;
  $("commitClock").textContent = t.eventState ? `${t.eventSide} ${fmt(t.eventStake, 0)} ${t.eventState === 2 ? "· settled" : "· committed"}` : open ? `commit closes in ${mmss(S.commitEnd - now)}` : "commit window closed";
  ["evSide", "evAmt", "evGo"].forEach(id => ($(id).disabled = busy || !open));
  $("evStatus").textContent = t.eventState === 2 ? `Settled: ${fmt(t.eventProceeds)} credited to your treasury.` : t.eventState === 1 ? "Resolved by the world after the event market closes." : "";

  // perp card
  const pp = S.perp, inSeason = ["pre-season", "season", "awaiting-resolution"].includes(p);
  $("perpPrice").textContent = `engine price ${fmt(pp.price, 3)}`;
  ["pDir", "pUnits", "pColl", "pGo"].forEach(id => ($(id).disabled = busy || !inSeason));
  $("pClose").disabled = busy || pp.position_units === 0 || p === "reported";
  $("pCollect").disabled = busy || pp.position_units !== 0 || (pp.capital === 0 && pp.pnl === 0) || p === "reported";
  $("perpStatus").textContent = pp.position_units !== 0 || pp.capital > 0 || pp.pnl !== 0
    ? `Position ${fmt(pp.position_units)} units · collateral ${fmt(pp.capital)} · PnL ${pp.pnl >= 0 ? "+" : ""}${fmt(pp.pnl)}${pp.funding_paid !== undefined ? ` · funding paid ${fmt(pp.funding_paid, 3)} / received ${fmt(pp.funding_received, 3)}` : ""}` : "No position.";

  // build + report
  $("bGo").disabled = $("bUnits").disabled = busy || S.city.seasonOver;
  $("rGo").disabled = busy || p !== "settlement";
  $("buildStatus").textContent = p === "reported" ? "The season is closed."
    : S.city.seasonOver ? (p === "settlement" ? "All ticks are revealed. Close your perp, collect, then close the season: repairs are paid from your treasury." : "All ticks are revealed; new capacity would serve nothing. Waiting for the event market to resolve.")
    : `New units serve from tick ${S.ticks.length + 1}. You can afford ${Math.floor(t.available / S.city.unitCost)} at today's price.`;

  ledger(); skyline(); seasonChart();
  $("log").innerHTML = S.log.slice().reverse().map(e => `<li><time>${new Date(e.t).toLocaleTimeString()}</time><span class="k ${e.kind}">${e.kind}</span><span>${e.text}${e.sig ? ` <a title="${e.sig}">${e.sig.slice(0, 10)}…</a>` : ""}</span></li>`).join("");
}

async function poll() {
  try { const r = await fetch("/api/state"); S = await r.json(); } catch (e) { S = { phase: "failed", error: "server not reachable" }; }
  render();
}

$("evGo").onclick = () => act("commit", { side: $("evSide").value, amount: Number($("evAmt").value) }, "Stake committed.");
$("pGo").onclick = () => act("perp", { dir: $("pDir").value, units: Number($("pUnits").value), collateral: Number($("pColl").value) }, "Trade executed.");
$("pClose").onclick = () => act("close", {}, "Position closed.");
$("pCollect").onclick = () => act("collect", {}, "Collected.");
$("bGo").onclick = () => act("build", { units: Number($("bUnits").value) }, "Built.");
$("rGo").onclick = () => act("report", {}, "Season settled on-chain.");
$("newSeason").onclick = async () => { busy = true; render(); await fetch("/api/new", { method: "POST" }); busy = false; poll(); };
poll(); setInterval(() => { if (!busy) poll(); }, 1500);
