// Security and isolation checks for the hosted playtest mode (WK_HOSTED=1), run against a live server.
// It starts and stops its own server processes on loopback, with a self-signed certificate.
// Usage: node scripts/hosted-check.js <workdir>      (needs a local validator on WK_RPC, default :8899)
// Writes <workdir>/hosted-check.json and prints PASS/FAIL per check. Exit 0 only if all pass.
const { spawn, execFileSync } = require("child_process");
const fs = require("fs"); const path = require("path"); const crypto = require("crypto");
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // self-signed rehearsal certificate on 127.0.0.1 only
const WD = path.resolve(process.argv[2] || "hosted-check"); fs.mkdirSync(WD, { recursive: true });
const REPO = path.join(__dirname, ".."); const PORT = 5443, BASE = `https://127.0.0.1:${PORT}/`;
const results = []; const check = (id, ok, info) => { results.push({ id, pass: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${info ? JSON.stringify(info).slice(0, 220) : ""}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// --- fixtures: certificate, invites
if (!fs.existsSync(path.join(WD, "cert.pem"))) execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(WD, "key.pem"), "-out", path.join(WD, "cert.pem"), "-days", "3", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
const codes = { alpha: crypto.randomBytes(15).toString("base64url"), bravo: crypto.randomBytes(15).toString("base64url") };
fs.writeFileSync(path.join(WD, "invites.json"), JSON.stringify(Object.entries(codes).map(([id, c]) => ({ id, sha256: crypto.createHash("sha256").update(c).digest("hex") }))), { mode: 0o600 });
fs.writeFileSync(path.join(WD, "codes.private.json"), JSON.stringify(codes), { mode: 0o600 }); // used by the full-season driver; never committed
const baseEnv = { ...process.env, WK_HOSTED: "1", WK_PLAY_PORT: String(PORT), WK_BIND: "127.0.0.1", WK_TLS_CERT: path.join(WD, "cert.pem"), WK_TLS_KEY: path.join(WD, "key.pem"),
  WK_INVITES_FILE: path.join(WD, "invites.json"), WK_STATE_DIR: path.join(WD, "state"), WK_MAX_SEASONS: "1", WK_EXPIRES_AT: new Date(Date.now() + 6 * 3600e3).toISOString() };
delete baseEnv.WK_SCENARIO; delete baseEnv.WK_TEST_UNLAUNCHABLE;
function start(env = {}, log = "server.log") {
  const p = spawn("node", ["app/server.js"], { cwd: REPO, env: { ...baseEnv, ...env }, stdio: ["ignore", fs.openSync(path.join(WD, log), "a"), fs.openSync(path.join(WD, log), "a")] });
  return p;
}
async function up(port = PORT) { for (let i = 0; i < 40; i++) { try { const r = await fetch(`https://127.0.0.1:${port}/healthz`); if (r.ok) return true; } catch (e) {} await wait(250); } return false; }
const req = (p, { method = "GET", cookie, body, headers = {}, form } = {}) => fetch(BASE + p, { method, redirect: "manual",
  headers: { ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...headers },
  body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : form ? new URLSearchParams(form).toString() : undefined });
const login = async code => { const r = await req("login", { method: "POST", form: { code } }); const sc = r.headers.get("set-cookie") || ""; return { r, cookie: (sc.match(/wk_sid=[0-9a-f]+/) || [null])[0], sc }; };
const W = { "x-wk": "1" };

(async () => {
  // 0. refuses unsafe configuration
  for (const [label, env] of [["scenario_switch_refused", { WK_SCENARIO: "heatwave" }], ["season_seed_refused", { WK_SEASON_SEED: "00".repeat(32) }], ["test_mode_refused", { WK_TEST_UNLAUNCHABLE: "1" }], ["nonloopback_rpc_refused", { WK_RPC: "http://10.0.0.5:8899" }], ["expiry_required", { WK_EXPIRES_AT: "" }], ["public_bind_without_tls_refused", { WK_BIND: "0.0.0.0", WK_TLS_CERT: "", WK_TLS_KEY: "" }]]) {
    const p = start(env, "refuse.log"); const code = await new Promise(r => p.on("exit", r)); check(`CONFIG.${label}`, code === 2, { exit: code });
  }
  let srv = start(); check("BOOT.https_up", await up());
  // 1. unauthenticated access
  const h = await (await req("healthz")).json(); check("HEALTH.public_minimal", h.ok === true && Object.keys(h).sort().join() === "expiresAt,mode,ok,validator" && h.mode === "hosted", h);
  let r = await req(""); check("AUTH.root_redirects_to_login", r.status === 303 && r.headers.get("location") === "login", { status: r.status });
  for (const [m, p, b] of [["GET", "api/state"], ["POST", "api/new", {}], ["POST", "api/action", { type: "build", units: 1 }]]) { r = await req(p, { method: m, body: b, headers: W }); check(`AUTH.${m}_${p.replace("/", "_")}_rejected_without_session`, r.status === 401, { status: r.status }); }
  r = await req("api/state", { cookie: "wk_sid=" + "0".repeat(64) }); check("AUTH.forged_session_rejected", r.status === 401, { status: r.status });
  r = await req("login", { method: "POST", form: { code: "not-a-valid-code" } }); check("AUTH.bad_code_rejected", r.status === 401 && !(r.headers.get("set-cookie") || "").includes("wk_sid=") , { status: r.status });
  // 2. sign in two testers
  const A = await login(codes.alpha), B = await login(codes.bravo);
  check("AUTH.invite_login_ok", A.r.status === 303 && A.cookie && B.cookie, { a: A.r.status, b: B.r.status });
  check("AUTH.cookie_flags", /HttpOnly/.test(A.sc) && /Secure/.test(A.sc) && /SameSite=Strict/.test(A.sc), { setCookie: A.sc.replace(/wk_sid=[0-9a-f]+/, "wk_sid=…") });
  r = await req("", { cookie: A.cookie }); const hdr = k => r.headers.get(k) || "";
  check("HEADERS.security", r.status === 200 && hdr("content-security-policy").includes("default-src 'self'") && hdr("strict-transport-security") && hdr("x-content-type-options") === "nosniff" && hdr("x-frame-options") === "DENY", { csp: hdr("content-security-policy").slice(0, 60) });
  // 3. CSRF
  r = await req("api/new", { method: "POST", cookie: A.cookie, body: {} }); check("CSRF.missing_header_refused", r.status === 403, { status: r.status });
  r = await req("api/new", { method: "POST", cookie: A.cookie, body: {}, headers: { ...W, origin: "https://evil.example" } }); check("CSRF.foreign_origin_refused", r.status === 403, { status: r.status });
  // 4. ownership and isolation
  r = await req("api/new", { method: "POST", cookie: A.cookie, body: {}, headers: W }); check("SEASON.alpha_starts", r.status === 200, { status: r.status });
  r = await req("api/new", { method: "POST", cookie: A.cookie, body: {}, headers: W }); check("SEASON.alpha_cannot_start_second", r.status === 409, { status: r.status });
  let sb = await (await req("api/state", { cookie: B.cookie })).json(); check("ISOLATION.bravo_cannot_see_alpha_season", sb.phase === "none" && !sb.treasury && !sb.accounts, { phase: sb.phase });
  r = await req("api/action", { method: "POST", cookie: B.cookie, body: { type: "build", units: 1 }, headers: W }); check("ISOLATION.bravo_cannot_act_on_alpha_season", r.status === 409, { status: r.status, body: await r.json() });
  r = await req("api/new", { method: "POST", cookie: B.cookie, body: {}, headers: W }); const capBody = await r.json(); check("CAPACITY.second_tester_waits", r.status === 503 && /Try again/.test(capBody.error), capBody);
  // 5. wait for alpha's season to be playable, then validation
  let sa; for (let i = 0; i < 120; i++) { sa = await (await req("api/state", { cookie: A.cookie })).json(); if (sa.phase === "pre-season") break; await wait(2000); }
  check("SEASON.alpha_reaches_planning", sa.phase === "pre-season", { phase: sa.phase });
  check("SECRECY.no_future_path_in_state", !("forecast" in sa) && sa.family === null && !!sa.outlook && (sa.outlook.days || []).every(d => d.observed !== undefined || (d.low !== undefined && d.high !== undefined)), { keys: Object.keys(sa).length });
  check("SECRECY.sealed_season_not_in_state", sa.scenarioHidden === "hidden until the report" && sa.scenarioLabel === null && !JSON.stringify(sa).includes("scenarioName"), { scenarioHidden: sa.scenarioHidden });
  const bad = [["unknown_type", { type: "mint" }], ["stake_too_big", { type: "commit", side: "yes", amount: 1000 }], ["stake_string", { type: "commit", side: "yes", amount: "25" }], ["stake_fraction", { type: "commit", side: "yes", amount: 2.5 }],
    ["bad_side", { type: "commit", side: "maybe", amount: 5 }], ["units_negative", { type: "build", units: -3 }], ["perp_size_too_big", { type: "perp", dir: "long", units: 5000, collateral: 10 }]];
  for (const [l, b] of bad) { r = await req("api/action", { method: "POST", cookie: A.cookie, body: b, headers: W }); check(`VALIDATION.${l}`, r.status === 400, { status: r.status }); }
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: JSON.stringify({ type: "build", units: 1, pad: "x".repeat(6000) }), headers: W }); check("VALIDATION.oversized_body", r.status === 413, { status: r.status });
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: "{not json", headers: W }); check("VALIDATION.malformed_json", r.status === 400, { status: r.status });
  const after = await (await req("api/state", { cookie: A.cookie })).json(); check("VALIDATION.no_side_effects", after.treasury.available === sa.treasury.available && after.city.units === sa.city.units, { available: after.treasury.available });
  // a real refused transaction returns a plain message, not a stack trace
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: { type: "close" }, headers: W }); const ce = await r.json(); check("ERRORS.chain_error_sanitized", r.status === 422 && !/\bat \S+:\d+|Program \w|0x[0-9a-f]|\/\w|Error:/.test(ce.error), { status: r.status, ...ce });
  // 6. a second sign-in with the same invite replaces the first browser session
  const A2 = await login(codes.alpha); r = await req("api/state", { cookie: A.cookie }); const r2 = await req("api/state", { cookie: A2.cookie });
  check("AUTH.relogin_revokes_old_session", r.status === 401 && r2.status === 200, { old: r.status, fresh: r2.status });
  // 7. restart recovery: kill the server mid-season, restart, the tester is told and can start again
  srv.kill("SIGKILL"); await wait(1000); srv = start(); await up();
  const A3 = await login(codes.alpha); const si = await (await req("api/state", { cookie: A3.cookie })).json();
  check("RESTART.season_reported_interrupted", si.phase === "none" && si.interrupted && si.interrupted.world === sa.accounts.world, { phase: si.phase, interrupted: si.interrupted });
  r = await req("logout", { method: "POST", cookie: A3.cookie }); r = await req("api/state", { cookie: A3.cookie }); check("AUTH.logout_ends_session", r.status === 401, { status: r.status });
  // 8. login brute force is rate limited (last, because it blocks this IP for 10 minutes)
  let last; for (let i = 0; i < 10; i++) last = await req("login", { method: "POST", form: { code: "wrong-" + i + "-xxxxxxxx" } }); check("RATELIMIT.login_attempts", last.status === 429, { status: last.status });
  srv.kill("SIGTERM");
  // 9. expiry: a server whose playtest ends in 6 s answers 410 and exits by itself
  const ex = start({ WK_EXPIRES_AT: new Date(Date.now() + 6000).toISOString(), WK_STATE_DIR: path.join(WD, "state-exp") }, "expiry.log"); await up();
  const exited = new Promise(res => ex.on("exit", c => res(c))); await wait(6500);
  let st410 = null; try { st410 = (await req("healthz")).status; } catch (e) { st410 = "closed"; }
  const code = await Promise.race([exited, wait(4000).then(() => "still running")]);
  check("EXPIRY.gone_and_exits", (st410 === 410 || st410 === "closed") && code === 0, { status: st410, exit: code });
  if (code === "still running") ex.kill("SIGKILL");
  fs.writeFileSync(path.join(WD, "hosted-check.json"), JSON.stringify({ at: new Date().toISOString(), results }, null, 1));
  const failed = results.filter(x => !x.pass); console.log(`${results.length - failed.length}/${results.length} hosted checks passed`); process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error("HOSTED CHECK CRASHED", e); process.exit(2); });
