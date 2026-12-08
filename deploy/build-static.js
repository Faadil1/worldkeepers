#!/usr/bin/env node
// Builds the stable public static site (Cloudflare Pages or Workers Static Assets) from app/public.
//   node deploy/build-static.js <outdir> [--live-url https://<name>.trycloudflare.com] [--live-note "text"]
// The site needs no server and works while the game machine and validator are offline:
//   - the start screen (index.html in static mode: <meta name="wk-static">),
//   - "Learn the three tools" (untimed lessons) from a frozen copy of the published season model (model.json),
//   - the Practice Challenge (off-chain simulation in the browser) and the recorded season (replays/season-1.json),
//   - a "Live World" link to the temporary tunnel URL in live.json, or an "offline" card when there is none.
// Only files the pages load are copied: no server code, no evidence, no keys, no login page. A SHA256SUMS manifest and
// a _headers file (security headers for Cloudflare) are written alongside.
"use strict";
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const args = process.argv.slice(2); const OUT = path.resolve(args[0] || "");
if (!args[0] || args[0].startsWith("--")) { console.error("usage: node deploy/build-static.js <outdir> [--live-url https://...] [--live-note text]"); process.exit(2); }
const opt = k => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : undefined; };
const LIVE_URL = opt("--live-url"), LIVE_NOTE = opt("--live-note");
if (LIVE_URL && !/^https:\/\/[a-z0-9.-]+(\/)?$/.test(LIVE_URL)) { console.error("--live-url must be https://<host>/ with nothing after the host"); process.exit(2); }
const REPO = path.join(__dirname, ".."), PUB = path.join(REPO, "app", "public");
if (OUT === REPO || OUT.startsWith(PUB) || OUT === path.join(REPO, "app")) { console.error("refusing to write into the source tree"); process.exit(2); }

const FILES = ["app.js", "city.js", "style.css", "practice.html", "practice.js", "replay.html", "replay.js", "replays/season-1.json",
  ...fs.readdirSync(path.join(PUB, "fonts")).map(f => "fonts/" + f)];
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
const put = (rel, data) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
for (const f of FILES) put(f, fs.readFileSync(path.join(PUB, f)));

// index.html in static mode
let index = fs.readFileSync(path.join(PUB, "index.html"), "utf8");
if (!index.includes('<meta charset="utf-8">')) throw new Error("index.html layout changed");
index = index.replace('<meta charset="utf-8">', '<meta charset="utf-8">\n<meta name="wk-static" content="1">\n<meta name="description" content="Worldkeepers: keep a city\'s lights on through a sealed season. Practice in your browser, watch a recorded season, or play the live world on a local Solana validator.">');
put("index.html", index);

// the published model, frozen: the same object the game server serves at /api/model (public seeds, not a season)
const G = require(path.join(REPO, "app", "worldgen.js"));
const model = { model: G.VERSION, outlook: G.outlook([]), heatByDeadlinePrior: +G.priorYes().toFixed(3),
  paths: G.sample().slice(0, 2000).map(p => p.demand.slice(0, G.DAYS).map(d => Math.round(d * 1000) / 1000)), frozenAt: new Date().toISOString().slice(0, 10) };
put("model.json", JSON.stringify(model));
// live.json is always present ({} = no live world today), so the page never logs a missing file
put("live.json", JSON.stringify(LIVE_URL ? { url: LIVE_URL.replace(/\/?$/, "/"), note: LIVE_NOTE || "Runs on the team's machine during demo hours: it can be offline or busy (one player at a time)" } : {}));

// Cloudflare Pages headers: the same policy the game server sends
put("_headers", `/*
  Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
/live.json
  Cache-Control: no-store
/fonts/*
  Cache-Control: public, max-age=86400
`);

// manifest
const all = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else all.push(path.relative(OUT, p)); } })(OUT);
const sums = all.sort().map(f => `${crypto.createHash("sha256").update(fs.readFileSync(path.join(OUT, f))).digest("hex")}  ${f}`).join("\n") + "\n";
fs.writeFileSync(path.join(OUT, "SHA256SUMS"), sums);
const bytes = all.reduce((a, f) => a + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`static site: ${OUT}\n  ${all.length} files, ${(bytes / 1024).toFixed(0)} KiB${LIVE_URL ? `\n  live world link: ${LIVE_URL}` : "\n  no live world link (the Live World card says it is offline)"}`);
