// Worldkeepers client. It renders only what the server reads from chain state (GET api/state);
// previews before an action are arithmetic on that state and are labelled as such.
const $ = id => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
let S = null, busy = false, offline = false, tab = null, lastPhase = null;

const fmt = (x, d = 2) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? "—" : Number(x).toFixed(d));
const signed = x => (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x));
const tok = a => Number(a) / 1e6; // on-chain token atoms -> credits
const mmss = s => (s <= 0 ? "0:00" : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (parent) parent.appendChild(e); return e; };
const intOf = id => { const v = Math.floor(Number($(id).value)); return Number.isFinite(v) ? v : 0; };

function toast(msg, ok) { const t = $("toast"); t.textContent = msg; t.className = "toast" + (ok ? " ok" : ""); t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), ok ? 2600 : 8000); }

// ---------------------------------------------------------------- server calls
async function api(path, opts = {}) {
  const r = await fetch(path, { ...opts, credentials: "same-origin", headers: { "content-type": "application/json", "x-wk": "1", ...(opts.headers || {}) } });
  if (r.status === 401) { location.href = "login"; throw new Error("Please sign in again."); }
  let j = {}; try { j = await r.json(); } catch (e) { j = { error: "Unexpected reply from the server." }; }
  return { ok: r.ok, status: r.status, j };
}
async function act(type, extra = {}, label, btn) {
  if (busy) return; busy = true; if (btn) btn.classList.add("busy"); render();
  try { const { ok, j } = await api("api/action", { method: "POST", body: JSON.stringify({ type, ...extra }) }); if (!ok) toast(j.error || "Refused."); else toast(label || "Done.", true); }
  catch (e) { toast(String(e.message || e)); }
  busy = false; if (btn) btn.classList.remove("busy"); poll();
}
async function newSeason() {
  if (busy) return; busy = true; render();
  try { const { ok, j } = await api("api/new", { method: "POST" }); if (!ok) toast(j.error || "Could not start a season."); } catch (e) { toast(String(e.message || e)); }
  busy = false; tab = null; poll();
}
async function poll() {
  try { const { ok, j } = await api("api/state"); if (ok) { S = j; offline = false; } else offline = true; }
  catch (e) { offline = true; if (!S) S = { phase: "unreachable" }; }
  render();
}

const PHASE = { none: "Start", setup: "Setting up", failed: "Stopped", unreachable: "Offline", "pre-season": "Plan", season: "Season", "awaiting-resolution": "Season", settlement: "Settle", reported: "Report" };

// ---------------------------------------------------------------- the city scene (built once, updated in place)
const SC = { built: false };
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function buildScene() {
  const svg = $("skyline"), r = rng(7);
  const defs = el("defs", {}, svg);
  const g = el("linearGradient", { id: "sky", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  SC.stops = [el("stop", { offset: "0", "stop-color": "#081024" }, g), el("stop", { offset: "0.65", "stop-color": "#111d3d" }, g), el("stop", { offset: "1", "stop-color": "#24305a" }, g)];
  const glow = el("radialGradient", { id: "glow", cx: "0.62", cy: "1", r: "0.7" }, defs);
  SC.glow = [el("stop", { offset: "0", "stop-color": "#ff9f2e", "stop-opacity": "0.0" }, glow), el("stop", { offset: "1", "stop-color": "#ff9f2e", "stop-opacity": "0" }, glow)];
  el("rect", { x: 0, y: 0, width: 1200, height: 380, fill: "url(#sky)" }, svg);
  SC.glowRect = el("rect", { x: 0, y: 0, width: 1200, height: 380, fill: "url(#glow)" }, svg);
  SC.stars = el("g", {}, svg);
  for (let i = 0; i < 70; i++) el("circle", { cx: r() * 1200, cy: r() * 170, r: r() < 0.15 ? 1.3 : 0.7, fill: "#c9d4ee", opacity: 0.25 + r() * 0.5 }, SC.stars);
  SC.moon = el("circle", { class: "moon", cx: 330, cy: 92, r: 20, fill: "#e9e4cf", opacity: 0.85 }, svg);
  // far hills
  el("path", { d: "M0 300 C120 262 220 286 330 268 C460 246 560 280 690 262 C820 244 930 276 1040 258 C1110 248 1160 262 1200 256 L1200 380 L0 380 Z", fill: "#0c1630" }, svg);
  // power plant (left): cooling tower + hall, then a row of grid units
  const plant = el("g", {}, svg);
  el("path", { d: "M54 340 L66 236 Q90 226 114 236 L126 340 Z", fill: "#18223d", stroke: "#2b3a63" }, plant);
  el("rect", { x: 124, y: 290, width: 92, height: 50, fill: "#18223d", stroke: "#2b3a63" }, plant);
  el("rect", { x: 186, y: 250, width: 12, height: 44, fill: "#18223d", stroke: "#2b3a63" }, plant);
  SC.plantLight = el("rect", { x: 134, y: 304, width: 72, height: 8, rx: 2, fill: "#ffc25c" }, plant);
  SC.steam = el("path", { d: "M78 230 C70 200 100 196 92 168 C86 146 110 140 104 118", fill: "none", stroke: "#8592ad", "stroke-width": 10, "stroke-linecap": "round", opacity: 0.18 }, plant);
  SC.units = [];
  for (let i = 0; i < 12; i++) {
    const x = 232 + (i % 6) * 22, y = 340 - (i < 6 ? 0 : 34);
    const u = el("g", { opacity: 0 }, svg);
    el("rect", { x, y: y - 30, width: 16, height: 30, rx: 2, fill: "#1d2a4a", stroke: "#ffc25c", "stroke-width": 1.2, class: "u-body" }, u);
    el("rect", { x: x + 4, y: y - 24, width: 8, height: 5, fill: "#ffc25c", class: "u-led" }, u);
    SC.units.push(u);
  }
  SC.unitMore = el("text", { x: 232, y: 262, fill: "#ffc25c", "font-size": 14, "font-weight": 700 }, svg);
  // transmission line to the city
  SC.wire = el("path", { d: "M216 292 Q300 270 380 290 T560 286", fill: "none", stroke: "#ffc25c", "stroke-width": 2, class: "wire", opacity: 0.8 }, svg);
  // city blocks with windows
  SC.wins = [];
  let x = 392;
  while (x < 1196) {
    const w = 38 + Math.floor(r() * 46), h = 80 + Math.floor(r() * 200) * (x > 640 && x < 900 ? 1 : 0.72);
    const top = 340 - h, b = el("g", {}, svg);
    el("rect", { x, y: top, width: w, height: h, fill: "#141d36", stroke: "#22304f" }, b);
    if (r() < 0.3) el("rect", { x: x + w / 2 - 2, y: top - 18, width: 3, height: 18, fill: "#22304f" }, b);
    for (let yy = top + 10; yy < 332; yy += 14) for (let xx = x + 6; xx < x + w - 8; xx += 11) {
      const win = el("rect", { x: xx, y: yy, width: 6, height: 7, fill: "#1a2440", class: "win" }, b);
      SC.wins.push({ e: win, rank: r(), hue: r() < 0.2 ? "#ffe3a3" : r() < 0.5 ? "#ffc25c" : "#ffb347" });
    }
    x += w + 4 + Math.floor(r() * 8);
  }
  el("rect", { x: 0, y: 340, width: 1200, height: 40, fill: "#070b16" }, svg);
  el("rect", { x: 0, y: 340, width: 1200, height: 2, fill: "#1c2642" }, svg);
  SC.built = true;
}
const MOODS = { // sky top, mid, horizon
  night: ["#081024", "#111d3d", "#24305a"], heat: ["#0a1024", "#2a1d36", "#7a3b2a"], blackout: ["#0b0508", "#2a0b12", "#5c1719"],
  dawn: ["#14234a", "#4a4a78", "#f0a865"], dark: ["#050609", "#14121a", "#2a1a1e"], setup: ["#060a16", "#0c1430", "#162246"] };
function updateScene() {
  if (!SC.built) buildScene();
  $("skyline").setAttribute("preserveAspectRatio", window.innerWidth < 720 ? "xMinYMax slice" : "xMidYMax slice");
  const p = S.phase, sv = S.city && S.city.service ? S.city.service.filter(x => x.demand !== null) : [], last = sv[sv.length - 1];
  const thr = S.rules ? S.rules.threshold : 1;
  let mood = "night", lit = 1, heat = 0, banner = null, wire = "#ffc25c";
  if (p === "none" || p === "setup" || p === "failed" || p === "unreachable") { mood = "setup"; lit = p === "setup" ? 0.55 : p === "none" ? 0.8 : 0.2; }
  else if (S.report) { const ok = Number(S.report.blackoutTicks) === 0 || S.report.survived; mood = ok ? "dawn" : "dark"; lit = ok ? 1 : 0.12; wire = ok ? "#ffc25c" : "#3a2a30";
    banner = ok ? { good: true, t: Number(S.report.blackoutTicks) === 0 ? "Lights on all season" : "Halden repaired", s: Number(S.report.blackoutTicks) === 0 ? "No day needed more power than your grid." : "Every repair was paid from your treasury." }
      : { t: "Halden stays dark", s: `${fmt(tok(S.report.repairCost) - tok(S.report.repairPaid))} credits of repairs could not be paid.` }; }
  else if (last && last.shortfall > 0) { mood = "blackout"; lit = Math.max(0.08, last.capacity / last.demand - 0.35); wire = "#7a2a2a";
    banner = { t: `Blackout · day ${sv.length}`, s: `Needed ${fmt(last.demand)} GW, your grid gave ${fmt(last.capacity)} GW. Repairs ${fmt(last.repair)} credits.` }; }
  else if (last) { heat = Math.min(1, Math.max(0, (last.demand - 0.75) / (thr - 0.75))); mood = heat > 0.6 ? "heat" : "night"; }
  MOODS[mood].forEach((c, i) => SC.stops[i].setAttribute("stop-color", c));
  SC.glow[0].setAttribute("stop-opacity", String(mood === "blackout" ? 0.35 : mood === "dawn" ? 0.25 : heat * 0.3));
  SC.glow[0].setAttribute("stop-color", mood === "blackout" ? "#ff3b2e" : "#ff9f2e");
  SC.stars.setAttribute("opacity", mood === "dawn" ? 0.15 : 1); SC.moon.setAttribute("opacity", mood === "dawn" ? 0.25 : 0.85);
  for (const w of SC.wins) w.e.setAttribute("fill", w.rank < lit ? w.hue : "#18213b");
  SC.wire.setAttribute("stroke", wire); SC.plantLight.setAttribute("fill", mood === "blackout" || mood === "dark" ? "#ff5b4f" : "#ffc25c");
  // grid units: in service vs. built after the last revealed day (online from the next day)
  const units = S.city ? S.city.units : 0, uc = S.rules ? S.rules.unitCapacity : 0.05, base = S.rules ? S.rules.baseCapacity : 0;
  const inService = last ? Math.round((last.capacity - base) / uc) : 0;
  SC.units.forEach((u, i) => { u.setAttribute("opacity", i < units ? 1 : 0); u.querySelector(".u-body").setAttribute("stroke-dasharray", i >= inService ? "3 3" : "none");
    u.querySelector(".u-led").setAttribute("fill", i >= inService ? "#5a6480" : "#ffc25c"); });
  SC.unitMore.textContent = units > 12 ? `+${units - 12}` : "";
  const bn = $("sceneBanner");
  if (banner && p !== "none") { bn.hidden = false; bn.className = "scene-banner" + (banner.good ? " good" : ""); bn.innerHTML = `${esc(banner.t)}<small>${esc(banner.s)}</small>`; } else bn.hidden = true;
  const k = S.ticks ? S.ticks.length : 0;
  $("sceneDay").textContent = S.report ? "Halden · season over" : k ? `Halden · day ${k} of ${S.nTicks}` : "Halden";
  $("sceneLoad").innerHTML = S.report ? `Repairs this season <b>${fmt(tok(S.report.repairCost))}</b><br>Paid on-chain <b>${fmt(tok(S.report.repairPaid))}</b>` : last ? `Day ${sv.length} needed <b>${fmt(last.demand)} GW</b><br>Your grid gave <b>${fmt(last.capacity)} GW</b>`
    : S.city ? `Your grid: <b>${fmt(S.city.capacity)} GW</b><br>${units - inService > 0 ? `${plural(units - inService, "unit")} online from day ${k + 1}` : "no day revealed yet"}` : "";
}

// ---------------------------------------------------------------- HUD
function hud(p) {
  $("hudPhase").textContent = PHASE[p] || "—";
  const n = S.nTicks || 8, k = S.ticks ? S.ticks.length : 0, sv = (S.city && S.city.service) || [], dl = S.event ? S.event.deadlineDay : 5;
  $("pips").innerHTML = Array.from({ length: n }, (_, i) => {
    const s = sv[i], st = s && s.demand !== null ? (s.shortfall > 0 ? "dark" : "ok") : i === k && !["none", "setup", "failed", "unreachable"].includes(p) && k < n ? "next" : "";
    const lab = s && s.demand !== null ? (s.shortfall > 0 ? `Day ${i + 1}: blackout` : `Day ${i + 1}: lights on`) : `Day ${i + 1}: sealed`;
    return `<li class="${st} ${i < dl ? "ins" : ""}" title="${lab}" aria-label="${lab}">${i + 1}</li>`;
  }).join("");
  const now = S.now;
  $("clock").textContent = !S.ticks ? "" : k < n ? (now < S.start ? `day 1 in ${mmss(S.start - now)}` : `next day in ${mmss(S.start + k * S.tickSecs - now)}`) : S.report ? "settled" : "all days revealed";
  $("hudCredits").textContent = S.treasury ? fmt(S.treasury.available) : "—";
  const owed = S.city && !S.report ? S.city.repairSoFar : 0; $("hudOwedStat").hidden = !(owed > 0); if (owed > 0) $("hudOwed").textContent = fmt(owed);
  $("hudCredits").title = owed > 0 ? `${fmt(S.treasury.available)} credits now; ${fmt(owed)} of repairs are charged when the season closes` : "";
  const c = $("hudCity");
  if (S.report) { const bt = Number(S.report.blackoutTicks), ok = bt === 0 || S.report.survived; c.textContent = bt === 0 ? "Lit" : ok ? "Repaired" : "Dark"; c.className = "city-chip " + (ok ? "good" : "bad"); }
  else if (S.city && k) { const bt = S.city.blackoutsSoFar, lastDark = sv[k - 1] && sv[k - 1].shortfall > 0; c.textContent = lastDark ? "Blackout" : bt ? `${plural(bt, "blackout")}` : "Lit"; c.className = "city-chip " + (lastDark ? "bad" : bt ? "warn" : "good"); }
  else { c.textContent = S.city ? "Waiting" : "—"; c.className = "city-chip"; }
}

// ---------------------------------------------------------------- season strip
function daysHtml() {
  const n = S.nTicks || 8, k = S.ticks.length, sv = S.city.service || [], thr = S.rules.threshold, dl = S.event ? S.event.deadlineDay : 5;
  const maxV = Math.max(1.4, ...S.ticks.map(t => t.demand * 1.1), ...sv.map(s => s.capacity * 1.1));
  const pct = v => `${Math.min(100, (v / maxV) * 100).toFixed(1)}%`;
  return Array.from({ length: n }, (_, i) => {
    const t = S.ticks[i], s = sv[i] || { capacity: S.city.capacity };
    const cls = t ? (s.shortfall > 0 ? "dark" : "ok") : i === k ? "sealed next" : "sealed";
    const val = t ? (s.shortfall > 0 ? `−${fmt(s.repair, 1)}` : `${fmt(t.demand)} GW`) : i === k && !S.city.seasonOver ? "next" : "sealed";
    const label = t ? `Day ${i + 1}: needed ${fmt(t.demand)} GW, grid ${fmt(s.capacity)} GW, price ${fmt(t.index)}${s.shortfall > 0 ? `. Blackout, repairs ${fmt(s.repair)} credits` : ""}` : `Day ${i + 1}: sealed until revealed. Grid then: ${fmt(s.capacity)} GW`;
    return `<li class="day ${cls} ${i < dl ? "ins" : ""}" aria-label="${label}" title="${label}"><span class="dn">Day ${i + 1}</span>
      <div class="bar"><span class="thr" data-b="${pct(thr)}"></span>${t ? `<span class="fill" data-h="${pct(t.demand)}"></span>` : ""}<span class="cap" data-b="${pct(s.capacity)}"></span></div>
      <span class="val">${val}</span><span class="px">${t ? `price ${fmt(t.index)}` : "&nbsp;"}</span></li>`;
  }).join("");
}
// positions are applied through the CSSOM: the Content-Security-Policy forbids inline style attributes
function placeBars(root) { root.querySelectorAll("[data-b]").forEach(e => (e.style.bottom = e.dataset.b)); root.querySelectorAll("[data-h]").forEach(e => (e.style.height = e.dataset.h)); }
function forecast() {
  const fc = S.forecast || [], k = S.ticks.length;
  $("fcGrid").innerHTML = fc.map(f => {
    const max = 1.3, pts = f.demand.map((d, i) => `${4 + i * 17},${44 - (d / max) * 40}`).join(" "), thrY = 44 - (S.rules.threshold / max) * 40;
    const out = k > 0 && !f.possible, sealed = S.report && S.scenarioHidden === f.key;
    return `<div class="fc ${out ? "out" : ""} ${sealed ? "sealed" : ""}"><svg viewBox="0 0 130 48" aria-hidden="true"><line x1="0" x2="130" y1="${thrY}" y2="${thrY}" stroke="#8592ad" stroke-dasharray="3 3" stroke-width="0.8"/>
      <polyline points="${pts}" fill="none" stroke="${out ? "#3a4660" : sealed ? "#ffc25c" : "#6fb8ff"}" stroke-width="2.2"/></svg><span>${esc(f.label)}</span><small>${sealed ? "this was the sealed season" : out ? "ruled out" : k ? "still possible" : "possible"}</small></div>`;
  }).join("");
  const left = fc.filter(f => f.possible).length;
  $("fcNote").textContent = S.report ? "the sealed season, revealed" : k === 0 ? "one of these three is sealed" : left === 1 ? "only one season still fits" : `${left} seasons still fit`;
}

// ---------------------------------------------------------------- treasury
function ledger() {
  const t = S.treasury, b = S.rules.budget, ev = S.event || {};
  const rows = [["Starting credits", b, true], ["Insurance stake", -t.eventStake],
    [ev.refunded ? "Insurance refund (market never opened)" : "Insurance payout (settled)", t.eventProceeds],
    ["Price hedge deposit", -t.perpCollateral], ["Price hedge returned", t.perpProceeds], ["Grid built", -t.infraSpent]];
  if (S.report) rows.push(["Blackout repairs paid", -tok(S.report.repairPaid)]);
  const claim = S.perp && S.perp.uncreditedClaim, owed = !S.report && S.city.repairSoFar > 0;
  $("ledger").innerHTML = rows.map(([k, v, abs]) => `<span class="k">${k}</span><span>${v === 0 ? "—" : abs ? fmt(v) : signed(v)}</span>`).join("")
    + `<span class="k tot">Credits available</span><span class="tot">${fmt(t.available)}</span>`
    + (owed ? `<span class="k owed">Repairs owed when the season closes</span><span class="owed">−${fmt(S.city.repairSoFar)}</span>
       <span class="k proj">If the season closed now</span><span class="proj">${signed(t.available - S.city.repairSoFar)}</span>` : "")
    + (claim > 0 ? `<span class="k owed" title="The perp engine has not released this profit. It is not counted in your credits.">Hedge profit still held by the engine (not credited)</span><span class="owed">${fmt(claim)}</span>` : "");
}

// ---------------------------------------------------------------- what to do now
function nowBanner(p) {
  const now = S.now, k = S.ticks ? S.ticks.length : 0;
  let title = "", text = "", btn = null, cls = "";
  if (p === "none") { title = "Ready"; text = "Start a season to play."; btn = ["Start a season", newSeason]; }
  else if (p === "setup") { title = "Building the world"; text = "About a minute. Every step is a transaction on the local validator."; }
  else if (p === "failed") { const raw = (S.error || "").split("\n")[0];
    title = "The season stopped"; cls = "alert"; btn = ["Start a new season", newSeason];
    text = /fetch failed|ECONNREFUSED|socket|network/i.test(raw) ? "The game server could not reach its Solana test validator. Nothing was charged. When the validator is back, start a new season."
      : raw ? raw.slice(0, 200) : "Something went wrong on the server. Nothing was charged."; }
  else if (p === "unreachable") { title = "No connection"; text = "The game server cannot be reached. Retrying every few seconds."; cls = "alert"; }
  else if (p === "pre-season") {
    title = `Plan: day 1 in ${mmss(S.start - now)}`;
    text = now < S.commitEnd && S.treasury.eventState === 0 ? `Insurance closes in ${mmss(S.commitEnd - now)}. Grid units built now protect every day.` : "Grid units built now protect every day from day 1.";
  } else if (p === "season") {
    const last = S.city.service[k - 1], dark = last && last.shortfall > 0;
    // on a blackout day the scene banner already names the day and the bill: this card says what to do next
    const nextIn = k < S.nTicks ? mmss(S.start + k * S.tickSecs - now) : null;
    title = dark ? (nextIn ? `Day ${k + 1} in ${nextIn}: protect it now` : "The last day went dark") : `Day ${k} of ${S.nTicks}: lights on`; cls = dark ? "alert" : "";
    text = dark ? (nextIn ? `A unit built now protects from day ${k + 1}. ` : "") + `Repairs owed so far: ${fmt(S.city.repairSoFar)} credits, charged when the season closes.`
      : nextIn ? `Day ${k + 1} in ${nextIn}. A unit built now protects from day ${k + 1}.` : "";
  } else if (p === "awaiting-resolution") {
    title = "All 8 days are in"; text = S.marketEnd ? `The world settles the insurance in ${mmss(S.marketEnd - now)}. Meanwhile, close your price hedge and bring its credits home.` : "Waiting for the insurance market.";
  } else if (p === "settlement") {
    const open = S.perp && S.perp.position_units !== 0, home = S.perp && (S.perp.capital > 0 || (S.perp.pnl > 0 && !S.perp.uncreditedClaim));
    title = "Settle the season";
    text = open ? "First close your price hedge (Hedge)." : home ? "Bring your hedge credits home (Hedge), then pay for repairs." : `Repairs owed: ${fmt(S.city.repairSoFar)} credits. Paying them on-chain closes the season.`;
    btn = open ? ["Close the price hedge", e => act("close", {}, "Hedge closed.", e && e.currentTarget)]
      : home ? ["Bring hedge credits home", e => act("collect", {}, "Credits brought home.", e && e.currentTarget)]
      : ["Pay repairs and close the season", e => act("report", {}, "Season settled on-chain.", e && e.currentTarget)];
    if (open || home) tab = "hedge";
  } else if (p === "reported") { title = "Season over"; text = "Your report is below."; btn = ["Play another season", newSeason]; cls = "calm"; }
  $("nowTitle").textContent = title; $("nowText").textContent = text; $("now").className = "now " + cls;
  for (const id of ["nowAct", "dockAct"]) { const b = $(id); b.hidden = !btn; if (btn) { b.textContent = btn[0]; b.onclick = btn[1]; b.disabled = busy; } }
}

// ---------------------------------------------------------------- decisions
function decisions(p) {
  const t = S.treasury, ev = S.event || {}, now = S.now, k = S.ticks.length, avail = t.available, uc = S.city.unitCost;
  const pre = `<dt>`, row = (a, b, c = "") => `${pre}${a}</dt><dd class="${c}">${b}</dd>`, why = w => `<p class="why">${esc(w)}</p>`;
  // Build
  const n = intOf("bUnits"), cost = n * uc, afford = uc > 0 ? Math.floor(avail / uc) : 0;
  let bWhy = S.city.seasonOver ? "The season is over: a new unit could not protect any day." : n < 1 ? "Choose at least one unit." : n > afford ? `You can afford ${plural(afford, "unit")} at today's price.` : "";
  $("buildPreview").innerHTML = row("Cost now", `${fmt(cost)} credits`) + row("Credits after", fmt(avail - cost), avail - cost < 0 ? "bad" : "")
    + row(`Grid from day ${Math.min(k + 1, S.nTicks)}`, `${fmt(S.city.capacity)} → ${fmt(S.city.capacity + n * S.rules.unitCapacity)} GW`, "good") + (bWhy ? why(bWhy) : "");
  $("bGo").disabled = busy || !!bWhy || p === "reported"; $("bUnits").disabled = busy || S.city.seasonOver;
  $("bGo").textContent = n > 0 ? `Build ${plural(n, "unit")} · ${fmt(cost)}` : "Build";
  $("unitCost").textContent = `${fmt(uc)} credits per unit today`;
  $("buildStatus").textContent = S.city.seasonOver ? `${plural(S.city.units, "unit")} built this season.` : `${plural(S.city.units, "unit")} built. ${k ? `Units built now protect from day ${k + 1}.` : "Units built now protect from day 1."}`;
  // Insure
  const open = now < S.commitEnd && t.eventState === 0, stake = intOf("evAmt"), yes = $("evSide").value === "yes";
  let iWhy = t.eventState ? "" : !open ? (ev.noMarket ? "No cover was bought this season." : "Insurance closed before day 1.") : stake < 1 ? "Stake at least 1 credit." : stake > avail ? `You have ${fmt(avail)} credits.` : "";
  $("evPreview").innerHTML = t.eventState ? row("Your position", `${t.eventSide === "YES" ? "insured" : "bet against"} · ${fmt(t.eventStake)}`) + row("Pays out", t.eventState === 2 ? `${fmt(t.eventProceeds)} credited` : `after day ${ev.deadlineDay}, settled by the world`)
    : row("Stake now", `${fmt(stake)} credits`) + row("Credits after", fmt(avail - stake), avail - stake < 0 ? "bad" : "")
      + row(yes ? "If a heat wave comes by day " + ev.deadlineDay : "If it stays mild to day " + ev.deadlineDay, `the pot: 2 × ${fmt(stake, 0)} (underwriter matches)`, "good") + row("Otherwise", "stake lost", "bad") + (iWhy ? why(iWhy) : "");
  ["evSide", "evAmt", "evGo"].forEach(id => ($(id).disabled = busy || !open || (id === "evGo" && !!iWhy)));
  $("commitClock").textContent = t.eventState ? (t.eventState === 2 ? "settled" : "committed") : open ? `open for ${mmss(S.commitEnd - now)}` : "closed";
  $("evStatus").textContent = t.eventState === 2 ? (ev.refunded ? `The market never opened. Your ${fmt(t.eventStake)} was refunded 1:1 (${fmt(t.eventProceeds)} credited).` : `Settled by the world: heat wave ${ev.outcome === "YES" ? "happened" : "did not happen"}. ${fmt(t.eventProceeds)} credited.`)
    : t.eventState === 1 ? `Committed. The world settles it after day ${ev.deadlineDay}, once the market closes.` : "";
  // Hedge
  const pp = S.perp, inSeason = ["pre-season", "season", "awaiting-resolution"].includes(p), size = intOf("pUnits"), dep = intOf("pColl"), long = $("pDir").value === "long";
  let hWhy = pp.position_units !== 0 ? "" : !inSeason ? "New hedges can only be opened before the season ends." : size < 1 ? "Choose a size of at least 1." : dep > avail ? `You have ${fmt(avail)} credits.` : "";
  $("pPreview").innerHTML = pp.position_units !== 0 ? row("Open position", `${pp.position_units > 0 ? "rising prices" : "falling prices"} · size ${fmt(Math.abs(pp.position_units), 0)}`) + row("Deposit", fmt(pp.capital)) + row("Result so far", signed(pp.pnl), pp.pnl >= 0 ? "good" : "bad")
    : row("Deposit now", `${fmt(dep)} credits`) + row("Credits after", fmt(avail - dep), avail - dep < 0 ? "bad" : "")
      + row(`Price +0.10`, `${signed((long ? 1 : -1) * size * 0.1)} credits`, long ? "good" : "bad") + row(`Price −0.10`, `${signed((long ? -1 : 1) * size * 0.1)} credits`, long ? "bad" : "good")
      + (hWhy ? why(hWhy) : "");
  ["pDir", "pUnits", "pColl"].forEach(id => ($(id).disabled = busy || !inSeason || pp.position_units !== 0));
  $("pGo").disabled = busy || !inSeason || pp.position_units !== 0 || !!hWhy;
  $("pClose").disabled = busy || pp.position_units === 0 || p === "reported";
  $("pCollect").disabled = busy || pp.position_units !== 0 || (pp.capital === 0 && !(pp.pnl > 0)) || p === "reported";
  $("perpPrice").textContent = `price index ${fmt(pp.price, 3)}`;
  $("perpStatus").textContent = pp.position_units !== 0 ? `Open since you chose it. Close it to lock in the result.`
    : pp.capital > 0 ? `Closed. ${fmt(pp.capital)} is waiting in the hedge account: bring it home.` : pp.uncreditedClaim > 0 ? `Closed. ${fmt(pp.uncreditedClaim)} of profit is still held by the engine and is not counted in your credits.`
    : t.perpCollateral > 0 ? `Closed and brought home: ${fmt(t.perpCollateral)} in, ${fmt(t.perpProceeds)} back.` : "No hedge open.";
  // tab badges (phone/tablet)
  const bB = S.city.seasonOver ? "closed" : `${fmt(uc)}/unit`, bI = t.eventState ? (t.eventState === 2 ? "settled" : "committed") : open ? mmss(S.commitEnd - now) : "closed",
    bH = pp.position_units !== 0 ? signed(pp.pnl) : pp.capital > 0 ? "collect" : inSeason ? "open" : "closed";
  $("tabBuild").textContent = $("dBuild").textContent = bB; $("tabInsure").textContent = $("dInsure").textContent = bI; $("tabHedge").textContent = $("dHedge").textContent = bH;
  if (!tab) tab = p === "pre-season" && open ? "insure" : "build";
  document.querySelectorAll(".tool-card").forEach(c => c.classList.toggle("active", c.dataset.tab === tab));
  document.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", String(b.dataset.tab === tab)));
  document.querySelectorAll(".dtab").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  document.querySelectorAll(".step").forEach(b => (b.disabled = $(b.dataset.for).disabled));
}

// ---------------------------------------------------------------- final report
const REFERENCE = [ // evidence/v0.4/integrated-script-i and evidence/v0.4/fss-02: heat-wave world, every city pre-built the same 2 units
  ["Insurance + hedge", "fully repaired", "14.17"], ["Hedge only", "99.80 of 100.63 paid", "−0.83"], ["Insurance only", "95.00 of 100.63 paid", "−5.63"],
  ["Neither", "80.00 of 100.63 paid", "−20.63"], ["Bet against both", "30.20 of 100.63 paid", "−70.42"]];
function report() {
  const r = S.report, box = $("report");
  if (!r) { box.hidden = true; box.innerHTML = ""; return; }
  const t = S.treasury, ev = S.event || {}, bt = Number(r.blackoutTicks);
  const cost = tok(r.repairCost), paid = tok(r.repairPaid), unpaid = cost - paid, standing = t.available - unpaid, ok = bt === 0 || r.survived;
  const head = bt === 0 ? "Halden kept its lights on all season." : r.survived ? `Halden went dark for ${plural(bt, "day")}, and you paid for every repair.` : `Halden went dark for ${plural(bt, "day")}, and your treasury could not pay for all the repairs.`;
  const evLine = t.eventState === 0 ? "No cover bought." : ev.refunded ? `Market never opened: ${fmt(t.eventStake)} refunded.`
    : `${t.eventSide === "YES" ? "Insured" : "Bet against"} with ${fmt(t.eventStake)} → ${fmt(t.eventProceeds)} back. Heat wave: ${ev.outcome === "YES" ? "yes" : "no"}.`;
  const hedgeLine = t.perpCollateral === 0 ? "No hedge opened." : `${fmt(t.perpCollateral)} in → ${fmt(t.perpProceeds)} back (${signed(t.perpProceeds - t.perpCollateral)}).`;
  const saved = S.repairsWithoutUnits - cost, refOpen = !!(box.querySelector(".ref") || {}).open, proofOpen = !!(box.querySelector(".proof") || {}).open;
  const a = S.accounts || {};
  box.innerHTML = `
    <div class="report-hero ${ok ? "good" : "bad"}"><p class="kicker" id="reportH">Season report</p>
      <p class="headline">${head}</p>
      <p class="reveal">The sealed season was <b>${esc(S.scenarioLabel || "—")}</b>. Each day was checked against that seal when it was revealed.</p></div>
    <div class="report-grid"><div>
      <div class="tiles">
        <div class="tile"><span class="tool grid">Grid</span><b>${plural(S.city.units, "unit")} · ${fmt(t.infraSpent)}</b><p>${S.city.units === 0 ? "No grid built." : saved > 0 ? `Without them, repairs would have cost ${fmt(S.repairsWithoutUnits)}. They saved ${fmt(saved)}.` : "No day needed them this season."}</p></div>
        <div class="tile"><span class="tool ins">Insurance</span><b>${t.eventState === 0 ? "—" : signed(t.eventProceeds - t.eventStake)}</b><p>${evLine}</p></div>
        <div class="tile"><span class="tool hedge">Price hedge</span><b>${t.perpCollateral === 0 ? "—" : signed(t.perpProceeds - t.perpCollateral)}</b><p>${hedgeLine}${S.perp && S.perp.uncreditedClaim > 0 ? ` ${fmt(S.perp.uncreditedClaim)} of profit is still held by the engine and not counted.` : ""}</p></div>
        <div class="tile"><span class="tool repair">Repairs</span><b>${cost === 0 ? "none" : `${fmt(paid)} of ${fmt(cost)}`}</b><p>${cost === 0 ? "Your grid covered every day." : unpaid > 0 ? `${fmt(unpaid)} could not be paid.` : "Paid in full from your treasury, on-chain."}</p></div>
      </div>
      <div class="final"><div><span>Started with</span><b>${fmt(S.rules.budget)}</b></div><div><span>Credits left</span><b>${fmt(t.available)}</b></div>
        <div title="Credits left minus repairs left unpaid. Below zero means parts of the city stay dark."><span>Standing (left − unpaid)</span><b class="${standing >= 0 ? "good" : "bad"}">${standing < 0 ? signed(standing) : fmt(standing)}</b></div></div>
      <div class="replay"><button id="replay" class="primary">Play another season</button><span class="note">A new world, a new sealed season.</span></div>
    </div><div>
      <ol class="days" aria-label="The season, day by day">${daysHtml()}</ol>
      <details class="ref"><summary>How five reference strategies did on a heat-wave season</summary>
        <p>From the integrated test on this build (scripted players, not people). Every city had the same 2 grid units, so every city suffered the same blackout. Only the financial tools differed.</p>
        <table><tr><th>Strategy</th><th>Repairs</th><th>Standing</th></tr>${REFERENCE.map(x => `<tr><td>${x[0]}</td><td>${x[1]}</td><td>${x[2]}</td></tr>`).join("")}</table></details>
      <details class="proof"><summary>On-chain evidence for this season</summary>
        <p>Transactions on the local test validator that hosts this game (not devnet).</p>
        <dl><dt>Repairs settled</dt><dd><code>${esc(r.settleSig || "—")}</code></dd><dt>Report</dt><dd><code>${esc(r.sig || "—")}</code></dd>
          <dt>World</dt><dd><code>${esc(a.world || "—")}</code></dd><dt>Your session</dt><dd><code>${esc(a.session || "—")}</code></dd>
          <dt>Insurance vault</dt><dd><code>${esc(a.betVault || "—")}</code></dd><dt>Perp market</dt><dd><code>${esc(a.perpMarket || "—")}</code></dd>
          ${S.ticks.map((x, i) => `<dt>Day ${i + 1} reveal</dt><dd><code>${esc(x.sig || "—")}</code></dd>`).join("")}</dl></details>
    </div></div>`;
  placeBars(box);
  if (refOpen) box.querySelector(".ref").open = true;
  if (proofOpen) box.querySelector(".proof").open = true;
  $("replay").onclick = newSeason; $("replay").disabled = busy;
  if (box.hidden) { box.hidden = false; window.scrollTo({ top: 0, behavior: "smooth" }); }
}

// ---------------------------------------------------------------- chronicle
function chronicle(ready) {
  const a = (S && S.accounts) || {};
  $("accounts").innerHTML = ready && a.world ? `<span>World</span><code>${esc(a.world)}</code><span>Your session</span><code>${esc(a.session)}</code>` : "";
  $("log").innerHTML = ((S && S.log) || []).slice().reverse().map(e => `<li>${e.t ? `<time>${new Date(e.t).toLocaleTimeString()}</time>` : "<time></time>"}<span class="k ${esc(e.kind)}">${esc(e.kind)}</span><span>${esc(e.text)}${e.sig ? `<br><code>${esc(e.sig)}</code>` : ""}</span></li>`).join("");
}

// ---------------------------------------------------------------- main render
function render() {
  const realBusy = busy; if (offline) busy = true; // while offline, show the last known state but allow no action
  try { renderInner(); } finally { busy = realBusy; }
}
function renderInner() {
  const p = S ? S.phase : "none";
  document.body.dataset.phase = p;
  $("offline").hidden = !offline || p === "unreachable";
  const ready = S && !["none", "setup", "failed", "unreachable"].includes(p);
  $("landing").hidden = p !== "none"; $("landingGo").disabled = busy;
  const intr = S && S.interrupted; $("interrupted").hidden = !intr;
  if (intr) $("interrupted").textContent = `Your previous season (started ${new Date(intr.startedAt).toLocaleString()}) was interrupted by a server restart and cannot be resumed. Its transactions remain on the hosted validator (world ${intr.world || "not created"}). Start a new season.`;
  $("setup").hidden = p !== "setup";
  if (p === "setup") $("setupLog").innerHTML = (S.log || []).map(e => `<li>${esc(e.text)}</li>`).join("");
  $("play").hidden = !ready;
  $("newSeason").disabled = busy || (S && !["none", "reported", "failed"].includes(p));
  if (S) { nowBanner(p); hud(p); updateScene(); }
  chronicle(ready);
  if (!ready) { $("report").hidden = true; return; }
  $("thr").textContent = $("thr2").textContent = fmt(S.rules.threshold, 1); $("ucap").textContent = fmt(S.rules.unitCapacity);
  if (S.event) { $("dlDay").textContent = $("dlDay2").textContent = S.event.deadlineDay; }
  $("season").innerHTML = daysHtml(); placeBars($("season"));
  const k = S.ticks.length; $("seasonNote").textContent = k ? `${k} of ${S.nTicks} days revealed` : "all eight days sealed";
  forecast(); ledger(); decisions(p); report();
  if (p !== lastPhase && p === "reported") window.scrollTo({ top: 0 });
  lastPhase = p;
}

// ---------------------------------------------------------------- wiring
$("evGo").onclick = e => act("commit", { side: $("evSide").value, amount: intOf("evAmt") }, "Insurance committed.", e.currentTarget);
$("pGo").onclick = e => act("perp", { dir: $("pDir").value, units: intOf("pUnits"), collateral: intOf("pColl") }, "Hedge opened.", e.currentTarget);
$("pClose").onclick = e => act("close", {}, "Hedge closed.", e.currentTarget);
$("pCollect").onclick = e => act("collect", {}, "Credits brought home.", e.currentTarget);
$("bGo").onclick = e => act("build", { units: intOf("bUnits") }, "Built.", e.currentTarget);
$("newSeason").onclick = newSeason; $("landingGo").onclick = newSeason;
fetch("healthz").then(r => r.json()).then(h => { if (h.mode === "hosted") { $("logout").hidden = false; $("logout").onclick = async () => { await fetch("logout", { method: "POST" }); location.href = "login"; }; } }).catch(() => {});
document.querySelectorAll(".step").forEach(b => b.onclick = () => { const i = $(b.dataset.for); i.value = Math.max(Number(i.min), Math.min(Number(i.max), intOf(b.dataset.for) + Number(b.dataset.d))); render(); });
document.querySelectorAll("input, select").forEach(i => i.addEventListener("input", () => render()));
document.querySelectorAll(".tab, .dtab").forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); if (b.classList.contains("dtab")) $("decisions").scrollIntoView({ behavior: "smooth", block: "start" }); });
poll(); setInterval(() => { if (!busy) poll(); }, 1500);
