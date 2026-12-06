// Worldkeepers localnet proof script A — PREDICT Bet Vault v2 route.
// Runs three worlds concurrently against the DUMPED devnet pm-AMM binary:
//   W-YES  : demand spike before the deadline        -> resolves YES
//   W-NO   : spike only AFTER the deadline            -> resolves NO
//   W-VOID : author withholds reveals                 -> liveness failure + pm-AMM void
// All keys are generated per run and discarded. Localnet only (guarded).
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
const usd = n => BigInt(Math.round(n * 1e6));

const TICK = 20, NTICKS = 8, DEADLINE_OFF = 100; // ticks 0..5 are eligible for the predicate
const COMMIT = 60, MARKET = 360, VOID_GRACE = 300, LIVENESS_GRACE = 120;
const THRESHOLD = 900_000; // demand units (kW, integer)

async function main() {
  const rec = new L.Recorder("predict-script-a");
  const { connection: c, genesis } = await L.guardedConnection();
  rec.check("T01.genesis_guard", genesis !== L.DEVNET_GENESIS && genesis !== L.MAINNET_GENESIS, { rpc: L.RPC, genesis });
  const pmInfo = await c.getAccountInfo(PM_AMM);
  rec.step({ label: "pm-amm program account", executable: pmInfo.executable, owner: pmInfo.owner.toBase58(),
    fixtureSha256: fs.readFileSync(path.join(L.REPO, "fixtures/programs/SHA256SUMS"), "utf8").trim().split("\n") });

  // ---- disposable identities (scripted test accounts; NOT users)
  const K = Object.fromEntries(["payer", "author", "playerA", "playerB", "traderC", "traderD", "keeper", "stranger"].map(n => [n, L.newKey()]));
  for (const k of Object.values(K)) await L.airdrop(c, k.publicKey, 20);
  rec.step({ label: "identities", keys: Object.fromEntries(Object.entries(K).map(([n, k]) => [n, k.publicKey.toBase58()])) });

  // ---- collateral: local classic SPL mint, 6 decimals (validates "any SPL mint" at runtime)
  const mint = await spl.createMint(c, K.payer, K.payer.publicKey, null, 6);
  const foreignMint = await spl.createMint(c, K.payer, K.payer.publicKey, null, 6);
  const ata = {};
  for (const n of ["author", "playerA", "playerB", "traderC", "traderD"]) {
    ata[n] = (await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, K[n].publicKey)).address;
    await spl.mintTo(c, K.payer, mint, ata[n], K.payer, 1000n * DEC);
  }
  // pm-AMM swaps pay 50% of the fee to the protocol DAO's ATA for the collateral mint: create it locally.
  const daoAta = (await spl.getOrCreateAssociatedTokenAccount(c, K.payer, mint, sdk.PROTOCOL_DAO, true)).address;
  const minted = 5000n * DEC;
  rec.step({ label: "collateral", mint: mint.toBase58(), foreignMint: foreignMint.toBase58(), daoAta: daoAta.toBase58(), minted });

  // ---- clients
  const wallet = new anchor.Wallet(K.payer);
  const provider = new anchor.AnchorProvider(c, wallet, { commitment: "confirmed" });
  const wk = new anchor.Program(WK_IDL, provider);
  const pm = sdk.PmAmmClient.readOnly(c, PM_AMM, mint);
  const ctx = { program: pm.program, programId: PM_AMM, collateralMint: mint, metaplexProgramId: sdk.METAPLEX_PROGRAM_ID };
  const ctxForeign = { ...ctx, collateralMint: foreignMint };

  const t0 = await L.chainTime(c);
  const start = t0 + 5;
  const mkWorld = async (tag, demands, id) => {
    const worldId = new BN(id);
    const [world] = web3.PublicKey.findProgramAddressSync([Buffer.from("world"), K.author.publicKey.toBuffer(), worldId.toArrayLike(Buffer, "le", 8)], WK);
    const [resolver] = web3.PublicKey.findProgramAddressSync([Buffer.from("resolver"), world.toBuffer()], WK);
    const path_ = L.commitPath(world, demands.map((d, i) => ({ demand: d, indexE6: 80_000_000 + i * 5_000_000 })));
    const rules = {
      merkleRoot: [...path_.root], rulesHash: [...Buffer.alloc(32, tag.length)],
      startTs: new BN(start), tickIntervalSecs: new BN(TICK), tickCount: NTICKS,
      eventDeadlineTs: new BN(start + DEADLINE_OFF), demandThreshold: new BN(THRESHOLD), demandMax: new BN(2_000_000),
      indexMinE6: new BN(10_000_000), indexMaxE6: new BN(500_000_000), livenessGraceSecs: new BN(LIVENESS_GRACE),
    };
    const ix = await wk.methods.createWorld(worldId, rules).accounts({ author: K.author.publicKey, world, collateralMint: mint }).instruction();
    await L.send(c, rec, `${tag}: create_world`, [ix], [K.author]);
    return { tag, world, resolver, path: path_, worldId };
  };
  const base = Math.floor(Math.random() * 1e9);
  const W = {
    yes: await mkWorld("W-YES", [400_000, 500_000, 950_000, 600_000, 300_000, 200_000, 100_000, 100_000], base + 1),
    no: await mkWorld("W-NO", [400_000, 500_000, 600_000, 700_000, 800_000, 850_000, 990_000, 100_000], base + 2), // spike at tick 6 = after deadline
    void: await mkWorld("W-VOID", [400_000, 500_000, 600_000, 700_000, 800_000, 850_000, 100_000, 100_000], base + 3),
  };

  // ---- bet vaults: resolver = world resolver PDA
  const mkVault = async (w, extra = {}) => {
    const vaultId = new BN(Math.floor(Math.random() * 2 ** 40));
    const ix = await sdk.buildInitializeBetVault(extra.ctx || ctx, {
      authority: K.author.publicKey, vaultId, name: `Worldkeepers ${w ? w.tag : "x"}`,
      commitDurationSecs: COMMIT, marketDurationSecs: MARKET, minTotal: 10n * DEC, lpBps: 5000,
      resolver: extra.resolver || (w && w.resolver), voidGraceSecs: VOID_GRACE, collateralMint: extra.mint || mint,
    });
    await L.send(c, rec, `init bet vault ${w ? w.tag : ""} ${extra.note || ""}`, [ix], [K.author]);
    return sdk.deriveBetVaultPda(PM_AMM, BigInt(vaultId.toString()));
  };
  for (const w of Object.values(W)) w.vault = await mkVault(w);
  rec.check("MINT.local_spl_mint_accepted", true, "initialize_bet_vault accepted a locally created classic SPL mint (6 dp) on the dumped binary");

  // Token-2022 mint must be rejected (pm-AMM uses Account<Mint> of the classic Token program)
  const t22 = await spl.createMint(c, K.payer, K.payer.publicKey, null, 6, undefined, undefined, spl.TOKEN_2022_PROGRAM_ID);
  try {
    const ix = await sdk.buildInitializeBetVault({ ...ctx, collateralMint: t22 }, {
      authority: K.author.publicKey, vaultId: 77, name: "t22", commitDurationSecs: COMMIT, marketDurationSecs: MARKET,
      minTotal: 10n * DEC, lpBps: 5000, resolver: W.yes.resolver, voidGraceSecs: VOID_GRACE, collateralMint: t22 });
    await L.expectReject(c, rec, "MINT.token2022_rejected", "init bet vault with Token-2022 mint", [ix], [K.author], "Error");
  } catch (e) { rec.check("MINT.token2022_rejected", true, `client-side refusal: ${String(e).slice(0, 120)}`); }

  // ---- bind_event negatives then positives
  const bindIx = (w, vault, signer) => wk.methods.bindEvent().accounts({ author: signer.publicKey, world: w.world, betVault: vault }).instruction();
  const vaultWrongResolver = await mkVault(W.yes, { resolver: K.author.publicKey, note: "(resolver = author key)" });
  await L.expectReject(c, rec, "BIND.resolver_must_be_world_pda", "bind vault whose resolver is a human key", [await bindIx(W.yes, vaultWrongResolver, K.author)], [K.author], "ResolverMismatch");
  const vaultForeign = await mkVault(W.yes, { ctx: ctxForeign, mint: foreignMint, note: "(foreign mint)" });
  await L.expectReject(c, rec, "T01.foreign_mint_refused", "bind vault using a foreign mint", [await bindIx(W.yes, vaultForeign, K.author)], [K.author], "MintMismatch");
  await L.expectReject(c, rec, "BIND.only_author", "stranger binds", [await bindIx(W.yes, W.yes.vault, K.stranger)], [K.stranger], "NotAuthor");
  for (const w of Object.values(W)) await L.send(c, rec, `${w.tag}: bind_event`, [await bindIx(w, w.vault, K.author)], [K.author]);
  await L.expectReject(c, rec, "BIND.write_once", "re-bind", [await bindIx(W.yes, W.no.vault, K.author)], [K.author], "AlreadyBound");

  // ---- commits: two committers per vault (scripted, not users)
  for (const w of Object.values(W)) {
    await L.send(c, rec, `${w.tag}: A commits YES 60`, [await sdk.buildBetCommit(ctx, { signer: K.playerA.publicKey, betVault: w.vault, side: "yes", amount: 60n * DEC })], [K.playerA]);
    await L.send(c, rec, `${w.tag}: B commits NO 40`, [await sdk.buildBetCommit(ctx, { signer: K.playerB.publicKey, betVault: w.vault, side: "no", amount: 40n * DEC })], [K.playerB]);
  }

  // ---- tick reveal negatives (W-YES) while waiting for commit window
  const reveal = (w, i, over = {}) => {
    const t = w.path.ticks[i];
    return wk.methods.revealTick(i, new BN(over.demand ?? t.demand), new BN(over.indexE6 ?? t.indexE6), [...(over.salt ?? t.salt)], (over.proof ?? w.path.proof(i)).map(p => [...p]))
      .accounts({ revealer: K.keeper.publicKey, world: w.world }).instruction();
  };
  await L.waitUntil(c, start, "start_ts");
  await L.expectReject(c, rec, "T03.tampered_tick", "reveal tick0 with tampered demand", [await reveal(W.yes, 0, { demand: 999_999 })], [K.keeper], "InvalidProof");
  await L.expectReject(c, rec, "T03.wrong_salt", "reveal tick0 with wrong salt", [await reveal(W.yes, 0, { salt: Buffer.alloc(32, 7) })], [K.keeper], "InvalidProof");
  await L.expectReject(c, rec, "T03.out_of_order", "reveal tick1 before tick0", [await reveal(W.yes, 1)], [K.keeper], "TickOutOfOrder");
  await L.expectReject(c, rec, "T03.out_of_bounds", "reveal tick0 with index above bounds", [await reveal(W.yes, 0, { indexE6: 900_000_000 })], [K.keeper], "ValueOutOfBounds");
  for (const w of Object.values(W)) await L.send(c, rec, `${w.tag}: reveal tick0`, [await reveal(w, 0)], [K.keeper]);
  await L.expectReject(c, rec, "T03.replay", "replay tick0", [await reveal(W.yes, 0)], [K.keeper], "TickReplay");
  await L.expectReject(c, rec, "T03.too_early", "reveal tick1 before eligibility", [await reveal(W.yes, 1)], [K.keeper], "TickNotYetEligible");

  // ---- launch after commit window
  const launch = async w => {
    const bv = await pm.fetchBetVault(w.vault);
    await L.waitUntil(c, Number(bv.commitEndTs), `${w.tag} commit end`);
    const marketId = BigInt(Math.floor(Math.random() * 2 ** 40));
    await L.send(c, rec, `${w.tag}: launch`, [await sdk.buildLaunchBetVault(ctx, { payer: K.author.publicKey, betVault: w.vault, marketId })], [K.author]);
    w.market = (await pm.fetchBetVault(w.vault)).market;
    w.marketEnd = Number(bv.marketEndTs);
  };
  for (const w of Object.values(W)) await launch(w);

  // ---- outside traders (single-side holders): C buys YES, D buys NO, in every market
  const yesNoAtas = async (owner, market) => {
    const yes = sdk.deriveYesMint(PM_AMM, market), no = sdk.deriveNoMint(PM_AMM, market);
    const a = spl.getAssociatedTokenAddressSync(yes, owner), b = spl.getAssociatedTokenAddressSync(no, owner);
    return { yes, no, a, b, ixs: [spl.createAssociatedTokenAccountIdempotentInstruction(owner, a, owner, yes), spl.createAssociatedTokenAccountIdempotentInstruction(owner, b, owner, no)] };
  };
  for (const w of Object.values(W)) {
    for (const [who, dir] of [["traderC", "usdcToYes"], ["traderD", "usdcToNo"]]) {
      const t = await yesNoAtas(K[who].publicKey, w.market);
      const ix = await sdk.buildSwap(ctx, { signer: K[who].publicKey, market: w.market, direction: dir, amountIn: 5n * DEC, minOutput: 0, creatorAuthority: w.vault });
      await L.send(c, rec, `${w.tag}: ${who} ${dir} 5`, [...t.ixs, ix], [K[who]]);
    }
  }

  // ---- reveal the rest of the eligible ticks (W-VOID withholds from tick 3 on)
  const revealUpTo = async (w, last) => {
    for (let i = (await wk.account.world.fetch(w.world)).revealedCount; i <= last; i++) {
      await L.waitUntil(c, start + i * TICK, `${w.tag} tick${i}`);
      await L.send(c, rec, `${w.tag}: reveal tick${i}`, [await reveal(w, i)], [K.keeper]);
    }
  };
  await revealUpTo(W.yes, 2); // tick2 = 950k >= threshold -> event_hit
  await revealUpTo(W.void, 2);
  await revealUpTo(W.no, 5);  // all predicate ticks, none >= threshold

  const resolveIx = (w, vault = w.vault, market = w.market) => wk.methods.resolveEvent()
    .accounts({ caller: K.keeper.publicKey, world: w.world, resolver: w.resolver, betVault: vault, market, pmAmmProgram: PM_AMM }).instruction();

  // premature resolution: predicate known (YES) but pm-AMM market not expired
  await L.expectReject(c, rec, "T04.premature_resolve_rejected", "W-YES resolve before market end", [await resolveIx(W.yes)], [K.keeper], "MarketNotExpired");
  await L.expectReject(c, rec, "T04.incomplete_predicate_refused", "W-VOID resolve with withheld ticks", [await resolveIx(W.void)], [K.keeper], "PredicateIncomplete");
  await L.expectReject(c, rec, "T04.cross_world_vault_refused", "W-YES resolve passing W-NO vault", [await resolveIx(W.yes, W.no.vault, W.no.market)], [K.keeper], "WrongEventVault");
  // human keys cannot resolve directly on pm-AMM
  for (const who of ["author", "stranger"]) {
    const ix = await sdk.buildResolveBetVault(ctx, { resolver: K[who].publicKey, betVault: W.yes.vault, market: W.yes.market, side: "no" });
    await L.expectReject(c, rec, `T04.direct_resolve_by_${who}_rejected`, `${who} calls pm-AMM resolve_bet_vault`, [ix], [K[who]], "Unauthorized");
  }
  const wNoState = await wk.account.world.fetch(W.no.world);
  rec.check("T03.deadline_boundary", !wNoState.eventHit, { note: "W-NO spike is at tick6 (after deadline) and is not yet revealed; predicate ticks 0..5 all below threshold", revealed: wNoState.revealedCount });

  // ---- wait for market end, resolve
  await L.waitUntil(c, W.yes.marketEnd + 1, "market end");
  const snapBefore = await L.mintSnapshot(c, mint);
  for (const w of [W.yes, W.no]) await L.send(c, rec, `${w.tag}: resolve_event (permissionless, keeper)`, [await resolveIx(w)], [K.keeper]);
  for (const [w, side] of [[W.yes, 1], [W.no, 2]]) {
    const m = await pm.fetchMarket(w.market);
    const ws = await wk.account.world.fetch(w.world);
    rec.check(`T04.${w.tag}_outcome_matches_predicate`, m.resolved && m.winningSide === side, { winningSide: m.winningSide, expected: side, worldStatus: ws.eventStatus, peak: ws.peakDemand.toString() });
  }
  await L.expectReject(c, rec, "T04.double_resolve_refused", "W-YES resolve again", [await resolveIx(W.yes)], [K.keeper], "NotResolvable");

  // ---- settle + claims (committers via claim_bet; outside traders via claim_winnings)
  const claims = {};
  for (const w of [W.yes, W.no]) {
    await L.send(c, rec, `${w.tag}: settle_bet_vault`, [await sdk.buildSettleBetVault(ctx, { signer: K.keeper.publicKey, betVault: w.vault, market: w.market })], [K.keeper]);
    for (const p of ["playerA", "playerB"]) {
      const before = await L.tokenBal(c, ata[p]);
      await L.send(c, rec, `${w.tag}: ${p} claim_bet`, [await sdk.buildClaimBet(ctx, { signer: K[p].publicKey, betVault: w.vault })], [K[p]]);
      const after = await L.tokenBal(c, ata[p]);
      claims[`${w.tag}.${p}`] = (after - before).toString();
      const again = await L.send(c, rec, `${w.tag}: ${p} claim_bet again`, [await sdk.buildClaimBet(ctx, { signer: K[p].publicKey, betVault: w.vault })], [K[p]], { expectErr: "Error" });
      const after2 = await L.tokenBal(c, ata[p]);
      rec.check(`T04.${w.tag}.${p}_reclaim_pays_zero`, after2 === after, { firstDelta: (after - before).toString(), secondTxOk: again.ok, secondDelta: (after2 - after).toString(), err: again.errText });
    }
    for (const p of ["traderC", "traderD"]) {
      const before = await L.tokenBal(c, ata[p]);
      const r = await L.send(c, rec, `${w.tag}: ${p} claim_winnings`, [await sdk.buildClaimWinnings(ctx, { signer: K[p].publicKey, market: w.market })], [K[p]], { expectErr: "Error" });
      const after = await L.tokenBal(c, ata[p]);
      claims[`${w.tag}.${p}`] = (after - before).toString();
      const r2 = await L.send(c, rec, `${w.tag}: ${p} claim_winnings again`, [await sdk.buildClaimWinnings(ctx, { signer: K[p].publicKey, market: w.market })], [K[p]], { expectErr: "Error" });
      const after2 = await L.tokenBal(c, ata[p]);
      rec.check(`T04.${w.tag}.${p}_reclaim_pays_zero`, after2 === after, { firstOk: r.ok, firstDelta: (after - before).toString(), secondOk: r2.ok, secondDelta: (after2 - after).toString() });
    }
  }
  rec.check("T04.winners_paid_losers_not", BigInt(claims["W-YES.playerA"]) > 0n && claims["W-YES.playerB"] === "0" && BigInt(claims["W-NO.playerB"]) > 0n && claims["W-NO.playerA"] === "0"
    && BigInt(claims["W-YES.traderC"]) > 0n && claims["W-YES.traderD"] === "0" && BigInt(claims["W-NO.traderD"]) > 0n && claims["W-NO.traderC"] === "0", claims);

  // ---- liveness: W-VOID
  const failIx = wk.methods.declareLivenessFailure().accounts({ caller: K.keeper.publicKey, world: W.void.world }).instruction();
  const deadline = start + DEADLINE_OFF;
  if ((await L.chainTime(c)) < deadline + LIVENESS_GRACE)
    await L.expectReject(c, rec, "LIVE.failure_before_grace_refused", "declare liveness failure early", [await failIx], [K.keeper], "LivenessGraceNotElapsed");
  await L.waitUntil(c, deadline + LIVENESS_GRACE, "liveness grace");
  const failNo = wk.methods.declareLivenessFailure().accounts({ caller: K.keeper.publicKey, world: W.no.world }).instruction();
  await L.expectReject(c, rec, "LIVE.resolved_world_cannot_fail", "declare failure on resolved world", [await failNo], [K.keeper], "NotResolvable");
  await L.send(c, rec, "W-VOID: declare_liveness_failure", [await failIx], [K.keeper]);
  await L.expectReject(c, rec, "LIVE.late_reveal_refused", "reveal tick3 after liveness failure", [await reveal(W.void, 3)], [K.keeper], "WorldFrozen");
  await L.expectReject(c, rec, "LIVE.no_default_winner", "resolve after liveness failure", [await resolveIx(W.void)], [K.keeper], "NotResolvable");
  const voidIx = () => sdk.buildVoidBetVault(ctx, { signer: K.keeper.publicKey, betVault: W.void.vault, market: W.void.market });
  if ((await L.chainTime(c)) < W.void.marketEnd + VOID_GRACE)
    await L.expectReject(c, rec, "LIVE.void_during_grace_refused", "pm-AMM void during grace", [await voidIx()], [K.keeper], "Error");
  await L.waitUntil(c, W.void.marketEnd + VOID_GRACE + 1, "pm-AMM void grace");
  await L.send(c, rec, "W-VOID: void_bet_vault (permissionless)", [await voidIx()], [K.keeper]);
  const voidClaims = {};
  for (const p of ["playerA", "playerB"]) {
    const before = await L.tokenBal(c, ata[p]);
    await L.send(c, rec, `W-VOID: ${p} claim_bet (refund)`, [await sdk.buildClaimBet(ctx, { signer: K[p].publicKey, betVault: W.void.vault })], [K[p]]);
    voidClaims[p] = (await L.tokenBal(c, ata[p]) - before).toString();
  }
  rec.check("LIVE.void_refunds_committers", BigInt(voidClaims.playerA) > 0n && BigInt(voidClaims.playerB) > 0n, { refunds: voidClaims, stakes: { playerA: "60000000", playerB: "40000000" } });
  // outside single-side traders after a void
  const single = {};
  for (const p of ["traderC", "traderD"]) {
    const before = await L.tokenBal(c, ata[p]);
    const r = await L.send(c, rec, `W-VOID: ${p} claim_winnings after void`, [await sdk.buildClaimWinnings(ctx, { signer: K[p].publicKey, market: W.void.market })], [K[p]], { expectErr: "Error" });
    const t = await yesNoAtas(K[p].publicKey, W.void.market);
    single[p] = { claimTxOk: r.ok, err: r.errText && r.errText.slice(0, 160), delta: (await L.tokenBal(c, ata[p]) - before).toString(),
      yesHeld: (await L.tokenBal(c, t.a)).toString(), noHeld: (await L.tokenBal(c, t.b)).toString(), paidIn: "5000000" };
  }
  rec.check("LIVE.void_single_side_traders_get_nothing", single.traderC.delta === "0" && single.traderD.delta === "0", single);

  // ---- reconciliation: token conservation + liabilities vs vault assets
  const labels = { [daoAta.toBase58()]: "protocol DAO fee ATA" };
  for (const w of Object.values(W)) { labels[w.vault.toBase58()] = `${w.tag} bet vault (owner)`; labels[sdk.deriveMarketVault(PM_AMM, w.market).toBase58()] = `${w.tag} market vault`; }
  for (const n of Object.keys(ata)) labels[ata[n].toBase58()] = n;
  const snap = await L.mintSnapshot(c, mint, labels);
  rec.check("T06.token_conservation", snap.total === snap.supply && snap.supply === minted, { supply: snap.supply, sumOfAccounts: snap.total, minted });
  const liab = [];
  for (const w of Object.values(W)) {
    const m = await pm.fetchMarket(w.market);
    const bv = await pm.fetchBetVault(w.vault);
    const mv = await L.tokenBal(c, sdk.deriveMarketVault(PM_AMM, w.market));
    const vc = await L.tokenBal(c, sdk.deriveBetVaultCollateral(w.vault, mint));
    const yesSupply = BigInt((await spl.getMint(c, sdk.deriveYesMint(PM_AMM, w.market))).supply);
    const noSupply = BigInt((await spl.getMint(c, sdk.deriveNoMint(PM_AMM, w.market))).supply);
    // Outstanding redeemable claims on the market vault: after resolution, winning-side supply pays 1:1;
    // before resolution (void), only complete pairs are redeemable.
    const marketLiability = m.resolved ? (m.winningSide === 1 ? yesSupply : noSupply) : (yesSupply < noSupply ? yesSupply : noSupply);
    const vaultLiability = bv.settled ? BigInt(bv.payoutPool.toString()) - BigInt(bv.paidOut.toString()) : 0n;
    liab.push({ world: w.tag, resolved: m.resolved, winningSide: m.winningSide, voided: bv.voided,
      marketVault: mv, yesSupply, noSupply, marketLiability, marketSurplus: mv - marketLiability,
      betVaultCollateral: vc, betVaultUnpaidLiability: vaultLiability, betVaultSurplus: vc - vaultLiability });
  }
  rec.check("T06.market_vaults_cover_liabilities", liab.every(l => l.marketSurplus >= 0n && l.betVaultSurplus >= 0n), liab);
  rec.step({ label: "final balances", snapshotBeforeResolve: snapBefore, snapshotFinal: snap });

  const f = rec.save({ genesis, mint: mint.toBase58(), worlds: Object.fromEntries(Object.entries(W).map(([k, w]) => [k, { world: w.world.toBase58(), resolver: w.resolver.toBase58(), vault: w.vault.toBase58(), market: w.market && w.market.toBase58(), root: w.path.root.toString("hex") }])), claims, voidClaims, singleSideAfterVoid: single, liabilities: liab });
  const failed = rec.checks.filter(x => !x.pass);
  console.log(`\n${rec.checks.length - failed.length}/${rec.checks.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
