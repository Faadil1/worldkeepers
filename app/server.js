// Worldkeepers local play server. Binds to 127.0.0.1 only and talks only to a local validator
// (the common guard refuses devnet and mainnet genesis hashes).
//   node app/server.js            -> http://127.0.0.1:5180
// Environment: WK_RPC (default http://127.0.0.1:8899), WK_PLAY_PORT, WK_TICK_SECS, WK_SCENARIO (testing: heatwave|mild|lateSurge).
const http = require("http");
const fs = require("fs");
const path = require("path");
const { Season } = require("./season");

const PORT = Number(process.env.WK_PLAY_PORT || 5180);
const PUB = path.join(__dirname, "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
const J = x => JSON.stringify(x, (k, v) => (typeof v === "bigint" ? v.toString() : v));

let season = null, booting = null;
async function newSeason() {
  season = new Season({ tickSecs: Number(process.env.WK_TICK_SECS || 30), scenario: process.env.WK_SCENARIO || undefined }); // WK_SCENARIO: testing only
  booting = season.setup().then(() => { season.run(); }).catch(e => { season.error = String(e.stack || e); season.phase = "failed"; });
  return season;
}

const ACTIONS = {
  commit: (s, b) => s.commitEvent(b.side === "yes", b.amount),
  // bump the action counter once more when a perp action completes (see keeperTick)
  perp: (s, b) => s.openPerp(b.dir, b.units, b.collateral).finally(() => { s.playerActs++; }),
  close: s => s.closePerp().finally(() => { s.playerActs++; }),
  collect: s => s.collectPerp(),
  build: (s, b) => s.build(b.units),
  report: s => s.report(),
};

function body(req) { return new Promise((res, rej) => { let d = ""; req.on("data", c => { d += c; if (d.length > 1e4) rej(new Error("too large")); }); req.on("end", () => { try { res(d ? JSON.parse(d) : {}); } catch (e) { rej(e); } }); }); }

http.createServer(async (req, res) => {
  const send = (code, obj, type = "application/json") => { res.writeHead(code, { "content-type": type, "cache-control": "no-store" }); res.end(type === "application/json" ? J(obj) : obj); };
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/api/state") {
      if (!season) return send(200, { phase: "none" });
      if (season.phase === "setup" || season.phase === "failed") return send(200, { phase: season.phase, log: season.log.slice(-20), error: season.error });
      return send(200, await season.view());
    }
    if (url.pathname === "/api/new" && req.method === "POST") {
      if (season && !["reported", "failed"].includes(season.phase)) return send(409, { error: "A season is already in progress." });
      await newSeason(); return send(200, { ok: true });
    }
    if (url.pathname === "/api/action" && req.method === "POST") {
      const b = await body(req);
      const fn = ACTIONS[b.type];
      if (!season || !fn) return send(400, { error: "Unknown action." });
      try { await fn(season, b); return send(200, { ok: true }); } catch (e) { return send(422, { error: String(e.message || e).slice(0, 300) }); }
    }
    const f = path.join(PUB, url.pathname === "/" ? "index.html" : path.normalize(url.pathname).replace(/^([/\\])+/, ""));
    if (!f.startsWith(PUB) || !fs.existsSync(f)) return send(404, "not found", "text/plain");
    return send(200, fs.readFileSync(f), TYPES[path.extname(f)] || "application/octet-stream");
  } catch (e) { send(500, { error: String(e.message || e) }); }
}).listen(PORT, "127.0.0.1", () => console.log(`Worldkeepers play server on http://127.0.0.1:${PORT}`));
