// Captures the running product at every phase of a season, at several widths, for UX review.
// It only watches: another driver (scripts/playtest.js or a person) must play the season.
// Usage: node scripts/capture-phases.js <outDir>   (WK_PLAY_URL, WK_CAPTURE_COOKIE optional)
const { chromium } = require("playwright"); const fs = require("fs");
const OUT = process.argv[2] || "phase-shots"; fs.mkdirSync(OUT, { recursive: true });
const URL = process.env.WK_PLAY_URL || "http://127.0.0.1:5180/";
const WIDTHS = [320, 390, 768, 1280, 1440];
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ ignoreHTTPSErrors: true });
  if (process.env.WK_CAPTURE_COOKIE) { const [name, value] = process.env.WK_CAPTURE_COOKIE.split("="); await ctx.addCookies([{ name, value, url: URL }]); }
  const pages = {}; for (const w of WIDTHS) { const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: w < 800 ? 844 : 900 }); await p.goto(URL); pages[w] = p; }
  const api = async () => { try { return await (await pages[1440].evaluate(async () => { const r = await fetch("api/state", { headers: { "x-wk": "1" } }); return r.json(); })); } catch (e) { return { phase: "unreachable" }; } };
  const seen = new Set(); let last = "";
  const key = s => s.phase === "season" ? (s.city && s.city.blackoutsSoFar > 0 && !seen.has("blackout") ? "blackout" : `season-day${s.ticks.length}`) : s.phase;
  const want = new Set(["none", "setup", "pre-season", "season-day1", "blackout", "season-day6", "awaiting-resolution", "settlement", "reported"]);
  const t0 = Date.now();
  while (Date.now() - t0 < 30 * 60 * 1000) {
    const s = await api(); const k = key(s);
    if (k !== last && want.has(k) && !seen.has(k)) {
      seen.add(k); await wait(2500);
      for (const w of WIDTHS) { await pages[w].screenshot({ path: `${OUT}/${String(seen.size).padStart(2, "0")}-${k}-${w}.png`, fullPage: true });
        await pages[w].screenshot({ path: `${OUT}/${String(seen.size).padStart(2, "0")}-${k}-${w}-fold.png` }); }
      console.log("captured", k);
    }
    last = k; if (k === "reported" && seen.has("reported")) break; await wait(1000);
  }
  await b.close();
})();
