// Worldkeepers play server.
//
// LOCAL MODE (default): one player on this machine. Binds to 127.0.0.1, no sign-in.
//   node app/server.js                         -> http://127.0.0.1:5180
//   Testing only: WK_SCENARIO=heatwave|mild|lateSurge (forces the climate family), WK_SEASON_SEED=<64 hex> (reproducible
//   draw), WK_TEST_UNLAUNCHABLE=1, WK_TICK_SECS.
//
// HOSTED PLAYTEST MODE (WK_HOSTED=1): for invited testers behind HTTPS. See docs/DEPLOYMENT.md.
//   - sign-in with an invite code (codes stored only as SHA-256 hashes in WK_INVITES_FILE);
//   - one season per invite, owned by it; nobody else can read or act on it;
//   - at most WK_MAX_SEASONS seasons running at once (default 1), so testers never share a treasury;
//   - request validation, rate limits, generic error messages, security headers, CSRF checks;
//   - testing switches (WK_SCENARIO, WK_SEASON_SEED, WK_TEST_UNLAUNCHABLE) are refused;
//   - WK_EXPIRES_AT: after this time every request gets 410 and the process exits;
//   - GET /healthz (no sign-in) reports only whether the server and its validator answer;
//   - a server restart never resumes a season: the tester is told it was interrupted.
// In both modes the validator RPC must be local (the common guard refuses devnet and mainnet).
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Season } = require("./season");
const G = require("./worldgen");
// The published season model before any day is revealed: identical for every season and every player.
// `paths`: 2,000 whole-season demand paths drawn from the published model with its public seeds (the same draws the
// outlook uses), so the browser can estimate total repairs ahead. They are not the sealed season.
let MODEL = null; const publishedModel = () => (MODEL = MODEL || { model: G.VERSION, outlook: G.outlook([]), heatByDeadlinePrior: +G.priorYes().toFixed(3),
  paths: G.sample().slice(0, 2000).map(p => p.demand.slice(0, G.DAYS).map(d => Math.round(d * 1000) / 1000)) });

const HOSTED = process.env.WK_HOSTED === "1";
const PORT = Number(process.env.WK_PLAY_PORT || 5180);
const BIND = process.env.WK_BIND || "127.0.0.1";
const PUB = path.join(__dirname, "public");
const RPC = process.env.WK_RPC || "http://127.0.0.1:8899";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8" };
const J = x => JSON.stringify(x, (k, v) => (typeof v === "bigint" ? v.toString() : v));
const now = () => Date.now();
const log = (...a) => console.log(new Date().toISOString(), ...a);

// ------------------------------------------------------------------ configuration checks
const EXPIRES = process.env.WK_EXPIRES_AT ? Date.parse(process.env.WK_EXPIRES_AT) : null;
const TLS = process.env.WK_TLS_CERT && process.env.WK_TLS_KEY ? { cert: fs.readFileSync(process.env.WK_TLS_CERT), key: fs.readFileSync(process.env.WK_TLS_KEY) } : null;
const STATE_DIR = process.env.WK_STATE_DIR || path.join(__dirname, "..", ".wk-hosted");
const MAX_SEASONS = Math.max(1, Number(process.env.WK_MAX_SEASONS || 1));
let INVITES = [];
if (HOSTED) {
  const bad = [];
  if (process.env.WK_SCENARIO) bad.push("WK_SCENARIO is a testing switch and is refused in hosted mode");
  if (process.env.WK_SEASON_SEED) bad.push("WK_SEASON_SEED is a testing switch and is refused in hosted mode");
  if (process.env.WK_TEST_UNLAUNCHABLE) bad.push("WK_TEST_UNLAUNCHABLE is a testing switch and is refused in hosted mode");
  if (!process.env.WK_INVITES_FILE) bad.push("WK_INVITES_FILE is required");
  if (!EXPIRES || !(EXPIRES > now())) bad.push("WK_EXPIRES_AT must be a future ISO time");
  if (BIND !== "127.0.0.1" && !TLS) bad.push("binding beyond 127.0.0.1 requires WK_TLS_CERT and WK_TLS_KEY");
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(RPC)) bad.push("WK_RPC must be a loopback URL");
  if (bad.length) { console.error("Refusing to start:\n - " + bad.join("\n - ")); process.exit(2); }
  INVITES = JSON.parse(fs.readFileSync(process.env.WK_INVITES_FILE, "utf8")).filter(i => /^[a-z0-9-]{1,32}$/.test(i.id) && /^[0-9a-f]{64}$/.test(i.sha256));
  if (!INVITES.length) { console.error("Refusing to start: no valid invites"); process.exit(2); }
  fs.mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 });
}
const SECURE_COOKIE = HOSTED && (TLS || process.env.WK_BEHIND_HTTPS === "1");
// Behind a tunnel or proxy: the public host name a browser's Origin must match (CSRF check). Default: the request's Host header.
const PUBLIC_HOST = process.env.WK_PUBLIC_HOST || "";

// ------------------------------------------------------------------ seasons (one per owner)
const seasons = new Map(); // owner -> Season
const REG = path.join(STATE_DIR, "seasons.json");
let interrupted = {};
if (HOSTED && fs.existsSync(REG)) { // restart recovery: never resume, tell the owner
  try { for (const [o, r] of Object.entries(JSON.parse(fs.readFileSync(REG, "utf8")))) if (r.phase !== "reported") interrupted[o] = { world: r.world, startedAt: r.startedAt }; } catch (e) { log("registry unreadable, ignored"); }
  fs.writeFileSync(REG, "{}", { mode: 0o600 });
}
function saveRegistry() {
  if (!HOSTED) return;
  const o = {}; for (const [k, s] of seasons) o[k] = { phase: s.phase, world: s.world ? s.world.toBase58() : null, startedAt: s.startedAt };
  fs.writeFileSync(REG + ".tmp", JSON.stringify(o), { mode: 0o600 }); fs.renameSync(REG + ".tmp", REG);
}
const active = () => [...seasons.values()].filter(s => !["reported", "failed"].includes(s.phase)).length;
function newSeason(owner) {
  // FSS-05 timing (owner-approved, measured in design/fss-05/TIMING_FEASIBILITY.md): 80 s pre-season, 40 s days,
  // the event market ends with day 8, 30 s launch slack. Environment overrides are for testing.
  const opts = { tickSecs: Number(process.env.WK_TICK_SECS || 40), preSeasonSecs: Number(process.env.WK_PRESEASON_SECS || 80),
    alignMarket: process.env.WK_ALIGN_MARKET !== "0", launchSlackSecs: Number(process.env.WK_LAUNCH_SLACK_SECS || 30) };
  if (!HOSTED) { // testing only, local mode: force a climate family and/or a reproducible seed (64 hex chars)
    opts.family = process.env.WK_SCENARIO || undefined;
    if (process.env.WK_SEASON_SEED) opts.seed = Buffer.from(process.env.WK_SEASON_SEED, "hex");
  }
  const s = new Season(opts); s.startedAt = new Date().toISOString(); seasons.set(owner, s); delete interrupted[owner];
  s.setup().then(() => { saveRegistry(); s.run(); }).catch(e => { s.error = String(e.stack || e); s.phase = "failed"; log(`season ${owner} setup failed:`, s.error.split("\n")[0]); saveRegistry(); });
  saveRegistry(); return s;
}
if (HOSTED) setInterval(saveRegistry, 15000).unref();

// ------------------------------------------------------------------ actions with validation
const int = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const ACTIONS = {
  commit: { v: b => (["yes", "no"].includes(b.side) && int(b.amount, 1, 100) !== null) || "Stake must be a whole number from 1 to 100.", run: (s, b) => s.commitEvent(b.side === "yes", b.amount) },
  perp: { v: b => (["long", "short"].includes(b.dir) && int(b.units, 1, 200) !== null && int(b.collateral, 0, 100) !== null) || "Size must be 1–200 and deposit 0–100, in whole numbers.",
    run: (s, b) => s.openPerp(b.dir, b.units, b.collateral).finally(() => { s.playerActs++; }) },
  close: { v: () => true, run: s => s.closePerp().finally(() => { s.playerActs++; }) },
  collect: { v: () => true, run: s => s.collectPerp() },
  build: { v: b => int(b.units, 1, 20) !== null || "Build 1 to 20 units at a time.", run: (s, b) => s.build(b.units) },
  report: { v: () => true, run: s => s.report() },
};
// Errors from the chain are mapped to plain messages in hosted mode; details stay in the server log.
const SAFE = [[/insufficient|InsufficientCredit|exceeds/i, "Not enough credits for that."], [/window|closed|CommitClosed|too late|SeasonOver|after the last/i, "That is no longer possible at this point of the season."],
  [/already|AlreadySettled|Exists/i, "That has already been done."], [/position|flat|open/i, "That does not match your price protection's current state."]];
function safeError(e) { const m = String((e && e.message) || e); if (!HOSTED) return m.slice(0, 300); for (const [re, t] of SAFE) if (re.test(m)) return t; return "The transaction was refused. Nothing was charged."; }
function publicView(v) {
  if (!HOSTED) return v;
  if (v.error) v.error = "The season stopped because of a server error. Start a new season.";
  if (v.log) v.log = v.log.map(e => ({ ...e, text: e.kind === "error" ? "A transaction failed and will be retried." : e.text }));
  return v;
}

// ------------------------------------------------------------------ sign-in and rate limits (hosted)
const sessions = new Map(); // sid -> { owner, created, seen }
const SESSION_TTL = 12 * 3600e3;
const buckets = new Map();
function limited(key, max, perMs) { const t = now(), b = buckets.get(key) || { n: 0, t }; if (t - b.t > perMs) { b.n = 0; b.t = t; } b.n++; buckets.set(key, b); return b.n > max; }
setInterval(() => { const t = now(); for (const [k, b] of buckets) if (t - b.t > 3600e3) buckets.delete(k); for (const [k, s] of sessions) if (t - s.seen > SESSION_TTL) sessions.delete(k); }, 60e3).unref();
const cookies = req => Object.fromEntries((req.headers.cookie || "").split(";").map(c => c.trim().split("=")).filter(x => x.length === 2));
function whoIs(req) { if (!HOSTED) return "local"; const s = sessions.get(cookies(req).wk_sid || ""); if (!s) return null; s.seen = now(); return s.owner; }
function checkCode(code) {
  if (typeof code !== "string" || code.length < 8 || code.length > 80) return null;
  const h = crypto.createHash("sha256").update(code.trim()).digest();
  for (const i of INVITES) if (crypto.timingSafeEqual(h, Buffer.from(i.sha256, "hex"))) return i.id;
  return null;
}
function body(req, max = 4096) {
  return new Promise((res, rej) => { let d = ""; let over = false;
    req.on("data", c => { if (over) return; d += c; if (d.length > max) { over = true; d = ""; const e = new Error("too large"); e.tooLarge = true; rej(e); } }); // keep draining, answer 413
    req.on("end", () => { if (over) return; try { const ct = req.headers["content-type"] || ""; res(!d ? {} : ct.includes("application/x-www-form-urlencoded") ? Object.fromEntries(new URLSearchParams(d)) : JSON.parse(d)); } catch (e) { rej(e); } }); });
}
async function validatorUp() {
  try { const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"getHealth"}', signal: AbortSignal.timeout(3000) }); return (await r.json()).result === "ok"; } catch (e) { return false; }
}

// ------------------------------------------------------------------ HTTP
const LOGIN = fs.readFileSync(path.join(__dirname, "login.html"), "utf8");
async function handler(req, res) {
  const ip = (process.env.WK_BEHIND_HTTPS === "1" && String(req.headers["x-forwarded-for"] || "").split(",")[0].trim()) || req.socket.remoteAddress || "?";
  const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY",
    "content-security-policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
  if (TLS || SECURE_COOKIE) headers["strict-transport-security"] = "max-age=31536000";
  const send = (code, obj, type = "application/json", extra = {}) => { res.writeHead(code, { ...headers, "content-type": type, ...extra }); res.end(type === "application/json" ? J(obj) : obj); };
  try {
    const url = new URL(req.url, "http://localhost"), p = url.pathname;
    if (EXPIRES && now() > EXPIRES) { send(410, { error: "This playtest has ended." }); setTimeout(() => process.exit(0), 500); return; }
    if (p === "/healthz") return send(200, { ok: true, validator: (await validatorUp()) ? "ok" : "unreachable", mode: HOSTED ? "hosted" : "local", expiresAt: EXPIRES ? new Date(EXPIRES).toISOString() : null });

    if (HOSTED) {
      if (p === "/login" && req.method === "GET") return send(200, LOGIN, "text/html; charset=utf-8");
      if (p === "/login" && req.method === "POST") {
        if (limited("login:" + ip, 8, 10 * 60e3)) return send(429, LOGIN.replace("<!--MSG-->", "Too many attempts. Wait ten minutes."), "text/html; charset=utf-8");
        let b = {}; try { b = await body(req, 512); } catch (e) { return send(400, LOGIN.replace("<!--MSG-->", "Bad request."), "text/html; charset=utf-8"); }
        const owner = checkCode(b.code);
        if (!owner) { log(`login refused from ${ip}`); return send(401, LOGIN.replace("<!--MSG-->", "That invite code is not valid."), "text/html; charset=utf-8"); }
        for (const [k, s] of sessions) if (s.owner === owner) sessions.delete(k); // one browser per invite at a time
        const sid = crypto.randomBytes(32).toString("hex"); sessions.set(sid, { owner, created: now(), seen: now() });
        log(`login ok: ${owner}`);
        return send(303, "", "text/plain", { location: "./", "set-cookie": `wk_sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL / 1000}${SECURE_COOKIE ? "; Secure" : ""}` });
      }
      if (p === "/logout" && req.method === "POST") { sessions.delete(cookies(req).wk_sid || ""); return send(303, "", "text/plain", { location: "login", "set-cookie": "wk_sid=; Max-Age=0; Path=/" }); }
    }
    const owner = whoIs(req);
    if (p.startsWith("/api/")) {
      if (!owner) return send(401, { error: "Please sign in." });
      if (req.method === "POST") {
        if (req.headers["x-wk"] !== "1") return send(403, { error: "Refused." });
        const origin = req.headers.origin; if (HOSTED && origin) { let h = null; try { h = new URL(origin).host; } catch (e) {} if (h !== (PUBLIC_HOST || req.headers.host)) return send(403, { error: "Refused." }); }
        if (HOSTED && limited("act:" + owner, 40, 60e3)) return send(429, { error: "Too many requests. Wait a minute." });
      } else if (HOSTED && limited("read:" + owner, 240, 60e3)) return send(429, { error: "Too many requests. Wait a minute." });
      const season = seasons.get(owner);
      if (p === "/api/state" && req.method === "GET") {
        if (!season) return send(200, { phase: "none", interrupted: interrupted[owner] || null });
        if (season.phase === "setup" || season.phase === "failed") return send(200, publicView({ phase: season.phase, log: season.log.slice(-20), error: season.error }));
        return send(200, publicView(await season.view()));
      }
      if (p === "/api/model" && req.method === "GET") return send(200, publishedModel());
      if (p === "/api/new" && req.method === "POST") {
        if (season && !["reported", "failed"].includes(season.phase)) return send(409, { error: "Your season is still in progress." });
        if (active() >= MAX_SEASONS) return send(503, { error: "Another tester is playing a season right now. Try again in about 8 minutes." });
        newSeason(owner); log(`season started: ${owner}`); return send(200, { ok: true });
      }
      if (p === "/api/action" && req.method === "POST") {
        let b; try { b = await body(req); } catch (e) { return e.tooLarge ? send(413, { error: "Request too large." }) : send(400, { error: "Bad request." }); }
        const a = ACTIONS[b && b.type];
        if (!a) return send(400, { error: "Unknown action." });
        if (!season || ["setup", "failed"].includes(season.phase)) return send(409, { error: "There is no season to act on." });
        const ok = a.v(b); if (ok !== true) return send(400, { error: ok });
        // The reply lists the transactions this action landed, so the player sees each one with its signature.
        const t0 = Date.now();
        try { await season.actLock.run(() => a.run(season, b)); saveRegistry(); return send(200, { ok: true, txs: season.log.filter(e => e.t >= t0 && e.sig).map(e => ({ text: e.text, sig: e.sig })) }); } catch (e) { log(`action ${b.type} by ${owner} refused:`, String(e.message || e).split("\n")[0].slice(0, 300)); return send(422, { error: safeError(e) }); }
      }
      return send(404, { error: "Not found." });
    }
    if (HOSTED && !owner && (p === "/" || p === "/index.html")) return send(303, "", "text/plain", { location: "login" });
    if (req.method !== "GET") return send(405, { error: "Method not allowed." });
    const rel = p === "/" ? "index.html" : path.normalize(p).replace(/^([/\\])+/, "");
    const f = path.join(PUB, rel);
    if (!f.startsWith(PUB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(404, "not found", "text/plain");
    return send(200, fs.readFileSync(f), TYPES[path.extname(f)] || "application/octet-stream", rel.startsWith("fonts/") ? { "cache-control": "public, max-age=86400" } : {});
  } catch (e) { log("server error:", String(e && e.stack || e).split("\n")[0]); send(500, { error: HOSTED ? "Server error." : String(e.message || e) }); }
}
const server = TLS ? https.createServer(TLS, handler) : http.createServer(handler);
server.headersTimeout = 15000; server.requestTimeout = 30000;
server.listen(PORT, BIND, () => log(`Worldkeepers ${HOSTED ? "HOSTED PLAYTEST" : "local"} server on ${TLS ? "https" : "http"}://${BIND}:${PORT}${EXPIRES ? ` (expires ${new Date(EXPIRES).toISOString()})` : ""}`));
if (EXPIRES) setTimeout(() => { log("playtest expired; shutting down"); process.exit(0); }, Math.min(EXPIRES - now(), 2 ** 31 - 1)).unref();
