// Worldkeepers playable season runtime (localnet only).
//
// One canonical world drives both primitives, exactly as in proofs/integrated/script-i.js:
//   - the world's event market (pm-AMM Bet Vault), resolved only by the world's resolver PDA;
//   - the world's Percolator perpetual, whose mark only the world's oracle PDA can push from the
//     latest verified tick.
// The human player acts through their own session treasury. The market maker and the keeper are
// scripted local identities, NOT users. Every number shown to the player is read from chain state.
//
// Custody note: this is a local single-player prototype. The server holds the player's disposable
// localnet key and signs on the player's behalf when the browser asks. A wallet-signed client is
// later work.
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const { execFileSync } = require("child_process");
// Dependencies are installed once, under proofs/ (npm ci there).
const preq = require("module").createRequire(path.join(__dirname, "../proofs/package.json"));
const anchor = preq("@anchor-lang/core");
const sdk = preq("@pm-amm/sdk");
const BN = preq("bn.js");
const L = require("../proofs/lib/common");
const G = require("./worldgen");
const { web3, spl } = L;

const PM_AMM = new web3.PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const PERC = new web3.PublicKey("Perco1ator111111111111111111111111111111111");
const TOOL = path.join(L.REPO, "proofs/perp/target/release/wk_perp_tool");
const DEC = 1_000_000n;
const POS = 1_000_000n;
const BUDGET = 100n;
const BASE_CAPACITY = 800_000n, UNIT_CAP = 50_000n, UNIT_COST = 10n * DEC;
const REPAIR = 250n; // repair bill: 250 tokens per GW of unserved demand per tick at index 1.0, scaled by that tick's index (program constant)
const THRESHOLD = 1_000_000n;

const u8 = n => Buffer.from([n]);
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const u128 = n => { const b = Buffer.alloc(16); b.writeBigUInt64LE(BigInt(n) & 0xffffffffffffffffn); b.writeBigUInt64LE(BigInt(n) >> 64n, 8); return b; };
const pIx = (keys, data) => new web3.TransactionInstruction({ programId: PERC, keys, data: Buffer.concat(data) });
const W = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
const R = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });
const S = x => (typeof x === "bigint" ? x.toString() : x);

// LEGACY (v0.4 and FSS-05 M1): three fixed public paths. Kept only so the red-team reproduction can show the old
// leak; seasons are now drawn by app/worldgen.js (bounded procedural paths from three public families).
const SCENARIOS = {
  heatwave: { demand: [600_000, 800_000, 1_250_000, 900_000, 800_000, 700_000, 600_000, 500_000], index: [1_000_000, 1_050_000, 1_150_000, 1_250_000, 1_350_000, 1_400_000, 1_400_000, 1_400_000] },
  mild: { demand: [600_000, 700_000, 850_000, 900_000, 950_000, 900_000, 800_000, 700_000], index: [1_000_000, 980_000, 950_000, 920_000, 900_000, 880_000, 870_000, 860_000] },
  lateSurge: { demand: [550_000, 650_000, 750_000, 950_000, 1_150_000, 1_050_000, 900_000, 800_000], index: [1_000_000, 1_020_000, 1_080_000, 1_150_000, 1_200_000, 1_180_000, 1_150_000, 1_120_000] },
};

class Mutex { constructor() { this.p = Promise.resolve(); } run(fn) { const r = this.p.then(fn, fn); this.p = r.catch(() => {}); return r; } }

class Season {
  constructor(opts = {}) {
    this.tickSecs = opts.tickSecs || 30;
    this.nTicks = 8;
    this.deadlineTicks = opts.deadlineTicks || 5; // event deadline after tick 4 (ticks 0..4 count)
    this.preSeasonSecs = opts.preSeasonSecs || 240; // counted from create_world; setup measures ~4 s after it, the rest is planning time
    // FSS-05 timing experiment (default off): end the event market with the last day instead of a fixed 6-minute floor.
    // pm-AMM itself requires >= 300 s of market life at launch; launchSlackSecs is the margin for the keeper to launch it.
    this.alignMarket = !!opts.alignMarket;
    this.launchSlackSecs = opts.launchSlackSecs ?? 60;
    // The season is drawn from 32 fresh random bytes before the world exists, independently of the player.
    // opts.family and opts.seed are testing switches (local mode only; the hosted server refuses them).
    const drawn = G.generate(opts.seed || crypto.randomBytes(32), opts.family);
    this.scenarioName = drawn.family;
    this.sc = { demand: drawn.demand.map(d => Math.round(d * 1e6)), index: drawn.index.map(x => Math.round(x * 1e6)) };
    this.priorYes = G.priorYes(); // public: chance the heat line is reached by the deadline under the published model
    this.actLock = new Mutex(); // serialises player actions so risk checks and the transactions they guard cannot interleave
    this.log = []; this.lock = new Mutex(); this.phase = "setup"; this.error = null;
    this.rec = new L.Recorder("fss-05/playtest");
    this.revealed = []; this.city = null; this.flows = { event_delta: 0n, perp_delta: 0n };
  }

  note(kind, text, sig) { const e = { t: Date.now(), kind, text, sig: sig || null }; this.log.push(e); if (this.log.length > 200) this.log.shift(); return e; }
  async tx(label, ixs, signers, opts) { return this.lock.run(() => L.send(this.c, this.rec, label, ixs, signers, opts)); }
  async soft(label, ixs, signers) { try { return await this.tx(label, ixs, signers, { expectErr: "__soft__" }); } catch (e) { return { ok: false, errText: String(e) }; } }
  perpState(...ports) { return JSON.parse(execFileSync(TOOL, ["state", L.RPC, this.market.toBase58(), ...ports.map(p => p.toBase58())]).toString()); }

  async setup() {
    const { connection: c, genesis } = await L.guardedConnection();
    this.c = c; this.genesis = genesis;
    const K = this.K = Object.fromEntries(["payer", "author", "operator", "mm", "keeper", "player"].map(n => [n, L.newKey()]));
    for (const k of Object.values(K)) await L.airdrop(c, k.publicKey, 20);
    this.note("info", "Local identities created (scripted author, operator, market maker and keeper; your disposable player key).");
    const mint = this.mint = await spl.createMint(c, K.payer, K.payer.publicKey, null, 6);
    const ata = this.ata = {};
    for (const n of ["player", "operator", "mm"]) {
      ata[n] = (await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, K[n].publicKey)).address;
      await spl.mintTo(c, K.payer, mint, ata[n], K.payer, (n === "operator" ? 1000n : n === "mm" ? 500n : BUDGET) * DEC);
    }
    await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, sdk.PROTOCOL_DAO, true);
    const IDL = L.loadIdl();
    this.WK = new web3.PublicKey(IDL.address);
    this.wk = new anchor.Program(IDL, new anchor.AnchorProvider(c, new anchor.Wallet(K.payer), { commitment: "confirmed" }));
    this.parser = new anchor.EventParser(this.WK, new anchor.BorshCoder(IDL));
    this.pm = sdk.PmAmmClient.readOnly(c, PM_AMM, mint);
    this.ctx = { program: this.pm.program, programId: PM_AMM, collateralMint: mint, metaplexProgramId: sdk.METAPLEX_PROGRAM_ID };

    // perp market, bound to the world below
    const opFile = path.join(L.REPO, "keys", `play-operator-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(opFile), { recursive: true });
    fs.writeFileSync(opFile, JSON.stringify([...K.operator.secretKey]), { mode: 0o600 });
    const setup = JSON.parse(execFileSync(TOOL, ["setup", L.RPC, opFile, mint.toBase58(), String(1_000_000) /* public reference price 1.000: never the drawn path */, String(100n * DEC), String(100n * DEC)]).toString());
    fs.unlinkSync(opFile);
    this.market = new web3.PublicKey(setup.market); this.pvault = new web3.PublicKey(setup.vault); this.pvauth = new web3.PublicKey(setup.vault_authority);
    this.marketId = setup.market_id;

    // canonical world
    const t0 = await L.chainTime(c); this.start = t0 + this.preSeasonSecs;
    const worldId = new BN(crypto.randomInt(1e9));
    const WK = this.WK;
    [this.world] = web3.PublicKey.findProgramAddressSync([Buffer.from("world"), K.author.publicKey.toBuffer(), worldId.toArrayLike(Buffer, "le", 8)], WK);
    [this.resolver] = web3.PublicKey.findProgramAddressSync([Buffer.from("resolver"), this.world.toBuffer()], WK);
    [this.oraclePda] = web3.PublicKey.findProgramAddressSync([Buffer.from("perp_oracle"), this.world.toBuffer()], WK);
    [this.infraAuth] = web3.PublicKey.findProgramAddressSync([Buffer.from("infra"), this.world.toBuffer()], WK);
    this.P = L.commitPath(this.world, this.sc.demand.map((d, i) => ({ demand: d, indexE6: this.sc.index[i] })));
    this.deadline = this.start + this.deadlineTicks * this.tickSecs - 1;
    const rules = { merkleRoot: [...this.P.root], rulesHash: [...G.rulesHash({ tickSecs: this.tickSecs, preSeasonSecs: this.preSeasonSecs, deadlineTicks: this.deadlineTicks })], // public rules only: the same for every season
      startTs: new BN(this.start), tickIntervalSecs: new BN(this.tickSecs), tickCount: this.nTicks, eventDeadlineTs: new BN(this.deadline),
      demandThreshold: new BN(THRESHOLD.toString()), demandMax: new BN(2_000_000), indexMinE6: new BN(500_000), indexMaxE6: new BN(5_000_000), livenessGraceSecs: new BN(120) };
    await this.tx("create_world", [await this.wk.methods.createWorld(worldId, rules).accounts({ author: K.author.publicKey, world: this.world, collateralMint: mint }).instruction()], [K.author]);
    this.note("world", `World created. The season's 8 ticks are committed under Merkle root ${this.P.root.toString("hex").slice(0, 16)}…`);

    let sq = this.perpState().market.seq;
    const rot = (cur, nk, kind, epoch) => pIx([R(cur.publicKey, true), R(nk.publicKey, true), W(this.market)], [u8(65), u16(0), u64(this.marketId), u64(epoch), u8(kind), nk.publicKey.toBuffer()]);
    await this.tx("oracle role to author", [rot(K.operator, K.author, 4, sq.authority_epoch)], [K.operator, K.author]);
    await this.tx("admin role to author", [rot(K.operator, K.author, 0, sq.authority_epoch + 1)], [K.operator, K.author]);
    sq = this.perpState().market.seq;
    const b = await this.tx("bind_perp", [await this.wk.methods.bindPerp(0, new BN(this.marketId), new BN(sq.authority_epoch)).accounts({ author: K.author.publicKey, world: this.world, perpMarket: this.market, perpOracle: this.oraclePda, percolatorProgram: PERC }).instruction()], [K.author]);
    this.note("perp", "Price-protection market bound to the world: only the world moves its price; the human oracle and admin roles are burned.", b.sig);
    this.infraSink = spl.getAssociatedTokenAddressSync(mint, this.infraAuth, true);
    await this.tx("infra sink", [spl.createAssociatedTokenAccountIdempotentInstruction(K.payer.publicKey, this.infraSink, this.infraAuth, mint)], [K.payer]);

    // scripted market maker
    this.plen = Number(execFileSync(TOOL, ["plen"]).toString());
    this.prent = await c.getMinimumBalanceForRentExemption(this.plen);
    this.mmP = await this.newPortfolio(K.mm);
    await this.tx("MM init", [pIx([W(K.mm.publicKey, true), W(this.market), W(this.mmP)], [u8(1)])], [K.mm]);
    const ps = this.perpState(this.mmP).portfolios[this.mmP.toBase58()];
    await this.tx("MM deposit", await this.withCrank(this.mmP, [pIx([W(K.mm.publicKey, true), W(this.market), W(this.mmP), W(ata.mm), W(this.pvault), R(spl.TOKEN_PROGRAM_ID)], [u8(3), u64(ps.portfolio_id), u64(ps.sequence), u128(300n * DEC)])]), [K.mm, K.keeper]);

    // the player's session treasury
    [this.session] = web3.PublicKey.findProgramAddressSync([Buffer.from("session"), this.world.toBuffer(), K.player.publicKey.toBuffer()], WK);
    [this.signer] = web3.PublicKey.findProgramAddressSync([Buffer.from("session_signer"), this.session.toBuffer()], WK);
    this.vault = spl.getAssociatedTokenAddressSync(mint, this.signer, true);
    const o = await this.tx("open_session", [await this.wk.methods.openSession(new BN((BUDGET * DEC).toString())).accounts({ player: K.player.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, mint, sessionVault: this.vault, playerToken: ata.player }).instruction()], [K.player]);
    this.note("treasury", `Your session treasury opened with ${BUDGET} test tokens.`, o.sig);

    // the world's event market
    // Commits stay open until shortly before the season starts; the market lives until just past the event deadline.
    const tv = await L.chainTime(c);
    this.commitSecs = Math.max(60, this.start - tv - 10); // pm-AMM: commit window >= 1 min
    this.marketSecs = Math.max(360, this.deadline - (tv + this.commitSecs) + 15); // pm-AMM refuses a launch with < 5 min left: keep 60 s of launch slack
    if (this.alignMarket) this.marketSecs = Math.max(300 + this.launchSlackSecs, this.start + this.nTicks * this.tickSecs - (tv + this.commitSecs));
    // TEST ONLY: a market duration at pm-AMM's 5-minute floor can never launch after the commit window,
    // which drives the real on-chain refund path (refund_event_leg) for verification.
    if (process.env.WK_TEST_UNLAUNCHABLE === "1") { this.marketSecs = 300; this.note("info", "TEST MODE: this season's event market is configured so that it cannot launch (refund path)."); }
    const vaultId = new BN(crypto.randomInt(2 ** 40));
    await this.tx("init bet vault", [await sdk.buildInitializeBetVault(this.ctx, { authority: K.author.publicKey, vaultId, name: "Peak demand >= 1.0 GW",
      commitDurationSecs: this.commitSecs, marketDurationSecs: this.marketSecs, minTotal: 1n * DEC, lpBps: 5000, resolver: this.resolver, voidGraceSecs: 300, collateralMint: mint })], [K.author]);
    this.betVault = sdk.deriveBetVaultPda(PM_AMM, BigInt(vaultId.toString()));
    this.bvColl = sdk.deriveBetVaultCollateral(this.betVault, mint);
    this.position = sdk.deriveBetPositionPda(PM_AMM, this.betVault, this.signer);
    const be = await this.tx("bind_event", [await this.wk.methods.bindEvent().accounts({ author: K.author.publicKey, world: this.world, betVault: this.betVault }).instruction()], [K.author]);
    this.note("event", "Heat-wave protection market opened: resolves YES if any tick before the deadline has peak demand of at least 1.0 GW.", be.sig);
    const bv = await this.pm.fetchBetVault(this.betVault);
    this.commitEnd = Number(bv.commitEndTs); this.marketEnd = null;
    // The event market needs both sides to launch: the scripted market maker seeds 1 on each side.
    this.phase = "pre-season";
  }

  async newPortfolio(payer) {
    const kp = L.newKey();
    await this.tx("create portfolio", [web3.SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: kp.publicKey, lamports: this.prent, space: this.plen, programId: PERC })], [payer, kp]);
    return kp.publicKey;
  }
  async crankIx(portfolio) { return pIx([W(this.K.keeper.publicKey, true), W(this.market), W(portfolio)], [u8(5), u64(await this.c.getSlot("processed")), u8(1), u16(0), u8(0)]); }
  async withCrank(portfolio, ixs) {
    const st = this.perpState();
    return (st.market.asset_slot_last < (await this.c.getSlot("processed"))) ? [await this.crankIx(portfolio), ...ixs]
      : [web3.SystemProgram.transfer({ fromPubkey: this.K.keeper.publicKey, toPubkey: this.K.keeper.publicKey, lamports: 0 }), ...ixs];
  }
  inner() { return { player: this.K.player.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault, perpMarket: this.market, portfolio: this.portfolio, percolatorProgram: PERC }; }
  async pushIx() { const s = this.perpState().market.seq; return this.wk.methods.pushWorldMark(new BN(s.oracle_observation + 1), new BN(s.authority_epoch)).accounts({ caller: this.K.keeper.publicKey, world: this.world, perpMarket: this.market, perpOracle: this.oraclePda, percolatorProgram: PERC }).instruction(); }
  effQ(p) { const st = this.perpState(p); const q = BigInt(st.portfolios[p.toBase58()].position_q); const A = q > 0n ? BigInt(st.market.locks.a_long) : BigInt(st.market.locks.a_short); return q * A / 1_000_000_000_000_000n; }

  // ---------------------------------------------------------------- keeper loop (scripted)
  async run() {
    // A failed keeper round is recorded and retried; only repeated consecutive failures stop the season.
    let fails = 0;
    // `halted`: set by the server when a public guest abandons the season; the keeper stops and nothing more is sent.
    while (this.phase !== "reported" && !this.halted) {
      try {
        const now = await L.chainTime(this.c);
        if (this.revealed.length < this.nTicks && now >= this.start + this.revealed.length * this.tickSecs) await this.revealNext();
        await this.keeperTick();
        if (!this.marketEnd && now >= this.commitEnd) await this.launchEvent(now);
        if (this.revealed.length === this.nTicks && this.phase === "season") { this.phase = "awaiting-resolution"; this.note("world", "All 8 ticks revealed. The event market closes before it can be resolved."); }
        if (this.phase === "awaiting-resolution" && this.marketEnd && now > this.marketEnd) await this.resolveAndSettle();
        fails = 0;
      } catch (e) {
        fails++;
        this.lastKeeperError = String(e.stack || e);
        if (fails === 1) this.note("error", `Keeper round failed, retrying: ${String(e.message || e).split("\n")[0].slice(0, 200)}`);
        if (fails >= 20) { this.error = this.lastKeeperError; this.phase = "failed"; this.note("error", "The keeper failed 20 rounds in a row; the season is stopped."); return; }
      }
      await L.sleep(1500);
    }
  }
  async revealNext() {
    const i = this.revealed.length, t = this.P.ticks[i];
    const onChain = (await this.wk.account.world.fetch(this.world)).revealedCount;
    const r = onChain > i ? { sig: null } : await this.tx(`reveal tick${i}`, [await this.wk.methods.revealTick(i, new BN(t.demand), new BN(t.indexE6), [...t.salt], this.P.proof(i).map(p => [...p])).accounts({ revealer: this.K.keeper.publicKey, world: this.world }).instruction()], [this.K.keeper]);
    this.revealed.push({ tick: i, demand: this.sc.demand[i], index: this.sc.index[i], sig: r.sig });
    const p = await this.tx(`push mark tick${i}`, await this.withCrank(this.mmP, [await this.pushIx()]), [this.K.keeper]);
    if (this.phase === "pre-season") this.phase = "season";
    this.note("tick", `Tick ${i + 1}/8 verified: demand ${(this.sc.demand[i] / 1e6).toFixed(2)} GW, index ${(this.sc.index[i] / 1e6).toFixed(2)}. The price-protection market follows it.`, p.sig);
  }
  async keeperTick() {
    for (const p of [this.mmP, this.portfolio].filter(Boolean)) await this.soft("keeper crank", [await this.crankIx(p)], [this.K.keeper]);
    if (this.portfolio) {
      // A shrink counts as a liquidation only if no player action touched the position meanwhile.
      const acts = this.playerActs || 0, abs = x => (x < 0n ? -x : x);
      const before = BigInt(this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()].position_q);
      await this.soft("liquidation keeper", [await this.crankIx(this.portfolio), await this.crankIx(this.portfolio)], [this.K.keeper]);
      const after = BigInt(this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()].position_q);
      if ((this.playerActs || 0) === acts && abs(after) < abs(before)) {
        // The exchange trims in small steps; fold consecutive trims into one running note instead of dozens.
        const last = this.log[this.log.length - 1], text = from => `The exchange closed part of your price protection (${from} → ${Number(after) / 1e6} units): the reserved credits no longer covered its safety margin.`;
        if (last && last === this.liqNote) { last.text = text(this.liqFrom); last.t = Date.now(); }
        else { this.liqFrom = Number(before) / 1e6; this.liqNote = this.note("perp", text(this.liqFrom)); }
      }
    }
  }
  async launchEvent(now) {
    const bv = await this.pm.fetchBetVault(this.betVault);
    if (bv.commitCount === 0) { this.marketEnd = Number(bv.commitEndTs) + 1; this.eventVoidable = true; this.note("event", "No protection was committed, so the heat-wave market did not open. Your treasury has no event exposure this season."); return; }
    const r = await this.soft("launch event market", [await sdk.buildLaunchBetVault(this.ctx, { payer: this.K.author.publicKey, betVault: this.betVault, marketId: BigInt(crypto.randomInt(2 ** 40)) })], [this.K.author]);
    if (r.ok) { const b2 = await this.pm.fetchBetVault(this.betVault); this.marketEnd = Number(b2.marketEndTs); this.note("event", "Commit window closed; the event market is live until it can be resolved.", r.sig); return; }
    this.launchErr = (r.errText || "").match(/Error Message: ([^.|]*)/)?.[1] || (r.errText || "").slice(0, 80);
    // pm-AMM refuses a launch with less than 5 minutes of market left; past that the vault can never launch.
    if (Number(bv.marketEndTs) - now >= 300) return; // retry on the next keeper round
    this.marketEnd = Number(bv.commitEndTs) + 1; this.eventVoidable = true;
    const s0 = await this.wk.account.session.fetch(this.session);
    if (s0.eventState !== 1) return;
    const b = await L.tokenBal(this.c, this.vault);
    const t = await this.soft("refund_event_leg", [await this.wk.methods.refundEventLeg().accounts({ caller: this.K.keeper.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault, betVault: this.betVault, betVaultCollateral: this.bvColl, betPosition: this.position, pmAmmProgram: PM_AMM }).instruction()], [this.K.keeper]);
    this.flows.event_delta = (await L.tokenBal(this.c, this.vault)) - b;
    this.eventRefunded = !!t.ok;
    this.note("event", t.ok ? `The event market could not launch (${this.launchErr}). Your stake was refunded 1:1: ${Number(this.flows.event_delta) / 1e6} credited (measured).`
      : `The event market could not launch (${this.launchErr}) and the refund was refused (${(t.errText || "").slice(0, 80)}). Your stake is stranded in pm-AMM.`, t.sig);
  }
  async resolveAndSettle() {
    const bv = await this.pm.fetchBetVault(this.betVault);
    if (this.eventVoidable) { this.phase = "settlement"; return; }
    const r = await this.tx("resolve_event", [await this.wk.methods.resolveEvent().accounts({ caller: this.K.keeper.publicKey, world: this.world, resolver: this.resolver, betVault: this.betVault, market: bv.market, pmAmmProgram: PM_AMM }).instruction()], [this.K.keeper]);
    await this.tx("settle_bet_vault", [await sdk.buildSettleBetVault(this.ctx, { signer: this.K.keeper.publicKey, betVault: this.betVault, market: bv.market })], [this.K.keeper]);
    const w = await this.wk.account.world.fetch(this.world);
    this.note("event", `The world resolved the heat-wave market from its own revealed ticks.`, r.sig);
    const s = await this.wk.account.session.fetch(this.session);
    if (s.eventState === 1) {
      const b = await L.tokenBal(this.c, this.vault);
      const t = await this.tx("settle_event_leg", [await this.wk.methods.settleEventLeg().accounts({ caller: this.K.keeper.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault, betVault: this.betVault, betVaultCollateral: this.bvColl, betPosition: this.position, pmAmmProgram: PM_AMM }).instruction()], [this.K.keeper]);
      this.flows.event_delta = (await L.tokenBal(this.c, this.vault)) - b;
      this.note("treasury", `Event leg settled: ${Number(this.flows.event_delta) / 1e6} test tokens credited to your treasury (measured).`, t.sig);
    }
    this.worldStatus = w.status;
    this.phase = "settlement";
  }

  // ---------------------------------------------------------------- player actions
  async commitEvent(yes, amount) {
    const amt = BigInt(Math.round(Number(amount) * 1e6));
    if (await L.chainTime(this.c) >= this.commitEnd) throw new Error("The commit window has closed.");
    const ix = await this.wk.methods.commitEvent(!!yes, new BN(amt.toString())).accounts({ player: this.K.player.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault, betVault: this.betVault, betVaultCollateral: this.bvColl, betPosition: this.position, pmAmmProgram: PM_AMM }).instruction();
    if (this.eventSide !== undefined && this.eventSide !== !!yes) throw new Error("You already insured the other outcome this season: one side per season.");
    const r = await this.tx("player commit_event", [ix], [this.K.player]);
    this.eventSide = !!yes;
    await this.mmTakesOtherSide(!yes, amt);
    this.note("you", `You committed ${amount} to ${yes ? "YES (protection if the heat-wave comes)" : "NO (paid if it does not)"}.`, r.sig);
  }
  // The event market pays winners from the losing side's stake (pm-AMM Bet Vault: payout_pool x stake / winning_total,
  // no commit fee), so a one-player season needs a counterparty: the scripted underwriter (the market maker key).
  // FSS-05: it stakes so that the player's expected return is about zero under the PUBLISHED model:
  //   player YES S -> underwriter NO  S x (1 - p) / p;   player NO S -> underwriter YES  S x p / (1 - p),
  // with p = the model's chance the heat line is reached by the deadline (G.priorYes()). It matches every commit.
  // This is an illustrative actuarially neutral price, not a payout guarantee: the realised split depends on the
  // vault's settlement (rounding, LP residuals) and on which future was drawn. It is a scripted account, not a user.
  async mmTakesOtherSide(yes, amt) {
    const p = this.priorYes, ratio = yes ? p / (1 - p) : (1 - p) / p; // `yes` is the UNDERWRITER's side
    const m = BigInt(Math.max(1_000_000, Math.round(Number(amt) * ratio))); // pm-AMM minimum commit is 1 token
    const ix = await sdk.buildBetCommit(this.ctx, { signer: this.K.mm.publicKey, betVault: this.betVault, side: yes ? "yes" : "no", amount: m });
    const r = await this.soft("underwriter takes the other side", [ix], [this.K.mm]);
    if (r.ok) { this.mmSeeded = true; this.mmStake = (this.mmStake || 0n) + m; this.note("info", `The scripted underwriter staked ${(Number(m) / 1e6).toFixed(2)} on ${yes ? "YES" : "NO"} against your ${Number(amt) / 1e6}, priced so neither side is favoured under the published odds (heat by day ${this.deadlineTicks}: ${Math.round(p * 100)} %).`, r.sig); }
    else this.note("error", `The underwriter could not take the other side: ${(r.errText || "").slice(0, 120)}`);
  }
  // FSS-05 hosted game rule (application level, NOT a protocol restriction; the perp program is unchanged):
  // risk may be opened or increased only during planning, before day 1 is revealed. Afterwards the hedge can only
  // be reduced or closed: a trade must point against the current position and be no larger than it, and no new
  // collateral is accepted. Checked against the validator clock and the on-chain position, under the action lock.
  async perpRiskGate(dir, units, collateral) {
    const now = await L.chainTime(this.c);
    if (now < this.start && this.revealed.length === 0) return;
    if (Number(collateral) > 0) throw new Error("After the season starts you can only reduce or close your price protection; no new deposits.");
    const pos = this.portfolio ? this.effQ(this.portfolio) : 0n, q = BigInt(Math.round(Number(units))) * POS * (dir === "short" ? -1n : 1n);
    if (pos === 0n) throw new Error("After the season starts you can only reduce or close price protection you opened during planning.");
    if ((pos > 0n) === (q > 0n)) throw new Error("After the season starts you can only reduce or close your price protection, not add to it.");
    if ((q < 0n ? -q : q) > (pos < 0n ? -pos : pos)) throw new Error("That would reverse your price protection. After the season starts you can reduce it at most to zero (use Close).");
  }
  async openPerp(dir, units, collateral) {
    await this.perpRiskGate(dir, units, collateral);
    this.playerActs = (this.playerActs || 0) + 1;
    const q = BigInt(Math.round(Number(units))) * POS * (dir === "short" ? -1n : 1n);
    const coll = BigInt(Math.round(Number(collateral) * 1e6));
    if (!this.portfolio) {
      // The keeper starts tracking the portfolio only once perp_open has initialised it.
      const pf = await this.newPortfolio(this.K.player);
      await this.tx("perp_open", [await this.wk.methods.perpOpen().accounts({ ...this.inner(), portfolio: pf }).instruction()], [this.K.player]);
      this.portfolio = pf;
    }
    if (coll > 0n) {
      const pf = this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()];
      const d = await this.tx("perp_deposit", await this.withCrank(this.portfolio, [await this.wk.methods.perpDeposit(new BN(pf.portfolio_id), new BN(pf.sequence), new BN(coll.toString())).accounts({ inner: this.inner(), perpVault: this.pvault, perpVaultAuthority: this.pvauth, tokenProgram: spl.TOKEN_PROGRAM_ID }).instruction()]), [this.K.player, this.K.keeper]);
      this.note("you", `You moved ${collateral} from your treasury into the credits reserved for protection.`, d.sig);
    }
    const before = this.effQ(this.portfolio);
    const r = await this.trade(q);
    if (!r.ok) throw new Error(`Trade refused by the perp engine: ${(r.errText || "").slice(0, 160)}`);
    const reducing = before !== 0n && (before > 0n) !== (q > 0n);
    this.note("you", reducing ? `You reduced your price protection by ${units} (size).` : dir === "long" ? `You opened price protection against rising prices, size ${units}.` : `You opened a bet on falling prices, size ${units}.`, r.sig);
  }
  async trade(q) {
    const st = this.perpState(this.portfolio, this.mmP);
    const a = st.portfolios[this.portfolio.toBase58()], b = st.portfolios[this.mmP.toBase58()];
    const ix = await this.wk.methods.perpTrade({ portfolioId: new BN(a.portfolio_id), positionEpoch: new BN(a.position_epoch), cpPortfolioId: new BN(b.portfolio_id), cpPositionEpoch: new BN(b.position_epoch),
      sizeQ: new BN(q.toString()), execPrice: new BN(st.market.effective_price) }).accounts({ inner: this.inner(), counterparty: this.K.mm.publicKey, counterpartyPortfolio: this.mmP }).instruction();
    return this.tx("player perp_trade", await this.withCrank(this.portfolio, [ix]), [this.K.player, this.K.mm, this.K.keeper], { expectErr: "__trade__" });
  }
  async closePerp() {
    this.playerActs = (this.playerActs || 0) + 1;
    if (!this.portfolio) throw new Error("No perp position.");
    const e = this.effQ(this.portfolio);
    if (e === 0n) throw new Error("Your perp position is already flat.");
    for (const shave of [0n, e > 0n ? 1n : -1n]) {
      const r = await this.trade(-(e - shave));
      if (r.ok) { this.note("you", `You closed your price protection (${Number(e) / 1e6} units at the exchange price).`, r.sig); return; }
    }
    throw new Error("The perp engine refused the close; the keeper will retry on the next tick.");
  }
  async collectPerp() {
    if (!this.portfolio) throw new Error("No perp position.");
    let p = this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()];
    if (p.position_q !== "0") throw new Error("Close the position first: Percolator only releases collateral from a flat portfolio.");
    for (let i = 0; i < 6; i++) { await this.soft("warm-up crank", [await this.crankIx(this.portfolio)], [this.K.keeper]); await L.sleep(400); }
    p = this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()];
    const b0 = await L.tokenBal(this.c, this.vault);
    if (BigInt(p.pnl) > 0n) {
      const r = await this.tx("perp_convert_pnl", await this.withCrank(this.portfolio, [await this.wk.methods.perpConvertPnl(new BN(p.portfolio_id), new BN(p.position_epoch), new BN(p.pnl)).accounts(this.inner()).instruction()]), [this.K.player, this.K.keeper], { expectErr: "__conv__" });
      if (!r.ok) this.note("perp", `Profit of ${Number(p.pnl) / 1e6} is still held by the exchange (release refused: ${(r.errText || "").slice(0, 60)}). Try again after the next tick.`);
      else this.note("perp", `Converted ${Number(p.pnl) / 1e6} of released gains into the credits reserved for protection.`, r.sig);
      p = this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()];
    }
    const cap = BigInt(p.capital);
    if (cap > 0n) {
      const r = await this.tx("perp_withdraw", await this.withCrank(this.portfolio, [await this.wk.methods.perpWithdraw(new BN(p.portfolio_id), new BN(p.sequence), new BN(cap.toString())).accounts({ inner: this.inner(), perpVault: this.pvault, perpVaultAuthority: this.pvauth, tokenProgram: spl.TOKEN_PROGRAM_ID }).instruction()]), [this.K.player, this.K.keeper]);
      const d = (await L.tokenBal(this.c, this.vault)) - b0;
      this.flows.perp_delta += d;
      this.note("treasury", `${Number(d) / 1e6} test tokens returned from the exchange to your treasury (measured).`, r.sig);
    }
  }
  async build(units) {
    const n = BigInt(Math.round(Number(units)));
    const r = await this.tx("build_infrastructure", [await this.wk.methods.buildInfrastructure(new BN(n.toString())).accounts({ player: this.K.player.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault, infraAuthority: this.infraAuth, infraSink: this.infraSink }).instruction()], [this.K.player], { expectErr: "__build__" });
    if (!r.ok) throw new Error(/InsufficientCredit/.test(r.errText || "") ? "Not enough accounted credit in your treasury."
      : /SeasonOver/.test(r.errText || "") ? "The season is over: new capacity can no longer serve any tick." : `Build refused: ${(r.errText || "").slice(0, 120)}`);
    const k = this.revealed.length;
    this.note("you", `You built ${units} grid unit${n === 1n ? "" : "s"} (+${Number(n * UNIT_CAP) / 1e6} GW), in service from tick ${k + 1}.`, r.sig);
  }
  async report() {
    if (this.phase !== "settlement") throw new Error("The season is not settled yet.");
    if (this.portfolio && this.perpState(this.portfolio).portfolios[this.portfolio.toBase58()].position_q !== "0") throw new Error("Close your perp position first.");
    const ev = async (sig, name) => {
      const tx = await this.c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
      const e = [...this.parser.parseLogs(tx.meta.logMessages)].find(x => x.name.toLowerCase() === name.toLowerCase());
      // camelCase keys; booleans stay booleans, everything else a string
      return Object.fromEntries(Object.entries(e.data).map(([k, v]) => [k.replace(/_([a-z])/g, (_, x) => x.toUpperCase()), typeof v === "boolean" ? v : v && v.toBase58 ? v.toBase58() : String(v)]));
    };
    // The consequence is executed on-chain: blackout repairs are charged against the treasury.
    const st = await this.tx("settle_city", [await this.wk.methods.settleCity().accounts({ player: this.K.player.publicKey, world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault, infraAuthority: this.infraAuth, infraSink: this.infraSink }).instruction()], [this.K.player]);
    const settled = await ev(st.sig, "CitySettled");
    const r = await this.tx("city_outcome", [await this.wk.methods.cityOutcome().accounts({ world: this.world, session: this.session, sessionSigner: this.signer, sessionVault: this.vault }).instruction()], [this.K.keeper]);
    this.city = await ev(r.sig, "CityReport");
    this.city.sig = r.sig; this.city.settleSig = st.sig; this.city.survived = settled.survived;
    this.phase = "reported";
    const bt = Number(this.city.blackoutTicks), rc = Number(this.city.repairCost) / 1e6, rp = Number(this.city.repairPaid) / 1e6;
    this.note("world", bt === 0 ? "Season settled: your grid served every tick. No repairs were needed."
      : settled.survived ? `Season settled: ${bt} blackout tick${bt > 1 ? "s" : ""}. Your treasury paid the full repair bill of ${rc.toFixed(2)}.`
      : `Season settled: ${bt} blackout tick${bt > 1 ? "s" : ""}. The repair bill was ${rc.toFixed(2)}, but your treasury could pay only ${rp.toFixed(2)}. Parts of the city stay dark.`, st.sig);
    // Saved only after all eight ticks are revealed on-chain (their salts are public in the reveal transactions by then),
    // so an offline verifier can recompute every leaf and the Merkle root without a validator.
    const commitment = { leafDomain: "WK-LEAF-v1", nodeDomain: "WK-NODE-v1", merkleRoot: this.P.root.toString("hex"),
      ticks: this.P.ticks.map((t, i) => ({ tick: i, demand: t.demand, indexE6: t.indexE6, salt: t.salt.toString("hex"), revealSig: (this.revealed[i] || {}).sig || null })) };
    this.rec.save({ genesis: this.genesis, scenario: this.scenarioName, generator: G.VERSION, world: this.world.toBase58(), commitment, city: this.city, flows: this.flows, log: this.log, finalView: await this.view().catch(() => null) });
  }

  // ---------------------------------------------------------------- read model for the UI
  outlookFor(obs) { const k = obs.join(","); if (!this._ol || this._ol.k !== k) this._ol = { k, v: G.outlook(obs) }; return this._ol.v; }
  async view() {
    const now = await L.chainTime(this.c);
    const s = await this.wk.account.session.fetch(this.session);
    const w = await this.wk.account.world.fetch(this.world);
    const idx = BigInt(w.revealedCount > 0 ? w.lastIndexE6.toString() : "1000000");
    const unitCost = UNIT_COST * idx / 1_000_000n;
    let perp = null;
    if (this.portfolio) {
      const st = this.perpState(this.portfolio);
      const p = st.portfolios[this.portfolio.toBase58()];
      const flat = BigInt(p.position_q) === 0n;
      perp = { position_units: Number(this.effQ(this.portfolio)) / 1e6, capital: Number(p.capital) / 1e6, pnl: Number(p.pnl) / 1e6, price: Number(st.market.effective_price) / 1e6,
        // profit the engine has not let the session convert and withdraw: shown, never credited
        uncreditedClaim: flat && BigInt(p.pnl) > 0n ? Number(p.pnl) / 1e6 : 0,
        funding_paid: (Number(p.funding_long_paid) + Number(p.funding_short_paid)) / 1e6, funding_received: (Number(p.funding_long_received) + Number(p.funding_short_received)) / 1e6 };
    } else {
      perp = { position_units: 0, capital: 0, pnl: 0, price: Number(this.perpState().market.effective_price) / 1e6 };
    }
    const infraUnits = Number(s.infraUnits.toString());
    // Capacity in service at each tick: only units built before that tick was revealed.
    const byReveal = s.unitsByReveal.map(x => Number(x.toString()));
    let acc = 0; const service = [];
    for (let i = 0; i < this.nTicks; i++) {
      acc += byReveal[i]; const cap = (Number(BASE_CAPACITY) + acc * Number(UNIT_CAP)) / 1e6;
      const t = this.revealed[i]; const d = t ? t.demand / 1e6 : null; const short = d === null ? null : Math.max(0, d - cap);
      service.push({ tick: i, capacity: cap, demand: d, shortfall: short, repair: short === null ? null : Number(BigInt(Math.round(short * 1e6)) * REPAIR * BigInt(t.index) / 1_000_000n) / 1e6 });
    }
    const repairSoFar = service.reduce((a, x) => a + (x.repair || 0), 0);
    return {
      phase: this.phase, scenarioHidden: this.phase !== "reported" ? "hidden until the report" : this.scenarioName,
      // FSS-05: no future path leaves the server. The outlook is the PUBLISHED model's distribution (app/worldgen.js,
      // fixed public Monte Carlo seed) conditioned only on days already revealed on-chain.
      outlook: this.outlookFor(this.revealed.map(t => t.demand / 1e6)),
      odds: { heatByDeadlinePrior: +this.priorYes.toFixed(3), model: G.VERSION },
      scenarioLabel: this.phase !== "reported" ? null : ({ heatwave: "an early heat wave", mild: "a mild season", lateSurge: "a late surge" })[this.scenarioName],
      family: this.phase !== "reported" ? null : this.scenarioName,
      event: { outcome: w.eventStatus === 2 ? "YES" : w.eventStatus === 3 ? "NO" : null, refunded: !!this.eventRefunded, noMarket: !!this.eventVoidable && !this.eventRefunded, deadlineDay: this.deadlineTicks },
      // computed comparison for the report (not an on-chain value): the same ticks with only the base grid
      repairsWithoutUnits: this.revealed.reduce((a, t) => a + Number(BigInt(Math.max(0, t.demand - Number(BASE_CAPACITY))) * REPAIR * BigInt(t.index) / 1_000_000n) / 1e6, 0),
      now, start: this.start, tickSecs: this.tickSecs, nTicks: this.nTicks, deadline: this.deadline, commitEnd: this.commitEnd, marketEnd: this.marketEnd,
      rules: { threshold: Number(THRESHOLD) / 1e6, baseCapacity: Number(BASE_CAPACITY) / 1e6, unitCapacity: Number(UNIT_CAP) / 1e6, unitCostAtIndex1: Number(UNIT_COST) / 1e6, budget: Number(BUDGET), repairPerGwTick: Number(REPAIR) },
      ticks: this.revealed.map(t => ({ tick: t.tick, demand: t.demand / 1e6, index: t.index / 1e6, sig: t.sig })),
      treasury: { available: Number(s.available.toString()) / 1e6, eventStake: Number(s.eventStake.toString()) / 1e6, eventSide: s.eventState === 0 ? null : (s.eventSideYes ? "YES" : "NO"), eventState: s.eventState,
        eventProceeds: Number(s.eventProceeds.toString()) / 1e6, perpCollateral: Number(s.perpCollateral.toString()) / 1e6, perpProceeds: Number(s.perpProceeds.toString()) / 1e6, infraSpent: Number(s.infraSpent.toString()) / 1e6 },
      city: { units: infraUnits, capacity: (Number(BASE_CAPACITY) + infraUnits * Number(UNIT_CAP)) / 1e6, unitCost: Number(unitCost) / 1e6, peakSoFar: Math.max(0, ...this.revealed.map(t => t.demand)) / 1e6,
        service, repairSoFar, blackoutsSoFar: service.filter(x => x.shortfall > 0).length, seasonOver: this.revealed.length >= this.nTicks, settled: s.citySettled },
      perp, report: this.city, log: this.log.slice(-40), error: this.error,
      accounts: { world: this.world.toBase58(), session: this.session.toBase58(), perpMarket: this.market.toBase58(), betVault: this.betVault.toBase58() },
    };
  }
}

module.exports = { Season, SCENARIOS };
