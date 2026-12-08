// FSS-05 concept mocks: shared, real numbers only.
// Heat-wave scenario and engine constants as in app/season.js; the debrief matches the
// clean-clone season of 2026-12-07 (evidence/v0.4/fss-04/idl/clean-season/playtest-console.log).
// These mocks are static pictures of a proposed interface. Nothing here talks to a chain.
window.WK = {
  engine: { budget: 100, baseGW: 0.80, unitGW: 0.05, unitCost: 10, repairPerGW: 250, thresholdGW: 1.0, deadlineDay: 5, days: 8 },
  heatwave: { demand: [0.60, 0.80, 1.25, 0.90, 0.80, 0.70, 0.60, 0.50], index: [1.00, 1.05, 1.15, 1.25, 1.35, 1.40, 1.40, 1.40] },
  // the plan the mocks show (the same plan the scripted playtest uses)
  plan: { units: 3, insurance: 25, insuranceSide: "yes", hedgeSide: "long", hedgeSize: 40, hedgeCollateral: 15 },
  // "day" state: day 2 has just been revealed; day 3 onward are sealed
  dayState: { revealed: 2, available: 30.0, hedgePnl: 2.0, nextRevealIn: "0:31", unitCostNow: 10.5 },
  // final report of the measured clean-clone season
  end: { units: 4, infraSpent: 40.5, blackoutDays: [3], repairCost: 71.88, repairPaid: 71.88, withoutUnits: 160.63,
         insuranceIn: 25, insuranceBack: 50, hedgeIn: 15, hedgeBack: 30.83, creditsLeft: 28.46, survived: true },
  // reference strategies from the integrated test on this build (scripted players, not people)
  reference: [["Insurance + hedge", "fully repaired", 14.17], ["Hedge only", "99.80 of 100.63", -0.83], ["Insurance only", "95.00 of 100.63", -5.63],
              ["Neither", "80.00 of 100.63", -20.63], ["Bet against both", "30.20 of 100.63", -70.42]],
};
// Deterministic city layout shared by the concepts: superblocks between main roads, varied footprints,
// parks and a river. It presents ONE city-level load; the engine has no districts.
window.cityLayout = function (w, h, seed, plant) {
  let s = seed || 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const riverY = x => h * (0.64 + 0.10 * Math.sin((x / w) * 5.2 + 0.4));
  const xs = [0, 0.13, 0.29, 0.41, 0.56, 0.70, 0.84, 1].map(v => v * w), ys = [0, 0.22, 0.43, 0.80, 1].map(v => v * h);
  const inTown = (x, y) => Math.hypot((x / w - 0.52) * 1.0, (y / h - 0.5) * 1.25) < 0.5;
  const blocks = [], parks = [];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    const x0 = xs[i] + 9, x1 = xs[i + 1] - 9, y0 = ys[j] + 9, y1 = ys[j + 1] - 9;
    if (r() < 0.12) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; if (inTown(cx, cy) && Math.abs(cy - riverY(cx)) > 40) parks.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); continue; }
    for (let y = y0; y < y1 - 18;) {
      const bh = Math.min(y1 - y, 22 + r() * 30);
      for (let x = x0; x < x1 - 14;) {
        const bw = Math.min(x1 - x, 18 + r() * (r() < 0.15 ? 70 : 34));
        const cx = x + bw / 2, cy = y + bh / 2;
        if (inTown(cx, cy) && Math.abs(cy - riverY(cx)) > 26 && bw > 12 && bh > 12 && r() > 0.08)
          blocks.push({ x, y, w: bw - 4, h: bh - 4, tall: r(), civic: bw > 70 });
        x += bw;
      }
      y += bh;
    }
  }
  const P = plant || { x: 0, y: h / 2 }, dist = b => Math.hypot(b.x + b.w / 2 - P.x, b.y + b.h / 2 - P.y);
  blocks.sort((a, b) => dist(a) - dist(b));           // nearest the plant first: the far edge is drawn dark first
  return { blocks, parks, xs, ys, riverY };
};
// Fraction of the city's load not served on a day (city-level, as the engine computes it).
window.darkShare = (demand, capGW) => Math.max(0, demand - capGW) / demand;
