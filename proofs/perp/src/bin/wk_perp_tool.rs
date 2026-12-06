//! Localnet-only helper for the integrated proof (script I).
//!
//!   wk-perp-tool setup <rpc> <operator_keypair.json> <mint> <initial_price_e6> <insurance> <backing_per_side>
//!       Creates a Percolator market (operator = market admin, asset admin and initial oracle
//!       authority), configures EwmaMark, tops up insurance and both backing domains from the
//!       operator's token ATA. The oracle role is then handed to the WORLD by `bind_perp`.
//!   wk-perp-tool state <rpc> <market> [portfolio...]
//!       Prints market engine totals, control sequences and portfolio state as JSON.
//!   wk-perp-tool plen
//!       Prints the portfolio account length for a 1-asset market.
//!
//! Uses the pinned Percolator encoders/decoders (percolator-prog 121d73ae). Refuses non-local RPC.
use anyhow::{anyhow, Result};
use percolator_prog::ix::Instruction as PIx;
use percolator_prog::state;
use serde_json::{json, Value};
use solana_client::rpc_client::RpcClient;
use solana_client::rpc_config::RpcSendTransactionConfig;
use solana_sdk::{
    commitment_config::CommitmentConfig,
    instruction::{AccountMeta, Instruction},
    pubkey::Pubkey,
    signature::{read_keypair_file, Keypair, Signer},
    system_instruction,
    transaction::Transaction,
};
use std::str::FromStr;
use std::time::Duration;

const ATA_PROGRAM: &str = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const DEVNET: &str = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";
const MAINNET: &str = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
    let p = Pubkey::from_str(ATA_PROGRAM).unwrap();
    Pubkey::find_program_address(&[owner.as_ref(), spl_token::ID.as_ref(), mint.as_ref()], &p).0
}
fn create_ata_ix(payer: &Pubkey, owner: &Pubkey, mint: &Pubkey) -> Instruction {
    Instruction {
        program_id: Pubkey::from_str(ATA_PROGRAM).unwrap(),
        accounts: vec![
            AccountMeta::new(*payer, true), AccountMeta::new(ata(owner, mint), false), AccountMeta::new_readonly(*owner, false),
            AccountMeta::new_readonly(*mint, false), AccountMeta::new_readonly(solana_sdk::system_program::ID, false),
            AccountMeta::new_readonly(spl_token::ID, false),
        ],
        data: vec![1],
    }
}
fn pix(program: &Pubkey, ix: PIx, accounts: Vec<AccountMeta>) -> Instruction {
    Instruction { program_id: *program, accounts, data: ix.encode() }
}

fn guarded(url: &str) -> Result<RpcClient> {
    if !(url.contains("127.0.0.1") || url.contains("localhost")) { return Err(anyhow!("refusing non-local rpc {url}")); }
    let rpc = RpcClient::new_with_commitment(url.to_string(), CommitmentConfig::confirmed());
    let g = rpc.get_genesis_hash()?.to_string();
    if g == DEVNET || g == MAINNET { return Err(anyhow!("refusing cluster genesis {g}")); }
    Ok(rpc)
}

fn send(rpc: &RpcClient, log: &mut Vec<Value>, step: &str, ixs: Vec<Instruction>, payer: &Keypair, extra: &[&Keypair]) -> Result<()> {
    let bh = rpc.get_latest_blockhash()?;
    let mut signers: Vec<&Keypair> = vec![payer];
    signers.extend_from_slice(extra);
    let mut all = vec![solana_sdk::compute_budget::ComputeBudgetInstruction::set_compute_unit_limit(1_400_000)];
    all.extend(ixs);
    let tx = Transaction::new_signed_with_payer(&all, Some(&payer.pubkey()), &signers, bh);
    let sig = rpc.send_transaction_with_config(&tx, RpcSendTransactionConfig { skip_preflight: true, ..Default::default() })?;
    for _ in 0..120 {
        if let Some(st) = rpc.get_signature_status(&sig)? {
            log.push(json!({"step": step, "signature": sig.to_string(), "ok": st.is_ok(), "err": st.err().map(|e| format!("{e:?}"))}));
            if let Some(Err(e)) = rpc.get_signature_status(&sig)? { return Err(anyhow!("{step} failed: {e:?}")); }
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    Err(anyhow!("{step}: timeout"))
}

fn market_json(rpc: &RpcClient, market: &Pubkey) -> Result<Value> {
    let acc = rpc.get_account(market)?;
    let (_cfg, g) = state::read_market_boxed(&acc.data).map_err(|e| anyhow!("{e:?}"))?;
    let sq = state::read_asset_control_sequences(&acc.data, 0).map_err(|e| anyhow!("{e:?}"))?;
    let a = &g.assets[0];
    Ok(json!({
        "market_id": a.market_id, "effective_price": a.effective_price.to_string(), "asset_slot_last": a.slot_last,
        "oi_long_q": a.oi_eff_long_q.to_string(), "oi_short_q": a.oi_eff_short_q.to_string(),
        "vault": g.vault.to_string(), "insurance": g.insurance.to_string(), "c_tot": g.c_tot.to_string(), "pnl_pos_tot": g.pnl_pos_tot.to_string(),
        "mode": format!("{:?}", g.mode), "current_slot": g.current_slot,
        "locks": {
            "loss_stale_active": g.loss_stale_active, "bankruptcy_hlock_active": g.bankruptcy_hlock_active,
            "stale_certificate_count": g.stale_certificate_count, "b_stale_account_count": g.b_stale_account_count,
            "negative_pnl_account_count": g.negative_pnl_account_count, "recovery_reason": format!("{:?}", g.recovery_reason),
            "lifecycle": format!("{:?}", a.lifecycle), "raw_oracle_target_price": a.raw_oracle_target_price,
            "stale_account_count_long": a.stale_account_count_long, "stale_account_count_short": a.stale_account_count_short,
            "pending_obligation_count_long": a.pending_obligation_count_long, "pending_obligation_count_short": a.pending_obligation_count_short,
            "stored_pos_count_long": a.stored_pos_count_long, "stored_pos_count_short": a.stored_pos_count_short,
            "explicit_unallocated_loss_long": a.explicit_unallocated_loss_long.to_string(), "explicit_unallocated_loss_short": a.explicit_unallocated_loss_short.to_string(),
            "a_long": a.a_long.to_string(), "a_short": a.a_short.to_string(),
        },
        "seq": {"oracle_observation": sq.oracle_observation, "authority_epoch": sq.authority_epoch, "insurance_top_up": sq.insurance_top_up, "backing_top_up": sq.backing_top_up},
    }))
}

fn portfolio_json(rpc: &RpcClient, p: &Pubkey) -> Result<Value> {
    let acc = rpc.get_account(p)?;
    let d = &acc.data;
    let pf = state::read_portfolio(d).map_err(|e| anyhow!("{e:?}"))?;
    Ok(json!({
        "portfolio_id": state::read_portfolio_id(d).map_err(|e| anyhow!("{e:?}"))?,
        "position_epoch": state::read_portfolio_position_epoch(d).map_err(|e| anyhow!("{e:?}"))?,
        "sequence": state::read_portfolio_matcher_sequence(d).map_err(|e| anyhow!("{e:?}"))?,
        "capital": pf.capital.get().to_string(), "pnl": pf.pnl.get().to_string(), "reserved_pnl": pf.reserved_pnl.get().to_string(),
        "funding_long_paid": pf.funding_long_paid_atoms_total.get().to_string(), "funding_long_received": pf.funding_long_received_atoms_total.get().to_string(),
        "funding_short_paid": pf.funding_short_paid_atoms_total.get().to_string(), "funding_short_received": pf.funding_short_received_atoms_total.get().to_string(),
        "position_q": pf.legs.iter().filter(|l| l.active != 0).map(|l| l.basis_pos_q.get()).sum::<i128>().to_string(),
    }))
}

fn main() -> Result<()> {
    let a: Vec<String> = std::env::args().collect();
    match a.get(1).map(|s| s.as_str()) {
        Some("plen") => {
            println!("{}", state::portfolio_account_len_for_market_slots(1).map_err(|e| anyhow!("{e:?}"))?);
        }
        Some("state") => {
            let rpc = guarded(&a[2])?;
            let m = Pubkey::from_str(&a[3])?;
            let mut ports = serde_json::Map::new();
            for k in &a[4..] { ports.insert(k.clone(), portfolio_json(&rpc, &Pubkey::from_str(k)?)?); }
            let slot = rpc.get_slot_with_commitment(CommitmentConfig::processed())?;
            println!("{}", json!({"slot": slot, "market": market_json(&rpc, &m)?, "portfolios": ports}));
        }
        Some("debug") => {
            // diagnostic dump (Debug formatting of the raw engine structs)
            let rpc = guarded(&a[2])?;
            let acc = rpc.get_account(&Pubkey::from_str(&a[3])?)?;
            if a.get(4).map(|s| s.as_str()) == Some("portfolio") {
                let pf = state::read_portfolio(&acc.data).map_err(|e| anyhow!("{e:?}"))?;
                println!("{:#?}", pf);
            } else {
                let (_c, g) = state::read_market_boxed(&acc.data).map_err(|e| anyhow!("{e:?}"))?;
                println!("{:#?}", g);
            }
        }
        Some("setup") => {
            let rpc = guarded(&a[2])?;
            let op = read_keypair_file(&a[3]).map_err(|e| anyhow!("{e}"))?;
            let mint = Pubkey::from_str(&a[4])?;
            let price: u64 = a[5].parse()?;
            let insurance: u128 = a[6].parse()?;
            let backing: u128 = a[7].parse()?;
            let program = percolator_prog::id();
            let market_kp = Keypair::new();
            let market = market_kp.pubkey();
            let (vault_auth, _) = Pubkey::find_program_address(&[b"vault", market.as_ref()], &program);
            let vault = ata(&vault_auth, &mint);
            let op_ata = ata(&op.pubkey(), &mint);
            let mut log = vec![];
            let mlen = state::market_account_len_for_capacity(1).map_err(|e| anyhow!("{e:?}"))?;
            let mrent = rpc.get_minimum_balance_for_rent_exemption(mlen)?;
            send(&rpc, &mut log, "perp_create_market_account_and_vault", vec![
                system_instruction::create_account(&op.pubkey(), &market, mrent, mlen as u64, &program),
                create_ata_ix(&op.pubkey(), &vault_auth, &mint),
            ], &op, &[&market_kp])?;
            // Parameters validated by the V0.3 perp spike (evidence/perp/PERP_SPIKE_SUMMARY.md).
            send(&rpc, &mut log, "perp_init_market", vec![pix(&program, PIx::InitMarket {
                max_portfolio_assets: 1, h_min: 0, h_max: 10, initial_price: price,
                min_nonzero_mm_req: 1_000_000, min_nonzero_im_req: 2_000_000,
                maintenance_margin_bps: 1_000, initial_margin_bps: 2_000,
                max_trading_fee_bps: 10_000, trade_fee_base_bps: 0,
                liquidation_fee_bps: 100, liquidation_fee_cap: 1_000_000_000, min_liquidation_abs: 0,
                max_price_move_bps_per_slot: 10, max_accrual_dt_slots: 8,
                max_abs_funding_e9_per_slot: 10_000, min_funding_lifetime_slots: 20,
                max_account_b_settlement_chunks: 1, max_bankrupt_close_chunks: 1,
                max_bankrupt_close_lifetime_slots: 100, maintenance_fee_per_slot: 0,
            }, vec![AccountMeta::new(op.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new_readonly(mint, false)])], &op, &[])?;
            let acc = rpc.get_account(&market)?;
            let (_, g) = state::read_market_boxed(&acc.data).map_err(|e| anyhow!("{e:?}"))?;
            let market_id = g.assets[0].market_id;
            let sq = state::read_asset_control_sequences(&acc.data, 0).map_err(|e| anyhow!("{e:?}"))?;
            let slot = rpc.get_slot_with_commitment(CommitmentConfig::processed())?;
            send(&rpc, &mut log, "perp_configure_ewma_mark", vec![pix(&program, PIx::ConfigureEwmaMark {
                asset_index: 0, market_id, now_slot: slot, initial_mark_e6: price, mark_ewma_halflife_slots: 10, mark_min_fee: 0,
                observation_sequence: sq.oracle_observation + 1, authority_epoch: sq.authority_epoch,
            }, vec![AccountMeta::new(op.pubkey(), true), AccountMeta::new(market, false)])], &op, &[])?;
            let sq = state::read_asset_control_sequences(&rpc.get_account(&market)?.data, 0).map_err(|e| anyhow!("{e:?}"))?;
            send(&rpc, &mut log, "perp_top_up_insurance", vec![pix(&program, PIx::TopUpInsurance {
                market_id, intent_id: sq.insurance_top_up + 1, authority_epoch: sq.authority_epoch, amount: insurance,
            }, vec![AccountMeta::new(op.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(op_ata, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(spl_token::ID, false)])], &op, &[])?;
            for dom in [0u16, 1u16] {
                let sq = state::read_asset_control_sequences(&rpc.get_account(&market)?.data, 0).map_err(|e| anyhow!("{e:?}"))?;
                let exp = rpc.get_slot()? + 10_000_000;
                send(&rpc, &mut log, &format!("perp_top_up_backing_domain{dom}"), vec![pix(&program, PIx::TopUpBackingBucket {
                    domain: dom, market_id, intent_id: sq.backing_top_up + 1, authority_epoch: sq.authority_epoch,
                    backing_fee_bps: 0, insurance_share_bps: 0, amount: backing, expiry_slot: exp,
                }, vec![AccountMeta::new(op.pubkey(), true), AccountMeta::new(market, false), AccountMeta::new(op_ata, false), AccountMeta::new(vault, false), AccountMeta::new_readonly(spl_token::ID, false)])], &op, &[])?;
            }
            println!("{}", json!({"market": market.to_string(), "vault": vault.to_string(), "vault_authority": vault_auth.to_string(),
                "market_id": market_id, "program": program.to_string(), "state": market_json(&rpc, &market)?, "log": log}));
        }
        _ => return Err(anyhow!("usage: setup|state|plen")),
    }
    Ok(())
}
