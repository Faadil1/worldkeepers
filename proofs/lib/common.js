// Shared localnet proof harness. Localnet ONLY: refuses devnet/mainnet genesis and non-local RPC.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const web3 = require("@solana/web3.js");
const spl = require("@solana/spl-token");

const RPC = process.env.WK_RPC || "http://127.0.0.1:8899";
const J = (x, sp) => JSON.stringify(x, (k, v) => (typeof v === "bigint" ? v.toString() : v), sp);
const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"; // well-known constant; never contacted
const REPO = path.resolve(__dirname, "../..");
// Worldkeepers IDL: the committed, checksummed V0.4 artifact (no Anchor needed on the host).
// WK_IDL may point elsewhere (e.g. target/idl/worldkeepers.json after a local anchor build).
const IDL_ARTIFACT = "evidence/v0.4/binaries/worldkeepers-v0.4-idl-ff7333f2.json";
const IDL_SHA256 = "ff7333f2993e0bc87c1f38e0ea58b5193ef06ffd65801fdbe26b6cc19447cdb3";
function loadIdl() {
  const f = process.env.WK_IDL ? path.resolve(process.env.WK_IDL) : path.join(REPO, IDL_ARTIFACT);
  const raw = fs.readFileSync(f);
  if (!process.env.WK_IDL) {
    const h = crypto.createHash("sha256").update(raw).digest("hex");
    if (h !== IDL_SHA256) throw new Error(`IDL checksum mismatch for ${f}: ${h}`);
  }
  return JSON.parse(raw.toString("utf8"));
}

class Recorder {
  constructor(name) {
    this.name = name;
    this.started = new Date().toISOString();
    this.steps = [];
    this.checks = [];
  }
  step(o) { this.steps.push({ at: new Date().toISOString(), ...o }); }
  check(id, pass, detail) {
    this.checks.push({ id, pass: !!pass, detail });
    console.log(`${pass ? "PASS" : "FAIL"}  ${id}  ${typeof detail === "string" ? detail : J(detail)}`);
  }
  save(extra = {}) {
    const dir = path.join(REPO, "evidence", this.name);
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `run-${this.started.replace(/[:.]/g, "-")}.json`);
    fs.writeFileSync(f, JSON.stringify({ name: this.name, started: this.started, finished: new Date().toISOString(),
      ...extra, checks: this.checks, steps: this.steps }, (k, v) => typeof v === "bigint" ? v.toString() : v, 2));
    console.log("evidence:", f);
    return f;
  }
}

async function guardedConnection() {
  const u = new URL(RPC);
  if (!["127.0.0.1", "localhost"].includes(u.hostname)) throw new Error(`refusing non-local RPC ${RPC}`);
  const c = new web3.Connection(RPC, "confirmed");
  const g = await c.getGenesisHash();
  if (g === DEVNET_GENESIS || g === MAINNET_GENESIS) throw new Error(`refusing public cluster genesis ${g}`);
  return { connection: c, genesis: g };
}

function newKey() { return web3.Keypair.generate(); }

async function airdrop(c, pk, sol = 20) {
  const sig = await c.requestAirdrop(pk, sol * web3.LAMPORTS_PER_SOL);
  await c.confirmTransaction(sig, "confirmed");
}

/** Send and record. expectErr: undefined (must succeed) or a string matched against logs/err. */
async function send(c, rec, label, ixs, signers, { expectErr, cu = 1_400_000 } = {}) {
  const tx = new web3.Transaction();
  tx.add(web3.ComputeBudgetProgram.setComputeUnitLimit({ units: cu }));
  for (const ix of ixs) tx.add(ix);
  tx.feePayer = signers[0].publicKey;
  tx.recentBlockhash = (await c.getLatestBlockhash()).blockhash;
  tx.sign(...signers);
  let sig;
  try {
    sig = await c.sendRawTransaction(tx.serialize(), { skipPreflight: true });
  } catch (e) {
    rec.step({ label, landed: false, error: String(e) });
    if (expectErr) return { ok: false, err: String(e) };
    throw e;
  }
  await c.confirmTransaction(sig, "confirmed");
  let meta = null;
  for (let i = 0; i < 20 && !meta; i++) {
    const t = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    meta = t && t.meta;
    if (!meta) await sleep(250);
  }
  const logs = meta.logMessages || [];
  const ok = !meta.err;
  const errText = ok ? null : JSON.stringify(meta.err) + " | " + logs.filter(l => /Error|error|failed/.test(l)).join(" | ");
  rec.step({ label, signature: sig, ok, err: meta.err, cu: meta.computeUnitsConsumed, errText, logs: ok ? undefined : logs });
  if (expectErr) {
    const matched = !ok && errText.includes(expectErr);
    return { ok, sig, errText, matched };
  }
  if (!ok) throw new Error(`${label} failed: ${errText}\n${logs.join("\n")}`);
  return { ok, sig, cu: meta.computeUnitsConsumed };
}

async function expectReject(c, rec, id, label, ixs, signers, needle) {
  const r = await send(c, rec, label, ixs, signers, { expectErr: needle });
  rec.check(id, r.matched, { label, signature: r.sig || null, expected: needle, got: r.errText });
  return r;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function chainTime(c) {
  const info = await c.getAccountInfo(web3.SYSVAR_CLOCK_PUBKEY);
  return Number(info.data.readBigInt64LE(32));
}
async function waitUntil(c, ts, why) {
  for (;;) {
    const now = await chainTime(c);
    if (now >= ts) return now;
    process.stdout.write(`  waiting ${ts - now}s for ${why}\r`);
    await sleep(Math.min(5000, (ts - now) * 1000));
  }
}

/** Sum of every token account balance of `mint` (getProgramAccounts) + mint supply. */
async function mintSnapshot(c, mint, labels = {}) {
  const accs = await c.getParsedProgramAccounts(spl.TOKEN_PROGRAM_ID, {
    filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: mint.toBase58() } }],
  });
  const rows = accs.map(a => ({
    account: a.pubkey.toBase58(),
    owner: a.account.data.parsed.info.owner,
    label: labels[a.pubkey.toBase58()] || labels[a.account.data.parsed.info.owner] || null,
    amount: BigInt(a.account.data.parsed.info.tokenAmount.amount),
  }));
  const supply = BigInt((await spl.getMint(c, mint)).supply);
  const total = rows.reduce((s, r) => s + r.amount, 0n);
  return { supply, total, rows };
}

async function tokenBal(c, ata) {
  try { return BigInt((await spl.getAccount(c, ata)).amount); } catch { return 0n; }
}

// ---- Merkle (must match programs/worldkeepers/src/lib.rs)
const sha = (...parts) => crypto.createHash("sha256").update(Buffer.concat(parts.map(p => Buffer.from(p)))).digest();
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
function leafHash(world, tick, demand, indexE6, salt) {
  return sha(Buffer.from("WK-LEAF-v1"), world.toBuffer(), u16(tick), u64(demand), u64(indexE6), salt);
}
const nodeHash = (l, r) => sha(Buffer.from("WK-NODE-v1"), l, r);
function buildTree(leaves) {
  let n = 1; while (n < leaves.length) n <<= 1;
  const level0 = leaves.slice(); while (level0.length < n) level0.push(Buffer.alloc(32));
  const levels = [level0];
  while (levels[levels.length - 1].length > 1) {
    const prev = levels[levels.length - 1], next = [];
    for (let i = 0; i < prev.length; i += 2) next.push(nodeHash(prev[i], prev[i + 1]));
    levels.push(next);
  }
  const root = levels[levels.length - 1][0];
  const proof = i => { const p = []; let idx = i; for (let l = 0; l < levels.length - 1; l++) { p.push(levels[l][idx ^ 1]); idx >>= 1; } return p; };
  return { root, proof };
}
/** ticks: [{demand, indexE6}] -> commitment with secret salts (author-side). */
function commitPath(world, ticks) {
  const withSalt = ticks.map((t, i) => ({ ...t, tick: i, salt: crypto.randomBytes(32) }));
  const tree = buildTree(withSalt.map(t => leafHash(world, t.tick, t.demand, t.indexE6, t.salt)));
  return { ticks: withSalt, root: tree.root, proof: tree.proof };
}

module.exports = { web3, spl, RPC, REPO, Recorder, guardedConnection, newKey, airdrop, send, expectReject, sleep,
  chainTime, waitUntil, mintSnapshot, tokenBal, commitPath, leafHash, DEVNET_GENESIS, MAINNET_GENESIS,
  loadIdl, IDL_ARTIFACT, IDL_SHA256 };
