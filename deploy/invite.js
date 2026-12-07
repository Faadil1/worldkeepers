// Creates an invite code for one tester and prints the line to add to invites.json.
// The code itself is shown once and never stored on the server: only its SHA-256 hash is.
// Usage: node deploy/invite.js <id>     (id: lowercase letters, digits, dashes)
const crypto = require("crypto");
const id = process.argv[2];
if (!/^[a-z0-9-]{1,32}$/.test(id || "")) { console.error("usage: node deploy/invite.js <id>"); process.exit(2); }
const code = crypto.randomBytes(15).toString("base64url");
console.log(`Invite code for ${id} (give it privately, shown once): ${code}`);
console.log("Add to invites.json:", JSON.stringify({ id, sha256: crypto.createHash("sha256").update(code).digest("hex") }));
