// External validation of a hosted Worldkeepers playtest. Run it from a network OUTSIDE the host
// (a laptop on a phone hotspot, or a cloud machine), never on the host itself.
// Usage: node deploy/remote-check.js https://play.example.com/ <outDir>
//   optional env: WK_REMOTE_COOKIE="CF_Authorization=...; wk_sid=..."  (a signed-in tester's cookies, for the auth'd checks)
//                 WK_PROBE_PORTS="22,80,5180,8899,8900,9900"            (TCP ports that must NOT answer on the host name)
// Writes <outDir>/remote-check.json. Exit 0 only if every check passes. It never prints cookie values.
// Note: some sandboxes block raw outbound TCP, which makes every port look closed. The report records the error kind;
// a port result counts only from a network that can open TCP connections elsewhere (see "probeBaseline").
const tls = require("tls"), net = require("net"), fs = require("fs"), path = require("path");
const BASE = new URL(process.argv[2] || ""); const OUT = process.argv[3] || "remote-check";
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

(async () => {
  if (BASE.protocol !== "https:") { console.error("give the https:// URL"); process.exit(2); }
  const host = BASE.hostname;
  // 1. trusted certificate (Node's default CA store; no insecure flag)
  const cert = await certInfo(host); check("TLS.trusted_certificate", cert.authorized, cert);
  let r = await req("http://" + host + "/").catch(e => ({ status: "error:" + (e.cause && e.cause.code || e.message) }));
  check("TLS.plain_http_not_served_in_clear", r.status === "error:ECONNREFUSED" || (r.status >= 300 && r.status < 400 && /^https:/.test(r.headers.get("location") || "")) || r.status === 403 || String(r.status).startsWith("error"), { status: r.status, location: r.headers && r.headers.get ? r.headers.get("location") : null });
  // 2. without credentials nothing of the game is served
  r = await req("/"); const loc = r.headers.get("location") || "";
  check("AUTH.root_requires_sign_in", (r.status >= 300 && r.status < 400 && (/cloudflareaccess\.com/.test(loc) || /login/.test(loc))) || r.status === 401 || r.status === 403, { status: r.status, location: loc.replace(/\?.*/, "?…") });
  r = await req("api/state"); let body = await r.text();
  check("AUTH.state_not_readable", r.status !== 200 || !/"phase"/.test(body), { status: r.status });
  r = await req("api/action", { method: "POST", headers: { "content-type": "application/json", "x-wk": "1", origin: BASE.origin }, body: JSON.stringify({ type: "build", units: 1 }) });
  check("AUTH.action_refused", r.status >= 300, { status: r.status });
  r = await req("api/new", { method: "POST", headers: { "content-type": "application/json", "x-wk": "1", origin: BASE.origin }, body: "{}" });
  check("AUTH.new_season_refused", r.status >= 300, { status: r.status });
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
  } else console.log("(no WK_REMOTE_COOKIE: signed-in checks skipped)");
  const pass = results.filter(x => x.pass).length;
  fs.writeFileSync(path.join(OUT, "remote-check.json"), JSON.stringify({ url: BASE.origin, at: new Date().toISOString(), pass, total: results.length, results }, null, 1));
  console.log(`${pass}/${results.length} remote checks passed`); process.exit(pass === results.length ? 0 : 1);
})().catch(e => { console.error("REMOTE CHECK CRASHED", e.message); process.exit(2); });
