#!/usr/bin/env node
// Verifies the built static site with NO game server and NO validator: serves <dir> on loopback with a plain file server
// and drives it in Chromium, with every request to any other origin blocked (as if the game machine were offline).
//   node deploy/verify-static.js <dir> [<outdir for screenshots and results>]
// Checks: the start screen, the three lessons (frozen model), the Practice Challenge to its result, the recorded season to
// its end, the Live World card (linked or "offline"), no request to /api or /healthz, every asset 200, no console errors,
// axe-core WCAG 2.2 AA rules at phone and laptop sizes (if axe-core is installed), no horizontal overflow.
"use strict";
const http = require("http"), fs = require("fs"), path = require("path");
const DIR = path.resolve(process.argv[2] || ""), OUT = path.resolve(process.argv[3] || path.join(DIR, "..", "static-verify"));
if (!process.argv[2] || !fs.existsSync(path.join(DIR, "index.html"))) { console.error("usage: node deploy/verify-static.js <built site dir> [outdir]"); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { const p = decodeURIComponent(new URL(q.url, "http://x").pathname); const f = path.join(DIR, p === "/" ? "index.html" : p);
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end("not found"); }
  r.writeHead(200, { "content-type": TYPES[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f)); });
let AXE = null; try { AXE = fs.readFileSync(require.resolve("axe-core/axe.min.js", { paths: [process.cwd(), ...(process.env.AXE_DIR ? [process.env.AXE_DIR] : [])] }), "utf8"); } catch (e) {}
const results = []; const check = (id, ok, info) => { results.push({ id, pass: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${info !== undefined ? JSON.stringify(info).slice(0, 200) : ""}`); };

srv.listen(0, "127.0.0.1", async () => {
  const BASE = `http://127.0.0.1:${srv.address().port}/`; const { chromium } = require("playwright"); const b = await chromium.launch();
  const bad = [], apiCalls = [], errs = [];
  const page = async (w, h) => { const c = await b.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage();
    await c.route("**/*", r => { const u = r.request().url(); if (!u.startsWith(BASE)) { bad.push(u); return r.abort(); } if (/\/(api\/|healthz)/.test(u)) apiCalls.push(u); return r.continue(); });
    p.on("response", r => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
    p.on("pageerror", e => errs.push(String(e))); p.on("console", m => m.type() === "error" && errs.push(m.text())); return p; };
  const axe = async p => { if (!AXE) return null; await p.evaluate(AXE); return p.evaluate(async () => (await axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] })).violations.map(v => v.id)); };
  const overflow = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  const hasLive = !!JSON.parse(fs.readFileSync(path.join(DIR, "live.json"), "utf8")).url;
  for (const [w, h] of [[390, 844], [1366, 768]]) {
    const tag = `${w}x${h}`; let p = await page(w, h);
    await p.goto(BASE); await p.waitForTimeout(1500);
    check(`START.${tag}.practice_card`, await p.isVisible("#practiceGo"), {});
    const live = hasLive ? await p.getAttribute("#liveGo", "href") : await p.isVisible(".entry-card.off");
    check(`START.${tag}.live_world_card`, hasLive ? /^https:\/\//.test(live || "") : live === true, { live });
    check(`START.${tag}.labels_distinguish_kinds`, /Off-chain simulation/.test(await p.textContent("#sheet")) && /past live season/.test(await p.textContent("#sheet")) && /local Solana validator|Not online/.test(await p.textContent("#sheet")), {});
    check(`START.${tag}.no_overflow`, !(await overflow(p)));
    const ax = await axe(p); if (ax) check(`A11Y.${tag}.start`, ax.length === 0, ax);
    await p.screenshot({ path: path.join(OUT, `static-start-${tag}.png`) });
    // lessons from the frozen model
    await p.click(w < 600 ? "#learnGo" : "#learnBtn"); await p.waitForSelector("#learn:not([hidden])");
    const M = JSON.parse(fs.readFileSync(path.join(DIR, "model.json"), "utf8")), hot = Math.max(...M.outlook.days.map(d => d.high)).toFixed(2);
    check(`LEARN.${tag}.uses_frozen_model`, (await p.textContent("#learn")).includes(`${hot} GW`), { hottestDay: hot });
    const steps = []; for (let i = 0; i < 3; i++) { steps.push((await p.textContent("#learn h2")).trim().slice(0, 40)); const nx = await p.$("#learn .primary"); if (i < 2 && nx) { await nx.click(); await p.waitForTimeout(300); } }
    check(`LEARN.${tag}.three_lessons`, steps.length === 3 && /1 of 3/.test(steps[0]) && /3 of 3/.test(steps[2]), steps);
    await p.keyboard.press("Escape");
    // practice to its result
    await p.goto(BASE + "practice.html"); await p.waitForTimeout(1200);
    for (let i = 0; i < 6 && !(await p.$("#again")); i++) { const go = await p.$("#go") || await p.$("[data-close]"); if (go) { await go.click(); await p.waitForTimeout(500); } else break; }
    check(`PRACTICE.${tag}.played_to_result`, !!(await p.$("#again")), {});
    check(`PRACTICE.${tag}.no_overflow`, !(await overflow(p)));
    const axp = await axe(p); if (axp) check(`A11Y.${tag}.practice_result`, axp.length === 0, axp);
    await p.screenshot({ path: path.join(OUT, `static-practice-${tag}.png`) });
    // recorded season to its end
    await p.goto(BASE + "replay.html"); await p.waitForTimeout(1500);
    for (let i = 0; i < 12; i++) { const nx = await p.$("#next:not([disabled])"); if (!nx) break; await nx.click(); await p.waitForTimeout(250); }
    check(`REPLAY.${tag}.played_to_end`, !!(await p.$("#next[disabled]")), {});
    check(`REPLAY.${tag}.no_overflow`, !(await overflow(p)));
    const axr = await axe(p); if (axr) check(`A11Y.${tag}.replay_end`, axr.length === 0, axr);
    await p.screenshot({ path: path.join(OUT, `static-replay-${tag}.png`) });
    await p.context().close();
  }
  check("OFFLINE.no_game_server_calls", apiCalls.length === 0, apiCalls.slice(0, 3));
  check("OFFLINE.no_other_origins_and_no_missing_assets", bad.length === 0, bad.slice(0, 5));
  check("OFFLINE.no_console_errors", errs.length === 0, errs.slice(0, 3));
  const must = ["live.json", "index.html", "app.js", "city.js", "style.css", "practice.html", "practice.js", "replay.html", "replay.js", "replays/season-1.json", "model.json", "_headers", "SHA256SUMS"];
  check("PACKAGE.required_files", must.every(f => fs.existsSync(path.join(DIR, f))), must.filter(f => !fs.existsSync(path.join(DIR, f))));
  const files = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const q = path.join(d, e.name); if (e.isDirectory()) walk(q); else files.push(path.relative(DIR, q)); } })(DIR);
  check("PACKAGE.nothing_private", !files.some(f => /server|season\.js|login|evidence|\.pem|private|invite|keypair|\.env|seasons\.json/.test(f)), files.filter(f => /server|login|evidence|pem|private|invite|keypair|env/.test(f)));
  if (!AXE) console.log("note: axe-core not installed: accessibility scan skipped (set AXE_DIR to a folder containing node_modules/axe-core)");
  fs.writeFileSync(path.join(OUT, "static-verify.json"), JSON.stringify({ at: new Date().toISOString(), axe: !!AXE, results }, null, 1));
  const failed = results.filter(r => !r.pass); console.log(`${results.length - failed.length}/${results.length} static checks passed`);
  await b.close(); srv.close(); process.exit(failed.length ? 1 : 0);
});
