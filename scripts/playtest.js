// Drives one season of the running local game through its browser UI (FSS-05 interface), like a player
// would, and captures desktop (1360x1000) and phone (iPhone 13) screenshots at each stage.
// Usage: node scripts/playtest.js <outDir> [strategy-json]
//   strategy: { side: "yes"|"no"|null, stake, hedge: "long"|"short"|null, size, deposit, build, react, trim }
//   - the plan is drafted DURING setup and confirmed at once (it is sent as soon as Halden is ready);
//   - react: after day 2, build to the public outlook's 95 % high for day 3 (bounded by 60 % of what is left);
//   - trim: after day 4, reduce the hedge by this exposure (a trade in the opposite direction).
// Writes <outDir>/actions.json: every player action with its wall-clock time, for passive-wait analysis.
// WK_DRIVE=phone plays on the phone viewport. Hosted: WK_PLAY_COOKIE="wk_sid=<value>" (several: "a=1; b=2").
const { chromium, devices } = require("playwright");
const fs = require("fs");
const OUT = process.argv[2] || "playtest-out";
const ST = Object.assign({ side: "yes", stake: 25, hedge: "long", size: 40, deposit: 15, build: 3, react: true, trim: 0 }, JSON.parse(process.argv[3] || "{}"));
const URL = process.env.WK_PLAY_URL || "http://127.0.0.1:5180/";
let COOKIE = process.env.WK_PLAY_COOKIE || ""; // public guest mode: taken from the browser once it starts a season
if (process.env.WK_INSECURE_TLS === "1") process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // self-signed rehearsal certificate only
const st = async () => {
  for (let i = 0; ; i++) { try { const r = await fetch(URL + "api/state", { headers: COOKIE ? { cookie: COOKIE } : {} }); const j = await r.json(); if (r.ok && j.phase) return j; } catch (e) {}
    if (i > 40) throw new Error("state unavailable"); await new Promise(r => setTimeout(r, 1500)); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const errs = [], actions = [];
const act = (what, extra = {}) => { actions.push({ at: new Date().toISOString(), what, ...extra }); console.log(what); };

(async () => {
  const b = await chromium.launch();
  // WK_VIDEO=<dir>: record the desktop browser at 1280x720 (for the product video; waits are cut afterwards and disclosed)
  const VID = process.env.WK_VIDEO ? { recordVideo: { dir: process.env.WK_VIDEO, size: { width: 1280, height: 720 } } } : {};
  const dctx = await b.newContext({ viewport: process.env.WK_VIDEO ? { width: 1280, height: 720 } : { width: 1360, height: 1000 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true, ...VID });
  const pctx = await b.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  if (COOKIE) for (const kv of COOKIE.split(/;\s*/).filter(Boolean)) { const i = kv.indexOf("="); for (const c of [dctx, pctx]) await c.addCookies([{ name: kv.slice(0, i), value: kv.slice(i + 1), url: URL }]); }
  const desk = await dctx.newPage(), phone = await pctx.newPage();
  const PHONE = process.env.WK_DRIVE === "phone", drv = PHONE ? phone : desk, view = PHONE ? desk : phone;
  // hidden-state audit input: every response either browser receives (API, assets, errors), checked after the report
  // against the season's committed path by scripts/leak-audit.js
  const RESP = fs.createWriteStream(`${OUT}/responses.jsonl`);
  for (const pg of [desk, phone]) pg.on("response", async r => { try { const ct = r.headers()["content-type"] || ""; if (!/json|text|javascript|css/.test(ct)) return;
    RESP.write(JSON.stringify({ at: Date.now(), url: r.url(), status: r.status(), body: await r.text() }) + "\n"); } catch (e) {} });
  for (const p of [desk, phone]) { p.on("pageerror", e => errs.push(String(e))); p.on("console", m => m.type() === "error" && errs.push(m.text())); }
  await desk.goto(URL); await phone.goto(URL); await desk.waitForTimeout(2000);
  const shot = async name => { await view.reload(); await view.waitForTimeout(2200);
    for (const [n, p] of [["desktop", desk], ["phone", phone]]) await p.screenshot({ path: `${OUT}/${name}-${n}.png` }); };
  // the visible text must never contain these; nor may the page show anything about the sealed season
  const audit = async label => { for (const [n, p] of [["desktop", desk], ["phone", phone]]) {
    const t = await p.evaluate(() => document.body.innerText);
    for (const bad of ["NaN", "undefined", "Infinity", "[object"]) if (t.includes(bad)) { console.log(`AUDIT FAIL ${label}/${n}: "${bad}"`); errs.push(`${label}/${n}: ${bad}`); }
    const big = t.match(/[−-]\d{5,}/g); if (big) { console.log(`AUDIT FAIL ${label}/${n}: raw atom amounts ${big}`); errs.push(`${label}/${n}: ${big}`); }
    if (label !== "report" && /early heat wave season|a mild season|a late surge|scenario/i.test(t)) { console.log(`AUDIT FAIL ${label}/${n}: names the sealed season`); errs.push(`${label}/${n}: season named`); }
  } };
  let detachedRetries = 0;
  const stepTo = async (sel, target) => { // click a stepper until its output shows the target
    for (let i = 0; i < 400; i++) { const v = Number(await drv.textContent(`${sel} output`)); if (v === target) return;
      try { const btn = await drv.$(`${sel} button[data-d="${v < target ? 1 : -1}"]`);
        if (await btn.isDisabled()) throw new Error(`stepper ${sel} cannot reach ${target} (at ${v})`);
        await btn.click({ timeout: 3000 }); } catch (e) { if (!/not attached|detached/i.test(String(e))) throw e; detachedRetries++; } }
  };
  let landSeen = 0;
  const runDone = async label => { // an action either lands (the map chip counts up, no screen to dismiss) or leaves its step list with Retry
    const h = await drv.waitForFunction(n => { const L = document.querySelector("#landed"); if (L && Number(L.dataset.seq || 0) > n) return { ok: L.innerText.replace(/\s+/g, " ") };
      if (document.querySelector("#runOk")) return { failed: [...document.querySelectorAll(".steps li")].map(l => l.className + ": " + l.innerText.replace(/\s+/g, " ").slice(0, 200)) }; return null; }, landSeen, { timeout: 240000, polling: 250 });
    const r = await h.jsonValue();
    if (r.ok) { landSeen++; console.log(`  ok   ${r.ok}`); act(label + " landed", { failed: 0 }); }
    else { for (const s of r.failed) console.log(`  ${s}`); errs.push(`${label}: step(s) failed`); act(label + " landed", { failed: r.failed.length }); await drv.click("#runOk"); }
    await drv.waitForTimeout(800);
  };

  if (["none", "reported", "failed"].includes((await st()).phase)) {
    await desk.screenshot({ path: `${OUT}/0-start-desktop.png` });
    await drv.click("#again"); act("start season");
    if (!COOKIE) { // public guest mode: the anonymous session is created by that press; follow it here and on the second screen
      for (let i = 0; i < 20 && !COOKIE; i++) { const c = (await drv.context().cookies()).find(x => x.name === "wk_sid"); if (c) { COOKIE = `wk_sid=${c.value}`; await view.context().addCookies([{ name: "wk_sid", value: c.value, url: URL }]); } else await wait(250); }
      if (COOKIE) act("guest session created"); }
  }
  // draft during setup
  await drv.waitForSelector("#confirm", { timeout: 60000 });
  const setupWhileDrafting = (await st()).phase === "setup";
  if (ST.build) await stepTo('[data-id="units"]', ST.build);
  if (ST.side) { await drv.click(`[data-ins="${ST.side}"]`); await stepTo('[data-id="insAmt"]', ST.stake); }
  if (ST.hedge) { await drv.click(`[data-hedge="${ST.hedge}"]`); await stepTo('[data-id="hedgeLock"]', ST.deposit); if (!(await drv.$('details[data-k="h"][open]'))) await drv.click('details[data-k="h"] summary'); await stepTo('[data-id="hedgeSize"]', ST.size); } // lock first: exposure is capped at 4.9 × lock
  await shot("1-plan"); await audit("plan");
  console.log("drafted during setup:", setupWhileDrafting, "| button:", await drv.textContent("#confirm"));
  await drv.click("#confirm"); act("confirm plan", { duringSetup: setupWhileDrafting });
  if (ST.build || ST.side || ST.hedge) await runDone("plan");
  await shot("2-planned"); await audit("planned");

  const tool = async t => { if (!(await drv.$(`.tools button[data-tool="${t}"].on`))) await drv.click(`.tools button[data-tool="${t}"]`); await drv.waitForTimeout(300); };
  if (ST.react) {
    while ((await st()).ticks.length < 2) await wait(2000);
    const s = await st(), nm = s.outlook.days[2].high; // the public outlook's 95 % high for day 3 (no future path is sent)
    const want = Math.max(0, Math.ceil((nm - s.city.capacity) / 0.05 - 1e-9));
    const n = Math.min(want, Math.floor(s.treasury.available * 0.6 / s.city.unitCost), 20);
    console.log("after day 2: next day up to", nm, "grid", s.city.capacity, "-> build", n, "| card:", await drv.$eval("#sheet", e => e.innerText.split("\n")[0]).catch(() => ""));
    if (n > 0) { await tool("build"); await stepTo('[data-id="buildN"]', n); await drv.click('[data-go="build"]'); act(`build ${n} after day 2`); await runDone(`build ${n}`); }
  }
  if (ST.trim && ST.hedge) {
    while ((await st()).ticks.length < 4) await wait(2000);
    await tool("hedge"); await stepTo('[data-id="hSize"]', ST.trim); // after day 1 the hedge panel only reduces or closes
    await drv.click('[data-go="hedge"]'); act(`reduce hedge by ${ST.trim} after day 4`); await runDone("trim hedge");
  }
  while ((await st()).ticks.length < 4) await wait(2000);
  await shot("3-season"); await audit("season");
  // settlement: the season closes when its market does (with day 8); refund-path seasons close at the last reveal
  while (!["settlement", "reported"].includes((await st()).phase)) await wait(1500);
  await drv.waitForSelector("#settleGo", { timeout: 60000 });
  const s0 = await st(); console.log("build refused after season:", s0.city.seasonOver);
  await shot("4-settle"); await audit("settle");
  await drv.click("#settleGo"); act("settle"); await runDone("settle");
  await drv.waitForFunction(() => document.querySelector("#again"), null, { timeout: 60000 }); await drv.waitForTimeout(1500);
  await shot("5-report"); await audit("report");
  const s = await st();
  console.log(JSON.stringify({ scenario: s.scenarioHidden, event: s.event, treasury: s.treasury, units: s.city.units, repairsWithoutUnits: s.repairsWithoutUnits,
    report: s.report && { blackoutTicks: s.report.blackoutTicks, repairCost: s.report.repairCost, repairPaid: s.report.repairPaid, survived: s.report.survived, available: s.report.available } }));
  fs.writeFileSync(`${OUT}/actions.json`, JSON.stringify({ strategy: ST, drive: PHONE ? "phone" : "desktop", world: s.accounts && s.accounts.world, actions }, null, 2));
  console.log("detached-button retries:", detachedRetries); console.log("errors:", JSON.stringify(errs)); await b.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error("PLAYTEST FAILED", e); console.error("page errors:", JSON.stringify(errs)); process.exit(2); });
