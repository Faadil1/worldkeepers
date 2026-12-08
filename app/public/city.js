// Halden, drawn as a small axonometric town. The city shows only real state from the chain read model
// (see app.js `cityModel`): grid units built (wind turbines in the works' field), the served share of the last
// revealed day, the insurance position (the pennant on the weather hill), the hedge position (the board on
// the exchange), the repairs paid (scaffolding) and whether the last day crossed the heat line.
// Halden is ONE load in the engine: where part of the town is drawn dark, the dark share equals the unserved
// share of that day's demand, and the side farthest from the works goes dark first. No district data exists
// and none is invented.
"use strict";
const City = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const el = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const TW = 56, TH = 28, NX = 20, NY = 16, FLOOR = 11;
  const iso = (x, y, z = 0) => [(x - y) * TW / 2, (x + y) * TH / 2 - z];
  const P = pts => pts.map(p => p.map(v => v.toFixed(1)).join(",")).join(" ");
  const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(Math.min(255, v * f))); return "#" + c.map(v => v.toString(16).padStart(2, "0")).join(""); };
  const WALLS = ["#efe3c8", "#e9c9b2", "#d4dcbc", "#cbd8dc", "#ecd59f", "#e4d8ea"], ROOFS = ["#c0694e", "#5f6b73", "#4f7f7a", "#a8573f", "#7a6a5c"];

  // ---- the town plan (hand-tuned rules, deterministic)
  function plan() {
    let s = 20261208; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const river = x => 1.6 + 0.62 * x + 1.1 * Math.sin(x * 0.55);            // river centre line (tile y for a tile x)
    const isRiver = (x, y) => Math.abs(y + 0.5 - river(x + 0.5)) < 0.85;
    const roadRow = { 7: [3, 19], 12: [4, 17], 3: [6, 16] }, roadCol = { 10: [1, 15], 5: [2, 13], 15: [3, 14] };
    const isRoad = (x, y) => (roadRow[y] && x >= roadRow[y][0] && x <= roadRow[y][1]) || (roadCol[x] && y >= roadCol[x][0] && y <= roadCol[x][1]);
    const works = { x: 0, y: 5, w: 3, d: 2 }, field = [], mast = { x: 12.5, y: 0.6 }, exchange = { x: 11, y: 8 };
    for (let i = 0; i < 10; i++) field.push({ x: 0.6 + (i % 5) * 0.95, y: 8.4 + Math.floor(i / 5) * 1.3 + (i % 2) * 0.25 });
    const tiles = [], lots = [], trees = [];
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const water = isRiver(x, y), road = isRoad(x, y), d = Math.hypot((x - 11) / 1.25, y - 8);
      let kind = water ? (road ? "bridge" : "water") : road ? "road" : d < 7.6 ? "lot" : d < 9.5 ? "green" : "field";
      if (x >= works.x && x < works.x + works.w && y >= works.y && y < works.y + works.d) kind = "works";
      if (x <= 4 && y >= 8 && y <= 10) kind = kind === "water" ? kind : "yard";
      if (Math.hypot(x - mast.x, y - mast.y) < 1.6 && !water) kind = "hill";
      if (x === exchange.x && y === exchange.y) kind = "exchange";
      tiles.push({ x, y, kind, v: r() });
      if (kind === "lot") {
        if (r() < 0.1) { trees.push({ x: x + 0.5, y: y + 0.5, k: 2 }); continue; }
        const floors = d < 2.6 ? 3 + Math.floor(r() * 4) : d < 4.8 ? 2 + Math.floor(r() * 2) : 1 + Math.floor(r() * 2);
        const gable = d > 3.2 && r() < 0.75, split = !gable ? false : r() < 0.5;
        const wall = WALLS[Math.floor(r() * WALLS.length)], roof = ROOFS[Math.floor(r() * ROOFS.length)];
        if (split) { lots.push({ x: x + 0.08, y: y + 0.1, w: 0.4, d: 0.8, floors, gable, wall, roof, dist: 0 }); lots.push({ x: x + 0.54, y: y + 0.1, w: 0.4, d: 0.8, floors: Math.max(1, floors - (r() < 0.5 ? 1 : 0)), gable, wall: WALLS[Math.floor(r() * WALLS.length)], roof, dist: 0 }); }
        else lots.push({ x: x + 0.12, y: y + 0.12, w: 0.76, d: 0.76, floors, gable, wall, roof, dist: 0, tank: floors >= 5 && r() < 0.5 });
      } else if (kind === "green" && r() < 0.55) trees.push({ x: x + 0.2 + r() * 0.6, y: y + 0.2 + r() * 0.6, k: 1 + Math.floor(r() * 2) });
      else if (kind === "field" && r() < 0.12) trees.push({ x: x + 0.5, y: y + 0.5, k: 1 });
    }
    lots.forEach(b => b.dist = Math.hypot(b.x + b.w / 2 - (works.x + 1.5), b.y + b.d / 2 - (works.y + 1)));
    lots.sort((a, b) => a.dist - b.dist);                                    // nearest the works first
    return { tiles, lots, trees, works, field, mast, exchange, river };
  }

  function mount(svg) {
    const T = plan();
    // frame: the whole valley on wide screens. On portrait screens the town is shown larger and can be dragged
    // sideways and up/down (the valley is wider than a phone), starting on the works and the exchange.
    const B = { x0: -470, x1: 580, y0: -120, y1: 540 }; let pan = null, vw = 1050, vh = 640, cx = 60, cy = 200;
    const setVB = () => { if (!pan) return; cx = Math.min(B.x1 - vw / 2, Math.max(B.x0 + vw / 2, cx)); cy = Math.min(B.y1 - vh / 2, Math.max(B.y0 + vh / 2, cy));
      svg.setAttribute("viewBox", `${(cx - vw / 2).toFixed(1)} ${(cy - vh / 2).toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`); svg.dispatchEvent(new Event("pan")); };
    const fit = () => { const r = svg.getBoundingClientRect(); if (!r.width || !r.height) return; const a = r.height / r.width;
      pan = a > 0.9; svg.classList.toggle("pannable", pan);
      if (pan) { vh = 680; vw = vh / a; setVB(); }
      else svg.setAttribute("viewBox", a > 0.6 ? "-340 -80 740 560" : "-470 -110 1050 640"); };
    let drag = null;
    svg.addEventListener("pointerdown", e => { if (pan) { drag = { x: e.clientX, y: e.clientY }; svg.setPointerCapture(e.pointerId); } });
    svg.addEventListener("pointermove", e => { if (!drag) return; const r = svg.getBoundingClientRect(), k = vw / r.width;
      cx -= (e.clientX - drag.x) * k; cy -= (e.clientY - drag.y) * k; drag = { x: e.clientX, y: e.clientY }; setVB(); });
    const end = () => { drag = null; }; svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
    fit(); if (window.ResizeObserver) new ResizeObserver(fit).observe(svg);
    svg.innerHTML = "";
    const L = n => el("g", { class: n }, svg);
    const groundL = L("ground"), objL = L("objects");
    // ground tiles
    for (const t of T.tiles) {
      const [a, b, c, d] = [iso(t.x, t.y), iso(t.x + 1, t.y), iso(t.x + 1, t.y + 1), iso(t.x, t.y + 1)];
      const cls = { water: "t-water", bridge: "t-water", road: "t-road", lot: "t-lot", green: t.v < 0.5 ? "t-green" : "t-green2", field: t.v < 0.33 ? "t-field" : t.v < 0.66 ? "t-field2" : "t-green2", works: "t-yard", yard: "t-yard", hill: "t-hill", exchange: "t-lot" }[t.kind];
      el("polygon", { points: P([a, b, c, d]), class: "t " + cls }, groundL);
      if (t.kind === "field" && t.v < 0.66) for (let k = 1; k < 4; k++) el("line", { x1: iso(t.x + k / 4, t.y)[0], y1: iso(t.x + k / 4, t.y)[1], x2: iso(t.x + k / 4, t.y + 1)[0], y2: iso(t.x + k / 4, t.y + 1)[1], class: "t-furrow" }, groundL);
    }
    // objects in depth order
    const items = [];
    const add = (depth, fn) => items.push({ depth, fn });
    // bridges
    for (const t of T.tiles.filter(q => q.kind === "bridge")) add(t.x + t.y + 0.5, g => {
      el("polygon", { points: P([iso(t.x - 0.05, t.y + 0.15, 4), iso(t.x + 1.05, t.y + 0.15, 4), iso(t.x + 1.05, t.y + 0.85, 4), iso(t.x - 0.05, t.y + 0.85, 4)]), class: "o-bridge" }, g);
      for (const yy of [0.15, 0.85]) el("polyline", { points: P([iso(t.x - 0.05, t.y + yy, 9), iso(t.x + 1.05, t.y + yy, 9)]), class: "o-rail" }, g);
    });
    // buildings
    const bld = T.lots.map((b, i) => { const o = { b, parts: null }; add(b.x + b.y + b.w + b.d - 0.2, g => { o.parts = building(g, b); }); return o; });
    // trees
    for (const t of T.trees) add(t.x + t.y, g => tree(g, t.x, t.y, t.k));
    // the works: hall, chimney, line out to town
    add(T.works.x + T.works.y + T.works.w + T.works.d, g => works(g, T.works));
    const turbines = T.field.map(f => { const o = {}; add(f.x + f.y + 0.3, g => { o.g = el("g", { class: "turbine off" }, g); turbine(o.g, f.x, f.y); }); return o; });
    add(T.mast.x + T.mast.y, g => { mastG = el("g", {}, g); mast(mastG, T.mast); });
    add(T.exchange.x + T.exchange.y + 1.6, g => { exG = el("g", {}, g); exchange(exG, T.exchange); });
    let mastG, exG, flag, board, boardTxt, wire;
    items.sort((a, b) => a.depth - b.depth).forEach(it => it.fn(objL));

    function building(g, b) {
      const h = b.floors * FLOOR, wall = b.wall, x = b.x, y = b.y, w = b.w, d = b.d;
      const left = el("polygon", { points: P([iso(x, y + d), iso(x + w, y + d), iso(x + w, y + d, h), iso(x, y + d, h)]), fill: wall, class: "o-face" }, g);
      const right = el("polygon", { points: P([iso(x + w, y), iso(x + w, y + d), iso(x + w, y + d, h), iso(x + w, y, h)]), fill: shade(wall, 0.82), class: "o-face" }, g);
      const wins = [];
      for (let f = 0; f < b.floors; f++) {
        const z0 = f * FLOOR + 3.5, z1 = z0 + 5;
        for (const u of w > 0.5 ? [0.28, 0.68] : [0.5]) { const cx = x + u * w, s = 0.07; wins.push(el("polygon", { points: P([iso(cx - s, y + d, z0), iso(cx + s, y + d, z0), iso(cx + s, y + d, z1), iso(cx - s, y + d, z1)]), class: "o-win" }, g)); }
        for (const u of d > 0.5 ? [0.3, 0.7] : [0.5]) { const cy = y + u * d, s = 0.07; wins.push(el("polygon", { points: P([iso(x + w, cy - s, z0), iso(x + w, cy + s, z0), iso(x + w, cy + s, z1), iso(x + w, cy - s, z1)]), class: "o-win" }, g)); }
      }
      let top;
      if (b.gable) {
        const rh = 9, roof = b.roof;
        el("polygon", { points: P([iso(x - 0.03, y, h), iso(x + w + 0.03, y, h), iso(x + w + 0.03, y + d / 2, h + rh), iso(x - 0.03, y + d / 2, h + rh)]), fill: shade(roof, 1.12) }, g);
        top = el("polygon", { points: P([iso(x - 0.03, y + d + 0.03, h), iso(x + w + 0.03, y + d + 0.03, h), iso(x + w + 0.03, y + d / 2, h + rh), iso(x - 0.03, y + d / 2, h + rh)]), fill: roof, class: "o-roof" }, g);
        el("polygon", { points: P([iso(x + w, y, h), iso(x + w, y + d, h), iso(x + w, y + d / 2, h + rh)]), fill: shade(wall, 0.82), class: "o-face" }, g);
      } else {
        top = el("polygon", { points: P([iso(x, y, h), iso(x + w, y, h), iso(x + w, y + d, h), iso(x, y + d, h)]), fill: shade(wall, 1.06), class: "o-top" }, g);
        el("polyline", { points: P([iso(x, y + d, h), iso(x + w, y + d, h), iso(x + w, y, h)]), class: "o-parapet" }, g);
        if (b.tank) { const cx = x + w * 0.6, cy = y + d * 0.4; el("polygon", { points: P([iso(cx, cy, h), iso(cx + 0.14, cy, h), iso(cx + 0.14, cy, h + 9), iso(cx, cy, h + 9)]), class: "o-tank" }, g); }
      }
      // scaffolding for repairs (shown once repairs are paid)
      const sc = el("g", { class: "o-scaffold", visibility: "hidden" }, g);
      for (let k = 0; k <= 3; k++) { const xx = x + (w * k) / 3; el("line", { x1: iso(xx, y + d + 0.06)[0], y1: iso(xx, y + d + 0.06)[1], x2: iso(xx, y + d + 0.06, h)[0], y2: iso(xx, y + d + 0.06, h)[1] }, sc); }
      for (let z = 0; z <= h; z += FLOOR) el("line", { x1: iso(x, y + d + 0.06, z)[0], y1: iso(x, y + d + 0.06, z)[1], x2: iso(x + w, y + d + 0.06, z)[0], y2: iso(x + w, y + d + 0.06, z)[1] }, sc);
      return { left, right, wins, sc, wall, top };
    }
    function tree(g, x, y, k) {
      for (let i = 0; i < k; i++) {
        const ox = x + (i ? 0.25 : 0), oy = y + (i ? -0.2 : 0), [tx, ty] = iso(ox, oy);
        el("line", { x1: tx, y1: ty, x2: tx, y2: ty - 8, class: "o-trunk" }, g);
        el("ellipse", { cx: tx, cy: ty - 14, rx: 9, ry: 8.5, class: "o-canopy" }, g);
        el("ellipse", { cx: tx - 2.5, cy: ty - 16.5, rx: 4.5, ry: 4, class: "o-canopy-hi" }, g);
      }
    }
    function works(g, wk) {
      const { x, y, w, d } = wk, h = 26;
      el("polygon", { points: P([iso(x, y + d), iso(x + w, y + d), iso(x + w, y + d, h), iso(x, y + d, h)]), class: "o-works-l" }, g);
      el("polygon", { points: P([iso(x + w, y), iso(x + w, y + d), iso(x + w, y + d, h), iso(x + w, y, h)]), class: "o-works-r" }, g);
      for (let k = 0; k < 3; k++) { const xx = x + k; // sawtooth roof
        el("polygon", { points: P([iso(xx, y, h), iso(xx + 1, y, h), iso(xx + 1, y + d, h), iso(xx, y + d, h)]), class: "o-works-top" }, g);
        el("polygon", { points: P([iso(xx + 0.55, y, h), iso(xx + 0.55, y + d, h), iso(xx + 0.55, y + d, h + 12), iso(xx + 0.55, y, h + 12)]), class: "o-works-saw" }, g);
        el("polygon", { points: P([iso(xx, y, h), iso(xx, y + d, h), iso(xx + 0.55, y + d, h + 12), iso(xx + 0.55, y, h + 12)]), class: "o-works-roof" }, g); }
      el("polygon", { points: P([iso(x + 0.3, y + d, 8), iso(x + w - 0.3, y + d, 8), iso(x + w - 0.3, y + d, 13), iso(x + 0.3, y + d, 13)]), class: "o-works-band" }, g);
      const cx = x + 0.4, cy = y + 0.4; // chimney
      el("polygon", { points: P([iso(cx, cy + 0.3, h), iso(cx + 0.3, cy + 0.3, h), iso(cx + 0.3, cy + 0.3, h + 52), iso(cx, cy + 0.3, h + 52)]), class: "o-chimney" }, g);
      el("polygon", { points: P([iso(cx + 0.3, cy, h), iso(cx + 0.3, cy + 0.3, h), iso(cx + 0.3, cy + 0.3, h + 52), iso(cx + 0.3, cy, h + 52)]), class: "o-chimney-r" }, g);
      el("polygon", { points: P([iso(cx, cy + 0.3, h + 40), iso(cx + 0.3, cy + 0.3, h + 40), iso(cx + 0.3, cy + 0.3, h + 45), iso(cx, cy + 0.3, h + 45)]), class: "o-chimney-band" }, g);
      // the line to town: pylons along the avenue; wires thicken with capacity
      const pts = [[3.4, 7.2], [5.2, 7.2], [7.4, 7.2]].map(([px, py]) => iso(px, py, 30));
      for (const [px, py] of [[3.4, 7.2], [5.2, 7.2], [7.4, 7.2]]) { const [a, b] = iso(px, py); el("line", { x1: a, y1: b, x2: a, y2: b - 32, class: "o-pole" }, g); el("line", { x1: a - 6, y1: b - 30, x2: a + 6, y2: b - 30, class: "o-pole" }, g); }
      const start = iso(x + w, y + 1.2, 22);
      wire = el("path", { d: `M${start[0]} ${start[1]} ` + pts.map((p, i) => { const q = i ? pts[i - 1] : start; return `Q${(q[0] + p[0]) / 2} ${(q[1] + p[1]) / 2 + 9} ${p[0]} ${p[1]}`; }).join(" "), class: "o-wire" }, g);
    }
    function turbine(g, x, y) {
      const [bx, by] = iso(x, y), hub = [bx, by - 44];
      el("ellipse", { cx: bx, cy: by, rx: 6, ry: 3, class: "o-pad" }, g);
      el("line", { x1: bx, y1: by, x2: hub[0], y2: hub[1], class: "o-tower" }, g);
      const rot = el("g", {}, g);
      for (let k = 0; k < 3; k++) { const a = (k * 120 - 90) * Math.PI / 180; el("line", { x1: hub[0], y1: hub[1], x2: hub[0] + 17 * Math.cos(a), y2: hub[1] + 17 * Math.sin(a), class: "o-blade" }, rot); }
      el("circle", { cx: hub[0], cy: hub[1], r: 2.4, class: "o-hub" }, g);
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) el("animateTransform", { attributeName: "transform", type: "rotate", from: `0 ${hub[0]} ${hub[1]}`, to: `360 ${hub[0]} ${hub[1]}`, dur: `${5 + (x * 7 % 3)}s`, repeatCount: "indefinite" }, rot);
    }
    function mast(g, m) {
      const [bx, by] = iso(m.x, m.y);
      el("ellipse", { cx: bx, cy: by + 2, rx: 46, ry: 18, class: "o-hill" }, g);
      el("polyline", { points: `${bx - 6},${by} ${bx},${by - 62} ${bx + 6},${by}`, class: "o-lattice" }, g);
      for (let k = 1; k < 5; k++) el("line", { x1: bx - 6 + k * 1.2, y1: by - k * 12, x2: bx + 6 - k * 1.2, y2: by - k * 12, class: "o-lattice" }, g);
      flag = el("path", { d: `M${bx} ${by - 62} l30 7 l-30 9 z`, class: "o-flag none" }, g);
    }
    function exchange(g, e) {
      const x = e.x + 0.06, y = e.y + 0.06, w = 0.88, d = 0.88, h = 30;
      el("polygon", { points: P([iso(x, y + d), iso(x + w, y + d), iso(x + w, y + d, h), iso(x, y + d, h)]), class: "o-ex-l" }, g);
      el("polygon", { points: P([iso(x + w, y), iso(x + w, y + d), iso(x + w, y + d, h), iso(x + w, y, h)]), class: "o-ex-r" }, g);
      for (let k = 1; k < 5; k++) { const xx = x + (w * k) / 5; el("line", { x1: iso(xx, y + d, 2)[0], y1: iso(xx, y + d, 2)[1], x2: iso(xx, y + d, h - 6)[0], y2: iso(xx, y + d, h - 6)[1], class: "o-column" }, g); }
      el("polygon", { points: P([iso(x - 0.05, y - 0.05, h), iso(x + w + 0.05, y - 0.05, h), iso(x + w + 0.05, y + d + 0.05, h), iso(x - 0.05, y + d + 0.05, h)]), class: "o-ex-top" }, g);
      const tx = x + 0.3, ty = y + 0.3, th = 34; // clock tower
      el("polygon", { points: P([iso(tx, ty + 0.3, h), iso(tx + 0.3, ty + 0.3, h), iso(tx + 0.3, ty + 0.3, h + th), iso(tx, ty + 0.3, h + th)]), class: "o-ex-l" }, g);
      el("polygon", { points: P([iso(tx + 0.3, ty, h), iso(tx + 0.3, ty + 0.3, h), iso(tx + 0.3, ty + 0.3, h + th), iso(tx + 0.3, ty, h + th)]), class: "o-ex-r" }, g);
      el("polygon", { points: P([iso(tx, ty, h + th), iso(tx + 0.3, ty, h + th), iso(tx + 0.3, ty + 0.3, h + th), iso(tx, ty + 0.3, h + th)]), class: "o-ex-cap" }, g);
      const c = iso(tx + 0.15, ty + 0.3, h + th - 10); el("circle", { cx: c[0], cy: c[1], r: 4, class: "o-clock" }, g);
      // the hedge board on the facade
      const bq = [iso(x + 0.12, y + d + 0.02, 9), iso(x + w - 0.12, y + d + 0.02, 9), iso(x + w - 0.12, y + d + 0.02, 22), iso(x + 0.12, y + d + 0.02, 22)];
      board = el("polygon", { points: P(bq), class: "o-board none" }, g);
      const m = iso(x + w / 2, y + d + 0.02, 15.5);
      boardTxt = el("path", { d: "", class: "o-board-arrow" }, g); boardTxt.dataset.cx = m[0]; boardTxt.dataset.cy = m[1];
    }

    let built = null;
    function draw(m) {
      svg.classList.toggle("heat", !!m.heat);
      const n = bld.length, dark = Math.round(n * (1 - m.litShare)), repaired = Math.round(n * (m.repairedShare || 0));
      bld.forEach((o, k) => {
        if (!o.parts) return;
        const isDark = k >= n - dark, isRep = !isDark && k >= n - repaired;
        o.parts.left.setAttribute("fill", isDark ? "#5d616b" : o.parts.wall);
        o.parts.right.setAttribute("fill", isDark ? "#4b4f58" : shade(o.parts.wall, 0.82));
        o.parts.wins.forEach(w => w.setAttribute("class", isDark ? "o-win off" : "o-win"));
        o.parts.sc.setAttribute("visibility", isRep ? "visible" : "hidden");
      });
      // units that just came online (a real build landed) rise once; the first draw marks nothing
      const fresh = (u) => built !== null && u >= built && u < m.units;
      turbines.forEach((t, u) => { if (t.g) t.g.setAttribute("class", "turbine " + (u < m.units ? "on" : u < m.units + m.draftUnits ? "draft" : "off") + (fresh(u) || (t.fresh && u < m.units) ? " fresh" : "")); if (fresh(u)) { t.fresh = true; setTimeout(() => { t.fresh = false; if (t.g) t.g.classList.remove("fresh"); }, 2400); } });
      if (built === null || m.units !== built) built = m.units;
      if (wire) wire.setAttribute("stroke-width", (0.9 + 0.3 * (m.units + m.draftUnits)).toFixed(1));
      if (flag) flag.setAttribute("class", "o-flag " + m.insurance);
      if (board) {
        board.setAttribute("class", "o-board " + (m.hedge === "none" ? "none" : m.hedgeDraft ? "draft" : m.hedge));
        const cx = Number(boardTxt.dataset.cx), cy = Number(boardTxt.dataset.cy);
        boardTxt.setAttribute("d", m.hedge === "long" ? `M${cx} ${cy + 5} v-10 M${cx - 5} ${cy} l5 -5 l5 5` : m.hedge === "short" ? `M${cx} ${cy - 5} v10 M${cx - 5} ${cy} l5 5 l5 -5` : `M${cx - 7} ${cy} h14`);
      }
    }
    const A = (x, y, z) => { const [a, b] = iso(x, y, z); return { x: a, y: b }; };
    return { draw, anchors: { works: A(T.works.x + 1.5, T.works.y + 1, 44), mast: A(T.mast.x, T.mast.y, 66), exchange: A(T.exchange.x + 0.5, T.exchange.y + 0.5, 70) } };
  }
  return { mount };
})();
