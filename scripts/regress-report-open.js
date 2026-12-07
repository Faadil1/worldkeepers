// Regression: the five-strategy <details class="ref"> must stay open across report re-renders (polls every 1.5 s).
// Usage: node scripts/regress-report-open.js <url> [override-app.js]   (override = serve an alternative app.js, e.g. the pre-fix version, to show the test discriminates)
const { chromium } = require("playwright"); const fs = require("fs");
(async () => {
  const [url, override] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1360, height: 900 } });
  const errs = []; p.on("pageerror", e => errs.push(String(e)));
  if (override) await p.route("**/app.js", r => r.fulfill({ contentType: "application/javascript", body: fs.readFileSync(override, "utf8") }));
  await p.goto(url); await p.waitForSelector("#report:not([hidden]) details.ref", { timeout: 30000 });
  await p.evaluate(() => { window.__renders = 0; new MutationObserver(() => window.__renders++).observe(document.getElementById("report"), { childList: true }); });
  await p.click("#report details.ref summary");
  const samples = [];
  for (let i = 0; i < 8; i++) { await p.waitForTimeout(1000); samples.push(await p.evaluate(() => ({ open: !!document.querySelector("#report details.ref")?.open, renders: window.__renders }))); }
  const renders = samples.at(-1).renders, allOpen = samples.every(s => s.open);
  console.log(JSON.stringify({ override: override || null, waitedSecs: 8, reportRerenders: renders, openAtEverySample: allOpen, samples: samples.map(s => +s.open).join(""), pageErrors: errs }));
  await b.close(); process.exit(renders >= 3 && allOpen && !errs.length ? 0 : 1);
})();
