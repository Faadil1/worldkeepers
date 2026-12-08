// SHA-256 over the code that serves the public game. guest-check.js records it; deploy/gate-ok.js compares it,
// so a security-gate pass only counts for the exact code being launched.
const crypto = require("crypto"), fs = require("fs"), path = require("path");
const FILES = ["app/server.js", "app/season.js", "app/public/app.js", "app/public/index.html"];
module.exports = function codeHash(repo = path.join(__dirname, "..")) {
  const h = crypto.createHash("sha256");
  for (const f of FILES) h.update(f + "\0" + fs.readFileSync(path.join(repo, f)));
  return h.digest("hex");
};
module.exports.FILES = FILES;
