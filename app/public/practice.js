// Practice Challenge (FSS-06): an off-chain simulation. It replays the demand and price path of one real
// recorded season (replays/season-1.json) and applies the live game's public rules in this page.
// Nothing is sent, no transaction exists, and nothing here is verified on-chain.
"use strict";
const $ = id => document.getElementById(id);
const fmt = (x, d = 2) => Number(x).toFixed(d);
const signed = x => (x > 0.004 ? "+" : x < -0.004 ? "−" : "") + fmt(Math.abs(x));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function applyCss(root) { root.querySelectorAll("[data-css]").forEach(e => { for (const d of e.dataset.css.split(";")) { const i = d.indexOf(":"); if (i > 0) e.style.setProperty(d.slice(0, i).trim(), d.slice(i + 1).trim()); } }); }
const RULES = { base: 0.8, unit: 0.05, cost: 10, budget: 100, rep: 250, line: 1.0, deadline: 5 };
const P_YES = 0.558; // published model: chance of heat by day 5 (worldgen wk-seasons-v1)
const city = City.mount($("city"));
let D = null;                 // recorded days: [{ demand, index }]
let step = 0;                 // 0 plan · 1 after day 2 · 2 after day 5 · 3 result
let c = { units: 3, cover: 20, prot: true, more: 0, close: false };

const PNAMES = { units: "grid units", cover: "heat cover credits", more: "units to build" };
function stepper(id, v, min, max, st = 1) {
  return `<span class="stepper" role="group" aria-label="${PNAMES[id] || id}" data-id="${id}" data-min="${min}" data-max="${max}" data-step="${st}"><button data-d="-1" ${v <= min ? "disabled" : ""} aria-label="Less ${PNAMES[id] || id}">−</button><output>${v}</output><button data-d="1" ${v >= max ? "disabled" : ""} aria-label="More ${PNAMES[id] || id}">+</button></span>`;
}
// The whole season under the live game's rules (simplified where noted), for the choices made so far.
function simulate(upTo) {
  const out = { days: [], treasury: RULES.budget, owed: 0, units: c.units, infra: c.units * RULES.cost };
  out.treasury -= out.infra + c.cover + (c.prot ? 15 : 0);
  const moreCost = c.more * RULES.cost * D[1].index; // built after day 2 at the day-2 price, serving from day 3
  if (step >= 2) { out.treasury -= moreCost; out.infra += moreCost; }
  let heat = false, closedAt = null;
  for (let i = 0; i < Math.min(upTo, 8); i++) {
    const cap = RULES.base + (c.units + (i >= 2 && step >= 2 ? c.more : 0)) * RULES.unit, d = D[i];
    const short = Math.max(0, d.demand - cap), rep = short * RULES.rep * d.index;
    if (i < RULES.deadline && d.demand >= RULES.line) heat = true;
    out.owed += rep; out.days.push({ i, demand: d.demand, cap, short, rep, index: d.index });
  }
  out.heat = heat;
  // price protection: size 40, 15 reserved, closed after day 5 or at the end; loss capped at the reserve (simplified)
  if (c.prot && upTo > 0) { closedAt = c.close && upTo >= 5 ? 4 : Math.min(upTo, 8) - 1; out.hedge = Math.max(-15, 40 * (D[closedAt].index - 1)); }
  out.closedAt = closedAt;
  return out;
}
function settle() {
  const s = simulate(8), coverBack = s.heat ? c.cover / P_YES : 0, hedgeBack = c.prot ? 15 + s.hedge : 0;
  const have = s.treasury + coverBack + hedgeBack, paid = Math.min(have, s.owed);
  return { ...s, coverBack, hedgeBack, paid, left: have - paid, unpaid: s.owed - paid };
}
function draw(sim) {
  const last = sim.days[sim.days.length - 1];
  city.draw({ units: c.units + (step >= 2 ? c.more : 0), draftUnits: step === 1 ? c.more : 0, litShare: last ? 1 - last.short / last.demand : 1, repairedShare: 0, insurance: c.cover ? "committed" : "none", hedge: c.prot && !(c.close && step >= 2) ? "long" : "none", heat: last ? last.demand >= RULES.line : false });
  $("days").innerHTML = Array.from({ length: 8 }, (_, i) => { const x = sim.days[i]; if (!x) return `<span class="day sealed"><em>${i + 1}</em></span>`;
    return `<span class="day${x.short > 0 ? " out" : ""}" title="Day ${i + 1}: ${fmt(x.demand)} GW asked, supply ${fmt(x.cap)} GW"><i data-css="height:${x.demand / 1.4 * 100}%"></i><s data-css="bottom:${x.cap / 1.4 * 100}%"></s><em>${i + 1}</em></span>`; }).join("");
  applyCss($("days"));
}
function dayLines(sim, from) { return sim.days.slice(from).map(x => `<li class="${x.short > 0 ? "out" : ""}"><b>Day ${x.i + 1}</b> ${x.short > 0 ? `dark: ${fmt(x.demand)} GW needed, ${fmt(x.cap)} supplied · repairs ${fmt(x.rep)}` : `every home powered (${fmt(x.demand)} of ${fmt(x.cap)} GW)`}</li>`).join(""); }
function money(sim) { return `<dl class="impact"><div><dt>Treasury</dt><dd>${fmt(sim.treasury)}</dd></div><div><dt>Repairs owed</dt><dd><b class="${sim.owed > 0 ? "bad" : ""}">${fmt(sim.owed)}</b></dd></div><div><dt>Reserved for protection</dt><dd>${fmt(c.cover + (c.prot ? 15 : 0))}</dd></div></dl>`; }
function render() {
  let html;
  const head = `<p class="fine"><span class="offchain-tag">Practice · off-chain simulation</span> The demand and prices of one real recorded season, with the live game's rules applied in your browser. Nothing is sent; nothing here is verified on-chain.</p>`;
  if (step === 0) {
    const sim = simulate(0); draw(sim);
    const left = RULES.budget - c.units * RULES.cost - c.cover - (c.prot ? 15 : 0);
    html = `${head}<h2>Decision 1 of 3 · your plan</h2><p class="lead">Keep Halden's lights on for eight days. Supply starts at 0.80 GW; on a hot day the city could need up to about 1.25 GW.</p>
    <div class="row"><div class="row-head"><b><small>Prevention</small> Grid units · 10 each</b>${stepper("units", c.units, 0, 8)}</div><p class="fine">Supply ${fmt(RULES.base)} → ${fmt(RULES.base + c.units * RULES.unit)} GW from day 1.</p></div>
    <div class="row"><div class="row-head"><b><small>Event protection</small> Heat cover</b>${stepper("cover", c.cover, 0, 40, 5)}</div><p class="fine">Pays about ${fmt(c.cover / P_YES)} if any day 1–5 crosses the heat line (published chance 56 %); otherwise lost.</p></div>
    <div class="row"><div class="row-head"><b><small>Price protection</small> Against rising prices</b><span class="seg"><button data-prot="0" class="${!c.prot ? "on" : ""}">None</button><button data-prot="1" class="${c.prot ? "on" : ""}">Size 40 · 15 reserved</button></span></div></div>
    <p>Kept for repairs: <b class="${left < 0 ? "bad" : ""}">${fmt(left)}</b></p>
    <div class="confirm"><button class="primary" id="go" ${left < 0 ? "disabled" : ""}>Lock in the plan · see days 1–2</button></div>`;
  } else if (step === 1) {
    const sim = simulate(2); draw(sim);
    html = `${head}<h2>Days 1–2 are in</h2><ol class="daylist">${dayLines(sim, 0)}</ol>${money(sim)}
    <h3>Decision 2 of 3 · build more?</h3><p>Units now cost ${fmt(RULES.cost * D[1].index)} each (10 × today's price ${fmt(D[1].index, 3)}) and work from day 3. Days 3–7 could each need up to about 1.25 GW.</p>
    <div class="row-head sub"><span>More units</span>${stepper("more", c.more, 0, Math.max(0, Math.floor(sim.treasury / (RULES.cost * D[1].index))))}</div>
    <p class="fine">Supply from day 3: ${fmt(RULES.base + (c.units + c.more) * RULES.unit)} GW · treasury after: ${fmt(sim.treasury - c.more * RULES.cost * D[1].index)}</p>
    <div class="confirm"><button class="primary" id="go">Continue · see days 3–5</button></div>`;
  } else if (step === 2) {
    const sim = simulate(5); draw(sim);
    html = `${head}<h2>Days 3–5 are in</h2><ol class="daylist">${dayLines(sim, 2)}</ol>${money(sim)}
    <p>Heat cover: ${sim.heat ? `<b>heat came</b>; it will pay about ${fmt(c.cover / P_YES)} at the end.` : "no heat by day 5; it is lost."}</p>
    ${c.prot ? `<h3>Decision 3 of 3 · price protection</h3><p>The power price is ${fmt(D[4].index, 3)}. Closing now locks a result of <b>${signed(Math.max(-15, 40 * (D[4].index - 1)))}</b>; keeping it lets the result follow the price to day 8.</p>
    <div class="confirm"><button class="primary" data-close="1">Close it now</button><button data-close="0">Keep it to the end</button></div>`
      : `<div class="confirm"><button class="primary" id="go">See days 6–8 and the result</button></div>`}`;
  } else {
    const r = settle(); draw(r);
    html = `${head}<h2>${r.unpaid > 0.005 ? "Halden failed: repairs left unpaid" : r.owed > 0 ? "Halden survived, with repairs paid" : "Halden never went dark"}</h2>
    <div class="tiles"><div class="tile ${r.unpaid > 0.005 ? "bad" : "good"}"><small>Halden</small><b>${r.unpaid > 0.005 ? "Failed" : "Survived"}</b></div>
    <div class="tile"><small>Blackout days</small><b>${r.days.filter(x => x.short > 0).length} of 8</b></div>
    <div class="tile ${r.unpaid > 0.005 ? "bad" : ""}"><small>Repairs paid / owed</small><b>${fmt(r.paid)} / ${fmt(r.owed)}</b></div>
    <div class="tile"><small>Credits left</small><b>${fmt(r.left)}</b></div></div>
    <ol class="daylist">${dayLines(r, 5)}</ol>
    <table class="ledger"><tr><td>Grid units</td><td>${signed(-r.infra)}</td></tr><tr><td>Heat cover · ${fmt(c.cover)} in, ${fmt(r.coverBack)} back</td><td>${signed(r.coverBack - c.cover)}</td></tr>
    <tr><td>Price protection${c.prot ? ` · closed after day ${r.closedAt + 1}` : ""}</td><td>${signed(c.prot ? r.hedge : 0)}</td></tr><tr><td>Repairs paid</td><td>${signed(-r.paid)}</td></tr><tr class="t"><td>Credits left, of 100</td><td>${fmt(r.left)}</td></tr></table>
    <p class="fine">Simplified against the live game: heat cover pays stake ÷ 0.558 (the live market pays from its actual pool); price protection gains 40 × (price − 1), loses at most the 15 reserved, with no fees or early closing. Same season every time: try other choices and compare.</p>
    <div class="next"><button id="again">Try other choices</button><a class="btn primary" href="./">Play the Live World · real transactions on localnet</a><a class="btn" href="replay.html">Watch a recorded season</a></div>`;
  }
  // keep keyboard focus on the equivalent control across re-renders
  const ae = document.activeElement, sh = $("sheet"); let key = null;
  if (ae && sh.contains(ae)) { const st = ae.closest(".stepper"); key = st ? `.stepper[data-id="${st.dataset.id}"] button[data-d="${ae.dataset.d}"]` : ae.id ? "#" + ae.id : ae.dataset.prot ? `[data-prot="${ae.dataset.prot}"]` : null; }
  sh.innerHTML = html; applyCss(sh); wire();
  const ct = $("citytext"); if (ct) ct.textContent = `Practice city: ${c.units + (step >= 2 ? c.more : 0)} grid units built. The map shows the same days as the panel.`;
  sh.querySelectorAll("[data-prot]").forEach(b => b.setAttribute("aria-pressed", String(b.classList.contains("on"))));
  const t = key && sh.querySelector(key); if (t && !t.disabled) t.focus({ preventScroll: true }); else if (key === "#go") { const h = sh.querySelector("h2"); if (h) { h.tabIndex = -1; h.focus(); } }
  const ann = $("announce"); if (ann && render.step !== step) { render.step = step; const h = sh.querySelector("h2"); if (h) { ann.textContent = ""; setTimeout(() => (ann.textContent = h.textContent), 60); } }
}
function wire() {
  const sh = $("sheet");
  sh.querySelectorAll(".stepper button").forEach(b => b.onclick = () => { const s = b.parentElement, d = Number(b.dataset.d) * Number(s.dataset.step); c[s.dataset.id] = clamp(c[s.dataset.id] + d, Number(s.dataset.min), Number(s.dataset.max)); render(); });
  sh.querySelectorAll("[data-prot]").forEach(b => b.onclick = () => { c.prot = b.dataset.prot === "1"; render(); });
  sh.querySelectorAll("[data-close]").forEach(b => b.onclick = () => { c.close = b.dataset.close === "1"; step = 3; render(); });
  const go = sh.querySelector("#go"); if (go) go.onclick = () => { step = step === 2 ? 3 : step + 1; render(); };
  const again = sh.querySelector("#again"); if (again) again.onclick = () => { step = 0; c = { units: 3, cover: 20, prot: true, more: 0, close: false }; render(); };
}
fetch("replays/season-1.json").then(r => r.json()).then(R => { D = R.ticks.slice(0, 8).map(t => ({ demand: t.demand, index: t.index })); render(); })
  .catch(e => { console.error(e); $("sheet").innerHTML = "<h2>Could not load the recorded season.</h2>"; });
