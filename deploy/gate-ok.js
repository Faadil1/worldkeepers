// Launch gate for the public demo. Exit 0 only if <guest-check.json> shows a passing PUBLIC GUEST MODE security run
// on exactly the code in this checkout, made in the last 14 days. Used by deploy/public-up.sh; changes nothing.
// Usage: node deploy/gate-ok.js /path/to/guest-check.json
const fs = require("fs"), path = require("path");
const codeHash = require(path.join(__dirname, "..", "scripts", "code-hash.js"));
const f = process.argv[2];
const no = m => { console.error("GATE NOT PASSED: " + m); process.exit(1); };
if (!f || !fs.existsSync(f)) no(`no security-gate result at ${f || "(none given)"}; run: node scripts/guest-check.js <dir>`);
let g; try { g = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { no("result file is not valid JSON"); }
const res = Array.isArray(g.results) ? g.results : [];
const failed = res.filter(r => !r.pass);
if (res.length < 60) no(`only ${res.length} checks recorded (expected the full suite)`);
if (failed.length) no(`${failed.length} check(s) failed: ${failed.slice(0, 5).map(r => r.id).join(", ")}`);
if (g.codeSha256 !== codeHash()) no("the result is for different code than this checkout; rerun the security gate");
const age = Date.now() - Date.parse(g.at);
if (!(age >= 0 && age < 14 * 24 * 3600e3)) no("the result is older than 14 days; rerun the security gate");
const other = (g.skipped || []).filter(s => !/^BROWSER/.test(s));
if (other.length) no("checks were skipped: " + other.join(", "));
console.log(`GATE PASSED: ${res.length}/${res.length} guest checks on code ${g.codeSha256.slice(0, 12)} (${g.at})${(g.skipped || []).length ? "; browser checks run elsewhere" : ""}`);
