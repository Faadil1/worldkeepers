// Halden, drawn. The city shows only real state from the chain read model (see app.js `cityModel`):
// grid units built (and when), the served share of the last revealed day, the insurance position,
// the hedge position and the repairs paid. Halden is ONE load in the engine: where part of the city is
// drawn dark, the dark share equals the unserved share of that day's demand (the far side from the
// works is drawn dark first). No district data exists and none is invented.
"use strict";
const City = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const el = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const W = 1200, H = 800;

  // deterministic layout: superblocks between main roads, varied footprints, parks, a river
  function layout(seed) {
    let s = seed; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const OX = 250, OY = 110, CW = 880, CH = 600;
    const riverY = x => OY + CH * (0.66 + 0.09 * Math.sin(((x - OX) / CW) * 5.2 + 0.4));
    const xs = [0, 0.14, 0.3, 0.43, 0.57, 0.71, 0.85, 1].map(v => OX + v * CW), ys = [0, 0.22, 0.44, 0.84, 1].map(v => OY + v * CH);
    const inTown = (x, y) => Math.hypot((x - OX) / CW - 0.52, ((y - OY) / CH - 0.5) * 1.25) < 0.5;
    const blocks = [], parks = [];
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
      const x0 = xs[i] + 9, x1 = xs[i + 1] - 9, y0 = ys[j] + 9, y1 = ys[j + 1] - 9;
      if (r() < 0.1) { const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2; if (inTown(cx, cy) && Math.abs(cy - riverY(cx)) > 40) parks.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 }); continue; }
      for (let y = y0; y < y1 - 16;) {
        const bh = Math.min(y1 - y, 22 + r() * 28);
        for (let x = x0; x < x1 - 14;) {
          const bw = Math.min(x1 - x, 18 + r() * (r() < 0.15 ? 64 : 32)), cx = x + bw / 2, cy = y + bh / 2;
          if (inTown(cx, cy) && Math.abs(cy - riverY(cx)) > 26 && bw > 12 && bh > 12 && r() > 0.06) blocks.push({ x, y, w: bw - 4, h: bh - 4, civic: bw > 66, lamps: 1 + Math.floor(r() * 2) });
          x += bw;
        }
        y += bh;
      }
    }
    const works = { x: 120, y: 420 };
    const d = b => Math.hypot(b.x + b.w / 2 - works.x, b.y + b.h / 2 - works.y);
    blocks.sort((a, b) => d(a) - d(b));
    return { blocks, parks, xs, ys, riverY, works, mast: { x: 640, y: 92 }, exchange: { x: xs[3] + 40, y: ys[1] + 70 }, OX, OY, CW, CH };
  }

  function mount(svg) {
    const L = layout(11);
    svg.setAttribute("viewBox", "50 40 1110 740");
    svg.innerHTML = "";
    const g = n => el("g", { class: n }, svg);
    const ground = g("ground"), town = g("town"), works = g("works"), marks = g("marks");
    el("rect", { x: -600, y: -600, width: W + 1200, height: H + 1200, class: "c-ground" }, ground);
    const rv = Array.from({ length: 70 }, (_, i) => { const x = -400 + i * 30; return `${i ? "L" : "M"}${x} ${L.riverY(x)}`; }).join(" ");
    el("path", { d: rv, class: "c-river" }, ground);
    L.parks.forEach(q => el("rect", { x: q.x, y: q.y, width: q.w, height: q.h, class: "c-park" }, ground));
    L.xs.forEach(x => el("line", { x1: x, x2: x, y1: L.OY - 50, y2: L.OY + L.CH + 50, class: "c-road" }, ground));
    L.ys.forEach(y => el("line", { x1: L.works.x, x2: L.OX + L.CW + 50, y1: y, y2: y, class: "c-road" }, ground));
    const feeder = el("line", { x1: L.works.x + 46, y1: L.works.y, x2: L.xs[1], y2: L.works.y, class: "c-feeder" }, ground);
    const bl = L.blocks.map(b => {
      const gg = el("g", {}, town);
      const body = el("rect", { x: b.x, y: b.y, width: b.w, height: b.h, class: b.civic ? "c-bld civic" : "c-bld" }, gg);
      const lamps = []; for (let q = 0; q < b.lamps && 6 + q * 11 + 6 < b.w; q++) lamps.push(el("rect", { x: b.x + 5 + q * 11, y: b.y + 5, width: 6, height: 6, class: "c-lamp" }, gg));
      return { gg, body, lamps, b };
    });
    // the works, its unit pads (up to 10 units: the budget buys at most 10 at index 1.0) and day labels
    el("rect", { x: L.works.x - 46, y: L.works.y - 46, width: 92, height: 92, class: "c-works" }, works);
    el("rect", { x: L.works.x - 26, y: L.works.y - 9, width: 52, height: 18, class: "c-lamp" }, works);
    const pads = Array.from({ length: 10 }, (_, u) => {
      const x = L.works.x - 52 + (u % 5) * 26, y = L.works.y + 76 + Math.floor(u / 5) * 28;
      return { ring: el("circle", { cx: x, cy: y, r: 10, class: "c-pad" }, works), core: el("circle", { cx: x, cy: y, r: 4, class: "c-padcore" }, works), x, y };
    });
    // weather mast (insurance) and exchange (hedge)
    const mastG = el("g", {}, works);
    el("line", { x1: L.mast.x, y1: L.mast.y + 34, x2: L.mast.x, y2: L.mast.y - 12, class: "c-mast" }, mastG);
    const flag = el("path", { d: `M${L.mast.x} ${L.mast.y - 12} l30 8 l-30 8 z`, class: "c-flag none" }, mastG);
    const exG = el("g", {}, works);
    el("rect", { x: L.exchange.x - 24, y: L.exchange.y - 24, width: 48, height: 48, class: "c-exchange" }, exG);
    const arrow = el("path", { d: "", class: "c-arrow" }, exG);

    function draw(m) {
      // town: lit share of the last revealed day; repair marks after the season is settled
      const n = bl.length, dark = Math.round(n * (1 - m.litShare)), repaired = Math.round(n * (m.repairedShare || 0));
      bl.forEach((o, k) => {
        const isDark = k >= n - dark, isRepaired = !isDark && k >= n - repaired;
        o.body.setAttribute("class", (o.b.civic ? "c-bld civic" : "c-bld") + (isDark ? " dark" : "") + (isRepaired ? " repaired" : ""));
        o.lamps.forEach(l => l.setAttribute("class", isDark ? "c-lamp off" : "c-lamp"));
      });
      feeder.setAttribute("stroke-width", 4 + 2.5 * (m.units + m.draftUnits));
      pads.forEach((p, u) => {
        const built = u < m.units, draft = !built && u < m.units + m.draftUnits;
        p.ring.setAttribute("class", "c-pad" + (built ? " built" : draft ? " draft" : ""));
        p.core.setAttribute("class", "c-padcore" + (built ? " on" : ""));
      });
      flag.setAttribute("class", "c-flag " + m.insurance);
      const ex = L.exchange;
      arrow.setAttribute("d", m.hedge === "long" ? `M${ex.x - 14} ${ex.y + 10} l10 -8 l8 5 l12 -16` : m.hedge === "short" ? `M${ex.x - 14} ${ex.y - 10} l10 8 l8 -5 l12 16` : `M${ex.x - 14} ${ex.y} h28`);
      arrow.setAttribute("class", "c-arrow " + (m.hedgeDraft ? "draft" : m.hedge === "none" ? "idle" : ""));
    }
    return { draw, anchors: { works: { x: L.works.x, y: L.works.y - 46 }, mast: { x: L.mast.x + 30, y: L.mast.y }, exchange: { x: L.exchange.x, y: L.exchange.y - 24 } }, size: { W, H } };
  }
  return { mount };
})();
