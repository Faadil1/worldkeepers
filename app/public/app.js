// Worldkeepers client: renders only what the local server reads from chain state.
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
let S = null, busy = false;

const fmt = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? "—" : Number(x).toFixed(d));
const signed = x => (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x));
const tok = a => Number(a) / 1e6; // on-chain token atoms -> credits
const mmss = s => (s <= 0 ? "0:00" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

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
async function newSeason() { busy = true; render(); await fetch("/api/new", { method: "POST" }); busy = false; $("report").hidden = true; poll(); }

const STEP = { none: "plan", setup: "plan", failed: "plan", "pre-season": "plan", season: "season", "awaiting-resolution": "season", settlement: "settle", reported: "report" };

// ---------------------------------------------------------------- city skyline
function skyline() {
  const svg = $("skyline"); svg.innerHTML = "";
  el("rect", { x: 0, y: 0, width: 520, height: 200, fill: "#0b0e13" }, svg);
  const sv = S.city && S.city.service ? S.city.service.filter(x => x.demand !== null) : [];
  const last = sv[sv.length - 1];
  let lit = last ? Math.min(1, last.capacity / last.demand) : 1, mood = "#f2b84b";
  if (S.report) { const ok = Number(S.report.blackoutTicks) === 0 || S.report.survived; lit = ok ? 1 : 0.12; mood = ok ? "#f2b84b" : "#6b3a3a"; }
  for (let i = 0; i < 28; i++) el("circle", { cx: (i * 97) % 520, cy: 8 + ((i * 53) % 60), r: 0.8, fill: "#3a4250" }, svg);
  const blocks = [[10, 80], [56, 130], [100, 62], [136, 150], [186, 100], [232, 168], [270, 88], [318, 140], [360, 110], [404, 160], [450, 92], [486, 120]];
  const extra = Math.min(12, S.city ? S.city.units : 0);
  blocks.forEach(([x, h], bi) => {
    const built = bi < 6 + Math.ceil(extra / 2);
    const g = el("g", { opacity: built ? 1 : 0.25 }, svg);
    el("rect", { x, y: 190 - h, width: 34, height: h, fill: built ? "#1c232d" : "#141a21", stroke: "#2a313c" }, g);
    let w = 0;
    for (let yy = 190 - h + 8; yy < 184; yy += 12) for (let xx = x + 5; xx < x + 30; xx += 9) {
      const seed = (bi * 131 + w * 17) % 100 / 100; w++;
      el("rect", { x: xx, y: yy, width: 5, height: 6, fill: built && seed < lit ? mood : "#252c36" }, g);
    }
  });
  el("rect", { x: 0, y: 190, width: 520, height: 10, fill: "#151a20" }, svg);
}

// ---------------------------------------------------------------- season chart (days)
function seasonChart() {
  const svg = $("season"); svg.innerHTML = "";
  const narrow = svg.clientWidth > 0 && svg.clientWidth < 480, W = narrow ? 340 : 520;
  svg.setAttribute("viewBox", `0 0 ${W} 180`);
  const n = S.nTicks || 8, left = 34, right = W - 8, y0 = 26, y1 = 146;
  const cap = S.city ? S.city.capacity : 0.8, thr = S.rules ? S.rules.threshold : 1.0;
  const service = (S.city && S.city.service) || [];
  const maxV = Math.max(1.4, cap * 1.1, ...(S.ticks || []).map(t => t.demand * 1.18));
  const y = v => y1 - (v / maxV) * (y1 - y0), band = (right - left) / n;
  [0, 0.5, 1.0, 1.5].filter(v => v <= maxV).forEach(v => {
    el("line", { x1: left, x2: right, y1: y(v), y2: y(v), stroke: "#222a35" }, svg);
    const t = el("text", { x: left - 6, y: y(v) + 4, "text-anchor": "end", fill: "#8b949e", "font-size": 10 }, svg); t.textContent = `${v.toFixed(1)}`;
  });
  const gw = el("text", { x: 4, y: 12, fill: "#8b949e", "font-size": 10 }, svg); gw.textContent = "GW";
  const dlDay = S.event ? S.event.deadlineDay : 5;
  el("line", { x1: left, x2: right, y1: y(thr), y2: y(thr), stroke: "#8b949e", "stroke-dasharray": "5 4" }, svg);
  for (let i = 0; i < n; i++) {
    const t = (S.ticks || [])[i], s = service[i] || { capacity: cap }, x = left + i * band + band * 0.2, w = band * 0.6;
    if (t) {
      const dark = s.shortfall > 0;
      const r = el("rect", { x, y: y(t.demand), width: w, height: y1 - y(t.demand), fill: dark ? "#e5534b" : "#5b6573", rx: 2 }, svg);
      el("title", {}, r).textContent = `Day ${i + 1}: demand ${t.demand.toFixed(2)} GW, grid ${s.capacity.toFixed(2)} GW, price ${t.index.toFixed(2)}` + (dark ? `. Blackout: repairs ${s.repair.toFixed(2)} credits` : "");
      const v = el("text", { x: x + w / 2, y: y(t.demand) - 4, "text-anchor": "middle", fill: dark ? "#ff9b94" : "#c9d1d9", "font-size": 10, "font-weight": dark ? 700 : 400, stroke: "#161b22", "stroke-width": 3, "paint-order": "stroke" }, svg);
      v.textContent = dark ? `−${s.repair.toFixed(1)}` : t.demand.toFixed(2);
    } else el("rect", { x, y: y1 - 2, width: w, height: 2, fill: "#2a313c" }, svg);
    el("line", { x1: left + i * band, x2: left + (i + 1) * band, y1: y(s.capacity), y2: y(s.capacity), stroke: "#f2b84b", "stroke-width": 2, opacity: t ? 1 : 0.45 }, svg);
    if (i > 0 && service[i - 1] && service[i - 1].capacity !== s.capacity) el("line", { x1: left + i * band, x2: left + i * band, y1: y(service[i - 1].capacity), y2: y(s.capacity), stroke: "#f2b84b", "stroke-width": 2, opacity: t ? 1 : 0.45 }, svg);
    const lab = el("text", { x: x + w / 2, y: y1 + 14, "text-anchor": "middle", fill: "#c9d1d9", "font-size": 10 }, svg); lab.textContent = narrow ? `${i + 1}` : `day ${i + 1}`;
  }
  const dx = left + dlDay * band;
  el("line", { x1: dx, x2: dx, y1: y0, y2: y1, stroke: "#6e7681", "stroke-dasharray": "2 3" }, svg);
  el("text", { x: dx - 4, y: y1 + 30, "text-anchor": "end", fill: "#8b949e", "font-size": 10 }, svg).textContent = "◂ insurance covers these days";
  if (narrow) el("text", { x: left, y: y1 + 30, fill: "#8b949e", "font-size": 10 }, svg).textContent = "day";
  // legend above the plot, so it never sits on top of a bar or its value
  el("line", { x1: left + 4, x2: left + 22, y1: 7, y2: 7, stroke: "#8b949e", "stroke-dasharray": "4 3" }, svg);
  el("text", { x: left + 26, y: 10, fill: "#8b949e", "font-size": 10 }, svg).textContent = `heat wave: ${thr.toFixed(1)} GW or more`;
  const gl = el("text", { x: right, y: 10, "text-anchor": "end", fill: "#f2b84b", "font-size": 10 }, svg); gl.textContent = `your grid ${cap.toFixed(2)} GW`;
  el("line", { x1: right - gl.getComputedTextLength() - 24, x2: right - gl.getComputedTextLength() - 6, y1: 7, y2: 7, stroke: "#f2b84b", "stroke-width": 2 }, svg);
}

// ---------------------------------------------------------------- forecast
function forecast() {
  const fc = S.forecast || [], k = S.ticks.length;
  $("fcGrid").innerHTML = fc.map(f => {
    const max = 1.3, pts = f.demand.map((d, i) => `${4 + i * 17},${44 - (d / max) * 40}`).join(" ");
    const thrY = 44 - (S.rules.threshold / max) * 40;
    const out = k > 0 && !f.possible, sealed = S.report && S.scenarioHidden === f.key;
    return `<div class="fc ${out ? "out" : ""} ${sealed ? "sealed" : ""}"><svg viewBox="0 0 130 48"><line x1="0" x2="130" y1="${thrY}" y2="${thrY}" stroke="#8b949e" stroke-dasharray="3 3" stroke-width="0.8"/>
      <polyline points="${pts}" fill="none" stroke="${out ? "#3a4250" : "#5b9dff"}" stroke-width="2"/></svg><span>${f.label}</span><small>${sealed ? "this season" : out ? "ruled out" : k ? "still possible" : "possible"}</small></div>`;
  }).join("");
  const left = fc.filter(f => f.possible).length;
  $("fcNote").textContent = S.report ? "the sealed season, revealed" : k === 0 ? "one of these three seasons is sealed" : left === 1 ? "only one season still fits" : `${left} seasons still fit`;
}

// ---------------------------------------------------------------- treasury
function ledger() {
  const t = S.treasury, b = S.rules.budget, ev = S.event || {};
  const rows = [["Starting credits", b, true], ["Insurance stake", -t.eventStake],
    [ev.refunded ? "Insurance refund (market never opened)" : "Insurance payout (settled)", t.eventProceeds],
    ["Price hedge deposit", -t.perpCollateral], ["Price hedge returned", t.perpProceeds], ["Grid built", -t.infraSpent]];
  if (S.report) rows.push(["Blackout repairs paid", -tok(S.report.repairPaid)]);
  const claim = S.perp && S.perp.uncreditedClaim;
  $("ledger").innerHTML = rows.map(([k, v, abs]) => `<span class="k">${k}</span><span>${v === 0 ? "—" : abs ? fmt(v) : signed(v)}</span>`).join("")
    + `<span class="k tot">Credits available</span><span class="tot">${fmt(t.available)}</span>`
    + (!S.report && S.city.repairSoFar > 0 ? `<span class="k owed">Repairs owed when the season closes</span><span class="owed">−${fmt(S.city.repairSoFar)}</span>` : "")
    + (claim > 0 ? `<span class="k owed" title="The perp engine has not released this profit. It is not counted in your credits.">Hedge profit still held by the engine (not credited)</span><span class="owed">${fmt(claim)}</span>` : "");
}

// ---------------------------------------------------------------- what to do now
function nowBanner(p) {
  const now = S.now, k = S.ticks ? S.ticks.length : 0, nowBtn = $("nowAct");
  let title = "", text = "", btn = null;
  if (p === "none") { title = "Ready."; text = "Start a season to play. Setting up the world takes about a minute."; btn = ["Start a season", newSeason]; }
  else if (p === "setup") { title = "Building the world…"; text = "Sealing the season's 8 days, opening the insurance market and the price hedge, and funding your treasury on the local validator."; }
  else if (p === "failed") { title = "Setup failed."; text = (S.error || "").split("\n")[0].slice(0, 200); btn = ["Try a new season", newSeason]; }
  else if (p === "pre-season") {
    title = `Plan. Day 1 is revealed in ${mmss(S.start - now)}.`;
    text = now < S.commitEnd && S.treasury.eventState === 0 ? `Insurance can be bought for ${mmss(S.commitEnd - now)} more. Grid units built now protect every day.` : "Grid units built now protect every day.";
  } else if (p === "season") {
    title = `Day ${k} of ${S.nTicks} revealed.`;
    text = k < S.nTicks ? `Day ${k + 1} in ${mmss(S.start + k * S.tickSecs - now)}. Grid units built now protect from day ${k + 1}.` : "";
  } else if (p === "awaiting-resolution") {
    title = "All 8 days are revealed."; text = S.marketEnd ? `The insurance market settles in ${mmss(S.marketEnd - now)}. Meanwhile, close your price hedge and bring its credits home.` : "Waiting for the insurance market.";
  } else if (p === "settlement") {
    const open = S.perp && S.perp.position_units !== 0, home = S.perp && (S.perp.capital > 0 || (S.perp.pnl > 0 && !S.perp.uncreditedClaim));
    title = "Settle the season.";
    text = open ? "First close your price hedge." : home ? "Bring your hedge credits home, then pay for repairs." : `Repairs owed: ${fmt(S.city.repairSoFar)} credits. Paying them closes the season.`;
    btn = !open && !home ? ["Pay repairs and close the season", () => act("report", {}, "Season settled on-chain.")] : null;
  } else if (p === "reported") { title = "Season over."; text = "Your report is below."; btn = ["Play another season", newSeason]; }
  $("nowTitle").textContent = title; $("nowText").textContent = text;
  nowBtn.hidden = !btn; if (btn) { nowBtn.textContent = btn[0]; nowBtn.onclick = btn[1]; nowBtn.disabled = busy; }
}

// ---------------------------------------------------------------- final report
const REFERENCE = [ // evidence/v0.4/integrated-script-i: heat-wave world, every city pre-built the same 2 units
  ["Insurance + hedge", "fully repaired", "14.17"], ["Hedge only", "99.80 of 100.63 paid", "−0.83"], ["Insurance only", "95.00 of 100.63 paid", "−5.63"],
  ["Neither", "80.00 of 100.63 paid", "−20.63"], ["Bet against both", "30.20 of 100.63 paid", "−70.42"]];
function report() {
  const r = S.report, box = $("report");
  if (!r) { box.hidden = true; return; }
  const t = S.treasury, ev = S.event || {}, bt = Number(r.blackoutTicks);
  const cost = tok(r.repairCost), paid = tok(r.repairPaid), unpaid = cost - paid, standing = t.available - unpaid;
  const head = bt === 0 ? "Halden kept its lights on all season." : r.survived ? `Halden went dark for ${plural(bt, "day")}, and you paid for every repair.` : `Halden went dark for ${plural(bt, "day")}, and your treasury could not pay for all the repairs.`;
  const evLine = t.eventState === 0 ? "No cover bought." : ev.refunded ? `Market never opened: ${fmt(t.eventStake)} refunded.`
    : `${t.eventSide === "YES" ? "Insured" : "Bet against"} with ${fmt(t.eventStake)} → ${fmt(t.eventProceeds)} back. Heat wave: ${ev.outcome === "YES" ? "yes" : "no"}.`;
  const hedgeLine = t.perpCollateral === 0 ? "No hedge opened." : `${fmt(t.perpCollateral)} in → ${fmt(t.perpProceeds)} back (${signed(t.perpProceeds - t.perpCollateral)}).`;
  const saved = S.repairsWithoutUnits - cost, refOpen = !!(box.querySelector(".ref") || {}).open;
  box.innerHTML = `
    <div class="card-h"><h2>Season report</h2><span class="pill ${bt === 0 ? "good" : r.survived ? "" : "bad"}">${bt === 0 ? "no blackouts" : r.survived ? "repaired" : "left dark"}</span></div>
    <p class="headline">${head}</p>
    <p>This season was <b>${S.scenarioLabel || "—"}</b>. Its days were sealed before you acted, and each one was checked against that seal when it was revealed.</p>
    <div class="tiles">
      <div class="tile"><span class="tool grid">Grid</span><b>${plural(S.city.units, "unit")} · ${fmt(t.infraSpent)} credits</b><p>${S.city.units === 0 ? "No grid built." : saved > 0 ? `Without them, repairs would have cost ${fmt(S.repairsWithoutUnits)}. They saved ${fmt(saved)}.` : "No day needed them this season."}</p></div>
      <div class="tile"><span class="tool ins">Insurance</span><b>${t.eventState === 0 ? "—" : signed(t.eventProceeds - t.eventStake)}</b><p>${evLine}</p></div>
      <div class="tile"><span class="tool hedge">Price hedge</span><b>${t.perpCollateral === 0 ? "—" : signed(t.perpProceeds - t.perpCollateral)}</b><p>${hedgeLine}${S.perp && S.perp.uncreditedClaim > 0 ? ` ${fmt(S.perp.uncreditedClaim)} of profit is still held by the engine and not counted.` : ""}</p></div>
      <div class="tile"><span class="tool repair">Repairs</span><b>${cost === 0 ? "none" : `${fmt(paid)} of ${fmt(cost)}`}</b><p>${cost === 0 ? "Your grid covered every day." : unpaid > 0 ? `${fmt(unpaid)} could not be paid.` : "Paid in full from your treasury."}</p></div>
    </div>
    <div class="final"><span>Started with</span><b>${fmt(S.rules.budget)}</b><span>Credits left</span><b>${fmt(t.available)}</b><span title="Credits left minus repairs left unpaid. Below zero means parts of the city stay dark.">Standing (credits left − unpaid repairs)</span><b class="${standing >= 0 ? "good" : "bad"}">${standing < 0 ? signed(standing) : fmt(standing)}</b></div>
    <details class="ref"><summary>How five reference strategies did on a heat-wave season</summary>
      <p>From the integrated test on this build (scripted players). Every city had the same 2 grid units, so every city suffered the same blackout. Only the financial tools differed.</p>
      <table><tr><th>Strategy</th><th>Repairs</th><th>Standing (credits left − unpaid)</th></tr>${REFERENCE.map(x => `<tr><td>${x[0]}</td><td>${x[1]}</td><td>${x[2]}</td></tr>`).join("")}</table></details>
    <p class="sig">Repairs settled on-chain in <code title="${r.settleSig}">${(r.settleSig || "").slice(0, 16)}…</code> · report <code title="${r.sig}">${(r.sig || "").slice(0, 16)}…</code></p>`;
  if (refOpen) box.querySelector(".ref").open = true;
  if (box.hidden) { box.hidden = false; box.scrollIntoView({ behavior: "smooth", block: "start" }); }
}

// ---------------------------------------------------------------- main render
function render() {
  const p = S ? S.phase : "none";
  document.querySelectorAll("#steps li").forEach(li => { const order = ["plan", "season", "settle", "report"]; const cur = order.indexOf(STEP[p] || "plan"), me = order.indexOf(li.dataset.step); li.className = me < cur ? "done" : me === cur ? "cur" : ""; });
  const ready = S && !["none", "setup", "failed"].includes(p);
  $("briefing").hidden = localStorage.getItem("wkBrief") === "hidden" || !["none", "setup", "pre-season"].includes(p);
  document.querySelectorAll("main button, main input, main select").forEach(e => (e.disabled = !ready || busy));
  $("newSeason").disabled = busy || (S && !["none", "reported", "failed"].includes(p));
  nowBanner(p);
  if (!ready) {
    $("clock").textContent = "";
    $("log").innerHTML = (S && S.log || []).slice().reverse().map(e => `<li><span class="k ${e.kind}">${e.kind}</span><span>${e.text}</span></li>`).join("");
    return;
  }
  const now = S.now, k = S.ticks.length;
  $("clock").textContent = k < S.nTicks ? (now < S.start ? `starts in ${mmss(S.start - now)}` : `day ${k}/${S.nTicks} · next ${mmss(S.start + k * S.tickSecs - now)}`) : "season complete";
  const last = S.ticks[k - 1];
  $("cap").textContent = `${fmt(S.city.capacity)} GW`; $("peak").textContent = k ? `${fmt(S.city.peakSoFar)} GW` : "—";
  $("owed").textContent = S.report ? `${fmt(tok(S.report.repairPaid))} paid` : fmt(S.city.repairSoFar);
  $("index").textContent = last ? fmt(last.index) : "1.00";
  $("thr").textContent = fmt(S.rules.threshold, 1); $("ucap").textContent = fmt(S.rules.unitCapacity);
  if (S.event) { $("dlDay").textContent = S.event.deadlineDay; $("dlDay2").textContent = S.event.deadlineDay; }
  $("unitCost").textContent = `${fmt(S.city.unitCost)} credits per unit today`;
  const v = $("verdict");
  if (S.report) { const bt = Number(S.report.blackoutTicks); v.textContent = bt === 0 ? "lights on all season" : S.report.survived ? `${plural(bt, "blackout")}, repaired` : `${plural(bt, "blackout")}, left dark`; v.className = "pill " + (bt === 0 ? "good" : S.report.survived ? "" : "bad"); }
  else if (k) { const bt = S.city.blackoutsSoFar; v.textContent = bt === 0 ? "no blackouts so far" : `${plural(bt, "blackout")} so far`; v.className = "pill " + (bt === 0 ? "good" : "bad"); }
  else { v.textContent = "waiting for day 1"; v.className = "pill"; }

  // insurance
  const t = S.treasury, ev = S.event || {}, open = now < S.commitEnd && t.eventState === 0;
  $("commitClock").textContent = t.eventState ? `${t.eventSide === "YES" ? "insured" : "bet against"} · ${fmt(t.eventStake, 0)}` : open ? `open for ${mmss(S.commitEnd - now)}` : "closed";
  ["evSide", "evAmt", "evGo"].forEach(id => ($(id).disabled = busy || !open));
  $("evStatus").textContent = t.eventState === 2 ? (ev.refunded ? `The market never opened. Your ${fmt(t.eventStake)} was refunded 1:1 (${fmt(t.eventProceeds)} credited).` : `Settled by the world: heat wave ${ev.outcome === "YES" ? "happened" : "did not happen"}. ${fmt(t.eventProceeds)} credited.`)
    : t.eventState === 1 ? `Committed. The world settles it after day ${ev.deadlineDay} once the market closes.` : open ? "" : ev.noMarket ? "No cover was bought this season." : "The insurance window is closed.";

  // price hedge
  const pp = S.perp, inSeason = ["pre-season", "season", "awaiting-resolution"].includes(p);
  $("perpPrice").textContent = `price ${fmt(pp.price, 3)}`;
  ["pDir", "pUnits", "pColl", "pGo"].forEach(id => ($(id).disabled = busy || !inSeason || pp.position_units !== 0));
  $("pClose").disabled = busy || pp.position_units === 0 || p === "reported";
  $("pCollect").disabled = busy || pp.position_units !== 0 || (pp.capital === 0 && !(pp.pnl > 0)) || p === "reported";
  $("perpStatus").textContent = pp.position_units !== 0
    ? `Open: ${pp.position_units > 0 ? "hedging rising prices" : "betting prices fall"}, size ${fmt(Math.abs(pp.position_units), 0)}. Deposit ${fmt(pp.capital)}, result so far ${signed(pp.pnl)}.`
    : pp.capital > 0 ? `Closed. ${fmt(pp.capital)} is waiting in the hedge account: bring it home.` : pp.uncreditedClaim > 0 ? `Closed. ${fmt(pp.uncreditedClaim)} of profit is still held by the engine and is not counted in your credits.` : t.perpCollateral > 0 ? "Closed and brought home." : "No hedge open.";

  // grid
  $("bGo").disabled = $("bUnits").disabled = busy || S.city.seasonOver;
  $("buildStatus").textContent = S.city.seasonOver ? "The season is over: new units could not protect any day." : `Units built now protect from day ${k + 1}. You can afford ${Math.floor(t.available / S.city.unitCost)} at today's price.`;

  ledger(); skyline(); seasonChart(); forecast(); report();
  $("log").innerHTML = S.log.slice().reverse().map(e => `<li><time>${new Date(e.t).toLocaleTimeString()}</time><span class="k ${e.kind}">${e.kind}</span><span>${e.text}${e.sig ? ` <a title="${e.sig}">${e.sig.slice(0, 10)}…</a>` : ""}</span></li>`).join("");
}

async function poll() {
  try { const r = await fetch("/api/state"); S = await r.json(); } catch (e) { S = { phase: "failed", error: "The local server is not reachable." }; }
  render();
}

$("evGo").onclick = () => act("commit", { side: $("evSide").value, amount: Number($("evAmt").value) }, "Insurance committed.");
$("pGo").onclick = () => act("perp", { dir: $("pDir").value, units: Number($("pUnits").value), collateral: Number($("pColl").value) }, "Hedge opened.");
$("pClose").onclick = () => act("close", {}, "Hedge closed.");
$("pCollect").onclick = () => act("collect", {}, "Credits brought home.");
$("bGo").onclick = () => act("build", { units: Number($("bUnits").value) }, "Built.");
$("newSeason").onclick = newSeason;
$("hideBrief").onclick = () => { localStorage.setItem("wkBrief", "hidden"); $("briefing").hidden = true; };
poll(); setInterval(() => { if (!busy) poll(); }, 1500);
