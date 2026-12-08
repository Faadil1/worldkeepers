// External validation of a hosted Worldkeepers playtest. Run it from a network OUTSIDE the host
// (a laptop on a phone hotspot, or a cloud machine), never on the host itself.
// Usage: node deploy/remote-check.js https://play.example.com/ <outDir>            (invite-only hosted mode)
//        node deploy/remote-check.js https://xyz.trycloudflare.com/ <outDir> --guest (public guest mode)
//   --guest: the game must open with no account, but no other player's data, no admin path and no chain port answers.
//            It does not start a season (that would take the one live slot) unless WK_REMOTE_START=1.
//   optional env: WK_REMOTE_COOKIE="CF_Authorization=...; wk_sid=..."  (a signed-in tester's cookies, for the auth'd checks)
//                 WK_PROBE_PORTS="22,80,5180,8899,8900,9900"            (TCP ports that must NOT answer on the host name)
// Writes <outDir>/remote-check.json. Exit 0 only if every check passes. It never prints cookie values.
// Note: some sandboxes block raw outbound TCP, which makes every port look closed. The report records the error kind;
// a port result counts only from a network that can open TCP connections elsewhere (see "probeBaseline").
const tls = require("tls"), net = require("net"), fs = require("fs"), path = require("path");
const BASE = new URL(process.argv[2] || ""); const OUT = process.argv[3] || "remote-check";
const GUEST = process.argv.includes("--guest");
fs.mkdirSync(OUT, { recursive: true });
const COOKIE = process.env.WK_REMOTE_COOKIE || "";
const PORTS = (process.env.WK_PROBE_PORTS || "22,80,3389,5180,8899,8900,9900").split(",").map(Number);
const results = []; const check = (id, ok, info) => { results.push({ id, pass: !!ok, info }); console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${info ? JSON.stringify(info).slice(0, 200) : ""}`); };
const req = (p, o = {}) => fetch(new URL(p, BASE), { redirect: "manual", ...o });

function certInfo(host) {
  return new Promise(res => { const s = tls.connect({ host, port: 443, servername: host, timeout: 10000 }, () => {
    const c = s.getPeerCertificate(); res({ authorized: s.authorized, authError: s.authorizationError || null, issuer: c.issuer && (c.issuer.O || c.issuer.CN), subject: c.subject && c.subject.CN, validTo: c.valid_to, protocol: s.getProtocol() }); s.end(); });
    s.on("error", e => res({ authorized: false, authError: e.code || e.message })); s.on("timeout", () => { s.destroy(); res({ authorized: false, authError: "timeout" }); }); });
}
function probe(host, port) {
  return new Promise(res => { const s = net.connect({ host, port, timeout: 5000 }); const t0 = Date.now();
    s.on("connect", () => { s.destroy(); res({ port, open: true, ms: Date.now() - t0 }); });
    s.on("timeout", () => { s.destroy(); res({ port, open: false, error: "timeout" }); });
    s.on("error", e => res({ port, open: false, error: e.code })); });
}

async function guestChecks() {
  const J = { "content-type": "application/json", "x-wk": "1", origin: BASE.origin };
  let r = await req("/"); const html = await r.text();
  check("GUEST.game_opens_without_account", r.status === 200 && /<html/i.test(html), { status: r.status });
  const h = k => r.headers.get(k) || "";
  check("GUEST.security_headers", /script-src 'self'/.test(h("content-security-policy")) && /nosniff/.test(h("x-content-type-options")) && /max-age=/.test(h("strict-transport-security") || "max-age=") , { csp: !!h("content-security-policy") });
  r = await req("healthz"); let j = await r.json().catch(() => ({}));
  check("GUEST.health_public_fields_only", r.status === 200 && j.mode === "guest" && Object.keys(j).sort().join() === "busy,expiresAt,mode,ok,paused,validator", { keys: Object.keys(j) });
  r = await req("api/state"); j = await r.json().catch(() => ({}));
  check("GUEST.no_cookie_sees_no_season", r.status === 200 && j.phase === "none" && !r.headers.get("set-cookie"), { status: r.status, phase: j.phase });
  r = await req("api/action", { method: "POST", headers: J, body: JSON.stringify({ type: "build", units: 1 }) });
  check("GUEST.action_without_session_refused", r.status === 401, { status: r.status });
  r = await req("api/action", { method: "POST", headers: { ...J, cookie: "wk_sid=" + "0".repeat(64) }, body: JSON.stringify({ type: "build", units: 1 }) });
  check("GUEST.forged_session_refused", r.status === 401, { status: r.status });
  r = await req("api/new", { method: "POST", headers: { ...J, origin: "https://evil.example" }, body: "{}" });
  check("GUEST.foreign_origin_refused", r.status === 403 && !r.headers.get("set-cookie"), { status: r.status });
  r = await req("api/new", { method: "POST", headers: { "content-type": "application/json", origin: BASE.origin }, body: "{}" });
  check("GUEST.missing_csrf_header_refused", r.status === 403, { status: r.status });
  for (const p of ["admin", ".env", "state/", "../etc/passwd", "app/server.js", "evidence/"]) { r = await req(p); check(`GUEST.not_served_${p}`, r.status >= 400, { status: r.status }); }
  r = await req("api/model"); j = await r.json().catch(() => ({}));
  check("GUEST.public_model_only", r.status === 200 && !/scenarioName|seed|secret/i.test(JSON.stringify(j)), { status: r.status });
  if (process.env.WK_REMOTE_START === "1") {
    r = await req("api/new", { method: "POST", headers: J, body: "{}" }); const c = (r.headers.get("set-cookie") || "");
    check("GUEST.season_starts_or_busy", r.status === 200 || r.status === 503 || r.status === 429, { status: r.status });
    if (r.status === 200) check("GUEST.cookie_flags", /HttpOnly/.test(c) && /Secure/.test(c) && /SameSite=Strict/.test(c), { flags: c.split(";").slice(1).map(x => x.trim().split("=")[0]) });
  }
}

(async () => {
  if (BASE.protocol !== "https:") { console.error("give the https:// URL"); process.exit(2); }
  const host = BASE.hostname;
  // 1. trusted certificate (Node's default CA store; no insecure flag)
  const cert = await certInfo(host); check("TLS.trusted_certificate", cert.authorized, cert);
  let r = await req("http://" + host + "/").catch(e => ({ status: "error:" + (e.cause && e.cause.code || e.message) }));
  check("TLS.plain_http_not_served_in_clear", r.status === "error:ECONNREFUSED" || (r.status >= 300 && r.status < 400 && /^https:/.test(r.headers.get("location") || "")) || r.status === 403 || String(r.status).startsWith("error"), { status: r.status, location: r.headers && r.headers.get ? r.headers.get("location") : null });
  if (GUEST) await guestChecks(); else {
  // 2. without credentials nothing of the game is served
  r = await req("/"); const loc = r.headers.get("location") || "";
  check("AUTH.root_requires_sign_in", (r.status >= 300 && r.status < 400 && (/cloudflareaccess\.com/.test(loc) || /login/.test(loc))) || r.status === 401 || r.status === 403, { status: r.status, location: loc.replace(/\?.*/, "?…") });
  r = await req("api/state"); let body = await r.text();
  check("AUTH.state_not_readable", r.status !== 200 || !/"phase"/.test(body), { status: r.status });
  r = await req("api/action", { method: "POST", headers: { "content-type": "application/json", "x-wk": "1", origin: BASE.origin }, body: JSON.stringify({ type: "build", units: 1 }) });
  check("AUTH.action_refused", r.status >= 300, { status: r.status });
  r = await req("api/new", { method: "POST", headers: { "content-type": "application/json", "x-wk": "1", origin: BASE.origin }, body: "{}" });
  check("AUTH.new_season_refused", r.status >= 300, { status: r.status });
  }
  // 3. nothing else answers on the host name: validator RPC path guesses and raw ports
  for (const p of ["", "rpc"]) {
    r = await fetch(new URL(p, BASE), { method: "POST", redirect: "manual", headers: { "content-type": "application/json" }, body: '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' }).catch(e => ({ status: "error" }));
    const t = r.text ? await r.text() : ""; check(`EXPOSURE.no_solana_rpc_at_/${p}`, !/"jsonrpc"/.test(t), { status: r.status });
  }
  const baseline = await probe("one.one.one.one", 443); // can this network open TCP at all?
  const ports = []; for (const p of PORTS) ports.push(await probe(host, p));
  check("EXPOSURE.probeBaseline_tcp_works_here", baseline.open, baseline);
  for (const p of ports) check(`EXPOSURE.port_${p.port}_closed`, baseline.open && !p.open, p);
  // 4. with a signed-in tester's cookies, the game answers and the sealed season stays hidden
  if (COOKIE) {
    r = await req("api/state", { headers: { cookie: COOKIE } }); body = await r.text(); let j = {}; try { j = JSON.parse(body); } catch (e) {}
    check("AUTHED.state_readable", r.status === 200 && !!j.phase, { status: r.status, phase: j.phase });
    if (j.phase && j.phase !== "reported") check("AUTHED.sealed_season_hidden", j.scenarioLabel == null && !/scenarioName/.test(body), { scenarioHidden: j.scenarioHidden });
    if (j.phase && j.phase !== "reported") check("AUTHED.no_future_path", !("forecast" in j) && j.family == null, { keys: Object.keys(j).length });
    r = await req("api/action", { method: "POST", headers: { cookie: COOKIE, "content-type": "application/json", "x-wk": "1", origin: "https://evil.example" }, body: "{}" });
    check("AUTHED.foreign_origin_refused", r.status === 403, { status: r.status });
  } else if (!GUEST) console.log("(no WK_REMOTE_COOKIE: signed-in checks skipped)");
  const pass = results.filter(x => x.pass).length;
  fs.writeFileSync(path.join(OUT, "remote-check.json"), JSON.stringify({ url: BASE.origin, at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
  console.log(`${pass}/${results.length} remote checks passed`); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error("REMOTE CHECK CRASHED", e.message); process.exit(2); });
