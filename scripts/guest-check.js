// Security, isolation and capacity checks for PUBLIC GUEST MODE (WK_PUBLIC_GUEST=1), run against live servers on loopback.
// It starts and stops its own server processes on 127.0.0.1 with a self-signed certificate (a rehearsal of the HTTPS that
// Cloudflare's edge provides), and plays the part of the trusted local proxy by sending cf-connecting-ip itself.
// Usage: node scripts/guest-check.js <workdir> [--long]   (needs a local validator on WK_RPC, default :8899)
//   --long  also lets one season run to settlement with its player gone, and checks it is closed on chain (about 8 min)
// Writes <workdir>/guest-check.json and prints PASS/FAIL per check. Exit 0 only if all pass.
const { spawn, execFileSync } = require("child_process");
const fs = require("fs"); const path = require("path");
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // self-signed rehearsal certificate on 127.0.0.1 only
const WD = path.resolve(process.argv[2] || "guest-check"); fs.mkdirSync(WD, { recursive: true });
const LONG = process.argv.includes("--long");
const REPO = path.join(__dirname, ".."); const PORT = 5444, ORIGIN = `https://127.0.0.1:${PORT}`, BASE = ORIGIN + "/";
const results = []; const check = (id, ok, info) => { results.push({ id, pass: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${info ? JSON.stringify(info).slice(0, 240) : ""}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const skipped = [];
// What was tested: the commit and the code that serves the public, so a launch gate can tell a pass belongs to this code.
const codeHash = require("./code-hash");
let commit = null; try { commit = require("child_process").execFileSync("git", ["rev-parse", "HEAD"], { cwd: path.join(__dirname, ".."), encoding: "utf8" }).trim(); } catch (e) {}

if (!fs.existsSync(path.join(WD, "cert.pem"))) execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(WD, "key.pem"), "-out", path.join(WD, "cert.pem"), "-days", "3", "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { stdio: "ignore" });
const baseEnv = { ...process.env, WK_PUBLIC_GUEST: "1", WK_PLAY_PORT: String(PORT), WK_BIND: "127.0.0.1", WK_TLS_CERT: path.join(WD, "cert.pem"), WK_TLS_KEY: path.join(WD, "key.pem"),
  WK_PUBLIC_HOST: `127.0.0.1:${PORT}`, WK_STATE_DIR: path.join(WD, "state"), WK_MAX_SEASONS: "1", WK_IDLE_SECS: "25", WK_EXPIRES_AT: new Date(Date.now() + 6 * 3600e3).toISOString() };
for (const k of ["WK_HOSTED", "WK_SCENARIO", "WK_SEASON_SEED", "WK_TEST_UNLAUNCHABLE", "WK_TICK_SECS", "WK_PRESEASON_SECS", "WK_ALIGN_MARKET", "WK_LAUNCH_SLACK_SECS", "WK_INVITES_FILE", "WK_BEHIND_HTTPS", "WK_MAX_SESSIONS", "WK_MAX_TOTAL_SEASONS"]) delete baseEnv[k];
const start = (env = {}, log = "server.log") => spawn("node", ["app/server.js"], { cwd: REPO, env: { ...baseEnv, ...env }, stdio: ["ignore", fs.openSync(path.join(WD, log), "a"), fs.openSync(path.join(WD, log), "a")] });
async function up() { for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + "healthz", { headers: { "cf-connecting-ip": "192.0.2.250" } }); if (r.ok) return true; } catch (e) {} await wait(250); } return false; }
const stop = p => new Promise(r => { if (p.exitCode !== null) return r(); p.on("exit", r); p.kill("SIGTERM"); setTimeout(() => p.kill("SIGKILL"), 3000); });
// every request comes "through the proxy" from a client address of our choosing (TEST-NET ranges, RFC 5737)
const req = (p, { method = "GET", cookie, body, headers = {}, ip = "198.51.100.10" } = {}) => fetch(BASE + p, { method, redirect: "manual",
  headers: { "cf-connecting-ip": ip, ...(cookie ? { cookie } : {}), ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
  body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined });
const P = { "x-wk": "1", origin: ORIGIN }; // what the game's own page sends
const sidOf = r => ((r.headers.get("set-cookie") || "").match(/wk_sid=([0-9a-f]+)/) || [])[1];
const health = async () => (await req("healthz", { ip: "192.0.2.250" })).json();
const startSeason = async ip => { const r = await req("api/new", { method: "POST", body: {}, headers: P, ip }); const sid = sidOf(r); return { r, j: await r.json().catch(() => ({})), sid, cookie: sid ? `wk_sid=${sid}` : null, sc: r.headers.get("set-cookie") || "" }; };
const state = async (cookie, ip) => { const r = await req("api/state", { cookie, ip }); return { status: r.status, j: await r.json().catch(() => ({})) }; };
// a player who keeps the page open polls; one who leaves stops
function poller(cookie, ip) { let on = true; (async () => { while (on) { await req("api/state", { cookie, ip }).catch(() => {}); await wait(3000); } })(); return () => (on = false); }

(async () => {
  // 0. refuses unsafe configuration
  for (const [label, env] of [["hosted_and_guest_refused", { WK_HOSTED: "1", WK_INVITES_FILE: "/nonexistent" }], ["public_host_required", { WK_PUBLIC_HOST: "" }], ["nonloopback_bind_refused", { WK_BIND: "0.0.0.0" }],
    ["scenario_switch_refused", { WK_SCENARIO: "heatwave" }], ["season_seed_refused", { WK_SEASON_SEED: "00".repeat(32) }], ["test_mode_refused", { WK_TEST_UNLAUNCHABLE: "1" }], ["timing_override_refused", { WK_TICK_SECS: "5" }],
    ["nonloopback_rpc_refused", { WK_RPC: "http://10.0.0.5:8899" }], ["expiry_required", { WK_EXPIRES_AT: "" }], ["expiry_within_31_days", { WK_EXPIRES_AT: new Date(Date.now() + 60 * 24 * 3600e3).toISOString() }]]) {
    const p = start(env, "refuse.log"); const code = await Promise.race([new Promise(r => p.on("exit", r)), wait(8000).then(() => "running")]); if (code === "running") p.kill("SIGKILL");
    check(`CONFIG.${label}`, code === 2, { exit: code });
  }
  let srv = start(); check("BOOT.https_up", await up());

  // 1. anonymous visitor: the game opens with no account, no code, no wallet; nothing is created by looking
  const h = await health(); check("HEALTH.public_minimal", h.ok === true && h.mode === "guest" && Object.keys(h).sort().join() === "busy,expiresAt,mode,ok,paused,validator", h);
  let r = await req(""); const hdr = k => r.headers.get(k) || "";
  check("ANON.game_opens_without_sign_in", r.status === 200 && /<title>/i.test(await r.text()) && !hdr("set-cookie"), { status: r.status, setCookie: !!hdr("set-cookie") });
  check("HEADERS.security", hdr("content-security-policy").includes("default-src 'self'") && hdr("content-security-policy").includes("frame-ancestors 'none'") && hdr("strict-transport-security") && hdr("x-content-type-options") === "nosniff" && hdr("x-frame-options") === "DENY" && hdr("referrer-policy") === "no-referrer", { csp: hdr("content-security-policy").slice(0, 60) });
  r = await req("api/state"); const anon = await r.json(); check("ANON.state_is_start_screen_no_session", r.status === 200 && anon.phase === "none" && anon.guest === true && !r.headers.get("set-cookie"), anon);
  r = await req("api/model"); check("ANON.published_model_readable", r.status === 200 && !!(await r.json()).outlook, { status: r.status });
  for (const f of ["practice.html", "replay.html", "replays/season-1.json", "practice.js", "replay.js", "fonts/public-sans-latin-400-normal.woff2"]) { r = await req(f); check(`ANON.static_${f.replace(/[^a-z0-9]+/gi, "_")}`, r.status === 200, { status: r.status }); }
  for (const t of ["../app/server.js", "%2e%2e/app/server.js", "..%2fapp%2fserver.js", "../.wk-hosted/seasons.json"]) { r = await req(t); check(`ANON.no_path_traversal_${t.replace(/[^a-z0-9]+/gi, "_")}`, r.status === 404, { status: r.status }); }
  r = await req("api/action", { method: "POST", body: { type: "build", units: 1 }, headers: P }); check("ANON.action_without_session_refused", r.status === 401, { status: r.status });
  r = await req("api/action", { method: "POST", body: { type: "build", units: 1 }, headers: P, cookie: "wk_sid=" + "0".repeat(64) }); check("ANON.forged_session_refused", r.status === 401, { status: r.status });
  r = await req("api/state", { cookie: "wk_sid=../../etc" }); check("ANON.malformed_session_ignored", r.status === 200 && (await r.json()).phase === "none", { status: r.status });

  // 2. CSRF: only the game's own page can start a season; none of these creates a session or a season
  for (const [label, headers] of [["missing_header", { origin: ORIGIN }], ["missing_origin", { "x-wk": "1" }], ["foreign_origin", { "x-wk": "1", origin: "https://evil.example" }],
    ["lookalike_origin", { "x-wk": "1", origin: `https://127.0.0.1:${PORT}.evil.example` }], ["cross_site_fetch", { ...P, "sec-fetch-site": "cross-site" }]]) {
    r = await req("api/new", { method: "POST", body: {}, headers }); check(`CSRF.${label}_refused`, r.status === 403 && !sidOf(r), { status: r.status });
  }
  check("CSRF.nothing_started", (await health()).busy === false);

  // 3. first anonymous player: a random session with safe cookie flags, their own season
  const A = await startSeason("198.51.100.21");
  check("SESSION.anonymous_start_ok", A.r.status === 200 && /^[0-9a-f]{64}$/.test(A.sid || ""), { status: A.r.status });
  check("SESSION.cookie_flags", /HttpOnly/.test(A.sc) && /Secure/.test(A.sc) && /SameSite=Strict/.test(A.sc) && /Path=\//.test(A.sc), { setCookie: A.sc.replace(/wk_sid=[0-9a-f]+/, "wk_sid=…") });
  const stopA = poller(A.cookie, "198.51.100.21");
  r = await req("api/new", { method: "POST", body: {}, headers: P, cookie: A.cookie, ip: "198.51.100.21" }); check("SEASON.one_season_per_player", r.status === 409, { status: r.status });

  // 4. capacity: a second anonymous player is told the world is busy, gets no session, and is pointed to Practice and Replay
  const B0 = await startSeason("198.51.100.22");
  check("CAPACITY.second_player_busy", B0.r.status === 503 && B0.j.busy === true && /Practice/.test(B0.j.error) && !B0.sid, B0.j);
  check("CAPACITY.health_reports_busy", (await health()).busy === true);

  // 5. the first player's season becomes playable; nothing sealed is served; invalid requests change nothing
  let sa; for (let i = 0; i < 120; i++) { sa = (await state(A.cookie, "198.51.100.21")).j; if (sa.phase === "pre-season") break; await wait(2000); }
  check("SEASON.reaches_planning", sa.phase === "pre-season", { phase: sa.phase });
  check("SECRECY.no_future_path_in_state", !("forecast" in sa) && sa.family === null && !!sa.outlook, { keys: Object.keys(sa).length });
  check("SECRECY.sealed_season_not_in_state", sa.scenarioHidden === "hidden until the report" && sa.scenarioLabel === null && !JSON.stringify(sa).includes("scenarioName"), { scenarioHidden: sa.scenarioHidden });
  const bad = [["unknown_type", { type: "mint" }], ["stake_too_big", { type: "commit", side: "yes", amount: 1000 }], ["stake_string", { type: "commit", side: "yes", amount: "25" }], ["stake_fraction", { type: "commit", side: "yes", amount: 2.5 }],
    ["bad_side", { type: "commit", side: "maybe", amount: 5 }], ["units_negative", { type: "build", units: -3 }], ["perp_size_too_big", { type: "perp", dir: "long", units: 5000, collateral: 10 }], ["prototype_key", JSON.parse('{"type":"__proto__"}')]];
  for (const [l, b] of bad) { r = await req("api/action", { method: "POST", cookie: A.cookie, body: b, headers: P, ip: "198.51.100.21" }); check(`VALIDATION.${l}`, r.status === 400, { status: r.status }); }
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: JSON.stringify({ type: "build", units: 1, pad: "x".repeat(6000) }), headers: P, ip: "198.51.100.21" }); check("VALIDATION.oversized_body", r.status === 413, { status: r.status });
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: "{not json", headers: P, ip: "198.51.100.21" }); check("VALIDATION.malformed_json", r.status === 400, { status: r.status });
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: { type: "close" }, headers: P, ip: "198.51.100.21" }); const ce = await r.json();
  check("ERRORS.chain_error_sanitized", r.status === 422 && !/\bat \S+:\d+|Program \w|0x[0-9a-f]|\/\w|Error:/.test(ce.error), { status: r.status, ...ce });
  const sa2 = (await state(A.cookie, "198.51.100.21")).j; check("VALIDATION.no_side_effects", sa2.treasury.available === sa.treasury.available && sa2.city.units === sa.city.units, { available: sa2.treasury.available });

  // 6. rate limits: per player, per client address; a forged forwarding header does not buy a new address
  const rlAt = Date.now(); let codes = []; for (let i = 0; i < 45; i++) codes.push((await req("api/action", { method: "POST", cookie: A.cookie, body: { type: "mint" }, headers: P, ip: "198.51.100.21" })).status);
  check("RATELIMIT.actions_per_player", codes.includes(429) && codes.indexOf(429) >= 25, { first429: codes.indexOf(429) });
  codes = []; for (let i = 0; i < 130; i++) codes.push((await req("api/state", { ip: "203.0.113.7" })).status);
  check("RATELIMIT.anonymous_reads_per_address", codes.includes(429), { first429: codes.indexOf(429) });
  r = await req("api/state", { ip: "203.0.113.7", headers: { "x-forwarded-for": "192.0.2.99", "x-real-ip": "192.0.2.99", forwarded: "for=192.0.2.99" } });
  check("PROXY.spoofed_forwarding_headers_ignored", r.status === 429, { status: r.status });
  r = await req("api/state", { ip: "203.0.113.8" }); check("PROXY.other_address_unaffected", r.status === 200, { status: r.status });
  codes = []; for (let i = 0; i < 610; i++) codes.push((await req("style.css", { ip: "203.0.113.9" })).status);
  check("RATELIMIT.all_requests_per_address", codes.includes(429), { first429: codes.indexOf(429) });

  // 7. abandoned season: the player stops visiting; after WK_IDLE_SECS (25 s here) the season is stopped and the slot freed
  stopA(); let freed = false; for (let i = 0; i < 40 && !freed; i++) { await wait(2000); freed = (await health()).busy === false; }
  check("RECLAIM.abandoned_season_frees_the_slot", freed);
  const back = (await state(A.cookie, "198.51.100.21")).j; check("RECLAIM.returning_player_is_told", back.phase === "none" && back.reclaimed === "stopped", { phase: back.phase, reclaimed: back.reclaimed });

  // 8. isolation: a second anonymous player now plays; the first cannot see or touch that season
  // A used up its per-player action budget in step 6: wait out that minute, so the refusals below come from isolation, not the rate limit
  await wait(Math.max(0, rlAt + 62e3 - Date.now()));
  const B = await startSeason("198.51.100.22"); const stopB = poller(B.cookie, "198.51.100.22");
  check("ISOLATION.second_player_starts", B.r.status === 200 && B.sid && B.sid !== A.sid, { status: B.r.status });
  let sb; for (let i = 0; i < 120; i++) { sb = (await state(B.cookie, "198.51.100.22")).j; if (sb.phase === "pre-season") break; await wait(2000); }
  const viewA = (await state(A.cookie, "198.51.100.21")).j;
  check("ISOLATION.other_player_cannot_read", viewA.phase === "none" && !viewA.accounts && !viewA.treasury && sb.accounts && sb.accounts.world !== sa.accounts.world, { a: viewA.phase, worldsDiffer: sb.accounts && sb.accounts.world !== sa.accounts.world });
  r = await req("api/action", { method: "POST", cookie: A.cookie, body: { type: "build", units: 1 }, headers: P, ip: "198.51.100.21" }); check("ISOLATION.other_player_cannot_act", r.status === 409, { status: r.status });
  r = await req("api/new", { method: "POST", cookie: A.cookie, body: {}, headers: P, ip: "198.51.100.21" }); check("ISOLATION.other_player_cannot_take_the_slot", r.status === 503, { status: r.status });
  const tampered = "wk_sid=" + B.sid.slice(0, -1) + (B.sid.endsWith("0") ? "1" : "0");
  r = await req("api/action", { method: "POST", cookie: tampered, body: { type: "build", units: 1 }, headers: P, ip: "198.51.100.23" }); check("ISOLATION.tampered_cookie_refused", r.status === 401, { status: r.status });
  const sb2 = (await state(B.cookie, "198.51.100.22")).j; check("ISOLATION.season_untouched", sb2.city.units === sb.city.units && sb2.treasury.available === sb.treasury.available, { units: sb2.city.units });

  // 9. two independent anonymous browsers (real pages): separate sessions; the second sees the busy message with Practice
  let chromium = null; try { ({ chromium } = require("playwright")); } catch (e) { /* no browser on this host */ }
  if (!chromium || process.env.WK_NO_BROWSER === "1") { skipped.push("BROWSER (no Playwright here; run it where a browser is installed)"); stopB(); await stop(srv); srv = start(); await up(); } else {
  const b = await chromium.launch();
  const c1 = await b.newContext({ ignoreHTTPSErrors: true, extraHTTPHeaders: { "cf-connecting-ip": "198.51.100.31" } }), c2 = await b.newContext({ ignoreHTTPSErrors: true, extraHTTPHeaders: { "cf-connecting-ip": "198.51.100.32" } });
  const p1 = await c1.newPage(), p2 = await c2.newPage(); const perr = []; for (const pg of [p1, p2]) { pg.on("pageerror", e => perr.push(String(e))); pg.on("console", m => m.type() === "error" && !/503|Failed to load resource/.test(m.text()) && perr.push(m.text())); }
  await p1.goto(BASE); await p2.goto(BASE); await p1.waitForTimeout(1500);
  check("BROWSER.start_screen_without_sign_in", await p1.isVisible("#again") && await p1.isVisible("#practiceGo") && (await p1.textContent("#again")).includes("no account"), {});
  await p2.click("#again"); await p2.waitForSelector(".notice", { timeout: 10000 }).catch(() => {});
  check("BROWSER.busy_message_with_practice", (await p2.textContent(".notice").catch(() => "")).includes("Practice") && await p2.isVisible("#practiceGo"), { notice: (await p2.textContent(".notice").catch(() => "")).slice(0, 80) });
  check("BROWSER.no_session_while_busy", !(await c2.cookies()).some(c => c.name === "wk_sid"));
  stopB(); await stop(srv); // the season stops with the server; it must not block the next start
  srv = start(); await up();
  await p1.reload(); await p2.reload(); await p1.waitForTimeout(1200);
  await p1.click("#again"); await p1.waitForTimeout(1500); await p2.click("#again"); await p2.waitForTimeout(1500);
  const k1 = (await c1.cookies()).find(c => c.name === "wk_sid"), k2 = (await c2.cookies()).find(c => c.name === "wk_sid");
  check("BROWSER.restart_does_not_block", !!k1, {});
  check("BROWSER.independent_sessions", k1 && !k2 && k1.httpOnly && k1.secure && k1.sameSite === "Strict", { first: !!k1, second: !!k2 });
  check("BROWSER.cookie_not_readable_by_script", (await p1.evaluate(() => document.cookie)) === "", {});
  check("BROWSER.no_console_errors", perr.length === 0, perr.slice(0, 3));
  await b.close();
  }

  // 10. kill switch: the owner pauses the live world; static pages keep working; removing the file resumes
  const KILL = path.join(WD, "state", "PAUSE"); fs.writeFileSync(KILL, ""); await wait(2500);
  r = await req("api/state", { ip: "198.51.100.40" }); const pj = await r.json(); check("KILL.api_paused", r.status === 503 && pj.paused === true, pj);
  r = await req("api/new", { method: "POST", body: {}, headers: P, ip: "198.51.100.40" }); check("KILL.no_new_seasons", r.status === 503 && !sidOf(r), { status: r.status });
  check("KILL.static_still_served", (await req("practice.html", { ip: "198.51.100.40" })).status === 200 && (await health()).paused === true);
  fs.unlinkSync(KILL); await wait(2500); r = await req("api/state", { ip: "198.51.100.40" }); check("KILL.resume", r.status === 200, { status: r.status });
  await stop(srv);

  // 11. hard caps: the deployment's total season budget, and the session table when every session is playing
  srv = start({ WK_MAX_TOTAL_SEASONS: "1", WK_MAX_SEASONS: "3", WK_STATE_DIR: path.join(WD, "state-cap1") }, "cap.log"); await up();
  const C1 = await startSeason("198.51.100.51"), C2 = await startSeason("198.51.100.52");
  check("CAP.total_seasons", C1.r.status === 200 && C2.r.status === 503 && C2.j.limit === true && !C2.sid, { first: C1.r.status, second: C2.r.status, limit: C2.j.limit });
  await stop(srv);
  srv = start({ WK_MAX_SESSIONS: "1", WK_MAX_SEASONS: "3", WK_STATE_DIR: path.join(WD, "state-cap2") }, "cap.log"); await up();
  const D1 = await startSeason("198.51.100.61"), D2 = await startSeason("198.51.100.62");
  check("CAP.sessions_full_while_all_play", D1.r.status === 200 && D2.r.status === 503 && !D2.sid, { first: D1.r.status, second: D2.r.status });
  await stop(srv);
  // one address may start at most 6 seasons an hour (here with room for 10 at once, so only the rate limit can refuse)
  srv = start({ WK_MAX_SEASONS: "10", WK_STATE_DIR: path.join(WD, "state-cap3") }, "cap.log"); await up();
  codes = []; for (let i = 0; i < 7; i++) codes.push((await startSeason("198.51.100.70")).r.status);
  r = await req("api/new", { method: "POST", body: {}, headers: P, ip: "198.51.100.71" }); const otherAddr = r.status;
  check("RATELIMIT.season_starts_per_address", codes.slice(0, 6).every(c => c === 200) && codes[6] === 429 && otherAddr === 200, { codes, otherAddr });
  await stop(srv);

  // 12. (--long) a season left at settlement is closed on chain as its player would close it, and its books balance
  if (LONG) {
    srv = start({ WK_STATE_DIR: path.join(WD, "state-long") }, "long.log"); await up();
    const E = await startSeason("198.51.100.80"); let s; const stopE = poller(E.cookie, "198.51.100.80");
    for (let i = 0; i < 400; i++) { s = (await state(E.cookie, "198.51.100.80")).j; if (s.phase === "settlement") break; await wait(2500); }
    stopE(); check("RECLAIM.long_reaches_settlement", s.phase === "settlement", { phase: s.phase });
    let done = false; for (let i = 0; i < 60 && !done; i++) { await wait(3000); done = (await health()).busy === false; }
    const fin = (await state(E.cookie, "198.51.100.80")).j, rep = fin.report || {}, t = fin.treasury || {};
    check("RECLAIM.settlement_closed_on_chain", fin.phase === "reported" && fin.reclaimed === "closed" && !!rep.repairCost, { phase: fin.phase, reclaimed: fin.reclaimed });
    const n = x => Number(x || 0), expect = 100 - n(t.infraSpent) - n(t.eventStake) - n(t.perpCollateral) + n(t.eventProceeds) + n(t.perpProceeds) - n(rep.repairPaid) / 1e6;
    check("RECLAIM.books_balance", Math.abs(expect - n(t.available)) < 1e-6 && rep.available === rep.vaultBalance, { expected: +expect.toFixed(6), available: t.available });
    await stop(srv);
  }

  // 13. expiry: a deployment whose end is 6 s away answers 410 and exits by itself
  const ex = start({ WK_EXPIRES_AT: new Date(Date.now() + 6000).toISOString(), WK_STATE_DIR: path.join(WD, "state-exp") }, "expiry.log"); await up();
  const exited = new Promise(res => ex.on("exit", c => res(c))); await wait(6500);
  let st410 = null; try { st410 = (await req("healthz")).status; } catch (e) { st410 = "closed"; }
  const code = await Promise.race([exited, wait(4000).then(() => "still running")]);
  check("EXPIRY.gone_and_exits", (st410 === 410 || st410 === "closed") && code === 0, { status: st410, exit: code });
  if (code === "still running") ex.kill("SIGKILL");

  fs.writeFileSync(path.join(WD, "guest-check.json"), JSON.stringify({ at: new Date().toISOString(), long: LONG, commit, codeSha256: codeHash(), skipped, results }, null, 1));
  const failed = results.filter(x => !x.pass); console.log(`${results.length - failed.length}/${results.length} guest checks passed${skipped.length ? "; skipped: " + skipped.join(", ") : ""}`); process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error("GUEST CHECK CRASHED", e); process.exit(2); });
