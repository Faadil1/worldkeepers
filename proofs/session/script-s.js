// Worldkeepers localnet proof script S — integrated session treasury (event leg + infrastructure).
// One canonical world drives the event market; two player sessions protect the city differently.
// Actual settled pm-AMM proceeds (measured token deltas) change what each player can build,
// which decides whether their city keeps the lights on at the revealed peak.
// Scripted disposable accounts only; these are NOT users.
const path = require("path");
const fs = require("fs");
const anchor = require("@anchor-lang/core");
const sdk = require("@pm-amm/sdk");
const L = require("../lib/common");
const { web3, spl } = L;
const BN = require("bn.js");

const PM_AMM = new web3.PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const WK_IDL = JSON.parse(fs.readFileSync(path.join(L.REPO, "target/idl/worldkeepers.json"), "utf8"));
const WK = new web3.PublicKey(WK_IDL.address);
const DEC = 1_000_000n;
const TICK = 20, NTICKS = 8, DEADLINE_OFF = 100, COMMIT = 60, MARKET = 360;
const INFRA_UNIT_COST = 10n * DEC;

async function main() {
  const rec = new L.Recorder("session-script-s");
  const { connection: c, genesis } = await L.guardedConnection();
  rec.check("T01.genesis_guard", true, { genesis });
  const K = Object.fromEntries(["payer", "author", "ana", "ben", "keeper", "stranger", "donor"].map(n => [n, L.newKey()]));
  for (const k of Object.values(K)) await L.airdrop(c, k.publicKey, 20);
  rec.step({ label: "identities (scripted, not users)", keys: Object.fromEntries(Object.entries(K).map(([n, k]) => [n, k.publicKey.toBase58()])) });

  const mint = await spl.createMint(c, K.payer, K.payer.publicKey, null, 6);
  const ata = {};
  for (const n of ["ana", "ben", "donor"]) {
    ata[n] = (await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, K[n].publicKey)).address;
    await spl.mintTo(c, K.payer, mint, ata[n], K.payer, 1000n * DEC);
  }
  await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, sdk.PROTOCOL_DAO, true);
  const provider = new anchor.AnchorProvider(c, new anchor.Wallet(K.payer), { commitment: "confirmed" });
  const wk = new anchor.Program(WK_IDL, provider);
  const parser = new anchor.EventParser(WK, new anchor.BorshCoder(WK_IDL));
  const pm = sdk.PmAmmClient.readOnly(c, PM_AMM, mint);
  const ctx = { program: pm.program, programId: PM_AMM, collateralMint: mint, metaplexProgramId: sdk.METAPLEX_PROGRAM_ID };

  // ---- world: heat-wave season; peak 1.15M before the deadline (event = YES). Base grid 800k + 50k/unit -> needs 7 units (70 tokens).
  const t0 = await L.chainTime(c), start = t0 + 5;
  const worldId = new BN(Math.floor(Math.random() * 1e9));
  const [world] = web3.PublicKey.findProgramAddressSync([Buffer.from("world"), K.author.publicKey.toBuffer(), worldId.toArrayLike(Buffer, "le", 8)], WK);
  const [resolver] = web3.PublicKey.findProgramAddressSync([Buffer.from("resolver"), world.toBuffer()], WK);
  const [infraAuth] = web3.PublicKey.findProgramAddressSync([Buffer.from("infra"), world.toBuffer()], WK);
  const demands = [500_000, 650_000, 1_150_000, 700_000, 600_000, 500_000, 400_000, 400_000];
  const P = L.commitPath(world, demands.map((d, i) => ({ demand: d, indexE6: 1_000_000 + i * 20_000 })));
  const rules = { merkleRoot: [...P.root], rulesHash: [...Buffer.alloc(32, 1)], startTs: new BN(start), tickIntervalSecs: new BN(TICK), tickCount: NTICKS,
    eventDeadlineTs: new BN(start + DEADLINE_OFF), demandThreshold: new BN(900_000), demandMax: new BN(2_000_000),
    indexMinE6: new BN(500_000), indexMaxE6: new BN(5_000_000), livenessGraceSecs: new BN(120) };
  await L.send(c, rec, "create_world", [await wk.methods.createWorld(worldId, rules).accounts({ author: K.author.publicKey, world, collateralMint: mint }).instruction()], [K.author]);
  const vaultId = new BN(Math.floor(Math.random() * 2 ** 40));
  await L.send(c, rec, "init event bet vault (resolver = world PDA)", [await sdk.buildInitializeBetVault(ctx, { authority: K.author.publicKey, vaultId, name: "Heatwave peak > 900k",
    commitDurationSecs: COMMIT, marketDurationSecs: MARKET, minTotal: 10n * DEC, lpBps: 5000, resolver, voidGraceSecs: 300, collateralMint: mint })], [K.author]);
  const betVault = sdk.deriveBetVaultPda(PM_AMM, BigInt(vaultId.toString()));
  await L.send(c, rec, "bind_event", [await wk.methods.bindEvent().accounts({ author: K.author.publicKey, world, betVault }).instruction()], [K.author]);
  const infraSink = spl.getAssociatedTokenAddressSync(mint, infraAuth, true);
  await L.send(c, rec, "create infra sink ATA", [spl.createAssociatedTokenAccountIdempotentInstruction(K.payer.publicKey, infraSink, infraAuth, mint)], [K.payer]);

  // ---- sessions
  const S = {};
  for (const n of ["ana", "ben"]) {
    const [session] = web3.PublicKey.findProgramAddressSync([Buffer.from("session"), world.toBuffer(), K[n].publicKey.toBuffer()], WK);
    const [signer] = web3.PublicKey.findProgramAddressSync([Buffer.from("session_signer"), session.toBuffer()], WK);
    const vault = spl.getAssociatedTokenAddressSync(mint, signer, true);
    S[n] = { session, signer, vault, position: sdk.deriveBetPositionPda(PM_AMM, betVault, signer) };
    await L.send(c, rec, `${n}: open_session budget 100`, [await wk.methods.openSession(new BN(100_000_000)).accounts({ player: K[n].publicKey, world, session, sessionSigner: signer, mint, sessionVault: vault, playerToken: ata[n] }).instruction()], [K[n]]);
  }
  const bvColl = sdk.deriveBetVaultCollateral(betVault, mint);
  const commitIx = (n, yes, amt, vault = betVault) => wk.methods.commitEvent(yes, new BN(amt.toString())).accounts({ player: K[n].publicKey, world, session: S[n].session, sessionSigner: S[n].signer,
    sessionVault: S[n].vault, betVault: vault, betVaultCollateral: sdk.deriveBetVaultCollateral(vault, mint), betPosition: sdk.deriveBetPositionPda(PM_AMM, vault, S[n].signer), pmAmmProgram: PM_AMM }).instruction();

  // negatives before committing
  await L.expectReject(c, rec, "T07.over_allocation_refused", "ana commits 150 with budget 100", [await commitIx("ana", true, 150n * DEC)], [K.ana], "InsufficientCredit");
  const otherId = new BN(Math.floor(Math.random() * 2 ** 40));
  await L.send(c, rec, "init unrelated bet vault", [await sdk.buildInitializeBetVault(ctx, { authority: K.author.publicKey, vaultId: otherId, name: "unrelated", commitDurationSecs: COMMIT, marketDurationSecs: MARKET, minTotal: 10n * DEC, lpBps: 5000, resolver, voidGraceSecs: 300, collateralMint: mint })], [K.author]);
  await L.expectReject(c, rec, "T07.foreign_market_refused", "ana commits to a vault not bound to this world", [await commitIx("ana", true, 10n * DEC, sdk.deriveBetVaultPda(PM_AMM, BigInt(otherId.toString())))], [K.ana], "WrongEventVault");
  const stranger = wk.methods.commitEvent(true, new BN(1_000_000)).accounts({ player: K.stranger.publicKey, world, session: S.ana.session, sessionSigner: S.ana.signer, sessionVault: S.ana.vault, betVault, betVaultCollateral: bvColl, betPosition: S.ana.position, pmAmmProgram: PM_AMM }).instruction();
  await L.expectReject(c, rec, "T07.only_player_controls_session", "stranger spends ana's session", [await stranger], [K.stranger], "NotAuthor");

  // Ana buys event protection (YES 60); Ben bets against the heatwave (NO 40).
  await L.send(c, rec, "ana: commit_event YES 60 (protection)", [await commitIx("ana", true, 60n * DEC)], [K.ana]);
  await L.send(c, rec, "ben: commit_event NO 40", [await commitIx("ben", false, 40n * DEC)], [K.ben]);
  await L.expectReject(c, rec, "T07.single_event_leg", "ana commits twice", [await commitIx("ana", true, 1n * DEC)], [K.ana], "SessionError");

  // infra before outcome: ana can build at most 4 units with 40 credit
  const buildIx = (n, units) => wk.methods.buildInfrastructure(new BN(units)).accounts({ player: K[n].publicKey, world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault, infraAuthority: infraAuth, infraSink }).instruction();
  rec.check("WORLD.pre_settlement_credit_insufficient", 800_000 + 4 * 50_000 < 1_150_000, { anaCreditAfterCommit: 40, maxUnits: 4, capacity: 1_000_000, plannedPeak: 1_150_000 });
  await L.expectReject(c, rec, "T07.cannot_build_beyond_credit_before_settlement", "ana builds 5 units (50) with 40 credit", [await buildIx("ana", 5)], [K.ana], "InsufficientCredit");

  // external top-up into Ben's vault is never credited
  await L.send(c, rec, "donor transfers 500 directly into ben's session vault (external top-up)", [spl.createTransferInstruction(ata.donor, S.ben.vault, K.donor.publicKey, 500n * DEC)], [K.donor]);
  await L.expectReject(c, rec, "T07.external_topup_not_credited", "ben builds 7 units (70) with 60 accounted credit despite 560 in vault", [await buildIx("ben", 7)], [K.ben], "InsufficientCredit");

  // ---- reveal ticks; launch; resolve
  const reveal = i => wk.methods.revealTick(i, new BN(P.ticks[i].demand), new BN(P.ticks[i].indexE6), [...P.ticks[i].salt], P.proof(i).map(p => [...p])).accounts({ revealer: K.keeper.publicKey, world }).instruction();
  await L.waitUntil(c, start, "start");
  const bv0 = await pm.fetchBetVault(betVault);
  const commitEnd = Number(bv0.commitEndTs);
  let launched = false;
  const maybeLaunch = async () => {
    if (launched || (await L.chainTime(c)) < commitEnd) return;
    await L.send(c, rec, "launch event market (pm-AMM)", [await sdk.buildLaunchBetVault(ctx, { payer: K.author.publicKey, betVault, marketId: BigInt(Math.floor(Math.random() * 2 ** 40)) })], [K.author]);
    launched = true;
  };
  for (let i = 0; i <= 5; i++) {
    const due = start + i * TICK;
    while ((await L.chainTime(c)) < due) { await maybeLaunch(); await L.sleep(2000); }
    await L.send(c, rec, `reveal tick${i}`, [await reveal(i)], [K.keeper]);
    await maybeLaunch();
  }
  if (!launched) { await L.waitUntil(c, commitEnd, "commit end"); await maybeLaunch(); }
  const bv = await pm.fetchBetVault(betVault);
  const market = bv.market;
  const settleIx = n => wk.methods.settleEventLeg().accounts({ caller: K.keeper.publicKey, world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault, betVault, betVaultCollateral: bvColl, betPosition: S[n].position, pmAmmProgram: PM_AMM }).instruction();
  await L.expectReject(c, rec, "T08.settle_before_resolution_refused", "settle ana before the world resolves", [await settleIx("ana")], [K.keeper], "NotResolvable");
  await L.waitUntil(c, Number(bv.marketEndTs) + 1, "market end");
  await L.send(c, rec, "resolve_event (permissionless keeper)", [await wk.methods.resolveEvent().accounts({ caller: K.keeper.publicKey, world, resolver, betVault, market, pmAmmProgram: PM_AMM }).instruction()], [K.keeper]);
  await L.send(c, rec, "settle_bet_vault (pm-AMM, permissionless)", [await sdk.buildSettleBetVault(ctx, { signer: K.keeper.publicKey, betVault, market })], [K.keeper]);

  // ---- settlement credited once
  const settled = {};
  for (const n of ["ana", "ben"]) {
    const before = await L.tokenBal(c, S[n].vault);
    const sBefore = await wk.account.session.fetch(S[n].session);
    await L.send(c, rec, `${n}: settle_event_leg`, [await settleIx(n)], [K.keeper]);
    const after = await L.tokenBal(c, S[n].vault);
    const sAfter = await wk.account.session.fetch(S[n].session);
    settled[n] = { vaultDelta: (after - before).toString(), creditDelta: (BigInt(sAfter.available.toString()) - BigInt(sBefore.available.toString())).toString(), proceeds: sAfter.eventProceeds.toString() };
    rec.check(`T07.${n}_credit_equals_measured_delta`, settled[n].vaultDelta === settled[n].creditDelta, settled[n]);
    const r = await L.send(c, rec, `${n}: settle_event_leg retry`, [await settleIx(n)], [K.keeper], { expectErr: "AlreadySettled" });
    const sRetry = await wk.account.session.fetch(S[n].session);
    rec.check(`T08.${n}_retry_cannot_double_credit`, r.matched && sRetry.available.toString() === sAfter.available.toString() && (await L.tokenBal(c, S[n].vault)) === after, { retrySig: r.sig, err: r.errText && r.errText.slice(0, 120) });
  }

  // ---- consequences: build infrastructure from settled credit
  // infrastructure is priced in the world's latest verified index
  const wNow = await wk.account.world.fetch(world);
  const unitCost = INFRA_UNIT_COST * BigInt(wNow.lastIndexE6.toString()) / 1_000_000n;
  rec.step({ label: "unit cost at build time", index_e6: wNow.lastIndexE6.toString(), unitCost: unitCost.toString() });
  const sa = await wk.account.session.fetch(S.ana.session);
  const anaUnits = Number(BigInt(sa.available.toString()) / unitCost);
  await L.send(c, rec, `ana: build_infrastructure ${anaUnits} units from settled proceeds`, [await buildIx("ana", anaUnits)], [K.ana]);
  const sb = await wk.account.session.fetch(S.ben.session);
  const benUnits = Number(BigInt(sb.available.toString()) / unitCost);
  if (benUnits > 0) await L.send(c, rec, `ben: build_infrastructure ${benUnits} units`, [await buildIx("ben", benUnits)], [K.ben]);

  const report = async n => {
    const r = await L.send(c, rec, `${n}: city_outcome`, [await wk.methods.cityOutcome().accounts({ world, session: S[n].session, sessionSigner: S[n].signer, sessionVault: S[n].vault }).instruction()], [K.keeper]);
    const tx = await c.getTransaction(r.sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    const ev = [...parser.parseLogs(tx.meta.logMessages)].find(e => e.name === "cityReport" || e.name === "CityReport");
    return Object.fromEntries(Object.entries(ev.data).map(([k, v]) => [k, v && v.toString ? v.toString() : v]));
  };
  const city = { ana: await report("ana"), ben: await report("ben") };
  const lit = r => String(r.lightsOn ?? r.lights_on) === "true";
  rec.check("WORLD.proceeds_change_city_outcome", lit(city.ana) && !lit(city.ben), city);
  rec.check("T06.session_liability_covered", ["ana", "ben"].every(n => (city[n].liabilityCovered ?? city[n].liability_covered) + "" === "true"), city);
  rec.check("T07.external_topup_reported_unaccounted", (city.ben.unaccountedExternal ?? city.ben.unaccounted_external) === (500n * DEC).toString(), { ben: city.ben });

  // ---- global reconciliation
  const snap = await L.mintSnapshot(c, mint);
  rec.check("T06.token_conservation", snap.total === snap.supply, { supply: snap.supply, sum: snap.total });
  const sink = await L.tokenBal(c, infraSink);
  const spent = BigInt((await wk.account.session.fetch(S.ana.session)).infraSpent.toString()) + BigInt((await wk.account.session.fetch(S.ben.session)).infraSpent.toString());
  rec.check("T06.infra_sink_matches_spend", sink === spent, { sink, spent });

  rec.save({ genesis, world: world.toBase58(), betVault: betVault.toBase58(), market: market.toBase58(), sessions: Object.fromEntries(Object.entries(S).map(([n, s]) => [n, { session: s.session.toBase58(), vault: s.vault.toBase58() }])), settled, city });
  const failed = rec.checks.filter(x => !x.pass);
  console.log(`\n${rec.checks.length - failed.length}/${rec.checks.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
