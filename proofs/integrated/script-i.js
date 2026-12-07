// Worldkeepers localnet proof script I — integrated vertical slice.
//
// ONE canonical world (Merkle-committed ticks) drives BOTH primitives:
//   - conditional event protection: the world's own pm-AMM Bet Vault, resolved only by the
//     world's resolver PDA from the revealed demand predicate;
//   - continuous exposure: a Percolator perpetual whose mark target only the world's oracle PDA
//     can push, and only with the latest verified tick index (the human oracle role is burned).
// Each player's session treasury funds both legs from one budget, credits only MEASURED settled
// token deltas, and pays for city infrastructure priced in the same world index.
// V0.4 consequence rule: a grid unit serves only ticks revealed after it is built (no hindsight);
// every blackout tick becomes a repair bill priced in that tick's verified index, and settle_city
// charges it against the treasury. Every player pre-builds the SAME 2 units, so the damage is
// identical and only the financial legs decide how much of it each city can repair.
//
// Every account here is a disposable scripted identity on localnet. They are NOT users.
const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const anchor = require("@anchor-lang/core");
const sdk = require("@pm-amm/sdk");
const L = require("../lib/common");
const { web3, spl } = L;
const BN = require("bn.js");

const PM_AMM = new web3.PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const PERC = new web3.PublicKey("Perco1ator111111111111111111111111111111111");
const WK_IDL = JSON.parse(fs.readFileSync(path.join(L.REPO, "target/idl/worldkeepers.json"), "utf8"));
const WK = new web3.PublicKey(WK_IDL.address);
const TOOL = path.join(L.REPO, "proofs/perp/target/release/wk_perp_tool");
const DEC = 1_000_000n;
const POS = 1_000_000n; // percolator POS_SCALE (one base unit)
const TICK = 20, NTICKS = 8, DEADLINE_OFF = 100, COMMIT = 60, MARKET = 360;
const BASE_CAPACITY = 800_000n, UNIT_CAP = 50_000n, UNIT_COST = 10n * DEC;

// Season script (immutable, committed before anyone acts): heat-wave demand spike at tick 2
// (event = YES), energy/materials index rising 1.00 -> 1.40 and staying there after the deadline.
const DEMANDS = [600_000, 800_000, 1_250_000, 900_000, 800_000, 700_000, 600_000, 500_000];
const INDEX = [1_000_000, 1_050_000, 1_150_000, 1_250_000, 1_350_000, 1_400_000, 1_400_000, 1_400_000];

const u8 = n => Buffer.from([n]);
const u16 = n => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = n => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const u128 = n => { const b = Buffer.alloc(16); b.writeBigUInt64LE(BigInt(n) & 0xffffffffffffffffn); b.writeBigUInt64LE(BigInt(n) >> 64n, 8); return b; };
const pIx = (keys, data) => new web3.TransactionInstruction({ programId: PERC, keys, data: Buffer.concat(data) });
const W = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: true });
const R = (pubkey, isSigner = false) => ({ pubkey, isSigner, isWritable: false });

async function main() {
  const rec = new L.Recorder("integrated-script-i");
  const { connection: c, genesis } = await L.guardedConnection();
  rec.check("T01.genesis_guard", true, { genesis, rpc: L.RPC });
  const names = ["payer", "author", "operator", "mm", "keeper", "stranger", "ana", "ben", "cara", "dev", "eve"];
  const K = Object.fromEntries(names.map(n => [n, L.newKey()]));
  for (const k of Object.values(K)) await L.airdrop(c, k.publicKey, 20);
  fs.writeFileSync(path.join(L.REPO, "keys", `script-i-run-${Date.now()}.json`), JSON.stringify(Object.fromEntries(Object.entries(K).map(([n, k]) => [n, [...k.secretKey]]))), { mode: 0o600 });
  rec.step({ label: "identities (scripted localnet keys, NOT users)", keys: Object.fromEntries(Object.entries(K).map(([n, k]) => [n, k.publicKey.toBase58()])) });
  const PLAYERS = ["ana", "ben", "cara", "dev", "eve"];
  const PLAN = {
    ana: { event: "yes", stake: 30n, perp: 50n, coll: 20n, note: "event protection + long index exposure" },
    ben: { event: "no", stake: 30n, perp: -50n, coll: 40n, note: "bets against the heat-wave and short the index (margined to survive)" },
    cara: { perp: 50n, coll: 20n, note: "index exposure only" },
    dev: { event: "yes", stake: 30n, note: "event protection only" },
    eve: { note: "control: neither primitive" },
  };
  rec.step({ label: "session plan", plan: Object.fromEntries(Object.entries(PLAN).map(([k, v]) => [k, { ...v, stake: v.stake && String(v.stake), perp: v.perp && String(v.perp), coll: v.coll && String(v.coll) }])) });

  // ---- collateral mint shared by BOTH markets and the sessions
  const mint = await spl.createMint(c, K.payer, K.payer.publicKey, null, 6);
  const ata = {};
  for (const n of [...PLAYERS, "operator", "mm"]) {
    ata[n] = (await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, K[n].publicKey)).address;
    await spl.mintTo(c, K.payer, mint, ata[n], K.payer, (n === "operator" ? 1000n : n === "mm" ? 500n : 100n) * DEC);
  }
  const daoAta = (await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, sdk.PROTOCOL_DAO, true)).address;
  const minted = (5n * 100n + 1000n + 500n) * DEC;

  const provider = new anchor.AnchorProvider(c, new anchor.Wallet(K.payer), { commitment: "confirmed" });
  const wk = new anchor.Program(WK_IDL, provider);
  const parser = new anchor.EventParser(WK, new anchor.BorshCoder(WK_IDL));
  const pm = sdk.PmAmmClient.readOnly(c, PM_AMM, mint);
  const ctx = { program: pm.program, programId: PM_AMM, collateralMint: mint, metaplexProgramId: sdk.METAPLEX_PROGRAM_ID };

  // ---- perp market (operator funds insurance + per-side backing; operator is NOT the oracle after bind)
  const opFile = path.join(L.REPO, "keys", `operator-${Date.now()}.json`);
  fs.writeFileSync(opFile, JSON.stringify([...K.operator.secretKey]), { mode: 0o600 });
  const setup = JSON.parse(execFileSync(TOOL, ["setup", L.RPC, opFile, mint.toBase58(), String(INDEX[0]), String(100n * DEC), String(100n * DEC)]).toString());
  fs.unlinkSync(opFile);
  for (const s of setup.log) rec.step({ label: s.step, signature: s.signature, ok: s.ok, err: s.err });
  const market = new web3.PublicKey(setup.market), pvault = new web3.PublicKey(setup.vault), pvauth = new web3.PublicKey(setup.vault_authority);
  const marketId = setup.market_id;
  const perpState = (...ports) => JSON.parse(execFileSync(TOOL, ["state", L.RPC, market.toBase58(), ...ports.map(p => p.toBase58())]).toString());
  const slotNow = () => c.getSlot("processed");
  const crankIx = async (portfolio, signer = K.keeper) => pIx([W(signer.publicKey, true), W(market), W(portfolio)], [u8(5), u64(await slotNow()), u8(1), u16(0), u8(0)]);
  // Percolator rejects actions on a stale market: prefix ONE crank when the asset is behind.
  const withCrank = async (portfolio, ixs) => {
    const st = perpState();
    // When the market is already current, a keeper no-op keeps the signer set identical.
    return (st.market.asset_slot_last < (await slotNow())) ? [await crankIx(portfolio), ...ixs]
      : [web3.SystemProgram.transfer({ fromPubkey: K.keeper.publicKey, toPubkey: K.keeper.publicKey, lamports: 0 }), ...ixs];
  };
  const keeperSend = async (label, ixs, signers = [K.keeper]) => {
    try { return await L.send(c, rec, label, ixs, signers, { expectErr: "__keeper__" }); } catch (e) { rec.step({ label, error: String(e).slice(0, 200) }); return { ok: false }; }
  };

  // ---- canonical world
  const t0 = await L.chainTime(c), start = t0 + 100;
  const worldId = new BN(Math.floor(Math.random() * 1e9));
  const [world] = web3.PublicKey.findProgramAddressSync([Buffer.from("world"), K.author.publicKey.toBuffer(), worldId.toArrayLike(Buffer, "le", 8)], WK);
  const [resolver] = web3.PublicKey.findProgramAddressSync([Buffer.from("resolver"), world.toBuffer()], WK);
  const [oraclePda] = web3.PublicKey.findProgramAddressSync([Buffer.from("perp_oracle"), world.toBuffer()], WK);
  const [infraAuth] = web3.PublicKey.findProgramAddressSync([Buffer.from("infra"), world.toBuffer()], WK);
  const P = L.commitPath(world, DEMANDS.map((d, i) => ({ demand: d, indexE6: INDEX[i] })));
  const rules = { merkleRoot: [...P.root], rulesHash: [...require("crypto").createHash("sha256").update(JSON.stringify({ DEMANDS, INDEX, TICK, NTICKS })).digest()],
    startTs: new BN(start), tickIntervalSecs: new BN(TICK), tickCount: NTICKS, eventDeadlineTs: new BN(start + DEADLINE_OFF),
    demandThreshold: new BN(1_000_000), demandMax: new BN(2_000_000), indexMinE6: new BN(500_000), indexMaxE6: new BN(5_000_000), livenessGraceSecs: new BN(120) };
  await L.send(c, rec, "create_world (rules + Merkle root committed)", [await wk.methods.createWorld(worldId, rules).accounts({ author: K.author.publicKey, world, collateralMint: mint }).instruction()], [K.author]);

  // perp market bound to the world: the operator hands the oracle role to the world PDA and the
  // asset-admin role is burned. The operator key signs as the current authority (author == operator
  // role here is played by the author: give the author the operator's authority first).
  // Percolator's asset admin/oracle is the market creator (operator); rotate both to the author
  // so the world author performs the bind in one instruction.
  const sq0 = perpState().market.seq;
  const rot = (cur, newKey, kind, epoch) => pIx([R(cur.publicKey, true), R(newKey.publicKey, true), W(market)],
    [u8(65), u16(0), u64(marketId), u64(epoch), u8(kind), newKey.publicKey.toBuffer()]);
  await L.send(c, rec, "operator hands oracle role to author (pre-bind)", [rot(K.operator, K.author, 4, sq0.authority_epoch)], [K.operator, K.author]);
  await L.send(c, rec, "operator hands asset-admin role to author (pre-bind)", [rot(K.operator, K.author, 0, sq0.authority_epoch + 1)], [K.operator, K.author]);
  const bindPerpIx = (signer, ep, mkt = market) => wk.methods.bindPerp(0, new BN(marketId), new BN(ep)).accounts({ author: signer.publicKey, world, perpMarket: mkt, perpOracle: oraclePda, percolatorProgram: PERC }).instruction();
  let sq = perpState().market.seq;
  await L.expectReject(c, rec, "PERP.bind_only_author", "stranger binds perp market", [await bindPerpIx(K.stranger, sq.authority_epoch)], [K.stranger], "NotAuthor");
  await L.send(c, rec, "bind_perp (oracle -> world PDA, asset admin burned)", [await bindPerpIx(K.author, sq.authority_epoch)], [K.author]);
  await L.expectReject(c, rec, "PERP.bind_write_once", "bind_perp again", [await bindPerpIx(K.author, perpState().market.seq.authority_epoch)], [K.author], "AlreadyBound");
  sq = perpState().market.seq;
  const humanPush = (who, mark) => pIx([R(who.publicKey, true), W(market)], [u8(36), u16(0), u64(marketId), u64(0), u64(mark), u64(sq.oracle_observation + 1), u64(sq.authority_epoch)]);
  await L.expectReject(c, rec, "PERP.author_cannot_push_mark", "author pushes a mark directly to Percolator", [humanPush(K.author, 2_000_000)], [K.author], "Error");
  await L.expectReject(c, rec, "PERP.operator_cannot_push_mark", "operator pushes a mark directly to Percolator", [humanPush(K.operator, 2_000_000)], [K.operator], "Error");
  await L.expectReject(c, rec, "PERP.author_cannot_reclaim_oracle", "author tries to rotate oracle role back to itself", [rot(K.author, K.author, 4, sq.authority_epoch)], [K.author], "Error");
  const pushIx = async (mkt = market) => { const s = perpState().market.seq; return wk.methods.pushWorldMark(new BN(s.oracle_observation + 1), new BN(s.authority_epoch)).accounts({ caller: K.keeper.publicKey, world, perpMarket: mkt, perpOracle: oraclePda, percolatorProgram: PERC }).instruction(); };
  await L.expectReject(c, rec, "PERP.no_push_before_first_reveal", "push_world_mark before any tick is revealed", [await pushIx()], [K.keeper], "NoIndexYet");
  const infraSink = spl.getAssociatedTokenAddressSync(mint, infraAuth, true);
  await L.send(c, rec, "create infra sink", [spl.createAssociatedTokenAccountIdempotentInstruction(K.payer.publicKey, infraSink, infraAuth, mint)], [K.payer]);

  // ---- market maker portfolio (scripted liquidity, owner-signed directly on Percolator)
  const plen = Number(execFileSync(TOOL, ["plen"]).toString());
  const prent = await c.getMinimumBalanceForRentExemption(plen);
  const newPortfolio = async (label, payer) => {
    const kp = L.newKey();
    await L.send(c, rec, label, [web3.SystemProgram.createAccount({ fromPubkey: payer.publicKey, newAccountPubkey: kp.publicKey, lamports: prent, space: plen, programId: PERC })], [payer, kp]);
    return kp.publicKey;
  };
  const mmP = await newPortfolio("create MM portfolio account", K.mm);
  await L.send(c, rec, "MM init portfolio", [pIx([W(K.mm.publicKey, true), W(market), W(mmP)], [u8(1)])], [K.mm]);
  let ps = perpState(mmP).portfolios[mmP.toBase58()];
  await L.send(c, rec, "MM deposit 300", await withCrank(mmP, [pIx([W(K.mm.publicKey, true), W(market), W(mmP), W(ata.mm), W(pvault), R(spl.TOKEN_PROGRAM_ID)], [u8(3), u64(ps.portfolio_id), u64(ps.sequence), u128(300n * DEC)])]), [K.mm, K.keeper]);

  // ---- sessions
  const S = {};
  for (const n of PLAYERS) {
    const [session] = web3.PublicKey.findProgramAddressSync([Buffer.from("session"), world.toBuffer(), K[n].publicKey.toBuffer()], WK);
    const [signer] = web3.PublicKey.findProgramAddressSync([Buffer.from("session_signer"), session.toBuffer()], WK);
    const vault = spl.getAssociatedTokenAddressSync(mint, signer, true);
    S[n] = { session, signer, vault };
    await L.send(c, rec, `${n}: open_session budget 100`, [await wk.methods.openSession(new BN(100_000_000)).accounts({ player: K[n].publicKey, world, session, sessionSigner: signer, mint, sessionVault: vault, playerToken: ata[n] }).instruction()], [K[n]]);
  }
  const inner = (n, portfolio = S[n].portfolio, signer = K[n]) => ({ player: signer.publicKey, world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault, perpMarket: market, portfolio, percolatorProgram: PERC });
  const fundsIx = (kind, n, amount, opts = {}) => {
    const pf = perpState(opts.portfolio || S[n].portfolio).portfolios[(opts.portfolio || S[n].portfolio).toBase58()];
    return wk.methods[kind](new BN(pf.portfolio_id), new BN(pf.sequence), new BN(amount.toString())).accounts({ inner: inner(n, opts.portfolio, opts.signer), perpVault: pvault, perpVaultAuthority: pvauth, tokenProgram: spl.TOKEN_PROGRAM_ID }).instruction();
  };
  const tradeIx = (n, sizeQ, price) => {
    const st = perpState(S[n].portfolio, mmP);
    const a = st.portfolios[S[n].portfolio.toBase58()], b = st.portfolios[mmP.toBase58()];
    return wk.methods.perpTrade({ portfolioId: new BN(a.portfolio_id), positionEpoch: new BN(a.position_epoch), cpPortfolioId: new BN(b.portfolio_id), cpPositionEpoch: new BN(b.position_epoch),
      sizeQ: new BN(sizeQ.toString()), execPrice: new BN(price.toString()) }).accounts({ inner: inner(n), counterparty: K.mm.publicKey, counterpartyPortfolio: mmP }).instruction();
  };

  // event market bound to the world
  const vaultId = new BN(Math.floor(Math.random() * 2 ** 40));
  await L.send(c, rec, "init event bet vault (resolver = world PDA)", [await sdk.buildInitializeBetVault(ctx, { authority: K.author.publicKey, vaultId, name: "Heatwave peak > 1.0M",
    commitDurationSecs: COMMIT, marketDurationSecs: MARKET, minTotal: 10n * DEC, lpBps: 5000, resolver, voidGraceSecs: 300, collateralMint: mint })], [K.author]);
  const betVault = sdk.deriveBetVaultPda(PM_AMM, BigInt(vaultId.toString()));
  const bvColl = sdk.deriveBetVaultCollateral(betVault, mint);
  for (const n of PLAYERS) S[n].position = sdk.deriveBetPositionPda(PM_AMM, betVault, S[n].signer);
  await L.send(c, rec, "bind_event", [await wk.methods.bindEvent().accounts({ author: K.author.publicKey, world, betVault }).instruction()], [K.author]);

  // event commits (bet vault commit window)
  const commitIx = (n, yes, amt) => wk.methods.commitEvent(yes, new BN(amt.toString())).accounts({ player: K[n].publicKey, world, session: S[n].session, sessionSigner: S[n].signer,
    sessionVault: S[n].vault, betVault, betVaultCollateral: bvColl, betPosition: S[n].position, pmAmmProgram: PM_AMM }).instruction();
  for (const n of PLAYERS) if (PLAN[n].event) await L.send(c, rec, `${n}: commit_event ${PLAN[n].event.toUpperCase()} ${PLAN[n].stake}`, [await commitIx(n, PLAN[n].event === "yes", PLAN[n].stake * DEC)], [K[n]]);

  // perp legs: session-owned portfolios, funded from accounted credit, traded against the MM
  for (const n of PLAYERS) if (PLAN[n].perp) {
    S[n].portfolio = await newPortfolio(`${n}: create session portfolio account`, K[n]);
    await L.send(c, rec, `${n}: perp_open (portfolio owned by session signer PDA)`, [await wk.methods.perpOpen().accounts(inner(n)).instruction()], [K[n]]);
  }
  await L.expectReject(c, rec, "T07.perp_deposit_over_credit_refused", "ana deposits 80 with 70 credit", await withCrank(S.ana.portfolio, [await fundsIx("perpDeposit", "ana", 80n * DEC)]), [K.ana, K.keeper], "InsufficientCredit");
  await L.expectReject(c, rec, "T07.perp_stranger_cannot_move_session_funds", "stranger deposits ana's session credit", await withCrank(S.ana.portfolio, [await fundsIx("perpDeposit", "ana", 1n * DEC, { signer: K.stranger })]), [K.stranger, K.keeper], "NotAuthor");
  await L.expectReject(c, rec, "T07.perp_foreign_portfolio_refused", "ana's session used with cara's portfolio", await withCrank(S.cara.portfolio, [await fundsIx("perpDeposit", "ana", 1n * DEC, { portfolio: S.cara.portfolio })]), [K.ana, K.keeper], "SessionError");
  for (const n of PLAYERS) if (PLAN[n].perp) {
    await L.send(c, rec, `${n}: perp_deposit ${PLAN[n].coll}`, await withCrank(S[n].portfolio, [await fundsIx("perpDeposit", n, PLAN[n].coll * DEC)]), [K[n], K.keeper]);
    const px = BigInt(perpState().market.effective_price);
    await L.send(c, rec, `${n}: perp_trade ${PLAN[n].perp > 0 ? "LONG" : "SHORT"} ${PLAN[n].perp > 0n ? PLAN[n].perp : -PLAN[n].perp}u @ ${px}`, await withCrank(S[n].portfolio, [await tradeIx(n, PLAN[n].perp * POS, px)]), [K[n], K.mm, K.keeper]);
  }
  await L.expectReject(c, rec, "T05.oversized_trade_refused_by_margin", "cara adds 500u on 20 collateral", await withCrank(S.cara.portfolio, [await tradeIx("cara", 500n * POS, BigInt(perpState().market.effective_price))]), [K.cara, K.mm, K.keeper], "Error");
  await L.expectReject(c, rec, "T05.withdraw_with_open_position_refused", "ana withdraws 1 while long", await withCrank(S.ana.portfolio, [await fundsIx("perpWithdraw", "ana", 1n * DEC)]), [K.ana, K.keeper], "Error");
  const directWithdraw = pIx([W(K.ana.publicKey, true), W(market), W(S.ana.portfolio), W(ata.ana), W(pvault), R(pvauth), R(spl.TOKEN_PROGRAM_ID)], [u8(4), u64(0), u64(0), u128(1n * DEC)]);
  await L.expectReject(c, rec, "T07.player_cannot_bypass_session_to_percolator", "ana calls Percolator Withdraw on the session portfolio to her own wallet", [directWithdraw], [K.ana], "Error");
  // ---- plan ahead: every player pre-builds the same 2 grid units before the season (index 1.00)
  const buildIx = (n, units) => wk.methods.buildInfrastructure(new BN(units.toString())).accounts({ player: K[n].publicKey, world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault, infraAuthority: infraAuth, infraSink }).instruction();
  for (const n of PLAYERS) await L.send(c, rec, `${n}: build_infrastructure 2 units before the season`, [await buildIx(n, 2)], [K[n]]);
  rec.step({ label: "after opening legs", perp: perpState(mmP, ...PLAYERS.filter(n => S[n].portfolio).map(n => S[n].portfolio)) });

  // ---- the season: reveal ticks, push the verified index, keep the perp cranked, launch the event market
  const reveal = i => wk.methods.revealTick(i, new BN(P.ticks[i].demand), new BN(P.ticks[i].indexE6), [...P.ticks[i].salt], P.proof(i).map(p => [...p])).accounts({ revealer: K.keeper.publicKey, world }).instruction();
  const commitEnd = Number((await pm.fetchBetVault(betVault)).commitEndTs);
  let launched = false, liquidation = [], benLastQ = null;
  const ports = () => [mmP, ...PLAYERS.filter(n => S[n].portfolio).map(n => S[n].portfolio)];
  const keeperTick = async (label) => {
    // re-publish the CURRENT verified index (EWMA target), then crank every portfolio; Ben's
    // portfolio gets the refresh+liquidate double crank in one transaction.
    const w = await wk.account.world.fetch(world);
    if (w.revealedCount > 0) await keeperSend(`${label}: push_world_mark ${w.lastIndexE6}`, await withCrank(mmP, [await pushIx()]));
    for (const p of ports()) await keeperSend(`${label}: crank`, [await crankIx(p)]);
    if (S.ben.portfolio) {
      const before = perpState(S.ben.portfolio).portfolios[S.ben.portfolio.toBase58()].position_q;
      const r = await keeperSend(`${label}: double crank ben (liquidation keeper)`, [await crankIx(S.ben.portfolio), await crankIx(S.ben.portfolio)]);
      const st = perpState(S.ben.portfolio);
      const after = st.portfolios[S.ben.portfolio.toBase58()].position_q;
      if (after !== before) liquidation.push({ label, signature: r.sig, before, after, effective_price: st.market.effective_price, insurance: st.market.insurance });
      benLastQ = after;
    }
    if (!launched && (await L.chainTime(c)) >= commitEnd) {
      await L.send(c, rec, "launch event market (pm-AMM)", [await sdk.buildLaunchBetVault(ctx, { payer: K.author.publicKey, betVault, marketId: BigInt(Math.floor(Math.random() * 2 ** 40)) })], [K.author]);
      launched = true;
    }
  };
  const pushSeries = [];
  while ((await L.chainTime(c)) < start) { await keeperTick("pre-season"); await L.sleep(1500); }
  for (let i = 0; i < NTICKS; i++) {
    while ((await L.chainTime(c)) < start + i * TICK) { await keeperTick(`pre-tick${i}`); await L.sleep(1500); }
    await L.send(c, rec, `reveal tick${i} (demand ${DEMANDS[i]}, index ${INDEX[i]})`, [await reveal(i)], [K.keeper]);
    const r = await L.send(c, rec, `push_world_mark after tick${i}`, await withCrank(mmP, [await pushIx()]), [K.keeper]);
    const tx = await c.getTransaction(r.sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const ev = [...parser.parseLogs(tx.meta.logMessages)].find(e => /worldMarkPushed/i.test(e.name));
    pushSeries.push({ tick: i, pushed_mark: ev && ev.data.markE6 ? ev.data.markE6.toString() : (ev && String(ev.data.mark_e6)), revealed_index: INDEX[i], effective_price: perpState().market.effective_price, sig: r.sig });
    if (i === 2) {
      await L.expectReject(c, rec, "PERP.push_wrong_market_refused", "push_world_mark into a market not bound to the world", [await pushIx(pvault)], [K.keeper], "WrongPerpMarket");
      const stale = perpState().market.seq;
      const replay = wk.methods.pushWorldMark(new BN(stale.oracle_observation), new BN(stale.authority_epoch)).accounts({ caller: K.keeper.publicKey, world, perpMarket: market, perpOracle: oraclePda, percolatorProgram: PERC }).instruction();
      await L.expectReject(c, rec, "PERP.stale_observation_sequence_refused", "replay an already-used observation sequence", await withCrank(mmP, [await replay]), [K.keeper], "Error");
    }
  }
  rec.check("WORLD.perp_mark_follows_only_verified_ticks", pushSeries.every(p => String(p.pushed_mark) === String(p.revealed_index)), pushSeries);

  // ---- after the event deadline: the perpetual is still open and keeps accruing
  const w1 = await wk.account.world.fetch(world);
  const afterDeadline = perpState(...ports());
  const openAfter = PLAYERS.filter(n => S[n].portfolio).map(n => ({ n, q: afterDeadline.portfolios[S[n].portfolio.toBase58()].position_q }));
  rec.check("T05.positions_survive_event_deadline", (await L.chainTime(c)) > Number(w1.rules.eventDeadlineTs) && openAfter.every(x => x.q !== "0"), { now: await L.chainTime(c), deadline: w1.rules.eventDeadlineTs.toString(), openAfter });

  // keep cranking until the event market can be resolved
  let bv = await pm.fetchBetVault(betVault);
  while ((await L.chainTime(c)) <= Number(bv.marketEndTs)) { await keeperTick("post-season"); await L.sleep(2000); bv = await pm.fetchBetVault(betVault); }
  // V0.3 run6 showed that a partial liquidation auto-deleverages every opposite-side holder and leaves
  // 1-atom prior-epoch legs that block FinalizeResetSide and winners' ConvertReleasedPnl (see report).
  // This slice therefore margins the losing short to survive; the keeper still double-cranks it each tick.
  rec.check("T05.losing_short_margined_no_liquidation_dust", liquidation.length === 0 && benLastQ === String(-50n * POS), { liquidation, benLastQ });
  const fund = perpState(...ports());
  const pf = k => fund.portfolios[k.toBase58()];
  const fl = PLAYERS.filter(n => S[n].portfolio).map(n => ({ n, ...pf(S[n].portfolio) }));
  const longPaid = fl.concat([{ n: "mm", ...pf(mmP) }]).reduce((a, x) => a + BigInt(x.funding_long_paid), 0n), shortRecv = fl.concat([{ n: "mm", ...pf(mmP) }]).reduce((a, x) => a + BigInt(x.funding_short_received), 0n);
  const shortPaid = fl.concat([{ n: "mm", ...pf(mmP) }]).reduce((a, x) => a + BigInt(x.funding_short_paid), 0n), longRecv = fl.concat([{ n: "mm", ...pf(mmP) }]).reduce((a, x) => a + BigInt(x.funding_long_received), 0n);
  const fundingDust = (longPaid - shortRecv) + (shortPaid - longRecv);
  rec.check("T05.funding_nonzero_and_conserved", (longPaid + shortPaid) > 0n && (fundingDust < 0n ? -fundingDust : fundingDust) <= 1000n, { longPaid, shortRecv, shortPaid, longRecv, fundingDust, portfolios: fund.portfolios });

  // ---- event resolution and settlement (measured, idempotent)
  const resolveIx = await wk.methods.resolveEvent().accounts({ caller: K.keeper.publicKey, world, resolver, betVault, market: bv.market, pmAmmProgram: PM_AMM }).instruction();
  await L.send(c, rec, "resolve_event (world predicate -> YES)", [resolveIx], [K.keeper]);
  await L.send(c, rec, "settle_bet_vault", [await sdk.buildSettleBetVault(ctx, { signer: K.keeper.publicKey, betVault, market: bv.market })], [K.keeper]);
  const settleIx = n => wk.methods.settleEventLeg().accounts({ caller: K.keeper.publicKey, world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault, betVault, betVaultCollateral: bvColl, betPosition: S[n].position, pmAmmProgram: PM_AMM }).instruction();
  const flows = {};
  for (const n of PLAYERS) flows[n] = { event_delta: 0n, perp_delta: 0n };
  for (const n of PLAYERS) if (PLAN[n].event) {
    const b = await L.tokenBal(c, S[n].vault);
    await L.send(c, rec, `${n}: settle_event_leg`, [await settleIx(n)], [K.keeper]);
    flows[n].event_delta = (await L.tokenBal(c, S[n].vault)) - b;
    const s1 = await wk.account.session.fetch(S[n].session);
    const r = await L.send(c, rec, `${n}: settle_event_leg retry`, [await settleIx(n)], [K.keeper], { expectErr: "AlreadySettled" });
    const s2 = await wk.account.session.fetch(S[n].session);
    rec.check(`T08.${n}_event_retry_no_double_credit`, r.matched && s1.available.toString() === s2.available.toString(), { sig: r.sig });
  }

  // ---- perp wind-down: close against the MM at the engine price, warm up, convert released PnL, withdraw.
  // Percolator refuses ALL trades on an asset while any account on it is loss-stale (EngineLockActive=21),
  // e.g. right after a partial liquidation. Keeper rounds refresh every account; the liquidated residual
  // (ben) is closed first. Every attempt is recorded.
  const keeperRound = async (label) => {
    for (const p of ports()) await keeperSend(`${label}: crank`, [await crankIx(p)]);
    if (S.ben.portfolio) await keeperSend(`${label}: double crank ben`, [await crankIx(S.ben.portfolio), await crankIx(S.ben.portfolio)]);
  };
  // After a liquidation Percolator auto-deleverages the opposite side (A-index < 1): closes must use
  // the EFFECTIVE quantity (basis * A), the deleveraged side is drain-only, and the liquidated residual
  // can only close against a remaining opposite-side holder. Every attempt is recorded.
  const closeAttempts = [];
  const effQ = (p) => { const st = perpState(p); const q = BigInt(st.portfolios[p.toBase58()].position_q);
    const A = q > 0n ? BigInt(st.market.locks.a_long) : BigInt(st.market.locks.a_short); return q * A / 1_000_000_000_000_000n; };
  const attempt = async (label, mk, signers) => {
    for (const shave of [0n, 1n]) {
      const r = await L.send(c, rec, `${label}${shave ? " (minus 1 atom)" : ""}`, await withCrank(mmP, [await mk(shave)]), [...signers, K.keeper], { expectErr: "__attempt__" });
      closeAttempts.push({ label, shave: String(shave), ok: r.ok, sig: r.sig, err: r.errText && r.errText.slice(0, 140) });
      if (r.ok) return true;
    }
    return false;
  };
  const sessTradeIx = (na, nb, size) => {
    const st = perpState(S[na].portfolio, S[nb].portfolio);
    const a = st.portfolios[S[na].portfolio.toBase58()], b = st.portfolios[S[nb].portfolio.toBase58()];
    return wk.methods.perpTradeSessions({ portfolioId: new BN(a.portfolio_id), positionEpoch: new BN(a.position_epoch), cpPortfolioId: new BN(b.portfolio_id), cpPositionEpoch: new BN(b.position_epoch),
      sizeQ: new BN(size.toString()), execPrice: new BN(st.market.effective_price) })
      .accounts({ inner: inner(na), playerB: K[nb].publicKey, sessionB: S[nb].session, sessionSignerB: S[nb].signer, portfolioB: S[nb].portfolio }).instruction();
  };
  {
    const st = perpState(S.ben.portfolio, S.cara.portfolio); const a = st.portfolios[S.ben.portfolio.toBase58()], b = st.portfolios[S.cara.portfolio.toBase58()];
    const forged = await wk.methods.perpTradeSessions({ portfolioId: new BN(a.portfolio_id), positionEpoch: new BN(a.position_epoch), cpPortfolioId: new BN(b.portfolio_id), cpPositionEpoch: new BN(b.position_epoch), sizeQ: new BN(1_000_000), execPrice: new BN(st.market.effective_price) })
      .accounts({ inner: inner("ben"), playerB: K.stranger.publicKey, sessionB: S.cara.session, sessionSignerB: S.cara.signer, portfolioB: S.cara.portfolio }).instruction();
    await L.expectReject(c, rec, "T07.session_trade_needs_counterparty_player", "ben trades against cara's session signed by a stranger", [forged], [K.ben, K.stranger], "NotAuthor");
  }
  await keeperRound("pre-close");
  rec.step({ label: "pre-close engine state", perp: perpState(...ports()) });
  for (let pass = 0; pass < 3; pass++) {
    // longs close against the MM's remaining short
    for (const n of ["ana", "cara"]) {
      const e = effQ(S[n].portfolio), mmShort = -effQ(mmP);
      const amt = e < mmShort ? e : mmShort;
      if (e > 0n && amt > 0n) await attempt(`${n}: perp_trade close ${amt} (effective) vs MM`, async shave => tradeIx(n, -(amt - shave), BigInt(perpState().market.effective_price)), [K[n], K.mm]);
    }
    // the liquidated short closes against remaining long sessions (both players sign)
    for (const n of ["cara", "ana"]) {
      const bq = -effQ(S.ben.portfolio), e = effQ(S[n].portfolio);
      const amt = bq < e ? bq : e;
      if (bq > 0n && amt > 0n) await attempt(`ben buys ${amt} from ${n} (perp_trade_sessions)`, async shave => sessTradeIx("ben", n, amt - shave), [K.ben, K[n]]);
    }
    await keeperRound(`post-close pass ${pass}`);
    if (["ana", "ben", "cara"].every(n => effQ(S[n].portfolio) === 0n)) break;
  }
  for (let i = 0; i < 6; i++) { await keeperRound(`residue reset ${i}`); if (["ana", "ben", "cara"].every(n => perpState(S[n].portfolio).portfolios[S[n].portfolio.toBase58()].position_q === "0")) break; await L.sleep(800); }
  rec.check("T05.all_session_positions_closed", ["ana", "ben", "cara"].every(n => perpState(S[n].portfolio).portfolios[S[n].portfolio.toBase58()].position_q === "0"), { closeAttempts });
  for (let i = 0; i < 14; i++) { for (const p of ports()) await keeperSend(`warmup crank ${i}`, [await crankIx(p)]); await L.sleep(500); }
  for (const n of PLAYERS) if (S[n].portfolio) {
    let p = perpState(S[n].portfolio).portfolios[S[n].portfolio.toBase58()];
    if (BigInt(p.pnl) > 0n) {
      await L.expectReject(c, rec, `T05.${n}_unconverted_pnl_not_withdrawable`, `${n} withdraws capital+pnl before conversion`, await withCrank(S[n].portfolio, [await fundsIx("perpWithdraw", n, BigInt(p.capital) + BigInt(p.pnl))]), [K[n], K.keeper], "Error");
      await L.send(c, rec, `${n}: perp_convert_pnl ${p.pnl}`, await withCrank(S[n].portfolio, [await wk.methods.perpConvertPnl(new BN(p.portfolio_id), new BN(p.position_epoch), new BN(p.pnl)).accounts(inner(n)).instruction()]), [K[n], K.keeper]);
      p = perpState(S[n].portfolio).portfolios[S[n].portfolio.toBase58()];
    }
    const cap = BigInt(p.capital);
    if (cap > 0n) {
      const b = await L.tokenBal(c, S[n].vault);
      await L.send(c, rec, `${n}: perp_withdraw ${cap} into session vault`, await withCrank(S[n].portfolio, [await fundsIx("perpWithdraw", n, cap)]), [K[n], K.keeper]);
      flows[n].perp_delta = (await L.tokenBal(c, S[n].vault)) - b;
    }
    rec.step({ label: `${n}: perp leg closed`, portfolio: perpState(S[n].portfolio).portfolios[S[n].portfolio.toBase58()] });
  }

  // ---- consequences: the season is over; repairs are charged against each treasury (on-chain)
  await L.expectReject(c, rec, "T07.build_after_season_refused", "eve builds with hindsight after the last tick", [await buildIx("eve", 1)], [K.eve], "SeasonOver");
  const evOf = async (sig, name) => {
    const tx = await c.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const ev = [...parser.parseLogs(tx.meta.logMessages)].find(e => e.name.toLowerCase() === name.toLowerCase());
    // normalised: camelCase keys, every value a string ("true"/"false" for booleans)
    return Object.fromEntries(Object.entries(ev.data).map(([k, v]) => [k.replace(/_([a-z])/g, (_, x) => x.toUpperCase()), String(v && v.toBase58 ? v.toBase58() : v)]));
  };
  const city = {}, settledCity = {};
  for (const n of PLAYERS) {
    const b0 = await L.tokenBal(c, S[n].vault);
    const st = await L.send(c, rec, `${n}: settle_city (pay blackout repairs)`, [await wk.methods.settleCity().accounts({ player: K[n].publicKey, world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault, infraAuthority: infraAuth, infraSink }).instruction()], [K[n]]);
    settledCity[n] = { ...(await evOf(st.sig, "CitySettled")), measuredDebit: (b0 - await L.tokenBal(c, S[n].vault)).toString(), sig: st.sig };
    const r = await L.send(c, rec, `${n}: city_outcome`, [await wk.methods.cityOutcome().accounts({ world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault }).instruction()], [K.keeper]);
    city[n] = await evOf(r.sig, "CityReport");
    const sf = await wk.account.session.fetch(S[n].session);
    const ledger = BigInt(sf.budget.toString()) - BigInt(sf.eventStake.toString()) + BigInt(sf.eventProceeds.toString()) - BigInt(sf.perpCollateral.toString()) + BigInt(sf.perpProceeds.toString()) - BigInt(sf.infraSpent.toString()) - BigInt(sf.repairPaid.toString());
    rec.check(`T06.${n}_session_ledger_reconciles`, ledger === BigInt(sf.available.toString()) && BigInt(sf.available.toString()) === BigInt(city[n].vaultBalance ?? city[n].vault_balance)
      && BigInt(sf.eventProceeds.toString()) === flows[n].event_delta && BigInt(sf.perpProceeds.toString()) === flows[n].perp_delta && settledCity[n].measuredDebit === sf.repairPaid.toString(),
      { budget: sf.budget, eventStake: sf.eventStake, eventProceeds: sf.eventProceeds, measuredEventDelta: flows[n].event_delta, perpCollateral: sf.perpCollateral, perpProceeds: sf.perpProceeds, measuredPerpDelta: flows[n].perp_delta, infraSpent: sf.infraSpent, repairPaid: sf.repairPaid, measuredRepairDebit: settledCity[n].measuredDebit, available: sf.available, ledger });
  }
  // standing = credit left after repairs minus repairs left unpaid (negative = city left partly dark)
  const unpaid = n => BigInt(city[n].repairCost) - BigInt(city[n].repairPaid), survived = n => settledCity[n].survived === "true";
  const standing = n => BigInt(city[n].available) - unpaid(n);
  const table = Object.fromEntries(PLAYERS.map(n => [n, { blackoutTicks: city[n].blackoutTicks, unserved: city[n].unservedDemand, repairCost: city[n].repairCost, repairPaid: city[n].repairPaid, unpaid: unpaid(n), available: city[n].available, standing: standing(n), survived: survived(n) }]));
  rec.check("WORLD.equal_infrastructure_equal_damage", PLAYERS.every(n => city[n].repairCost === city.eve.repairCost && city[n].blackoutTicks === "1"), table);
  rec.check("WORLD.event_leg_alone_improves_recovery", standing("dev") > standing("eve"), { dev: table.dev, eve: table.eve });
  rec.check("WORLD.perp_leg_alone_improves_recovery", standing("cara") > standing("eve"), { cara: table.cara, eve: table.eve });
  rec.check("WORLD.joint_legs_fully_repair_city", survived("ana") && unpaid("ana") === 0n && standing("ana") > standing("dev") && standing("ana") > standing("cara"), { ana: table.ana, dev: table.dev, cara: table.cara });
  rec.check("WORLD.control_cannot_fully_repair", !survived("eve") && unpaid("eve") > 0n, { eve: table.eve });
  rec.check("WORLD.losing_both_legs_leaves_city_darkest", !survived("ben") && standing("ben") < standing("eve"), { ben: table.ben, eve: table.eve });
  rec.check("WORLD.season_complete_for_report", PLAYERS.every(n => String(city[n].seasonComplete ?? city[n].season_complete) === "true"), {});

  // ---- global reconciliation
  const snap = await L.mintSnapshot(c, mint);
  rec.check("T06.token_conservation", snap.total === snap.supply && snap.supply === minted, { supply: snap.supply, sum: snap.total, minted });
  const fin = perpState(...ports());
  const pv = await L.tokenBal(c, pvault);
  const m = fin.market;
  const engineResidual = pv - BigInt(m.c_tot) - BigInt(m.insurance) - BigInt(m.pnl_pos_tot);
  rec.check("T06.perp_vault_equals_engine_and_covers_liabilities", pv === BigInt(m.vault) && engineResidual >= 0n,
    { perpVaultTokens: pv, engineVault: m.vault, capital: m.c_tot, insurance: m.insurance, positivePnl: m.pnl_pos_tot, residual_backing_plus_dust: engineResidual, backingDeposited: 200n * DEC });
  const sink = await L.tokenBal(c, infraSink);
  let spent = 0n; for (const n of PLAYERS) { const x = await wk.account.session.fetch(S[n].session); spent += BigInt(x.infraSpent.toString()) + BigInt(x.repairPaid.toString()); }
  rec.check("T06.infra_sink_matches_spend_and_repairs", sink === spent, { sink, spent });
  const mmFinal = fin.portfolios[mmP.toBase58()];
  rec.step({ label: "final perp state", perp: fin, mmFinal, daoFees: await L.tokenBal(c, daoAta) });

  rec.save({ genesis, mint: mint.toBase58(), world: world.toBase58(), betVault: betVault.toBase58(), eventMarket: bv.market.toBase58(), perpMarket: market.toBase58(), perpVault: pvault.toBase58(),
    oraclePda: oraclePda.toBase58(), resolver: resolver.toBase58(), root: P.root.toString("hex"), sessions: Object.fromEntries(PLAYERS.map(n => [n, { session: S[n].session.toBase58(), vault: S[n].vault.toBase58(), portfolio: S[n].portfolio ? S[n].portfolio.toBase58() : null }])),
    plan: Object.fromEntries(Object.entries(PLAN).map(([k, v]) => [k, v.note])), flows, city, settledCity, standing: Object.fromEntries(PLAYERS.map(n => [n, standing(n).toString()])), pushSeries, liquidation });
  const failed = rec.checks.filter(x => !x.pass);
  console.log(`\n${rec.checks.length - failed.length}/${rec.checks.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
