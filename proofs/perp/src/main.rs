//! Worldkeepers V0.3 — Percolator perpetual localnet proof.
//!
//! Drives the pinned Percolator program (percolator-prog 121d73a, engine 7a712ba) on a
//! local `solana-test-validator`. Every step is a real transaction; every observation is
//! read back from the ledger. Evidence is written as JSON. Disposable keys only.
//!
//! Usage: wk-perp-proof <rpc_url> <evidence_out.json>

use anyhow::{anyhow, Result};
use percolator_prog::ix::{CrankObservationHint, Instruction as PIx};
use percolator_prog::state;
use serde_json::{json, Value};
use solana_client::rpc_client::RpcClient;
use solana_client::rpc_config::{RpcSendTransactionConfig, RpcTransactionConfig};
use solana_sdk::{
    commitment_config::CommitmentConfig,
    instruction::{AccountMeta, Instruction},
    program_pack::Pack,
    pubkey::Pubkey,
    signature::{Keypair, Signature, Signer},
    system_instruction,
    transaction::Transaction,
};
use std::str::FromStr;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const ATA_PROGRAM: &str = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const ONE: u64 = 1_000_000; // 1 token, 6 decimals
const PRICE_1: u64 = 1_000_000; // price e6 = 1.0 token per unit
const POS: i128 = percolator::POS_SCALE as i128; // one unit of base

struct Ctx {
    rpc: RpcClient,
    program: Pubkey,
    payer: Keypair,
    log: Vec<Value>,
    prefix: Option<(Pubkey, Vec<Pubkey>)>,
}

fn now_unix() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64
}

impl Ctx {
    /// Sends with preflight disabled so that rejected instructions still land on the ledger and
    /// leave a signature plus an on-chain error (evidence for negative tests).
    fn send(&mut self, step: &str, ixs: Vec<Instruction>, signers: &[&Keypair], expect_ok: bool) -> Result<bool> {
        let bh = self.rpc.get_latest_blockhash()?;
        // Percolator rejects favorable/authority actions on a stale market (EngineStale = 19), so
        // once the market exists every action is preceded, in the same transaction, by
        // permissionless cranks of both portfolios. The failing instruction index stays in `err`.
        let mut ixs = ixs;
        if let Some((market, ports)) = self.prefix.clone() {
            let s = self.slot();
            let mut pre = vec![solana_sdk::compute_budget::ComputeBudgetInstruction::set_compute_unit_limit(1_400_000)];
            // One crank refreshes the market; a second crank in the same slot is rejected as
            // EngineNonProgress (22), and so is a crank when the market is already current.
            let (_, g) = self.market(&market);
            let ports: Vec<Pubkey> = if g.assets[0].slot_last < s { ports.into_iter().take(1).collect() } else { vec![] };
            for p in ports {
                pre.push(pix(&self.program, PIx::PermissionlessCrank { now_slot: s, observations: vec![CrankObservationHint { asset_index: 0, oracle_accounts: 0 }] },
                    vec![AccountMeta::new(self.payer.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(p, false)]));
            }
            pre.extend(ixs);
            ixs = pre;
        }
        let mut all: Vec<&Keypair> = vec![&self.payer];
        all.extend_from_slice(signers);
        let tx = Transaction::new_signed_with_payer(&ixs, Some(&self.payer.pubkey()), &all, bh);
        let sig = self.rpc.send_transaction_with_config(
            &tx,
            RpcSendTransactionConfig { skip_preflight: true, ..Default::default() },
        )?;
        let (ok, err, cu, slot, logs) = self.wait(&sig)?;
        let entry = json!({
            "step": step, "signature": sig.to_string(), "slot": slot, "ok": ok,
            "expected_ok": expect_ok, "as_expected": ok == expect_ok,
            "err": err, "compute_units": cu,
            "log_tail": logs.iter().rev().take(6).rev().cloned().collect::<Vec<_>>(),
        });
        println!("{}", entry);
        self.log.push(entry);
        if ok != expect_ok {
            return Err(anyhow!("step {step}: ok={ok} expected {expect_ok}: {:?}", logs));
        }
        Ok(ok)
    }

    fn wait(&self, sig: &Signature) -> Result<(bool, Option<String>, Option<u64>, u64, Vec<String>)> {
        for _ in 0..120 {
            let cfg = RpcTransactionConfig {
                commitment: Some(CommitmentConfig::confirmed()),
                max_supported_transaction_version: Some(0),
                ..Default::default()
            };
            if let Ok(tx) = self.rpc.get_transaction_with_config(sig, cfg) {
                let meta = tx.transaction.meta.ok_or_else(|| anyhow!("no meta"))?;
                let err = meta.err.map(|e| format!("{e:?}"));
                let cu: Option<u64> = meta.compute_units_consumed.into();
                let logs: Option<Vec<String>> = meta.log_messages.into();
                return Ok((err.is_none(), err, cu, tx.slot, logs.unwrap_or_default()));
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        Err(anyhow!("timeout waiting for {sig}"))
    }

    fn slot(&self) -> u64 {
        self.rpc.get_slot_with_commitment(CommitmentConfig::processed()).unwrap()
    }

    fn token_amount(&self, key: &Pubkey) -> u64 {
        let acc = self.rpc.get_account(key).unwrap();
        spl_token::state::Account::unpack(&acc.data).unwrap().amount
    }

    fn market(&self, market: &Pubkey) -> (Box<state::WrapperConfigV16>, Box<state::MarketGroupV16>) {
        let acc = self.rpc.get_account(market).unwrap();
        state::read_market_boxed(&acc.data).unwrap()
    }

    fn portfolio(&self, p: &Pubkey) -> state::PortfolioAccountV16 {
        let acc = self.rpc.get_account(p).unwrap();
        state::read_portfolio(&acc.data).unwrap()
    }

    fn pid(&self, p: &Pubkey) -> u64 {
        state::read_portfolio_id(&self.rpc.get_account(p).unwrap().data).unwrap()
    }
    fn pepoch(&self, p: &Pubkey) -> u64 {
        state::read_portfolio_position_epoch(&self.rpc.get_account(p).unwrap().data).unwrap()
    }
    fn pseq(&self, p: &Pubkey) -> u64 {
        state::read_portfolio_matcher_sequence(&self.rpc.get_account(p).unwrap().data).unwrap()
    }
    fn seqs(&self, market: &Pubkey) -> state::AssetControlSequencesV16 {
        state::read_asset_control_sequences(&self.rpc.get_account(market).unwrap().data, 0).unwrap()
    }
}

fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    let ata_prog = Pubkey::from_str(ATA_PROGRAM).unwrap();
    Pubkey::find_program_address(&[owner.as_ref(), spl_token::ID.as_ref(), mint.as_ref()], &ata_prog).0
}

fn create_ata_ix(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey) -> Instruction {
    Instruction {
        program_id: Pubkey::from_str(ATA_PROGRAM).unwrap(),
        accounts: vec![
            AccountMeta::new(*payer, true),
            AccountMeta::new(ata(owner, mint), false),
            AccountMeta::new_readonly(*owner, false),
            AccountMeta::new_readonly(*mint, false),
            AccountMeta::new_readonly(solana_sdk::system_program::ID, false),
            AccountMeta::new_readonly(spl_token::ID, false),
        ],
        data: vec![1], // CreateIdempotent
    }
}

fn pix(program: &Pubkey, ix: PIx, accounts: Vec<AccountMeta>) -> Instruction {
    Instruction { program_id: *program, accounts, data: ix.encode() }
}

fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let rpc_url = args.get(1).cloned().unwrap_or_else(|| "http://127.0.0.1:18899".into());
    let out_path = args.get(2).cloned().unwrap_or_else(|| "perp-evidence.json".into());
    let rpc = RpcClient::new_with_commitment(rpc_url.clone(), CommitmentConfig::confirmed());

    // Cluster guard: refuse anything that is not a local validator.
    let genesis = rpc.get_genesis_hash()?.to_string();
    const DEVNET: &str = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
    const MAINNET: &str = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
    if genesis == DEVNET || genesis == MAINNET || !(rpc_url.contains("127.0.0.1") || rpc_url.contains("localhost")) {
        return Err(anyhow!("refusing non-localnet cluster: {rpc_url} genesis {genesis}"));
    }

    let program = percolator_prog::id();
    let payer = Keypair::new();
    let mut c = Ctx { rpc, program, payer, log: vec![], prefix: None };
    let sig = c.rpc.request_airdrop(&c.payer.pubkey(), 100_000_000_000)?;
    c.wait(&sig).ok();
    while c.rpc.get_balance(&c.payer.pubkey())? == 0 { std::thread::sleep(Duration::from_millis(300)); }

    if args.get(3).map(|s| s.as_str()) == Some("cpi") {
        return cpi_probe(&mut c, Pubkey::from_str(&args[4])?, &out_path, &genesis);
    }

    // Disposable identities.
    let admin = Keypair::new(); // market authority AND price (oracle) authority for asset 0
    let alice = Keypair::new(); // long
    let bob = Keypair::new(); // short
    let mint_kp = Keypair::new();
    let market_kp = Keypair::new();
    let pa_kp = Keypair::new();
    let pb_kp = Keypair::new();
    let mint = mint_kp.pubkey();
    let market = market_kp.pubkey();
    let pa = pa_kp.pubkey();
    let pb = pb_kp.pubkey();
    let (vault_auth, _) = Pubkey::find_program_address(&[b"vault", market.as_ref()], &program);
    let vault = ata(&vault_auth, &mint);
    let (ta, tb, tadm) = (ata(&alice.pubkey(), &mint), ata(&bob.pubkey(), &mint), ata(&admin.pubkey(), &mint));

    for k in [&admin, &alice, &bob] {
        let s = c.rpc.request_airdrop(&k.pubkey(), 2_000_000_000)?;
        c.wait(&s).ok();
    }

    // ---- 1. Collateral mint (6 decimals), token accounts, vault ATA, market + portfolio accounts.
    let payer_pk = c.payer.pubkey();
    let rent_mint = c.rpc.get_minimum_balance_for_rent_exemption(spl_token::state::Mint::LEN)?;
    c.send("create_mint_6dp", vec![
        system_instruction::create_account(&payer_pk, &mint, rent_mint, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &mint, &payer_pk, None, 6)?,
        create_ata_ix(&payer_pk, &alice.pubkey(), &mint),
        create_ata_ix(&payer_pk, &bob.pubkey(), &mint),
        create_ata_ix(&payer_pk, &admin.pubkey(), &mint),
        create_ata_ix(&payer_pk, &vault_auth, &mint),
    ], &[&mint_kp], true)?;
    let minted = [(ta, 100 * ONE), (tb, 100 * ONE), (tadm, 1_000 * ONE)];
    let mut mint_ixs = vec![];
    for (acct, amt) in minted { mint_ixs.push(spl_token::instruction::mint_to(&spl_token::ID, &mint, &acct, &payer_pk, &[], amt)?); }
    c.send("mint_test_tokens", mint_ixs, &[], true)?;
    let total_minted: u64 = minted.iter().map(|m| m.1).sum();

    let mlen = state::market_account_len_for_capacity(1).map_err(|e| anyhow!("{e:?}"))?;
    let plen = state::portfolio_account_len_for_market_slots(1).map_err(|e| anyhow!("{e:?}"))?;
    let mrent = c.rpc.get_minimum_balance_for_rent_exemption(mlen)?;
    let prent = c.rpc.get_minimum_balance_for_rent_exemption(plen)?;
    c.send("create_market_and_portfolio_accounts", vec![
        system_instruction::create_account(&payer_pk, &market, mrent, mlen as u64, &program),
        system_instruction::create_account(&payer_pk, &pa, prent, plen as u64, &program),
        system_instruction::create_account(&payer_pk, &pb, prent, plen as u64, &program),
    ], &[&market_kp, &pa_kp, &pb_kp], true)?;

    // InitMarket: 10% maintenance, 20% initial margin, 0.5%/slot max effective-price move,
    // premium funding capped at 1e-4 per slot, 1% liquidation fee, no trading fee.
    let max_move_bps: u64 = 10;
    c.send("init_market", vec![pix(&program, PIx::InitMarket {
        max_portfolio_assets: 1, h_min: 0, h_max: 10, initial_price: PRICE_1,
        min_nonzero_mm_req: 1_000_000, min_nonzero_im_req: 2_000_000,
        maintenance_margin_bps: 1_000, initial_margin_bps: 2_000,
        max_trading_fee_bps: 10_000, trade_fee_base_bps: 0,
        liquidation_fee_bps: 100, liquidation_fee_cap: (1_000 * ONE) as u128, min_liquidation_abs: 0,
        max_price_move_bps_per_slot: max_move_bps, max_accrual_dt_slots: 8,
        max_abs_funding_e9_per_slot: 10_000, min_funding_lifetime_slots: 20,
        max_account_b_settlement_chunks: 1, max_bankrupt_close_chunks: 1,
        max_bankrupt_close_lifetime_slots: 100, maintenance_fee_per_slot: 0,
    }, vec![AccountMeta::new(admin.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new_readonly(mint, false)])], &[&admin], true)?;

    // EwmaMark mode: the price authority (admin key here; a Worldkeepers PDA in the integrated slice)
    // publishes the world index; the engine keeps its own rate-limited effective price.
    let (_, g) = c.market(&market);
    let market_id = g.assets[0].market_id;
    let sq = c.seqs(&market);
    let s = c.slot();
    c.send("configure_ewma_mark", vec![pix(&program, PIx::ConfigureEwmaMark {
        asset_index: 0, market_id, now_slot: s, initial_mark_e6: PRICE_1,
        mark_ewma_halflife_slots: 10, mark_min_fee: 0,
        observation_sequence: sq.oracle_observation + 1, authority_epoch: sq.authority_epoch,
    }, vec![AccountMeta::new(admin.pubkey(), true), AccountMeta::new(market, false)])], &[&admin], true)?;

    let sq = c.seqs(&market);
    c.send("top_up_insurance_100", vec![pix(&program, PIx::TopUpInsurance {
        market_id, intent_id: sq.insurance_top_up + 1, authority_epoch: sq.authority_epoch, amount: (100 * ONE) as u128,
    }, vec![AccountMeta::new(admin.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(tadm, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(spl_token::ID, false)])], &[&admin], true)?;

    // ---- 2. Portfolios, deposits, matched long/short.
    for (owner, p, name) in [(&alice, pa, "alice"), (&bob, pb, "bob")] {
        c.send(&format!("init_portfolio_{name}"), vec![pix(&program, PIx::InitPortfolio,
            vec![AccountMeta::new(owner.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(p, false)])], &[owner], true)?;
    }
    let deposit = |c: &mut Ctx, owner: &Keypair, p: Pubkey, src: Pubkey, amt: u64, step: &str, ok: bool| -> Result<bool> {
        let (pid, seq) = (c.pid(&p), c.pseq(&p));
        c.send(step, vec![pix(&c.program.clone(), PIx::Deposit { portfolio_id: pid, expected_sequence: seq, amount: amt as u128 },
            vec![AccountMeta::new(owner.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(p, false), AccountMeta::new(src, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(spl_token::ID, false)])], &[owner], ok)
    };
    let withdraw = |c: &mut Ctx, owner: &Keypair, p: Pubkey, dst: Pubkey, amt: u64, step: &str, ok: bool| -> Result<bool> {
        let (pid, seq) = (c.pid(&p), c.pseq(&p));
        c.send(step, vec![pix(&c.program.clone(), PIx::Withdraw { portfolio_id: pid, expected_sequence: seq, amount: amt as u128 },
            vec![AccountMeta::new(owner.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(p, false), AccountMeta::new(dst, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(vault_auth, false), AccountMeta::new_readonly(spl_token::ID, false)])], &[owner], ok)
    };
    let trade = |c: &mut Ctx, a: &Keypair, pa: Pubkey, b: &Keypair, pb: Pubkey, size: i128, px: u64, step: &str, ok: bool| -> Result<bool> {
        let (_, g) = c.market(&market);
        let ix = PIx::TradeNoCpi {
            account_a_portfolio_id: c.pid(&pa), account_a_position_epoch: c.pepoch(&pa),
            account_b_portfolio_id: c.pid(&pb), account_b_position_epoch: c.pepoch(&pb),
            asset_index: 0, market_id: g.assets[0].market_id, size_q: size, exec_price: px, fee_bps: 0, backing_fee_cap_bps: 0,
        };
        c.send(step, vec![pix(&c.program.clone(), ix, vec![AccountMeta::new(a.pubkey(), true), AccountMeta::new(b.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(pa, false), AccountMeta::new(pb, false)])], &[a, b], ok)
    };
    let crank = |c: &mut Ctx, p: Pubkey, step: &str| -> Result<bool> {
        let s = c.slot();
        let payer = c.payer.pubkey();
        let ix = pix(&c.program.clone(), PIx::PermissionlessCrank { now_slot: s, observations: vec![CrankObservationHint { asset_index: 0, oracle_accounts: 0 }] },
            vec![AccountMeta::new(payer, true), AccountMeta::new(market, false), AccountMeta::new(p, false)]);
        let bh = c.rpc.get_latest_blockhash()?;
        let tx = Transaction::new_signed_with_payer(&[ix], Some(&payer), &[&c.payer], bh);
        let sig = c.rpc.send_transaction_with_config(&tx, RpcSendTransactionConfig { skip_preflight: true, ..Default::default() })?;
        let (ok, err, cu, slot, logs) = c.wait(&sig)?;
        let e = json!({"step": step, "signature": sig.to_string(), "slot": slot, "ok": ok, "err": err, "compute_units": cu, "kind": "crank",
            "log_tail": logs.iter().rev().take(4).rev().cloned().collect::<Vec<_>>()});
        println!("{e}");
        c.log.push(e);
        Ok(ok)
    };
    let push_mark = |c: &mut Ctx, mark: u64, step: &str| -> Result<bool> {
        let (_, g) = c.market(&market);
        let sq = c.seqs(&market);
        let s = c.slot();
        c.send(step, vec![pix(&c.program.clone(), PIx::PushEwmaMark {
            asset_index: 0, market_id: g.assets[0].market_id, now_slot: s, mark_e6: mark,
            observation_sequence: sq.oracle_observation + 1, authority_epoch: sq.authority_epoch,
        }, vec![AccountMeta::new(admin.pubkey(), true), AccountMeta::new(market, false)])], &[&admin], true)
    };

    let mut snaps: Vec<Value> = vec![];
    let snapshot = |c: &Ctx, label: &str| -> Value {
        let (_, g) = c.market(&market);
        let (a, b) = (c.portfolio(&pa), c.portfolio(&pb));
        let vault_tokens = c.token_amount(&vault);
        let wallets = c.token_amount(&ta) + c.token_amount(&tb) + c.token_amount(&tadm);
        let port = |p: &state::PortfolioAccountV16| json!({
            "capital": p.capital.get().to_string(), "pnl": p.pnl.get().to_string(), "reserved_pnl": p.reserved_pnl.get().to_string(),
            "fee_credits": p.fee_credits.get().to_string(),
            "funding_long_paid": p.funding_long_paid_atoms_total.get().to_string(), "funding_long_received": p.funding_long_received_atoms_total.get().to_string(),
            "funding_short_paid": p.funding_short_paid_atoms_total.get().to_string(), "funding_short_received": p.funding_short_received_atoms_total.get().to_string(),
            "legs": p.legs.iter().filter(|l| l.active != 0).map(|l| json!({"side": l.side, "basis_pos_q": l.basis_pos_q.get().to_string(), "market_id": l.market_id.get()})).collect::<Vec<_>>(),
        });
        let asset = &g.assets[0];
        json!({
            "label": label, "slot": c.slot(), "unix_ts": now_unix(),
            "vault_token_balance": vault_tokens, "wallet_token_total": wallets,
            "token_conservation_ok": vault_tokens + wallets == total_minted,
            "engine": {
                "vault": g.vault.to_string(), "insurance": g.insurance.to_string(), "c_tot": g.c_tot.to_string(),
                "pnl_pos_tot": g.pnl_pos_tot.to_string(), "mode": format!("{:?}", g.mode),
                "asset0_effective_price": asset.effective_price.to_string(),
                "asset0_oi_long_q": asset.oi_eff_long_q.to_string(), "asset0_oi_short_q": asset.oi_eff_short_q.to_string(),
                "asset0_slot_last": asset.slot_last,
            },
            "engine_vault_equals_token_vault": g.vault == vault_tokens as u128,
            // Liabilities: senior capital + insurance + junior positive PnL (gross of haircuts).
            "reconciliation": {
                "liabilities_capital_plus_insurance_plus_pos_pnl": (g.c_tot + g.insurance + g.pnl_pos_tot).to_string(),
                "vault_minus_liabilities": (vault_tokens as i128 - (g.c_tot + g.insurance + g.pnl_pos_tot) as i128).to_string(),
                "vault_minus_senior_capital_and_insurance": (vault_tokens as i128 - (g.c_tot + g.insurance) as i128).to_string(),
                "negative_pnl_sum": ([a.pnl.get(), b.pnl.get()].iter().filter(|x| **x < 0).sum::<i128>()).to_string(),
            },
            "alice": port(&a), "bob": port(&b),
        })
    };

    deposit(&mut c, &alice, pa, ta, 30 * ONE, "deposit_alice_30", true)?;
    deposit(&mut c, &bob, pb, tb, 30 * ONE, "deposit_bob_30", true)?;
    // Positive PnL is a junior claim backed per (asset, side) domain. Back both domains so a winner
    // can convert released PnL into withdrawable capital (domain 1 = short side backs long winners).
    for (dom, step) in [(1u16, "top_up_backing_domain1_short_side_50"), (0u16, "top_up_backing_domain0_long_side_50")] {
        let (_, g) = c.market(&market);
        let sq = c.seqs(&market);
        let exp = c.slot() + 1_000_000;
        c.send(step, vec![pix(&program, PIx::TopUpBackingBucket {
            domain: dom, market_id: g.assets[0].market_id, intent_id: sq.backing_top_up + 1, authority_epoch: sq.authority_epoch,
            backing_fee_bps: 0, insurance_share_bps: 0, amount: (50 * ONE) as u128, expiry_slot: exp,
        }, vec![AccountMeta::new(admin.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(tadm, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(spl_token::ID, false)])], &[&admin], true)?;
    }
    snaps.push(snapshot(&c, "after_deposits"));
    c.prefix = Some((market, vec![pa, pb]));
    // Matched position: alice long 100 units, bob short 100 units at 1.0 (notional 100, IM 20 each).
    trade(&mut c, &alice, pa, &bob, pb, 100 * POS, PRICE_1, "trade_open_alice_long_bob_short_100u", true)?;
    snaps.push(snapshot(&c, "after_open"));

    // ---- 4. Margin enforcement (negative tests).
    trade(&mut c, &alice, pa, &bob, pb, 1_000 * POS, PRICE_1, "NEG_trade_oversized_1000u_refused", false)?;
    trade(&mut c, &alice, pa, &bob, pb, 100 * POS, PRICE_1, "NEG_trade_add_100u_over_initial_margin_refused", false)?;
    withdraw(&mut c, &alice, pa, ta, 25 * ONE, "NEG_withdraw_below_initial_margin_refused", false)?;
    deposit(&mut c, &alice, pa, ta, 1_000 * ONE, "NEG_deposit_more_than_wallet_refused", false)?;

    // ---- 3. Funding: publish a higher world index; effective price lags (rate-limited), the
    // premium between mark and effective price drives funding while cranks accrue.
    push_mark(&mut c, 1_040_000, "push_index_1.04")?;
    for i in 0..30 {
        crank(&mut c, pa, &format!("crank_funding_{i}_alice"))?;
        crank(&mut c, pb, &format!("crank_funding_{i}_bob"))?;
        std::thread::sleep(Duration::from_millis(400));
    }
    snaps.push(snapshot(&c, "after_funding_window"));

    // ---- 7. Event deadline passes; the perpetual does not expire.
    let event_deadline = now_unix() + 20;
    while now_unix() <= event_deadline + 2 { crank(&mut c, pa, "crank_wait_deadline")?; std::thread::sleep(Duration::from_millis(1500)); }
    snaps.push(snapshot(&c, "after_event_deadline_positions_open"));
    // After the deadline: partial close (survives), then full close, then withdrawal.
    // Percolator only allows Withdraw from a portfolio with no active legs (else EngineStale).
    let (_, g) = c.market(&market);
    let px_now = g.assets[0].effective_price;
    trade(&mut c, &bob, pb, &alice, pa, 20 * POS, px_now, "post_deadline_partial_close_20u", true)?;
    snaps.push(snapshot(&c, "after_post_deadline_partial_close"));
    let (_, g) = c.market(&market);
    let px_now = g.assets[0].effective_price;
    trade(&mut c, &bob, pb, &alice, pa, 80 * POS, px_now, "post_deadline_full_close_80u", true)?;
    snaps.push(snapshot(&c, "after_post_deadline_full_close"));
    withdraw(&mut c, &alice, pa, ta, 1_000 * ONE, "NEG_withdraw_more_than_capital_refused", false)?;
    withdraw(&mut c, &alice, pa, ta, 5 * ONE, "post_deadline_withdraw_alice_5", true)?;
    withdraw(&mut c, &bob, pb, tb, 5 * ONE, "post_deadline_withdraw_bob_5", true)?;
    snaps.push(snapshot(&c, "after_post_deadline_withdrawals"));

    // ---- 5. Liquidation: reopen a matched position, the index jumps, the rate-limited effective
    // price catches up, bob's short falls below maintenance and a permissionless crank liquidates it.
    let (_, g) = c.market(&market);
    let px_now = g.assets[0].effective_price;
    trade(&mut c, &alice, pa, &bob, pb, 100 * POS, px_now, "reopen_alice_long_bob_short_100u", true)?;
    snaps.push(snapshot(&c, "after_reopen"));
    push_mark(&mut c, 1_400_000, "push_index_1.40")?;
    let mut liquidated_at = None;
    let mut liq_trace: Vec<Value> = vec![];
    let leg_q = |c: &Ctx, p: &Pubkey| -> i128 { c.portfolio(p).legs.iter().filter(|l| l.active != 0).map(|l| l.basis_pos_q.get()).sum() };
    let mut last_q = leg_q(&c, &pb);
    let mut unchanged = 0;
    for i in 0..400 {
        if i % 6 == 5 && i < 150 { let _ = push_mark(&mut c, 1_400_000, &format!("repush_index_1.40_{i}")); }
        // Liquidation needs a CURRENT health certificate; in a moving market a lone crank only
        // refreshes (the oracle epoch moves again before the next tx). Two cranks of bob in one
        // transaction: the first refreshes and certifies, the second can dispatch Liquidate.
        let double = i >= 20 && i % 2 == 0;
        if double {
            let s = c.slot();
            let mk = |c: &Ctx| pix(&c.program, PIx::PermissionlessCrank { now_slot: s, observations: vec![CrankObservationHint { asset_index: 0, oracle_accounts: 0 }] },
                vec![AccountMeta::new(c.payer.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(pb, false)]);
            let ixs = vec![mk(&c), mk(&c)];
            let _ = c.send(&format!("crank_double_liq_{i}_bob"), ixs, &[], true);
        } else {
            crank(&mut c, pb, &format!("crank_liq_{i}_bob"))?;
        }
        let q = leg_q(&c, &pb);
        let (_, g) = c.market(&market);
        if q != last_q {
            if liquidated_at.is_none() { liquidated_at = Some(i); }
            let tx = c.log.last().unwrap().clone();
            liq_trace.push(json!({"iteration": i, "double_crank": double, "signature": tx["signature"], "slot": tx["slot"], "bob_basis_q_before": last_q.to_string(), "bob_basis_q_after": q.to_string(),
                "insurance": g.insurance.to_string(), "effective_price": g.assets[0].effective_price.to_string()}));
            unchanged = 0;
        } else if liquidated_at.is_some() { unchanged += 1; }
        last_q = q;
        if q == 0 || unchanged >= 12 { break; }
        std::thread::sleep(Duration::from_millis(400));
    }
    for t in &liq_trace { println!("LIQ {t}"); }
    snaps.push(snapshot(&c, "after_liquidation"));

    // ---- 6. Wind down: close the residual matched position, let PnL warm up, withdraw everything
    // withdrawable, and reconcile vault tokens against engine liabilities.
    let rem = -leg_q(&c, &pb);
    if rem > 0 {
        let (_, g) = c.market(&market);
        trade(&mut c, &bob, pb, &alice, pa, rem, g.assets[0].effective_price, "close_residual_after_liquidation", true)?;
    }
    for i in 0..12 {
        crank(&mut c, pa, &format!("crank_settle_alice_{i}"))?;
        crank(&mut c, pb, &format!("crank_settle_bob_{i}"))?;
        std::thread::sleep(Duration::from_millis(500));
    }
    snaps.push(snapshot(&c, "after_close_and_warmup"));
    let cap_a = c.portfolio(&pa).capital.get() as u64;
    let cap_b = c.portfolio(&pb).capital.get() as u64;
    if cap_a > 0 { let _ = withdraw(&mut c, &alice, pa, ta, cap_a, "final_withdraw_alice_all_capital", true); }
    if cap_b > 0 { let _ = withdraw(&mut c, &bob, pb, tb, cap_b, "final_withdraw_bob_all_capital", true); }
    let pa_pnl = c.portfolio(&pa).pnl.get();
    if pa_pnl > 0 {
        let _ = withdraw(&mut c, &alice, pa, ta, 1, "NEG_withdraw_unconverted_pnl_refused", false);
        let (pid, ep) = (c.pid(&pa), c.pepoch(&pa));
        let _ = c.send("convert_released_pnl_alice", vec![pix(&c.program.clone(), PIx::ConvertReleasedPnl { portfolio_id: pid, position_epoch: ep, amount: pa_pnl as u128 },
            vec![AccountMeta::new(alice.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(pa, false)])], &[&alice], true);
        snaps.push(snapshot(&c, "after_convert_released_pnl"));
        let cap = c.portfolio(&pa).capital.get() as u64;
        if cap > 0 { let _ = withdraw(&mut c, &alice, pa, ta, cap, "withdraw_alice_converted_pnl", true); }
        snaps.push(snapshot(&c, "after_withdraw_converted_pnl"));
    }
    snaps.push(snapshot(&c, "final"));
    for s in &snaps { println!("SNAP {}", s); }

    let out = json!({
        "program_id": program.to_string(),
        "percolator_prog_rev": "121d73ae4320e5539832b96e4b8eb1d0f6c7965d",
        "percolator_engine_rev": "7a712baa792667be0dc99bdba779effb97108508",
        "rpc": rpc_url, "genesis_hash": genesis,
        "accounts": {"market": market.to_string(), "mint": mint.to_string(), "vault": vault.to_string(), "vault_authority": vault_auth.to_string(),
            "price_authority_admin": admin.pubkey().to_string(), "alice": alice.pubkey().to_string(), "bob": bob.pubkey().to_string(),
            "alice_portfolio": pa.to_string(), "bob_portfolio": pb.to_string(), "alice_token": ta.to_string(), "bob_token": tb.to_string(), "admin_token": tadm.to_string()},
        "total_minted_atoms": total_minted,
        "event_deadline_unix": event_deadline,
        "bob_liquidated_after_crank_iteration": liquidated_at, "liquidation_trace": liq_trace,
        "transactions": c.log, "snapshots": snaps,
    });
    std::fs::write(&out_path, serde_json::to_string_pretty(&out)?)?;
    println!("wrote {out_path}");
    Ok(())
}

/// Item 8: can another program's PDA act as the Percolator market/price authority via CPI?
/// The relay probe (proofs/perp-relay) forwards an instruction with its PDA as signer.
fn cpi_probe(c: &mut Ctx, relay: Pubkey, out_path: &str, genesis: &str) -> Result<()> {
    let program = c.program;
    let (pda, bump) = Pubkey::find_program_address(&[b"wk-mark-authority"], &relay);
    let relay_ix = |inner: Instruction| -> Instruction {
        let mut accounts = vec![AccountMeta::new_readonly(inner.program_id, false)];
        accounts.extend(inner.accounts.iter().map(|m| AccountMeta { pubkey: m.pubkey, is_signer: false, is_writable: m.is_writable }));
        let mut data = vec![bump];
        data.extend(inner.data);
        Instruction { program_id: relay, accounts, data }
    };
    let mint_kp = Keypair::new();
    let market_kp = Keypair::new();
    let stranger = Keypair::new();
    let (mint, market) = (mint_kp.pubkey(), market_kp.pubkey());
    let payer_pk = c.payer.pubkey();
    let rent_mint = c.rpc.get_minimum_balance_for_rent_exemption(spl_token::state::Mint::LEN)?;
    let mlen = state::market_account_len_for_capacity(1).map_err(|e| anyhow!("{e:?}"))?;
    let rent_m = c.rpc.get_minimum_balance_for_rent_exemption(mlen)?;
    c.send("cpi_setup_mint_and_market_account", vec![
        system_instruction::create_account(&payer_pk, &mint, rent_mint, spl_token::state::Mint::LEN as u64, &spl_token::ID),
        spl_token::instruction::initialize_mint2(&spl_token::ID, &mint, &payer_pk, None, 6)?,
        system_instruction::create_account(&payer_pk, &market, rent_m, mlen as u64, &program),
        system_instruction::transfer(&payer_pk, &stranger.pubkey(), 10_000_000),
    ], &[&mint_kp, &market_kp], true)?;
    // InitMarket with the relay PDA as admin (= marketauth = default per-asset oracle authority).
    let init = pix(&program, PIx::InitMarket {
        max_portfolio_assets: 1, h_min: 0, h_max: 10, initial_price: PRICE_1,
        min_nonzero_mm_req: 1_000_000, min_nonzero_im_req: 2_000_000,
        maintenance_margin_bps: 1_000, initial_margin_bps: 2_000, max_trading_fee_bps: 10_000, trade_fee_base_bps: 0,
        liquidation_fee_bps: 100, liquidation_fee_cap: (1_000 * ONE) as u128, min_liquidation_abs: 0,
        max_price_move_bps_per_slot: 10, max_accrual_dt_slots: 8, max_abs_funding_e9_per_slot: 10_000, min_funding_lifetime_slots: 20,
        max_account_b_settlement_chunks: 1, max_bankrupt_close_chunks: 1, max_bankrupt_close_lifetime_slots: 100, maintenance_fee_per_slot: 0,
    }, vec![AccountMeta::new(pda, true), AccountMeta::new(market, false), AccountMeta::new_readonly(mint, false)]);
    c.send("cpi_init_market_admin_is_relay_pda", vec![relay_ix(init)], &[], true)?;
    let (_, g) = c.market(&market);
    let market_id = g.assets[0].market_id;
    let sq = c.seqs(&market);
    let s = c.slot();
    let cfg = pix(&program, PIx::ConfigureEwmaMark { asset_index: 0, market_id, now_slot: s, initial_mark_e6: PRICE_1,
        mark_ewma_halflife_slots: 10, mark_min_fee: 0, observation_sequence: sq.oracle_observation + 1, authority_epoch: sq.authority_epoch },
        vec![AccountMeta::new(pda, true), AccountMeta::new(market, false)]);
    c.send("cpi_configure_ewma_mark_via_pda", vec![relay_ix(cfg)], &[], true)?;
    let push = |c: &Ctx, auth: Pubkey, mark: u64| -> Instruction {
        let sq = c.seqs(&market);
        pix(&program, PIx::PushEwmaMark { asset_index: 0, market_id, now_slot: c.slot(), mark_e6: mark,
            observation_sequence: sq.oracle_observation + 1, authority_epoch: sq.authority_epoch },
            vec![AccountMeta::new(auth, true), AccountMeta::new(market, false)])
    };
    let ix = push(c, pda, 1_050_000);
    let raw_push_bytes = ix.data.clone();
    c.send("cpi_push_ewma_mark_1.05_via_pda", vec![relay_ix(ix)], &[], true)?;
    let ix = push(c, stranger.pubkey(), 1_100_000);
    c.send("NEG_push_ewma_mark_by_stranger_key_refused", vec![ix], &[&stranger], false)?;
    // The same relay signing for a different PDA bump is rejected by the runtime/relay.
    let mut bad = relay_ix(push(c, pda, 1_100_000));
    bad.data[0] = bump.wrapping_sub(1);
    c.send("NEG_relay_with_wrong_bump_refused", vec![bad], &[], false)?;
    let (cfg_after, g) = c.market(&market);
    let out = json!({
        "relay_program": relay.to_string(), "relay_pda": pda.to_string(), "bump": bump, "market": market.to_string(),
        "genesis_hash": genesis,
        "marketauth_after_init": Pubkey::new_from_array(cfg_after.marketauth).to_string(),
        "mark_ewma_e6_after": cfg_after.mark_ewma_e6, "asset0_effective_price": g.assets[0].effective_price.to_string(),
        "push_ewma_mark_raw_bytes_hex": raw_push_bytes.iter().map(|b| format!("{b:02x}")).collect::<String>(),
        "transactions": c.log,
    });
    std::fs::write(out_path, serde_json::to_string_pretty(&out)?)?;
    println!("wrote {out_path}");
    Ok(())
}
