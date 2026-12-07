//! Continuous-exposure leg: a Percolator perpetual market whose mark is driven ONLY by the
//! world's canonical revealed index (localnet proof V0.3).
//!
//! - `bind_perp` (author, write-once): the author, as the market's current asset admin and
//!   oracle authority, hands the oracle role to the world PDA ["perp_oracle", world] and
//!   burns the asset-admin role in the same transaction. After that no human key can push a
//!   mark or take the oracle role back; only `push_world_mark` can move the target price.
//! - `push_world_mark` (permissionless): signs Percolator PushEwmaMark with the world PDA
//!   using `world.last_index_e6`, i.e. the latest Merkle-verified tick. The caller cannot
//!   choose the price. Frozen (liveness-failed) worlds stop publishing.
//! - session perp leg: the session signer PDA owns a Percolator portfolio. Deposits come out
//!   of accounted `available`; withdrawals can only land in the session vault and credit the
//!   MEASURED token delta. Percolator instruction bytes are built here, never taken from the
//!   client, so a player cannot route session funds anywhere else.
//!
//! Percolator: aeyakovenko/percolator-prog @121d73ae (engine 7a712baa), unaudited.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;
use anchor_spl::token::{Token, TokenAccount};

use crate::treasury::Session;
use crate::{World, WkError, STATUS_LIVENESS_FAILED};

pub const PERCOLATOR_ID: Pubkey = pubkey!("Perco1ator111111111111111111111111111111111");

const TAG_INIT_PORTFOLIO: u8 = 1;
const TAG_DEPOSIT: u8 = 3;
const TAG_WITHDRAW: u8 = 4;
const TAG_TRADE_NO_CPI: u8 = 6;
const TAG_CONVERT_RELEASED_PNL: u8 = 28;
const TAG_PUSH_EWMA_MARK: u8 = 36;
const TAG_UPDATE_ASSET_AUTHORITY: u8 = 65;
const ASSET_AUTH_ADMIN: u8 = 0;
const ASSET_AUTH_ORACLE: u8 = 4;

pub const PERP_NONE: u8 = 0;
pub const PERP_OPEN: u8 = 1;

fn cpi(accounts: Vec<AccountMeta>, data: Vec<u8>, infos: &[AccountInfo], seeds: &[&[u8]]) -> Result<()> {
    let ix = Instruction { program_id: PERCOLATOR_ID, accounts, data };
    invoke_signed(&ix, infos, &[seeds])?;
    Ok(())
}

// ------------------------------------------------------------------ bind_perp

#[derive(Accounts)]
pub struct BindPerp<'info> {
    pub author: Signer<'info>,
    #[account(mut, has_one = author @ WkError::NotAuthor)]
    pub world: Box<Account<'info, World>>,
    /// CHECK: Percolator market; Percolator validates owner/layout.
    #[account(mut, owner = PERCOLATOR_ID @ WkError::WrongProgram)]
    pub perp_market: UncheckedAccount<'info>,
    /// CHECK: data-less PDA that becomes the asset's oracle authority.
    #[account(seeds = [b"perp_oracle", world.key().as_ref()], bump)]
    pub perp_oracle: UncheckedAccount<'info>,
    /// CHECK: fixed id.
    #[account(address = PERCOLATOR_ID)]
    pub percolator_program: UncheckedAccount<'info>,
}

pub fn bind_perp(ctx: Context<BindPerp>, asset_index: u16, market_id: u64, authority_epoch: u64) -> Result<()> {
    require!(ctx.accounts.world.perp_market == Pubkey::default(), WkError::AlreadyBound);
    let world_key = ctx.accounts.world.key();
    let bump = ctx.bumps.perp_oracle;
    let seeds: &[&[u8]] = &[b"perp_oracle", world_key.as_ref(), &[bump]];
    let oracle = ctx.accounts.perp_oracle.key();
    let infos = [
        ctx.accounts.author.to_account_info(),
        ctx.accounts.perp_oracle.to_account_info(),
        ctx.accounts.perp_market.to_account_info(),
    ];
    let metas = |new_is_signer: bool| vec![
        AccountMeta::new_readonly(ctx.accounts.author.key(), true),
        AccountMeta::new_readonly(oracle, new_is_signer),
        AccountMeta::new(ctx.accounts.perp_market.key(), false),
    ];
    let body = |epoch: u64, kind: u8, new_key: [u8; 32]| {
        let mut d = vec![TAG_UPDATE_ASSET_AUTHORITY];
        d.extend_from_slice(&asset_index.to_le_bytes());
        d.extend_from_slice(&market_id.to_le_bytes());
        d.extend_from_slice(&epoch.to_le_bytes());
        d.push(kind);
        d.extend_from_slice(&new_key);
        d
    };
    // 1) oracle role -> world PDA (incoming authority must sign: the PDA signs via invoke_signed)
    cpi(metas(true), body(authority_epoch, ASSET_AUTH_ORACLE, oracle.to_bytes()), &infos, seeds)?;
    // 2) burn the asset-admin role so the author cannot reassign the oracle later
    cpi(metas(false), body(authority_epoch + 1, ASSET_AUTH_ADMIN, [0u8; 32]), &infos, seeds)?;

    let w = &mut ctx.accounts.world;
    w.perp_market = ctx.accounts.perp_market.key();
    w.perp_asset_index = asset_index;
    w.perp_market_id = market_id;
    w.perp_oracle_bump = bump;
    emit!(PerpBound { world: world_key, market: w.perp_market, oracle, market_id });
    Ok(())
}

// ------------------------------------------------------------------ push_world_mark

#[derive(Accounts)]
pub struct PushWorldMark<'info> {
    pub caller: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    /// CHECK: must be the world's bound perp market.
    #[account(mut, address = world.perp_market @ WkError::WrongPerpMarket)]
    pub perp_market: UncheckedAccount<'info>,
    /// CHECK: seeds checked.
    #[account(seeds = [b"perp_oracle", world.key().as_ref()], bump = world.perp_oracle_bump)]
    pub perp_oracle: UncheckedAccount<'info>,
    /// CHECK: fixed id.
    #[account(address = PERCOLATOR_ID)]
    pub percolator_program: UncheckedAccount<'info>,
}

/// Publish the latest VERIFIED world index as the perp's mark target. The caller only supplies
/// Percolator's anti-replay counters (validated by Percolator), never the price.
pub fn push_world_mark(ctx: Context<PushWorldMark>, observation_sequence: u64, authority_epoch: u64) -> Result<()> {
    let w = &ctx.accounts.world;
    require!(w.event_status != STATUS_LIVENESS_FAILED, WkError::WorldFrozen);
    require!(w.revealed_count > 0 && w.last_index_e6 > 0, WkError::NoIndexYet);
    let now_slot = Clock::get()?.slot;
    let mut d = vec![TAG_PUSH_EWMA_MARK];
    d.extend_from_slice(&w.perp_asset_index.to_le_bytes());
    d.extend_from_slice(&w.perp_market_id.to_le_bytes());
    d.extend_from_slice(&now_slot.to_le_bytes());
    d.extend_from_slice(&w.last_index_e6.to_le_bytes());
    d.extend_from_slice(&observation_sequence.to_le_bytes());
    d.extend_from_slice(&authority_epoch.to_le_bytes());
    let world_key = w.key();
    let seeds: &[&[u8]] = &[b"perp_oracle", world_key.as_ref(), &[w.perp_oracle_bump]];
    cpi(
        vec![AccountMeta::new_readonly(ctx.accounts.perp_oracle.key(), true), AccountMeta::new(ctx.accounts.perp_market.key(), false)],
        d,
        &[ctx.accounts.perp_oracle.to_account_info(), ctx.accounts.perp_market.to_account_info()],
        seeds,
    )?;
    emit!(WorldMarkPushed { world: world_key, tick: w.revealed_count - 1, mark_e6: w.last_index_e6, slot: now_slot });
    Ok(())
}

// ------------------------------------------------------------------ session perp leg

#[derive(Accounts)]
pub struct PerpSession<'info> {
    pub player: Signer<'info>,
    pub world: Box<Account<'info, World>>,
    #[account(mut, has_one = player @ WkError::NotAuthor, has_one = world @ WkError::SessionError)]
    pub session: Box<Account<'info, Session>>,
    /// CHECK: seeds checked; owner of the session's Percolator portfolio and token vault.
    #[account(mut, seeds = [b"session_signer", session.key().as_ref()], bump = session.signer_bump)]
    pub session_signer: UncheckedAccount<'info>,
    #[account(mut, token::authority = session_signer, token::mint = world.collateral_mint)]
    pub session_vault: Account<'info, TokenAccount>,
    /// CHECK: must be the world's bound perp market.
    #[account(mut, address = world.perp_market @ WkError::WrongPerpMarket)]
    pub perp_market: UncheckedAccount<'info>,
    /// CHECK: Percolator portfolio; bound to the session at open, Percolator checks ownership.
    #[account(mut, owner = PERCOLATOR_ID @ WkError::WrongProgram)]
    pub portfolio: UncheckedAccount<'info>,
    /// CHECK: fixed id.
    #[account(address = PERCOLATOR_ID)]
    pub percolator_program: UncheckedAccount<'info>,
}

fn session_seeds<'a>(session_key: &'a Pubkey, bump: &'a [u8; 1]) -> [&'a [u8]; 3] {
    [b"session_signer", session_key.as_ref(), bump]
}

pub fn perp_open(ctx: Context<PerpSession>) -> Result<()> {
    require!(ctx.accounts.session.perp_portfolio == Pubkey::default(), WkError::SessionError);
    let sk = ctx.accounts.session.key();
    let b = [ctx.accounts.session.signer_bump];
    let seeds = session_seeds(&sk, &b);
    cpi(
        vec![
            AccountMeta::new(ctx.accounts.session_signer.key(), true),
            AccountMeta::new(ctx.accounts.perp_market.key(), false),
            AccountMeta::new(ctx.accounts.portfolio.key(), false),
        ],
        vec![TAG_INIT_PORTFOLIO],
        &[ctx.accounts.session_signer.to_account_info(), ctx.accounts.perp_market.to_account_info(), ctx.accounts.portfolio.to_account_info()],
        &seeds,
    )?;
    ctx.accounts.session.perp_portfolio = ctx.accounts.portfolio.key();
    Ok(())
}

#[derive(Accounts)]
pub struct PerpFunds<'info> {
    pub inner: PerpSession<'info>,
    /// CHECK: Percolator collateral vault (validated by Percolator).
    #[account(mut)]
    pub perp_vault: UncheckedAccount<'info>,
    /// CHECK: Percolator vault authority PDA (validated by Percolator).
    pub perp_vault_authority: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

pub fn perp_deposit(ctx: Context<PerpFunds>, portfolio_id: u64, expected_sequence: u64, amount: u64) -> Result<()> {
    let a = &ctx.accounts.inner;
    require!(a.session.perp_portfolio == a.portfolio.key(), WkError::SessionError);
    require!(amount > 0 && amount <= a.session.available, WkError::InsufficientCredit);
    let before = a.session_vault.amount;
    let sk = a.session.key();
    let b = [a.session.signer_bump];
    let seeds = session_seeds(&sk, &b);
    let mut d = vec![TAG_DEPOSIT];
    d.extend_from_slice(&portfolio_id.to_le_bytes());
    d.extend_from_slice(&expected_sequence.to_le_bytes());
    d.extend_from_slice(&(amount as u128).to_le_bytes());
    cpi(
        vec![
            AccountMeta::new(a.session_signer.key(), true),
            AccountMeta::new(a.perp_market.key(), false),
            AccountMeta::new(a.portfolio.key(), false),
            AccountMeta::new(a.session_vault.key(), false),
            AccountMeta::new(ctx.accounts.perp_vault.key(), false),
            AccountMeta::new_readonly(ctx.accounts.token_program.key(), false),
        ],
        d,
        &[
            a.session_signer.to_account_info(), a.perp_market.to_account_info(), a.portfolio.to_account_info(),
            a.session_vault.to_account_info(), ctx.accounts.perp_vault.to_account_info(), ctx.accounts.token_program.to_account_info(),
        ],
        &seeds,
    )?;
    let inner = &mut ctx.accounts.inner;
    inner.session_vault.reload()?;
    let spent = before.checked_sub(inner.session_vault.amount).ok_or(WkError::ReconciliationFailed)?;
    require!(spent == amount, WkError::ReconciliationFailed);
    let s = &mut inner.session;
    s.available -= amount;
    s.perp_collateral = s.perp_collateral.checked_add(amount).ok_or(WkError::Overflow)?;
    s.perp_state = PERP_OPEN;
    emit!(PerpFundsMoved { session: sk, deposit: true, amount, available: s.available });
    Ok(())
}

pub fn perp_withdraw(ctx: Context<PerpFunds>, portfolio_id: u64, expected_sequence: u64, amount: u64) -> Result<()> {
    let a = &ctx.accounts.inner;
    require!(a.session.perp_portfolio == a.portfolio.key(), WkError::SessionError);
    let before = a.session_vault.amount;
    let sk = a.session.key();
    let b = [a.session.signer_bump];
    let seeds = session_seeds(&sk, &b);
    let mut d = vec![TAG_WITHDRAW];
    d.extend_from_slice(&portfolio_id.to_le_bytes());
    d.extend_from_slice(&expected_sequence.to_le_bytes());
    d.extend_from_slice(&(amount as u128).to_le_bytes());
    // Destination is ALWAYS the session vault (constrained above to the session signer).
    cpi(
        vec![
            AccountMeta::new(a.session_signer.key(), true),
            AccountMeta::new(a.perp_market.key(), false),
            AccountMeta::new(a.portfolio.key(), false),
            AccountMeta::new(a.session_vault.key(), false),
            AccountMeta::new(ctx.accounts.perp_vault.key(), false),
            AccountMeta::new_readonly(ctx.accounts.perp_vault_authority.key(), false),
            AccountMeta::new_readonly(ctx.accounts.token_program.key(), false),
        ],
        d,
        &[
            a.session_signer.to_account_info(), a.perp_market.to_account_info(), a.portfolio.to_account_info(),
            a.session_vault.to_account_info(), ctx.accounts.perp_vault.to_account_info(),
            ctx.accounts.perp_vault_authority.to_account_info(), ctx.accounts.token_program.to_account_info(),
        ],
        &seeds,
    )?;
    let inner = &mut ctx.accounts.inner;
    inner.session_vault.reload()?;
    let received = inner.session_vault.amount.checked_sub(before).ok_or(WkError::ReconciliationFailed)?;
    require!(received == amount, WkError::ReconciliationFailed);
    let s = &mut inner.session;
    s.available = s.available.checked_add(received).ok_or(WkError::Overflow)?;
    s.perp_proceeds = s.perp_proceeds.checked_add(received).ok_or(WkError::Overflow)?;
    emit!(PerpFundsMoved { session: sk, deposit: false, amount: received, available: s.available });
    Ok(())
}

#[derive(Accounts)]
pub struct PerpTrade<'info> {
    pub inner: PerpSession<'info>,
    /// Counterparty portfolio owner (signs its own side; Percolator takes it writable).
    #[account(mut)]
    pub counterparty: Signer<'info>,
    /// CHECK: counterparty Percolator portfolio.
    #[account(mut, owner = PERCOLATOR_ID @ WkError::WrongProgram)]
    pub counterparty_portfolio: UncheckedAccount<'info>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy)]
pub struct TradeArgs {
    pub portfolio_id: u64,
    pub position_epoch: u64,
    pub cp_portfolio_id: u64,
    pub cp_position_epoch: u64,
    /// Positive = session goes long.
    pub size_q: i128,
    pub exec_price: u64,
}

pub fn perp_trade(ctx: Context<PerpTrade>, t: TradeArgs) -> Result<()> {
    let a = &ctx.accounts.inner;
    require!(a.session.perp_portfolio == a.portfolio.key(), WkError::SessionError);
    require!(a.world.event_status != STATUS_LIVENESS_FAILED, WkError::WorldFrozen);
    let sk = a.session.key();
    let b = [a.session.signer_bump];
    let seeds = session_seeds(&sk, &b);
    let mut d = vec![TAG_TRADE_NO_CPI];
    d.extend_from_slice(&t.portfolio_id.to_le_bytes());
    d.extend_from_slice(&t.position_epoch.to_le_bytes());
    d.extend_from_slice(&t.cp_portfolio_id.to_le_bytes());
    d.extend_from_slice(&t.cp_position_epoch.to_le_bytes());
    d.extend_from_slice(&a.world.perp_asset_index.to_le_bytes());
    d.extend_from_slice(&a.world.perp_market_id.to_le_bytes());
    d.extend_from_slice(&t.size_q.to_le_bytes());
    d.extend_from_slice(&t.exec_price.to_le_bytes());
    d.extend_from_slice(&0u64.to_le_bytes()); // fee_bps
    d.extend_from_slice(&0u16.to_le_bytes()); // backing_fee_cap_bps
    cpi(
        vec![
            AccountMeta::new(a.session_signer.key(), true),
            AccountMeta::new(ctx.accounts.counterparty.key(), true),
            AccountMeta::new(a.perp_market.key(), false),
            AccountMeta::new(a.portfolio.key(), false),
            AccountMeta::new(ctx.accounts.counterparty_portfolio.key(), false),
        ],
        d,
        &[
            a.session_signer.to_account_info(), ctx.accounts.counterparty.to_account_info(), a.perp_market.to_account_info(),
            a.portfolio.to_account_info(), ctx.accounts.counterparty_portfolio.to_account_info(),
        ],
        &seeds,
    )?;
    emit!(PerpTraded { session: sk, size_q: t.size_q, exec_price: t.exec_price });
    Ok(())
}

pub fn perp_convert_pnl(ctx: Context<PerpSession>, portfolio_id: u64, position_epoch: u64, amount: u64) -> Result<()> {
    let a = &ctx.accounts;
    require!(a.session.perp_portfolio == a.portfolio.key(), WkError::SessionError);
    let sk = a.session.key();
    let b = [a.session.signer_bump];
    let seeds = session_seeds(&sk, &b);
    let mut d = vec![TAG_CONVERT_RELEASED_PNL];
    d.extend_from_slice(&portfolio_id.to_le_bytes());
    d.extend_from_slice(&position_epoch.to_le_bytes());
    d.extend_from_slice(&(amount as u128).to_le_bytes());
    cpi(
        vec![
            AccountMeta::new(a.session_signer.key(), true),
            AccountMeta::new(a.perp_market.key(), false),
            AccountMeta::new(a.portfolio.key(), false),
        ],
        d,
        &[a.session_signer.to_account_info(), a.perp_market.to_account_info(), a.portfolio.to_account_info()],
        &seeds,
    )?;
    Ok(())
}

// ------------------------------------------------------------------ session-to-session trade

#[derive(Accounts)]
pub struct PerpTradeSessions<'info> {
    pub inner: PerpSession<'info>,
    /// The other player (signs for their own session).
    pub player_b: Signer<'info>,
    #[account(constraint = session_b.world == inner.world.key() @ WkError::SessionError, constraint = session_b.player == player_b.key() @ WkError::NotAuthor,
        constraint = session_b.key() != inner.session.key() @ WkError::SessionError)]
    pub session_b: Box<Account<'info, Session>>,
    /// CHECK: seeds checked.
    #[account(mut, seeds = [b"session_signer", session_b.key().as_ref()], bump = session_b.signer_bump)]
    pub session_signer_b: UncheckedAccount<'info>,
    /// CHECK: must be session_b's bound portfolio.
    #[account(mut, address = session_b.perp_portfolio @ WkError::SessionError)]
    pub portfolio_b: UncheckedAccount<'info>,
}

/// Two players trade with each other on the world's perp (e.g. a liquidated short closing against a
/// remaining long after Percolator's auto-deleveraging). Both players sign; this program signs for
/// both session PDAs. `t.size_q` > 0 means session A buys.
pub fn perp_trade_sessions(ctx: Context<PerpTradeSessions>, t: TradeArgs) -> Result<()> {
    let a = &ctx.accounts.inner;
    require!(a.session.perp_portfolio == a.portfolio.key(), WkError::SessionError);
    require!(a.world.event_status != STATUS_LIVENESS_FAILED, WkError::WorldFrozen);
    let ska = a.session.key();
    let skb = ctx.accounts.session_b.key();
    let ba = [a.session.signer_bump];
    let bb = [ctx.accounts.session_b.signer_bump];
    let seeds_a = session_seeds(&ska, &ba);
    let seeds_b = session_seeds(&skb, &bb);
    let mut d = vec![TAG_TRADE_NO_CPI];
    d.extend_from_slice(&t.portfolio_id.to_le_bytes());
    d.extend_from_slice(&t.position_epoch.to_le_bytes());
    d.extend_from_slice(&t.cp_portfolio_id.to_le_bytes());
    d.extend_from_slice(&t.cp_position_epoch.to_le_bytes());
    d.extend_from_slice(&a.world.perp_asset_index.to_le_bytes());
    d.extend_from_slice(&a.world.perp_market_id.to_le_bytes());
    d.extend_from_slice(&t.size_q.to_le_bytes());
    d.extend_from_slice(&t.exec_price.to_le_bytes());
    d.extend_from_slice(&0u64.to_le_bytes());
    d.extend_from_slice(&0u16.to_le_bytes());
    let ix = Instruction {
        program_id: PERCOLATOR_ID,
        accounts: vec![
            AccountMeta::new(a.session_signer.key(), true),
            AccountMeta::new(ctx.accounts.session_signer_b.key(), true),
            AccountMeta::new(a.perp_market.key(), false),
            AccountMeta::new(a.portfolio.key(), false),
            AccountMeta::new(ctx.accounts.portfolio_b.key(), false),
        ],
        data: d,
    };
    invoke_signed(
        &ix,
        &[
            a.session_signer.to_account_info(), ctx.accounts.session_signer_b.to_account_info(), a.perp_market.to_account_info(),
            a.portfolio.to_account_info(), ctx.accounts.portfolio_b.to_account_info(),
        ],
        &[&seeds_a, &seeds_b],
    )?;
    emit!(PerpTraded { session: ska, size_q: t.size_q, exec_price: t.exec_price });
    Ok(())
}

#[event]
pub struct PerpBound { pub world: Pubkey, pub market: Pubkey, pub oracle: Pubkey, pub market_id: u64 }
#[event]
pub struct WorldMarkPushed { pub world: Pubkey, pub tick: u16, pub mark_e6: u64, pub slot: u64 }
#[event]
pub struct PerpFundsMoved { pub session: Pubkey, pub deposit: bool, pub amount: u64, pub available: u64 }
#[event]
pub struct PerpTraded { pub session: Pubkey, pub size_q: i128, pub exec_price: u64 }
