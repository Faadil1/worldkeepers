// Recorded Season Replay: steps through one completed season from its recorded file (replays/*.json, made by
// scripts/make-replay.js from the season record). Read-only: it never calls the game API and sends nothing.
// Every number comes from the recording; the city is drawn with the same renderer and the same rules as the game.
"use strict";
const $ = id => document.getElementById(id);
const fmt = (x, d = 2) => (x === null || x === undefined || Number.isNaN(x) ? "–" : Number(x).toFixed(d));
const signed = x => (x > 0 ? "+" : x < 0 ? "−" : "") + fmt(Math.abs(x));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const short = s => s ? `${s.slice(0, 5)}…${s.slice(-4)}` : "";
const applyCss = root => root.querySelectorAll("[data-css]").forEach(e => { for (const decl of e.dataset.css.split(";")) { const [k, v] = decl.split(":"); if (k && v) e.style.setProperty(k.trim(), v.trim()); } });
const city = City.mount($("city"));
let R = null, step = 0; // step 0 = plan, 1..8 = after day k is revealed, 9 = settlement

// which recorded actions happened before day k was revealed (t in ms; day k revealed at start + (k-1) * tickSecs)
const revealAt = k => (R.start + (k - 1) * R.tickSecs) * 1000;
const youBetween = (a, b) => R.log.filter(e => e.kind === "you" && e.t >= a && e.t < b);
function insuranceAt(s) {
  const t = R.treasury; if (!t.eventState) return "none";
  if (s < 9) return "committed";
  if (R.event.refunded) return "refunded";
  return (R.event.outcome === "YES") === (t.eventSide === "YES") ? "paid" : "lost";
}
function hedgeAt(s) { // direction from the recorded "You went long/short" lines before this step
  const until = s === 0 ? revealAt(1) : s <= 8 ? revealAt(s + 1) : Infinity;
  let dir = "none"; for (const e of R.log) { if (e.t >= until) break; const m = /You went (long|short)/.exec(e.text); if (m) dir = m[1]; if (/against rising prices/.test(e.text)) dir = "long"; if (/bet on falling prices/.test(e.text)) dir = "short"; if (/closed your (perp position|hedge|price protection)/.test(e.text)) dir = "none"; }
  return dir;
}
function model(s) {
  const m = { units: 0, draftUnits: 0, litShare: 1, repairedShare: 0, insurance: insuranceAt(s), hedge: hedgeAt(s), hedgeDraft: false };
  const k = Math.min(s, 8) - 1; const sv = k >= 0 ? R.service[k] : null;
  m.units = Math.round(((k >= 0 ? sv.capacity : R.service[0].capacity) - R.rules.baseCapacity) / R.rules.unitCapacity);
  if (s === 9) { const worst = Math.max(0, ...R.service.map(x => x.shortfall / x.demand)); if (R.report.survived) m.repairedShare = worst; else m.litShare = 1 - worst; }
  else if (sv) { m.litShare = 1 - sv.shortfall / sv.demand; m.heat = sv.demand >= R.rules.threshold; }
  return m;
}
function hud() {
  const top = 1.4;
  $("days").innerHTML = R.service.map((sv, i) => `<button class="day${sv.shortfall > 0 ? " out" : ""}${i + 1 === R.deadlineDay ? " deadline" : ""}${step === i + 1 ? " next" : ""}" data-step="${i + 1}" title="Day ${i + 1}"><i data-css="height:${(i + 1 <= step ? sv.demand / top * 100 : 0)}%"></i><s data-css="bottom:${sv.capacity / top * 100}%"></s><em>${i + 1}</em></button>`).join("");
  applyCss($("days")); $("days").querySelectorAll("[data-step]").forEach(b => b.onclick = () => go(Number(b.dataset.step)));
}
function sheet() {
  let h;
  const nav = `<div class="confirm"><button ${step === 0 ? "disabled" : ""} id="prev">← ${step === 1 ? "Plan" : step === 9 ? "Day 8" : step > 1 ? `Day ${step - 1}` : ""}</button><button class="primary" ${step === 9 ? "disabled" : ""} id="next">${step === 8 ? "Settlement" : step === 9 ? "End" : `Day ${step + 1}`} →</button></div>`;
  const acts = list => list.length ? `<ul class="rlog">${list.map(e => `<li>${esc(e.text)} ${e.sig ? `<code title="${esc(e.sig)}">${short(e.sig)}</code>` : ""}</li>`).join("")}</ul>` : "";
  if (step === 0) {
    const plan = youBetween(0, revealAt(1));
    h = `<h2>The plan <span class="tag">recorded</span></h2><p class="lead">This is a season someone actually played on a local Solana validator, recorded ${esc(new Date(R.recordedAt).toUTCString())}. Its eight days were committed under Merkle root <code>${R.merkleRoot.slice(0, 16)}…</code> before the plan below. Step through it: nothing is sent.</p>
    <h3>Decisions before day 1</h3>${acts(plan) || "<p>No plan: the player kept everything in reserve.</p>"}`;
  } else if (step <= 8) {
    const k = step - 1, sv = R.service[k], tk = R.ticks[k], dec = youBetween(revealAt(step - 1 + 0) + (step === 1 ? 0 : 0), revealAt(step + 1)).filter(e => e.t >= revealAt(step));
    h = `<h2>Day ${step}: ${fmt(sv.demand)} GW asked, ${sv.shortfall > 0 ? `${fmt(sv.capacity)} served` : "all served"}</h2>
    <p class="lead">Grid ${fmt(sv.capacity)} GW · price index ${fmt(tk.index, 3)}${sv.shortfall > 0 ? ` · <b>${Math.round(sv.shortfall / sv.demand * 100)} % of the city dark</b>, repairs ${fmt(sv.repair)}` : ""}${step === R.deadlineDay ? ` · the heat-insurance deadline` : ""}.</p>
    <p class="muted">Revealed on-chain in <code title="${esc(tk.sig || "")}">${short(tk.sig)}</code>.</p>
    ${dec.length ? `<h3>What the player did after this day</h3>${acts(dec)}` : ""}`;
  } else {
    const t = R.treasury, rep = R.report, ins = insuranceAt(9);
    const rows = [[`Grid units (${R.unitsTotal})`, -t.infraSpent], [`Heat insurance${t.eventState ? ` (${ins})` : ""}`, t.eventState ? t.eventProceeds - t.eventStake : 0], ["Price hedge", t.perpProceeds - t.perpCollateral], ["Repairs paid", -Number(rep.repairPaid) / 1e6]];
    h = `<h2>${rep.survived ? (Number(rep.blackoutTicks) ? "Halden survived, with scars" : "Halden kept its lights on") : "Halden could not pay for its repairs"}</h2>
    <p class="lead">${Number(rep.blackoutTicks)} blackout day${Number(rep.blackoutTicks) === 1 ? "" : "s"}; repair bill ${fmt(Number(rep.repairCost) / 1e6)}.${R.unitsTotal ? ` Without the units built, the same days would have cost ${fmt(R.repairsWithoutUnits)}.` : ""}</p>
    <table class="ledger">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${signed(b)}</td></tr>`).join("")}<tr class="tot"><td>Left of 100</td><td>${fmt(t.available)}</td></tr></table>
    <p class="muted">The sealed season was ${esc({ heatwave: "an early heat wave", mild: "a mild season", lateSurge: "a late surge" }[R.family] || R.family)}. Insurance ${R.event.outcome ? `resolved ${R.event.outcome === "YES" ? "“heat came”" : "“no heat”"} by the world itself` : R.event.refunded ? "was refunded" : "had no market"}.</p>
    ${acts(R.log.filter(e => e.kind !== "tick" && e.t >= revealAt(9)))}`;
  }
  $("sheet").innerHTML = h + nav; applyCss($("sheet"));
  $("prev").onclick = () => go(step - 1); $("next").onclick = () => go(step + 1);
  $("which").textContent = step === 0 ? "the plan" : step === 9 ? "settlement" : `day ${step} of 8`;
}
function go(s) { step = Math.max(0, Math.min(9, s)); city.draw(model(step)); hud(); sheet(); }
const name = new URLSearchParams(location.search).get("season") || "season-1";
fetch(`replays/${encodeURIComponent(name)}.json`).then(r => { if (!r.ok) throw new Error("No recorded season found."); return r.json(); })
  .then(d => { R = d; go(0); }).catch(e => { $("sheet").innerHTML = `<h2>Replay unavailable</h2><p class="lead">${esc(e.message)}</p>`; });
document.addEventListener("keydown", e => { if (!R) return; if (e.key === "ArrowRight") go(step + 1); if (e.key === "ArrowLeft") go(step - 1); });
