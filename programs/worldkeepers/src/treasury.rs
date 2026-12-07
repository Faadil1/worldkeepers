//! Session treasury (localnet proof V0.3).
//!
//! One player session per (world, player). The player funds ONE fixed budget into a
//! token vault owned by a data-less signer PDA; every later movement goes through
//! this program, so `available` (internal liability to the player) must always equal
//! the vault balance minus any unaccounted external transfer, which is never credited.
//!
//! Legs:
//! - event protection: stake on the world's OWN bound pm-AMM Bet Vault (CPI bet_commit,
//!   signed by the session signer); settlement CPIs claim_bet and credits the MEASURED
//!   token delta exactly once (retry refused);
//! - continuous exposure: perp collateral allocation (filled by the perp integration);
//! - infrastructure: spending available credit builds capacity units (tokens move to the
//!   world's infrastructure sink). V0.4: a unit serves only the ticks revealed AFTER it was
//!   built, so capacity must be planned ahead of the heat, not bought with hindsight;
//! - consequences: every tick whose demand exceeds the capacity in service is a blackout,
//!   and its unserved demand becomes a repair bill, priced in that tick's verified index, that
//!   `settle_city` charges against the treasury once the season is complete. Event protection pays for recovery; it cannot
//!   buy capacity in time for the ticks it insures.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};

use crate::{World, WkError, PM_AMM_ID, STATUS_LIVENESS_FAILED, STATUS_RESOLVED_NO, STATUS_RESOLVED_YES};

pub const BET_COMMIT_DISC: [u8; 8] = [235, 172, 63, 85, 225, 13, 148, 42];
pub const CLAIM_BET_DISC: [u8; 8] = [60, 61, 185, 215, 180, 119, 174, 126];
/// pm-AMM `refund_bet`: 1:1 refund when the bet vault can never launch (pm-AMM enforces when).
pub const REFUND_BET_DISC: [u8; 8] = [209, 182, 226, 96, 55, 121, 83, 183];

/// Scenario economics (immutable in this version).
pub const INFRA_UNIT_COST: u64 = 10_000_000; // 10 tokens per unit
pub const INFRA_UNIT_CAPACITY: u64 = 50_000; // demand units per unit
pub const BASE_CAPACITY: u64 = 800_000;
/// Repair bill per unit of unserved demand per tick, at index 1.0: 250 tokens per GW-tick
/// (demand 1_000_000 = 1 GW, token atoms 1e6). Repairs are paid in the same energy/materials
/// the world index prices, at THAT tick's verified index: cost = shortfall * 250 * index / 1e6.
pub const REPAIR_ATOMS_PER_DEMAND_UNIT: u64 = 250;
/// Infrastructure is priced in the world's index (e.g. fuel/materials): cost scales with the
/// latest VERIFIED index; before any reveal the reference price 1.000000 applies.
pub const INDEX_ONE: u64 = 1_000_000;

pub fn unit_cost(w: &World) -> Result<u64> {
    let idx = if w.revealed_count == 0 || w.last_index_e6 == 0 { INDEX_ONE } else { w.last_index_e6 };
    let c = (INFRA_UNIT_COST as u128) * (idx as u128) / (INDEX_ONE as u128);
    Ok(u64::try_from(c).map_err(|_| WkError::Overflow)?)
}
/// Lamports moved to the session signer at open so it can pay rent for pm-AMM position accounts.
pub const SIGNER_RENT_FUND: u64 = 20_000_000;

pub const LEG_NONE: u8 = 0;
pub const LEG_OPEN: u8 = 1;
pub const LEG_SETTLED: u8 = 2;

#[account]
#[derive(InitSpace)]
pub struct Session {
    pub world: Pubkey,
    pub player: Pubkey,
    pub budget: u64,
    /// Internal liability: credit the player can allocate or spend.
    pub available: u64,
    pub event_state: u8,
    pub event_side_yes: bool,
    pub event_stake: u64,
    pub event_proceeds: u64,
    pub perp_state: u8,
    pub perp_collateral: u64,
    pub perp_proceeds: u64,
    pub infra_units: u64,
    pub infra_spent: u64,
    pub bump: u8,
    pub signer_bump: u8,
    pub perp_portfolio: Pubkey,
    /// units_by_reveal[k] = units built while k ticks had been revealed; they serve ticks >= k.
    pub units_by_reveal: [u64; 33],
    pub city_settled: bool,
    pub repair_cost: u64,
    pub repair_paid: u64,
}

#[derive(Accounts)]
pub struct OpenSession<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    #[account(init, payer = player, space = 8 + Session::INIT_SPACE, seeds = [b"session", world.key().as_ref(), player.key().as_ref()], bump)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: data-less PDA that owns the session vault and signs pm-AMM CPIs.
    #[account(mut, seeds = [b"session_signer", session.key().as_ref()], bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(address = world.collateral_mint @ WkError::MintMismatch)]
    pub mint: Account<'info, Mint>,
    #[account(init, payer = player, associated_token::mint = mint, associated_token::authority = session_signer)]
    pub session_vault: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = player)]
    pub player_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn open_session(ctx: Context<OpenSession>, budget: u64) -> Result<()> {
    require!(budget > 0, WkError::SessionError);
    token::transfer(
        CpiContext::new(ctx.accounts.token_program.key(), Transfer {
            from: ctx.accounts.player_token.to_account_info(),
            to: ctx.accounts.session_vault.to_account_info(),
            authority: ctx.accounts.player.to_account_info(),
        }),
        budget,
    )?;
    anchor_lang::system_program::transfer(
        CpiContext::new(ctx.accounts.system_program.key(), anchor_lang::system_program::Transfer {
            from: ctx.accounts.player.to_account_info(),
            to: ctx.accounts.session_signer.to_account_info(),
        }),
        SIGNER_RENT_FUND,
    )?;
    let key = ctx.accounts.session.key();
    let s = &mut ctx.accounts.session;
    s.world = ctx.accounts.world.key();
    s.player = ctx.accounts.player.key();
    s.budget = budget;
    s.available = budget;
    s.bump = ctx.bumps.session;
    s.signer_bump = ctx.bumps.session_signer;
    emit!(SessionOpened { session: key, budget });
    Ok(())
}

#[derive(Accounts)]
pub struct CommitEvent<'info> {
    pub player: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    #[account(mut, has_one = player @ WkError::NotAuthor, has_one = world @ WkError::SessionError)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: seeds checked.
    #[account(mut, seeds = [b"session_signer", session.key().as_ref()], bump = session.signer_bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(mut, token::authority = session_signer, token::mint = world.collateral_mint)]
    pub session_vault: Account<'info, TokenAccount>,
    /// CHECK: must be the world's bound event vault.
    #[account(mut, address = world.event_vault @ WkError::WrongEventVault)]
    pub bet_vault: UncheckedAccount<'info>,
    /// CHECK: pm-AMM validates.
    #[account(mut)]
    pub bet_vault_collateral: UncheckedAccount<'info>,
    /// CHECK: pm-AMM inits/validates (PDA of bet_vault + session_signer).
    #[account(mut)]
    pub bet_position: UncheckedAccount<'info>,
    /// CHECK: fixed id.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

pub fn commit_event(ctx: Context<CommitEvent>, yes: bool, amount: u64) -> Result<()> {
    let s = &ctx.accounts.session;
    require!(s.event_state == LEG_NONE, WkError::SessionError);
    require!(amount > 0 && amount <= s.available, WkError::InsufficientCredit);
    let before = ctx.accounts.session_vault.amount;
    let session_key = s.key();
    let bump = s.signer_bump;
    let seeds: &[&[u8]] = &[b"session_signer", session_key.as_ref(), &[bump]];
    let mut data = BET_COMMIT_DISC.to_vec();
    data.push(if yes { 0 } else { 1 });
    data.extend_from_slice(&amount.to_le_bytes());
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new(ctx.accounts.session_signer.key(), true),
            AccountMeta::new(ctx.accounts.bet_vault.key(), false),
            AccountMeta::new(ctx.accounts.bet_vault_collateral.key(), false),
            AccountMeta::new(ctx.accounts.session_vault.key(), false),
            AccountMeta::new(ctx.accounts.bet_position.key(), false),
            AccountMeta::new_readonly(ctx.accounts.system_program.key(), false),
            AccountMeta::new_readonly(ctx.accounts.token_program.key(), false),
        ],
        data,
    };
    invoke_signed(&ix, &[
        ctx.accounts.session_signer.to_account_info(), ctx.accounts.bet_vault.to_account_info(),
        ctx.accounts.bet_vault_collateral.to_account_info(), ctx.accounts.session_vault.to_account_info(),
        ctx.accounts.bet_position.to_account_info(), ctx.accounts.system_program.to_account_info(),
        ctx.accounts.token_program.to_account_info(), ctx.accounts.pm_amm_program.to_account_info(),
    ], &[seeds])?;
    ctx.accounts.session_vault.reload()?;
    let spent = before.checked_sub(ctx.accounts.session_vault.amount).ok_or(WkError::Overflow)?;
    require!(spent == amount, WkError::ReconciliationFailed);
    let s = &mut ctx.accounts.session;
    s.available -= amount;
    s.event_state = LEG_OPEN;
    s.event_side_yes = yes;
    s.event_stake = amount;
    emit!(EventLegCommitted { session: session_key, yes, amount });
    Ok(())
}

#[derive(Accounts)]
pub struct SettleEventLeg<'info> {
    pub caller: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    #[account(mut, has_one = world @ WkError::SessionError)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: seeds checked.
    #[account(mut, seeds = [b"session_signer", session.key().as_ref()], bump = session.signer_bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(mut, token::authority = session_signer, token::mint = world.collateral_mint)]
    pub session_vault: Account<'info, TokenAccount>,
    /// CHECK: must be the world's bound event vault.
    #[account(mut, address = world.event_vault @ WkError::WrongEventVault)]
    pub bet_vault: UncheckedAccount<'info>,
    /// CHECK: pm-AMM validates.
    #[account(mut)]
    pub bet_vault_collateral: UncheckedAccount<'info>,
    /// CHECK: pm-AMM validates.
    #[account(mut)]
    pub bet_position: UncheckedAccount<'info>,
    /// CHECK: fixed id.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

/// Permissionless; credits the measured claim_bet delta exactly once (retries refused).
/// A LIVENESS_FAILED world settles through the pm-AMM void refund.
pub fn settle_event_leg(ctx: Context<SettleEventLeg>) -> Result<()> {
    let st = ctx.accounts.world.event_status;
    require!(st == STATUS_RESOLVED_YES || st == STATUS_RESOLVED_NO || st == STATUS_LIVENESS_FAILED, WkError::NotResolvable);
    credit_event_leg(ctx, CLAIM_BET_DISC)
}

/// Permissionless; for a bound event market that can never launch (e.g. its launch window
/// passed). pm-AMM decides whether the vault is refundable; the session credits the MEASURED
/// 1:1 refund exactly once, through the same accounting as a settlement.
pub fn refund_event_leg(ctx: Context<SettleEventLeg>) -> Result<()> {
    credit_event_leg(ctx, REFUND_BET_DISC)
}

fn credit_event_leg(ctx: Context<SettleEventLeg>, disc: [u8; 8]) -> Result<()> {
    let s = &ctx.accounts.session;
    require!(s.event_state != LEG_SETTLED, WkError::AlreadySettled);
    require!(s.event_state == LEG_OPEN, WkError::SessionError);
    let before = ctx.accounts.session_vault.amount;
    let session_key = s.key();
    let bump = s.signer_bump;
    let seeds: &[&[u8]] = &[b"session_signer", session_key.as_ref(), &[bump]];
    let ix = Instruction {
        program_id: PM_AMM_ID,
        accounts: vec![
            AccountMeta::new(ctx.accounts.session_signer.key(), true),
            AccountMeta::new(ctx.accounts.bet_vault.key(), false),
            AccountMeta::new(ctx.accounts.bet_vault_collateral.key(), false),
            AccountMeta::new(ctx.accounts.session_vault.key(), false),
            AccountMeta::new(ctx.accounts.bet_position.key(), false),
            AccountMeta::new_readonly(ctx.accounts.token_program.key(), false),
        ],
        data: disc.to_vec(),
    };
    invoke_signed(&ix, &[
        ctx.accounts.session_signer.to_account_info(), ctx.accounts.bet_vault.to_account_info(),
        ctx.accounts.bet_vault_collateral.to_account_info(), ctx.accounts.session_vault.to_account_info(),
        ctx.accounts.bet_position.to_account_info(), ctx.accounts.token_program.to_account_info(),
        ctx.accounts.pm_amm_program.to_account_info(),
    ], &[seeds])?;
    ctx.accounts.session_vault.reload()?;
    let proceeds = ctx.accounts.session_vault.amount.checked_sub(before).ok_or(WkError::ReconciliationFailed)?;
    let s = &mut ctx.accounts.session;
    s.event_state = LEG_SETTLED;
    s.event_proceeds = proceeds;
    s.available = s.available.checked_add(proceeds).ok_or(WkError::Overflow)?;
    emit!(EventLegSettled { session: session_key, proceeds, available: s.available });
    Ok(())
}

#[derive(Accounts)]
pub struct BuildInfrastructure<'info> {
    pub player: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    #[account(mut, has_one = player @ WkError::NotAuthor, has_one = world @ WkError::SessionError)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: seeds checked.
    #[account(seeds = [b"session_signer", session.key().as_ref()], bump = session.signer_bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(mut, token::authority = session_signer, token::mint = world.collateral_mint)]
    pub session_vault: Account<'info, TokenAccount>,
    /// CHECK: seeds checked; owner of the world's infrastructure sink.
    #[account(seeds = [b"infra", world.key().as_ref()], bump)]
    pub infra_authority: UncheckedAccount<'info>,
    #[account(mut, token::authority = infra_authority, token::mint = world.collateral_mint)]
    pub infra_sink: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

/// Spend accounted credit (never raw vault balance) on infrastructure capacity.
pub fn build_infrastructure(ctx: Context<BuildInfrastructure>, units: u64) -> Result<()> {
    require!(units > 0, WkError::SessionError);
    let revealed = ctx.accounts.world.revealed_count;
    require!(revealed < ctx.accounts.world.rules.tick_count, WkError::SeasonOver);
    let cost = units.checked_mul(unit_cost(&ctx.accounts.world)?).ok_or(WkError::Overflow)?;
    require!(cost <= ctx.accounts.session.available, WkError::InsufficientCredit);
    let session_key = ctx.accounts.session.key();
    let bump = ctx.accounts.session.signer_bump;
    let seeds: &[&[u8]] = &[b"session_signer", session_key.as_ref(), &[bump]];
    token::transfer(
        CpiContext::new_with_signer(ctx.accounts.token_program.key(), Transfer {
            from: ctx.accounts.session_vault.to_account_info(),
            to: ctx.accounts.infra_sink.to_account_info(),
            authority: ctx.accounts.session_signer.to_account_info(),
        }, &[seeds]),
        cost,
    )?;
    let s = &mut ctx.accounts.session;
    s.available -= cost;
    s.infra_units += units;
    s.infra_spent += cost;
    s.units_by_reveal[revealed as usize] += units;
    emit!(InfrastructureBuilt { session: session_key, units, cost, total_units: s.infra_units });
    Ok(())
}

#[derive(Accounts)]
pub struct CityOutcome<'info> {
    pub world: Box<Account<'info, World>>,
    #[account(has_one = world @ WkError::SessionError)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: seeds checked; ties the reported vault to this session.
    #[account(seeds = [b"session_signer", session.key().as_ref()], bump = session.signer_bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(token::mint = world.collateral_mint, token::authority = session_signer)]
    pub session_vault: Account<'info, TokenAccount>,
}

/// Tick-by-tick service: capacity in service at tick i counts only units built before tick i
/// was revealed. Returns (blackout ticks, total unserved demand, worst shortfall, repair bill).
pub struct Service { pub blackout_ticks: u16, pub unserved_total: u64, pub worst_shortfall: u64, pub repair_cost: u64 }
pub fn service(w: &World, s: &Session) -> Result<Service> {
    let mut units: u64 = 0;
    let mut out = Service { blackout_ticks: 0, unserved_total: 0, worst_shortfall: 0, repair_cost: 0 };
    for i in 0..(w.revealed_count as usize) {
        units = units.checked_add(s.units_by_reveal[i]).ok_or(WkError::Overflow)?;
        let cap = BASE_CAPACITY.checked_add(units.checked_mul(INFRA_UNIT_CAPACITY).ok_or(WkError::Overflow)?).ok_or(WkError::Overflow)?;
        let short = w.demands[i].saturating_sub(cap);
        if short > 0 {
            out.blackout_ticks += 1;
            out.unserved_total = out.unserved_total.checked_add(short).ok_or(WkError::Overflow)?;
            out.worst_shortfall = out.worst_shortfall.max(short);
            let bill = (short as u128) * (REPAIR_ATOMS_PER_DEMAND_UNIT as u128) * (w.indices_e6[i] as u128) / (INDEX_ONE as u128);
            out.repair_cost = out.repair_cost.checked_add(u64::try_from(bill).map_err(|_| WkError::Overflow)?).ok_or(WkError::Overflow)?;
        }
    }
    Ok(out)
}

/// City service outcome (read-only report) plus liability-vs-asset reconciliation.
pub fn city_outcome(ctx: Context<CityOutcome>) -> Result<()> {
    let w = &ctx.accounts.world;
    let s = &ctx.accounts.session;
    let capacity = BASE_CAPACITY + s.infra_units * INFRA_UNIT_CAPACITY;
    let vault = ctx.accounts.session_vault.amount;
    let sv = service(w, s)?;
    emit!(CityReport {
        session: s.key(),
        peak_demand: w.peak_demand,
        capacity,
        lights_on: sv.blackout_ticks == 0,
        unserved_demand: sv.unserved_total,
        available: s.available,
        vault_balance: vault,
        unaccounted_external: vault.saturating_sub(s.available),
        liability_covered: vault >= s.available,
        season_complete: w.revealed_count == w.rules.tick_count,
        index_e6: w.last_index_e6,
        unit_cost: unit_cost(w)?,
        event_proceeds: s.event_proceeds,
        perp_collateral: s.perp_collateral,
        perp_proceeds: s.perp_proceeds,
        infra_units: s.infra_units,
        blackout_ticks: sv.blackout_ticks,
        worst_shortfall: sv.worst_shortfall,
        repair_cost: sv.repair_cost,
        city_settled: s.city_settled,
        repair_paid: s.repair_paid,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct SettleCity<'info> {
    pub player: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    #[account(mut, has_one = player @ WkError::NotAuthor, has_one = world @ WkError::SessionError)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: seeds checked.
    #[account(seeds = [b"session_signer", session.key().as_ref()], bump = session.signer_bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(mut, token::authority = session_signer, token::mint = world.collateral_mint)]
    pub session_vault: Account<'info, TokenAccount>,
    /// CHECK: seeds checked; owner of the world's infrastructure sink (repair crews are paid there).
    #[account(seeds = [b"infra", world.key().as_ref()], bump)]
    pub infra_authority: UncheckedAccount<'info>,
    #[account(mut, token::authority = infra_authority, token::mint = world.collateral_mint)]
    pub infra_sink: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

/// The season's consequence, executed once: the repair bill for every blackout tick is paid
/// from accounted credit. A treasury that cannot cover it in full leaves the city unrepaired
/// (`survived = false`); the shortfall is recorded, never hidden.
pub fn settle_city(ctx: Context<SettleCity>) -> Result<()> {
    let w = &ctx.accounts.world;
    require!(w.revealed_count == w.rules.tick_count, WkError::SeasonIncomplete);
    require!(ctx.accounts.session.event_state != LEG_OPEN, WkError::EventLegOpen);
    require!(!ctx.accounts.session.city_settled, WkError::CityAlreadySettled);
    let sv = service(w, &ctx.accounts.session)?;
    let pay = sv.repair_cost.min(ctx.accounts.session.available);
    if pay > 0 {
        let session_key = ctx.accounts.session.key();
        let bump = ctx.accounts.session.signer_bump;
        let seeds: &[&[u8]] = &[b"session_signer", session_key.as_ref(), &[bump]];
        let before = ctx.accounts.session_vault.amount;
        token::transfer(
            CpiContext::new_with_signer(ctx.accounts.token_program.key(), Transfer {
                from: ctx.accounts.session_vault.to_account_info(),
                to: ctx.accounts.infra_sink.to_account_info(),
                authority: ctx.accounts.session_signer.to_account_info(),
            }, &[seeds]),
            pay,
        )?;
        ctx.accounts.session_vault.reload()?;
        require!(before - ctx.accounts.session_vault.amount == pay, WkError::ReconciliationFailed);
    }
    let s = &mut ctx.accounts.session;
    s.available -= pay;
    s.city_settled = true;
    s.repair_cost = sv.repair_cost;
    s.repair_paid = pay;
    emit!(CitySettled { session: s.key(), blackout_ticks: sv.blackout_ticks, repair_cost: sv.repair_cost, repair_paid: pay, survived: pay == sv.repair_cost, available: s.available });
    Ok(())
}

#[event]
pub struct SessionOpened { pub session: Pubkey, pub budget: u64 }
#[event]
pub struct EventLegCommitted { pub session: Pubkey, pub yes: bool, pub amount: u64 }
#[event]
pub struct EventLegSettled { pub session: Pubkey, pub proceeds: u64, pub available: u64 }
#[event]
pub struct InfrastructureBuilt { pub session: Pubkey, pub units: u64, pub cost: u64, pub total_units: u64 }
#[event]
pub struct CityReport {
    pub session: Pubkey,
    pub peak_demand: u64,
    pub capacity: u64,
    pub lights_on: bool,
    pub unserved_demand: u64,
    pub available: u64,
    pub vault_balance: u64,
    pub unaccounted_external: u64,
    pub liability_covered: bool,
    pub season_complete: bool,
    pub index_e6: u64,
    pub unit_cost: u64,
    pub event_proceeds: u64,
    pub perp_collateral: u64,
    pub perp_proceeds: u64,
    pub infra_units: u64,
    pub blackout_ticks: u16,
    pub worst_shortfall: u64,
    pub repair_cost: u64,
    pub city_settled: bool,
    pub repair_paid: u64,
}
#[event]
pub struct CitySettled { pub session: Pubkey, pub blackout_ticks: u16, pub repair_cost: u64, pub repair_paid: u64, pub survived: bool, pub available: u64 }
