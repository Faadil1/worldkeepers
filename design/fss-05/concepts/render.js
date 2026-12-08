// Renders the concept mocks to PNG. Usage: node render.js [a b c]
const { chromium } = require("playwright"); const path = require("path");
const F = { a: "a-lamplight.html", b: "b-almanac.html", c: "c-eight-days.html" };
(async () => {
  const b = await chromium.launch(); const which = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(F);
  for (const k of which) for (const s of ["plan", "day", "end"]) for (const [dev, vp] of [["desktop", { width: 1440, height: 900 }], ["phone", { width: 390, height: 844 }]]) {
    const p = await b.newPage({ viewport: vp, deviceScaleFactor: 1 }); const errs = [];
    p.on("pageerror", e => errs.push(String(e)));
    await p.goto("file://" + path.join(__dirname, F[k]) + "?s=" + s); await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(__dirname, "shots", `${k}-${s}-${dev}.png`) });
    if (errs.length) console.log(k, s, dev, errs); await p.close();
  }
  await b.close(); console.log("rendered", which.join(","));
})();
