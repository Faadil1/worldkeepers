// Drives one season of the running local game through its browser UI, like a player would,
// and captures desktop (1360x1000) and phone (iPhone 13) screenshots at each stage.
// Usage: node scripts/playtest.js <outDir> [strategy-json]
//   strategy: { side: "yes"|"no"|null, stake, hedge: "long"|"short"|null, size, deposit, build, react }
// Requires Playwright (preinstalled in the dev container) and a server started with `node app/server.js`.
const { chromium, devices } = require("playwright");
const OUT = process.argv[2] || "playtest-out";
const ST = Object.assign({ side: "yes", stake: 25, hedge: "long", size: 40, deposit: 15, build: 3, react: true }, JSON.parse(process.argv[3] || "{}"));
const URL = process.env.WK_PLAY_URL || "http://127.0.0.1:5180/";
// Hosted mode: WK_PLAY_COOKIE="wk_sid=<value>" signs the driver in; several cookies may be given as "a=1; b=2"
// (e.g. a Cloudflare Access session cookie as well). See docs/DEPLOYMENT.md.
const COOKIE = process.env.WK_PLAY_COOKIE || "";
if (process.env.WK_INSECURE_TLS === "1") process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // self-signed rehearsal certificate only
const st = async () => { // retries transient server errors instead of crashing the driver
  for (let i = 0; ; i++) { try { const r = await fetch(URL + "api/state", { headers: COOKIE ? { cookie: COOKIE } : {} }); const j = await r.json(); if (r.ok && j.phase) return j; } catch (e) {}
    if (i > 40) throw new Error("state unavailable"); await new Promise(r => setTimeout(r, 1500)); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
require("fs").mkdirSync(OUT, { recursive: true });
const errs = [];

(async () => {
  const b = await chromium.launch();
  const dctx = await b.newContext({ viewport: { width: 1360, height: 1000 }, deviceScaleFactor: 1, ignoreHTTPSErrors: true });
  const pctx = await b.newContext({ ...devices["iPhone 13"], ignoreHTTPSErrors: true });
  if (COOKIE) for (const kv of COOKIE.split(/;\s*/).filter(Boolean)) { const i = kv.indexOf("="); for (const c of [dctx, pctx]) await c.addCookies([{ name: kv.slice(0, i), value: kv.slice(i + 1), url: URL }]); }
  const desk = await dctx.newPage(), phone = await pctx.newPage();
  // WK_DRIVE=phone plays the season on the phone viewport (dock tabs, dock action button); desktop then only watches.
  const PHONE = process.env.WK_DRIVE === "phone", drv = PHONE ? phone : desk, view = PHONE ? desk : phone, ACT = PHONE ? "#dockAct" : "#nowAct";
  for (const p of [desk, phone]) { p.on("pageerror", e => errs.push(String(e))); p.on("console", m => m.type() === "error" && errs.push(m.text())); }
  await desk.goto(URL); await phone.goto(URL); await desk.waitForTimeout(2500);
  // start a season from the page, as a player would, unless one is already being planned
  if (["none", "reported", "failed"].includes((await st()).phase)) {
    await desk.screenshot({ path: `${OUT}/0-start-desktop.png`, fullPage: true });
    for (const sel of ["#landingGo", "#replay", ACT]) if (await drv.isVisible(sel)) { await drv.click(sel); break; }
    console.log("start season");
  }
  await drv.waitForFunction(() => document.querySelector("#nowTitle").textContent.startsWith("Plan"), null, { timeout: 300000 });
  await drv.waitForTimeout(2000);
  const shot = async name => { await view.reload(); await view.waitForTimeout(2500);
    await desk.screenshot({ path: `${OUT}/${name}-desktop.png`, fullPage: true }); await phone.screenshot({ path: `${OUT}/${name}-phone.png`, fullPage: true }); };
  // on the phone, a tool's controls live behind its dock tab: open the tab first, as a player would
  const prep = async sel => { if (!PHONE) return;
    const t = await drv.evaluate(s => { const c = document.querySelector(s).closest(".tool-card"); return c && !c.classList.contains("active") ? c.dataset.tab : null; }, sel);
    if (t) { await drv.click(`.dtab[data-tab="${t}"]`); await drv.waitForTimeout(700); }
    await drv.evaluate(s => document.querySelector(s).scrollIntoView({ block: "center" }), sel); await drv.waitForTimeout(300); };
  const fill = async (sel, v) => { await prep(sel); await drv.fill(sel, v); };
  const select = async (sel, v) => { await prep(sel); await drv.selectOption(sel, v); };
  const click = async (sel, msg) => {
    await prep(sel);
    await drv.evaluate(() => { document.querySelector("#toast").hidden = true; });
    await drv.click(sel);
    await drv.waitForFunction(() => !document.querySelector("#toast").hidden, null, { timeout: 180000 });
    console.log(msg, "->", await drv.textContent("#toast")); await drv.waitForTimeout(1800);
  };
  // the visible text of every rendered element must never contain these
  const audit = async label => { for (const [n, p] of [["desktop", desk], ["phone", phone]]) {
    const t = await p.evaluate(() => document.body.innerText);
    for (const bad of ["NaN", "undefined", "Infinity", "[object"]) if (t.includes(bad)) { console.log(`AUDIT FAIL ${label}/${n}: "${bad}"`); errs.push(`${label}/${n}: ${bad}`); }
    const big = t.match(/[−-]\d{5,}/g); if (big) { console.log(`AUDIT FAIL ${label}/${n}: raw atom amounts ${big}`); errs.push(`${label}/${n}: ${big}`); }
  } };

  await shot("1-plan"); await audit("plan");
  if (ST.side) { await select("#evSide", ST.side); await fill("#evAmt", String(ST.stake)); await click("#evGo", `insurance ${ST.side} ${ST.stake}`); }
  if (ST.hedge) { await select("#pDir", ST.hedge); await fill("#pUnits", String(ST.size)); await fill("#pColl", String(ST.deposit)); await click("#pGo", `hedge ${ST.hedge} ${ST.size}/${ST.deposit}`); }
  if (ST.build) { await fill("#bUnits", String(ST.build)); await click("#bGo", `build ${ST.build}`); }
  await shot("2-planned"); await audit("planned");
  if (ST.react) {
    while ((await st()).ticks.length < 2) await wait(3000);
    const s = await st(), d = s.ticks.map(t => t.demand);
    const want = Math.max(0, Math.ceil((d[1] + (d[1] - d[0]) * 2 - s.city.capacity) / 0.05));
    const n = Math.min(want, Math.floor(s.treasury.available * 0.6 / s.city.unitCost));
    console.log("after day 2", d, "grid", s.city.capacity, "-> build", n);
    if (n > 0) { await fill("#bUnits", String(n)); await click("#bGo", `build ${n} after day 2`); }
  }
  while ((await st()).ticks.length < 4) await wait(3000);
  await shot("3-season"); await audit("season");
  while ((await st()).phase !== "settlement") await wait(4000);
  await drv.waitForTimeout(2500);
  if (!(await drv.isDisabled("#pClose"))) await click("#pClose", "close hedge");
  if (!(await drv.isDisabled("#pCollect"))) await click("#pCollect", "bring credits home");
  console.log("build refused after season:", await drv.isDisabled("#bGo"));
  await shot("4-settle"); await audit("settle");
  await drv.waitForFunction(a => { const b = document.querySelector(a); return !b.hidden && b.textContent.startsWith("Pay"); }, ACT, { timeout: 60000 });
  await click(ACT, "pay repairs and close");
  await drv.waitForSelector("#report:not([hidden])"); await drv.waitForTimeout(2500);
  await drv.evaluate(() => document.querySelector(".ref").open = true);
  await shot("5-report"); await audit("report");
  const s = await st();
  console.log(JSON.stringify({ scenario: s.scenarioHidden, event: s.event, treasury: s.treasury, units: s.city.units, repairsWithoutUnits: s.repairsWithoutUnits,
    report: s.report && { blackoutTicks: s.report.blackoutTicks, repairCost: s.report.repairCost, repairPaid: s.report.repairPaid, survived: s.report.survived, available: s.report.available } }));
  console.log("errors:", JSON.stringify(errs)); await b.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error("PLAYTEST FAILED", e); console.error("page errors:", JSON.stringify(errs)); process.exit(2); });
