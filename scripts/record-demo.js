// Records the demo from the running local game: one real season, played through the UI.
// Inside a shot every frame is a real screenshot at real speed (no speed-up, no re-enactment).
// Waits between shots are cut and replaced by a card stating the real time skipped.
// Captions and the pointer are overlays added by this recorder, not part of the product.
// Usage: WK_SCENARIO=heatwave node app/server.js   (the demo scenario is fixed and disclosed)
// NOTE (FSS-05): this script drives the v0.4 interface (.forecast etc.) and is kept for the archived v0.4 demo only.
//        node scripts/record-demo.js <outDir>      -> <outDir>/frames, timeline.txt, beats.json
const { chromium } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2] || "demo-out", FR = `${OUT}/frames`;
const URL = process.env.WK_PLAY_URL || "http://127.0.0.1:5180/";
fs.rmSync(FR, { recursive: true, force: true }); fs.mkdirSync(FR, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const st = async () => (await fetch(URL + "api/state")).json();
const fmt = n => Number(n).toFixed(2);
const mmss = s => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s`;

const timeline = [], beats = []; let n = 0, curShot, page, recording = false, loop, lastShotEnd = null;
const pad = () => String(n++).padStart(5, "0");

async function card(html, secs, name) {
  const p = await page.context().newPage();
  await p.setContent(`<html><body style="margin:0;background:#070b16;color:#eef2fa;font-family:Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:720px">
    <div style="text-align:center;max-width:1000px">${html}</div></body></html>`);
  const f = `${FR}/${pad()}-card.png`; await p.screenshot({ path: f }); await p.close();
  timeline.push({ f, d: secs }); beats.push({ type: "card", name, secs });
}
const skipCard = (secs, why) => card(`<div style="font-size:20px;color:#8b949e;letter-spacing:2px;text-transform:uppercase">time skipped</div>
  <div style="font-size:54px;font-weight:700;margin:14px 0;color:#f2b84b">${mmss(secs)}</div><div style="font-size:24px;color:#c9d1d9">${why}</div>`, 2.0, `skip ${Math.round(secs)}s: ${why}`);

async function startShot(name) {
  if (lastShotEnd) beats.push({ type: "gap", realSecs: (Date.now() - lastShotEnd) / 1000 });
  recording = true; const frames = []; curShot = { type: "shot", name, start: new Date().toISOString() }; beats.push(curShot);
  loop = (async () => { while (recording) { const f = `${FR}/${pad()}.png`; try { await page.screenshot({ path: f }); frames.push({ f, t: Date.now() }); } catch (e) {} await sleep(40); } return frames; })();
}
async function endShot() {
  recording = false; const frames = await loop; const end = Date.now();
  frames.forEach((fr, i) => timeline.push({ f: fr.f, d: ((i + 1 < frames.length ? frames[i + 1].t : end) - fr.t) / 1000 }));
  curShot.realSecs = (end - frames[0].t) / 1000; lastShotEnd = end;
}
// overlays (recorder only)
const caption = async (text, ms = 3500) => { await page.evaluate(t => { const c = document.getElementById("demoCap"); c.innerHTML = t; c.style.opacity = t ? 1 : 0; }, text); beats.push({ type: "caption", text: text.replace(/<[^>]+>/g, "") }); if (ms) await sleep(ms); };
const highlight = (sel, on = true) => page.evaluate(([s, on]) => { const e = document.querySelector(s); if (e) { e.style.transition = "box-shadow .3s"; e.style.boxShadow = on ? "0 0 0 3px #f2b84b, 0 0 28px rgba(242,184,75,.35)" : ""; } }, [sel, on]);
const show = async (sel, block = "center") => { await page.evaluate(([s, b]) => document.querySelector(s).scrollIntoView({ behavior: "smooth", block: b }), [sel, block]); await sleep(650); };
const point = async sel => {
  const b = await page.locator(sel).boundingBox();
  await page.evaluate(([x, y]) => { const c = document.getElementById("demoPtr"); c.style.opacity = 1; c.style.left = x + "px"; c.style.top = y + "px"; }, [b.x + b.width / 2, b.y + b.height / 2]);
  await sleep(750);
};
const tap = async (sel, waitToast = true) => {
  await point(sel);
  await page.evaluate(() => { const c = document.getElementById("demoPtr"); c.animate([{ transform: "scale(1)" }, { transform: "scale(.8)" }, { transform: "scale(1)" }], 250); document.querySelector("#toast").hidden = true; });
  await page.click(sel);
  if (waitToast) await page.waitForFunction(() => !document.querySelector("#toast").hidden, null, { timeout: 180000 });
};
const untilTick = async k => { while ((await st()).ticks.length < k) await sleep(500); };

(async () => {
  const b = await chromium.launch();
  // bypassCSP: only so the recorder can inject its own caption/pointer overlay; the product page itself is unchanged
  page = await (await b.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, bypassCSP: true })).newPage();
  const errs = []; page.on("pageerror", e => errs.push(String(e)));
  await page.goto(URL); await sleep(2000);
  if ((await st()).phase !== "none") throw new Error("start the recorder with a fresh server (phase none)");
  await page.addStyleTag({ content: `#demoCap{position:fixed;left:24px;bottom:22px;max-width:780px;z-index:99;background:rgba(14,17,22,.94);border:1px solid #f2b84b;border-radius:10px;
    padding:12px 18px;font-size:21px;line-height:1.35;color:#fff;transition:opacity .3s;box-shadow:0 8px 30px rgba(0,0,0,.5)} #demoCap b{color:#f2b84b}
    #demoPtr{position:fixed;z-index:100;width:22px;height:22px;margin:-4px 0 0 -4px;opacity:0;transition:left .6s ease,top .6s ease,opacity .3s;pointer-events:none}` });
  await page.evaluate(() => { const c = document.createElement("div"); c.id = "demoCap"; c.style.opacity = 0; document.body.appendChild(c);
    const p = document.createElement("div"); p.id = "demoPtr"; p.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#fff" stroke="#000" stroke-width="1.5"/></svg>'; document.body.appendChild(p); });

  await card(`<div style="font-size:64px;font-weight:800"><span style="color:#ffc25c;letter-spacing:4px;text-transform:uppercase">Worldkeepers</span></div>
    <div style="font-size:30px;color:#c9d1d9;margin-top:10px">Keep a city's lights on through a season you cannot see ahead.</div>
    <div style="font-size:20px;color:#8b949e;margin-top:26px">Playable risk intelligence · prediction markets + perpetuals on Solana</div>`, 3.5, "title");

  // ---- set up the world (cut)
  await page.click("#landingGo"); const t0 = Date.now();
  await page.waitForFunction(() => document.querySelector("#nowTitle").textContent.startsWith("Plan"), null, { timeout: 300000 });
  await sleep(1500);
  await skipCard((Date.now() - t0) / 1000, "setting up the world on a local Solana validator");

  // ---- 1. the uncertain world
  await startShot("briefing + sealed forecast");
  await caption("Halden needs power for <b>eight days</b>. You cannot see the days in advance.", 3200);
  await show(".forecast"); await highlight(".forecast");
  await caption("One of three possible seasons was <b>sealed on-chain</b> before play. Each day will be revealed and checked against that seal.", 4600);
  await highlight(".forecast", false);
  // ---- 2. decisions
  await show("#evGo"); await highlight("#evGo", false);
  await caption("Three tools, three different jobs. <b>Insurance</b>, a pm-AMM prediction market, pays if a heat wave hits by day 5. It pays after the damage, not before.", 2600);
  await point("#evSide"); await page.selectOption("#evSide", "yes"); await page.fill("#evAmt", "25"); await tap("#evGo");
  await caption("Insure 25 credits against the heat wave.", 600);
  await show("#pGo");
  await caption("The <b>price hedge</b>, a Percolator perpetual, follows the energy and materials price that sets what building and repairs cost.", 2600);
  await point("#pDir"); await page.selectOption("#pDir", "long"); await page.fill("#pUnits", "40"); await page.fill("#pColl", "15"); await tap("#pGo");
  await caption("Hedge rising prices: size 40, deposit 15.", 600);
  await show("#bGo");
  await caption("<b>Grid units</b> prevent blackouts, but only from the next day on.", 2200);
  await page.fill("#bUnits", "3"); await tap("#bGo");
  await show("#ledger"); await highlight("#ledger");
  await caption("Every credit moves through one on-chain treasury, credited only from measured transfers.", 3000);
  await highlight("#ledger", false); await caption("", 0);
  await endShot();

  // ---- 3. days are revealed
  let s = await st(); const day2At = (s.start + 1 * s.tickSecs) * 1000;
  const g1 = Date.now(); while ((await st()).now < s.start + s.tickSecs - 2) await sleep(500);
  await skipCard((Date.now() - g1) / 1000, "planning window closes; day 1 is revealed");
  await startShot("day 2 revealed, react");
  await show(".forecast", "end");
  await caption("Day 2 is about to be revealed…", 0); await untilTick(2); await sleep(1500);
  s = await st();
  await caption(`Day 2 needs <b>${s.ticks[1].demand.toFixed(2)} GW</b>. That rules out the mild season.`, 3000);
  await show("#bGo"); await page.fill("#bUnits", "1");
  await caption("Build one more unit. It will protect from day 3, not from yesterday.", 1500); await tap("#bGo");
  await sleep(1200); await caption("", 0); await endShot();

  // ---- 4. the heat wave
  s = await st(); const g2 = Date.now(); while ((await st()).now < s.start + 2 * s.tickSecs - 2) await sleep(500);
  await skipCard((Date.now() - g2) / 1000, "waiting for day 3");
  await startShot("day 3 blackout");
  await show("#scene", "start"); await caption("Day 3…", 0); await untilTick(3); await sleep(2200);
  s = await st(); const d3 = s.ticks[2], sv = s.city.service[2];
  await caption(`The heat wave: <b>${d3.demand.toFixed(2)} GW</b> needed, <b>${sv.capacity.toFixed(2)} GW</b> delivered. Halden goes dark.`, 3200);
  await show("#season"); await highlight("#season");
  await caption(`Repairs: <b>${fmt(sv.repair)}</b> credits at today's energy price, added to the bill.`, 3000);
  await highlight("#season", false);
  await page.evaluate(() => { document.querySelector("#chronDetails").open = true; }); await show("#chronDetails", "end"); await highlight("#chronDetails");
  await caption("Every day is a transaction: the reveal is checked against the sealed root before it counts.", 3600);
  await highlight("#chronDetails", false); await page.evaluate(() => { document.querySelector("#chronDetails").open = false; }); await caption("", 0);
  await endShot();

  // ---- 5. settlement
  const g3 = Date.now(); while ((await st()).phase !== "settlement") await sleep(1000); await sleep(2500);
  await skipCard((Date.now() - g3) / 1000, "days 4–8, then the insurance market's minimum duration");
  await startShot("settlement");
  s = await st(); const t = s.treasury;
  await show("#evStatus"); await highlight("#evStatus");
  await caption(`The world settles the insurance from its own revealed days, by program, not by a person. <b>${fmt(t.eventStake)} staked, ${fmt(t.eventProceeds)} paid.</b>`, 4000);
  await highlight("#evStatus", false); await show("#pClose");
  await caption(`Energy prices rose from 1.00 to ${s.ticks[s.ticks.length - 1].index.toFixed(2)}. Close the hedge and bring its credits home.`, 1400);
  await tap("#pClose"); await sleep(600); await tap("#pCollect"); await sleep(1200);
  s = await st(); await show("#ledger"); await highlight("#ledger");
  await caption(`Measured on-chain: <b>${fmt(s.treasury.perpCollateral)} in, ${fmt(s.treasury.perpProceeds)} back.</b> Repairs still owed: ${fmt(s.city.repairSoFar)}.`, 3600);
  await highlight("#ledger", false);
  await page.waitForFunction(() => { const b = document.querySelector("#nowAct"); return !b.hidden && b.textContent.startsWith("Pay"); }, null, { timeout: 60000 });
  await show("#now", "start");
  await caption("Closing the season charges the repair bill to the treasury, on-chain. A treasury that cannot pay leaves the city dark.", 1800);
  await tap("#nowAct", false); await caption("", 0);
  await page.waitForSelector("#report:not([hidden])", { timeout: 120000 }); await sleep(1000);
  await endShot();

  // ---- 6. the report
  await startShot("report");
  s = await st(); const r = s.report, T = s.treasury;
  await page.evaluate(() => window.scrollTo(0, 0)); await sleep(800);
  await caption(`<b>${document_safe(await page.textContent("#report .headline"))}</b>`, 3000);
  await highlight("#report .tiles");
  await caption(`What each decision did. Grid: without the units, repairs would have cost <b>${fmt(s.repairsWithoutUnits)}</b>. Insurance <b>+${fmt(T.eventProceeds - T.eventStake)}</b>. Hedge <b>+${fmt(T.perpProceeds - T.perpCollateral)}</b>.`, 4800);
  await highlight("#report .tiles", false);
  await page.evaluate(() => { document.querySelector(".ref").open = true; }); await show(".ref", "center"); await highlight(".ref");
  await caption("In the integrated test, five scripted cities took the same blackout. Only the one with both insurance and hedge repaired everything.", 5400);
  await caption("", 0); await endShot();

  await card(`<div style="font-size:44px;font-weight:800"><span style="color:#ffc25c;letter-spacing:4px;text-transform:uppercase">Worldkeepers</span></div>
    <div style="font-size:24px;color:#c9d1d9;margin:10px 0 30px">Build, insure, hedge, and live with the consequences.</div>
    <div style="font-size:17px;color:#8b949e;line-height:1.6;text-align:left;display:inline-block">
    Recorded from the running product on a <b style="color:#c9d1d9">local Solana validator</b> with <b style="color:#c9d1d9">test tokens</b>.<br>
    The <b style="color:#c9d1d9">heat-wave season was chosen in advance</b> for this demo (normally random).<br>
    The market maker, underwriter and keeper are <b style="color:#c9d1d9">scripted accounts</b>, not users.<br>
    <b style="color:#c9d1d9">Waiting time was cut</b> (cards show how much). Captions, pointer and highlight ring were added; nothing was sped up or re-enacted.<br>
    The five-strategy table comes from a scripted integration test.</div>`, 7, "end + disclosures");

  // concat demuxer timeline
  const lines = timeline.flatMap(x => [`file '${require("path").resolve(x.f)}'`, `duration ${Math.max(0.02, x.d).toFixed(3)}`]);
  lines.push(`file '${require("path").resolve(timeline[timeline.length - 1].f)}'`);
  fs.writeFileSync(`${OUT}/timeline.txt`, lines.join("\n") + "\n");
  const total = timeline.reduce((a, x) => a + x.d, 0);
  fs.writeFileSync(`${OUT}/beats.json`, JSON.stringify({ totalSecs: total, errors: errs, beats, final: await st().then(s => ({ scenario: s.scenarioHidden, treasury: s.treasury, report: s.report && { blackoutTicks: s.report.blackoutTicks, repairCost: s.report.repairCost, repairPaid: s.report.repairPaid, survived: s.report.survived, settleSig: s.report.settleSig } })) }, null, 1));
  console.log("video length", total.toFixed(1), "s; errors", JSON.stringify(errs)); await b.close();
})().catch(e => { console.error("RECORD FAILED", e); process.exit(2); });
function document_safe(s) { return String(s).replace(/[<>&]/g, ""); }
