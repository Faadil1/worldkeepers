//! Worldkeepers — world state, event binding and resolution (localnet proof V0.3).
//!
//! One canonical world per `World` account:
//! - immutable scenario rules fixed at creation (no update instruction exists);
//! - a Merkle commitment to the ordered tick path (tick, demand, index, salt);
//! - ordered, time-gated tick reveals (replay / out-of-order / early / tampered refused);
//! - a deterministic event predicate: "peak demand >= threshold at a tick eligible
//!   on or before the event deadline";
//! - resolution of the bound pm-AMM Bet Vault by CPI, signed by this program's
//!   resolver PDA, with the side computed on-chain (no caller-chosen outcome);
//! - an explicit liveness-failure state when the predicate cannot be evaluated.
//!
//! The Percolator price push and the session treasury are added in later modules.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

pub mod treasury;
pub mod perp;
use perp::*;
pub use treasury::*;

declare_id!("2n68r4p2UG5bLw983rSWdYd6ChgHavccN3VKekhJreM2");

/// pm-AMM program (devnet/mainnet id; on localnet the dumped devnet binary is loaded here).
pub const PM_AMM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
/// Anchor discriminators taken from the pm-AMM IDL (packages/sdk/src/idl/pm_amm.json @ d5b407b).
pub const BET_VAULT_DISC: [u8; 8] = [103, 78, 21, 234, 18, 250, 230, 209];
pub const RESOLVE_BET_VAULT_DISC: [u8; 8] = [87, 30, 92, 24, 68, 181, 99, 230];

pub const RULES_VERSION: u8 = 1;
/// V0.4: tick demands are stored on the world so every session's service outcome is
/// evaluated tick by tick (capacity must be in service BEFORE the tick it serves).
pub const MAX_TICKS: u16 = 32;
pub const LEAF_DOMAIN: &[u8] = b"WK-LEAF-v1";
pub const NODE_DOMAIN: &[u8] = b"WK-NODE-v1";

pub const STATUS_UNBOUND: u8 = 0;
pub const STATUS_BOUND: u8 = 1;
pub const STATUS_RESOLVED_YES: u8 = 2;
pub const STATUS_RESOLVED_NO: u8 = 3;
pub const STATUS_LIVENESS_FAILED: u8 = 4;

#[program]
pub mod worldkeepers {
    use super::*;

    pub fn create_world(ctx: Context<CreateWorld>, world_id: u64, rules: WorldRules) -> Result<()> {
        require!(rules.tick_count > 0 && rules.tick_count <= MAX_TICKS, WkError::InvalidRules);
        require!(rules.tick_interval_secs > 0, WkError::InvalidRules);
        require!(rules.index_min_e6 < rules.index_max_e6, WkError::InvalidRules);
        require!(rules.demand_threshold > 0 && rules.demand_threshold <= rules.demand_max, WkError::InvalidRules);
        require!(rules.event_deadline_ts >= rules.start_ts, WkError::InvalidRules);
        require!(rules.liveness_grace_secs > 0, WkError::InvalidRules);
        let last_tick_ts = rules
            .start_ts
            .checked_add(rules.tick_interval_secs.checked_mul((rules.tick_count - 1) as i64).ok_or(WkError::Overflow)?)
            .ok_or(WkError::Overflow)?;
        require!(last_tick_ts >= rules.event_deadline_ts, WkError::InvalidRules);

        let w = &mut ctx.accounts.world;
        w.version = RULES_VERSION;
        w.world_id = world_id;
        w.author = ctx.accounts.author.key();
        w.collateral_mint = ctx.accounts.collateral_mint.key();
        w.rules = rules;
        w.revealed_count = 0;
        w.last_index_e6 = 0;
        w.last_demand = 0;
        w.peak_demand = 0;
        w.demands = [0u64; 32];
        w.indices_e6 = [0u64; 32];
        w.event_hit = false;
        w.event_hit_tick = u16::MAX;
        w.event_vault = Pubkey::default();
        w.event_market = Pubkey::default();
        w.event_status = STATUS_UNBOUND;
        w.bump = ctx.bumps.world;
        let (_, rb) = Pubkey::find_program_address(&[b"resolver", w.key().as_ref()], &crate::ID);
        w.resolver_bump = rb;
        emit!(WorldCreated { world: w.key(), world_id, merkle_root: w.rules.merkle_root });
        Ok(())
    }

    /// Bind the world's single event market (write-once). The Bet Vault must name
    /// this world's resolver PDA as its only resolver, use the world's collateral
    /// mint, and not end before the event deadline.
    pub fn bind_event(ctx: Context<BindEvent>) -> Result<()> {
        let w = &mut ctx.accounts.world;
        require!(w.event_status == STATUS_UNBOUND, WkError::AlreadyBound);
        let bv = &ctx.accounts.bet_vault;
        require_keys_eq!(*bv.owner, PM_AMM_ID, WkError::WrongProgram);
        let data = bv.try_borrow_data()?;
        let view = BetVaultView::parse(&data)?;
        let (resolver, _) = Pubkey::find_program_address(&[b"resolver", w.key().as_ref()], &crate::ID);
        require_keys_eq!(view.resolver, resolver, WkError::ResolverMismatch);
        require_keys_eq!(view.collateral_mint, w.collateral_mint, WkError::MintMismatch);
        require!(view.market_end_ts >= w.rules.event_deadline_ts, WkError::MarketEndsBeforeDeadline);
        w.event_vault = bv.key();
        w.event_status = STATUS_BOUND;
        emit!(EventBound { world: w.key(), bet_vault: bv.key(), market_end_ts: view.market_end_ts });
        Ok(())
    }

    /// Reveal the next committed tick. Anyone may submit it; only data matching
    /// the committed Merkle root, in order, after its eligibility time, is accepted.
    pub fn reveal_tick(
        ctx: Context<RevealTick>,
        tick_index: u16,
        demand: u64,
        index_e6: u64,
        salt: [u8; 32],
        proof: Vec<[u8; 32]>,
    ) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let world_key = ctx.accounts.world.key();
        let w = &mut ctx.accounts.world;
        require!(w.event_status != STATUS_LIVENESS_FAILED, WkError::WorldFrozen);
        require!(tick_index < w.rules.tick_count, WkError::TickOutOfRange);
        require!(tick_index >= w.revealed_count, WkError::TickReplay);
        require!(tick_index == w.revealed_count, WkError::TickOutOfOrder);
        let eligible_ts = w.tick_eligible_ts(tick_index)?;
        require!(now >= eligible_ts, WkError::TickNotYetEligible);
        require!(demand <= w.rules.demand_max, WkError::ValueOutOfBounds);
        require!(index_e6 >= w.rules.index_min_e6 && index_e6 <= w.rules.index_max_e6, WkError::ValueOutOfBounds);

        let leaf = leaf_hash(&world_key, tick_index, demand, index_e6, &salt);
        require!(verify_proof(leaf, tick_index, &proof, &w.rules.merkle_root), WkError::InvalidProof);

        w.revealed_count = tick_index + 1;
        w.last_index_e6 = index_e6;
        w.last_demand = demand;
        w.demands[tick_index as usize] = demand;
        w.indices_e6[tick_index as usize] = index_e6;
        if demand > w.peak_demand {
            w.peak_demand = demand;
        }
        if !w.event_hit && eligible_ts <= w.rules.event_deadline_ts && demand >= w.rules.demand_threshold {
            w.event_hit = true;
            w.event_hit_tick = tick_index;
        }
        emit!(TickRevealed { world: world_key, tick_index, demand, index_e6, event_hit: w.event_hit });
        Ok(())
    }

    /// Permissionless: resolve the bound Bet Vault with the side the predicate
    /// dictates. Fails (changing nothing) while the predicate is incomplete.
    pub fn resolve_event(ctx: Context<ResolveEvent>) -> Result<()> {
        let w = &ctx.accounts.world;
        require!(w.event_status == STATUS_BOUND, WkError::NotResolvable);
        require_keys_eq!(ctx.accounts.bet_vault.key(), w.event_vault, WkError::WrongEventVault);
        let yes = match w.predicate_outcome()? {
            Some(v) => v,
            None => return err!(WkError::PredicateIncomplete),
        };
        let world_key = w.key();
        let seeds: &[&[u8]] = &[b"resolver", world_key.as_ref(), &[w.resolver_bump]];
        let mut data = RESOLVE_BET_VAULT_DISC.to_vec();
        data.push(if yes { 0 } else { 1 }); // pm-AMM Side: Yes = 0, No = 1 (borsh enum index)
        let ix = Instruction {
            program_id: PM_AMM_ID,
            accounts: vec![
                AccountMeta::new_readonly(ctx.accounts.resolver.key(), true),
                AccountMeta::new_readonly(ctx.accounts.bet_vault.key(), false),
                AccountMeta::new(ctx.accounts.market.key(), false),
            ],
            data,
        };
        invoke_signed(
            &ix,
            &[
                ctx.accounts.resolver.to_account_info(),
                ctx.accounts.bet_vault.to_account_info(),
                ctx.accounts.market.to_account_info(),
                ctx.accounts.pm_amm_program.to_account_info(),
            ],
            &[seeds],
        )?;
        let w = &mut ctx.accounts.world;
        w.event_status = if yes { STATUS_RESOLVED_YES } else { STATUS_RESOLVED_NO };
        w.event_market = ctx.accounts.market.key();
        emit!(EventResolved { world: world_key, yes, revealed_count: w.revealed_count, peak_demand: w.peak_demand });
        Ok(())
    }

    /// Permissionless: after `event_deadline_ts + liveness_grace_secs`, if the
    /// predicate still cannot be evaluated, record LIVENESS_FAILED. The world never
    /// picks a default winner; further reveals are refused and the pm-AMM void
    /// path (refund of committers) is the only exit for the event market.
    pub fn declare_liveness_failure(ctx: Context<DeclareLivenessFailure>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let w = &mut ctx.accounts.world;
        require!(w.event_status == STATUS_BOUND, WkError::NotResolvable);
        let opens = w.rules.event_deadline_ts.checked_add(w.rules.liveness_grace_secs).ok_or(WkError::Overflow)?;
        require!(now >= opens, WkError::LivenessGraceNotElapsed);
        require!(w.predicate_outcome()?.is_none(), WkError::PredicateComplete);
        w.event_status = STATUS_LIVENESS_FAILED;
        emit!(LivenessFailed { world: w.key(), revealed_count: w.revealed_count });
        Ok(())
    }

    // ---- session treasury (see treasury.rs)
    pub fn open_session(ctx: Context<OpenSession>, budget: u64) -> Result<()> {
        treasury::open_session(ctx, budget)
    }
    pub fn commit_event(ctx: Context<CommitEvent>, yes: bool, amount: u64) -> Result<()> {
        treasury::commit_event(ctx, yes, amount)
    }
    pub fn settle_event_leg(ctx: Context<SettleEventLeg>) -> Result<()> {
        treasury::settle_event_leg(ctx)
    }
    pub fn refund_event_leg(ctx: Context<SettleEventLeg>) -> Result<()> {
        treasury::refund_event_leg(ctx)
    }
    pub fn build_infrastructure(ctx: Context<BuildInfrastructure>, units: u64) -> Result<()> {
        treasury::build_infrastructure(ctx, units)
    }
    pub fn city_outcome(ctx: Context<CityOutcome>) -> Result<()> {
        treasury::city_outcome(ctx)
    }
    pub fn settle_city(ctx: Context<SettleCity>) -> Result<()> {
        treasury::settle_city(ctx)
    }
    pub fn bind_perp(ctx: Context<BindPerp>, asset_index: u16, market_id: u64, authority_epoch: u64) -> Result<()> {
        perp::bind_perp(ctx, asset_index, market_id, authority_epoch)
    }
    pub fn push_world_mark(ctx: Context<PushWorldMark>, observation_sequence: u64, authority_epoch: u64) -> Result<()> {
        perp::push_world_mark(ctx, observation_sequence, authority_epoch)
    }
    pub fn perp_open(ctx: Context<PerpSession>) -> Result<()> {
        perp::perp_open(ctx)
    }
    pub fn perp_deposit(ctx: Context<PerpFunds>, portfolio_id: u64, expected_sequence: u64, amount: u64) -> Result<()> {
        perp::perp_deposit(ctx, portfolio_id, expected_sequence, amount)
    }
    pub fn perp_withdraw(ctx: Context<PerpFunds>, portfolio_id: u64, expected_sequence: u64, amount: u64) -> Result<()> {
        perp::perp_withdraw(ctx, portfolio_id, expected_sequence, amount)
    }
    pub fn perp_trade(ctx: Context<PerpTrade>, t: TradeArgs) -> Result<()> {
        perp::perp_trade(ctx, t)
    }
    pub fn perp_trade_sessions(ctx: Context<PerpTradeSessions>, t: TradeArgs) -> Result<()> {
        perp::perp_trade_sessions(ctx, t)
    }
    pub fn perp_convert_pnl(ctx: Context<PerpSession>, portfolio_id: u64, position_epoch: u64, amount: u64) -> Result<()> {
        perp::perp_convert_pnl(ctx, portfolio_id, position_epoch, amount)
    }
}

// ---------------------------------------------------------------- state

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Debug)]
pub struct WorldRules {
    pub merkle_root: [u8; 32],
    /// sha256 of the off-chain scenario document (informational, immutable).
    pub rules_hash: [u8; 32],
    pub start_ts: i64,
    pub tick_interval_secs: i64,
    pub tick_count: u16,
    pub event_deadline_ts: i64,
    pub demand_threshold: u64,
    pub demand_max: u64,
    pub index_min_e6: u64,
    pub index_max_e6: u64,
    pub liveness_grace_secs: i64,
}

#[account]
#[derive(InitSpace)]
pub struct World {
    pub version: u8,
    pub world_id: u64,
    pub author: Pubkey,
    pub collateral_mint: Pubkey,
    pub rules: WorldRules,
    pub revealed_count: u16,
    pub last_index_e6: u64,
    pub last_demand: u64,
    pub peak_demand: u64,
    pub event_hit: bool,
    pub event_hit_tick: u16,
    pub event_vault: Pubkey,
    pub event_market: Pubkey,
    pub event_status: u8,
    pub bump: u8,
    pub resolver_bump: u8,
    /// Continuous-exposure leg: Percolator market whose mark only this world can push.
    pub perp_market: Pubkey,
    pub perp_asset_index: u16,
    pub perp_market_id: u64,
    pub perp_oracle_bump: u8,
    /// Revealed demand and index of each tick (array position = tick); zero until revealed.
    pub demands: [u64; 32],
    pub indices_e6: [u64; 32],
}

impl World {
    pub fn tick_eligible_ts(&self, tick: u16) -> Result<i64> {
        self.rules
            .start_ts
            .checked_add(self.rules.tick_interval_secs.checked_mul(tick as i64).ok_or(WkError::Overflow)?)
            .ok_or(WkError::Overflow.into())
    }

    /// Number of ticks whose eligibility time is on or before the event deadline.
    pub fn predicate_tick_count(&self) -> u16 {
        let span = self.rules.event_deadline_ts - self.rules.start_ts;
        let n = span / self.rules.tick_interval_secs + 1;
        (n.min(self.rules.tick_count as i64)) as u16
    }

    /// Some(true) = YES, Some(false) = NO, None = cannot be evaluated yet.
    pub fn predicate_outcome(&self) -> Result<Option<bool>> {
        if self.event_hit {
            return Ok(Some(true));
        }
        if self.revealed_count >= self.predicate_tick_count() {
            return Ok(Some(false));
        }
        Ok(None)
    }
}

/// Minimal read-only view of a pm-AMM BetVault (layout from state.rs @ d5b407b).
pub struct BetVaultView {
    pub authority: Pubkey,
    pub resolver: Pubkey,
    pub collateral_mint: Pubkey,
    pub commit_end_ts: i64,
    pub market_end_ts: i64,
}

impl BetVaultView {
    pub fn parse(d: &[u8]) -> Result<Self> {
        require!(d.len() >= 192 && d[..8] == BET_VAULT_DISC, WkError::NotABetVault);
        let pk = |o: usize| Pubkey::new_from_array(d[o..o + 32].try_into().unwrap());
        let i64at = |o: usize| i64::from_le_bytes(d[o..o + 8].try_into().unwrap());
        Ok(Self {
            authority: pk(8),
            resolver: pk(40),
            collateral_mint: pk(80),
            commit_end_ts: i64at(176),
            market_end_ts: i64at(184),
        })
    }
}

// ---------------------------------------------------------------- merkle

pub fn leaf_hash(world: &Pubkey, tick: u16, demand: u64, index_e6: u64, salt: &[u8; 32]) -> [u8; 32] {
    solana_sha256_hasher::hashv(&[
        LEAF_DOMAIN,
        world.as_ref(),
        &tick.to_le_bytes(),
        &demand.to_le_bytes(),
        &index_e6.to_le_bytes(),
        salt,
    ])
    .to_bytes()
}

pub fn node_hash(left: &[u8; 32], right: &[u8; 32]) -> [u8; 32] {
    solana_sha256_hasher::hashv(&[NODE_DOMAIN, left, right]).to_bytes()
}

/// Positional proof: bit k of `index` says whether the node at level k is a right child.
pub fn verify_proof(leaf: [u8; 32], index: u16, proof: &[[u8; 32]], root: &[u8; 32]) -> bool {
    if proof.len() > 16 {
        return false;
    }
    let mut acc = leaf;
    let mut idx = index as u32;
    for sib in proof {
        acc = if idx & 1 == 0 { node_hash(&acc, sib) } else { node_hash(sib, &acc) };
        idx >>= 1;
    }
    idx == 0 && &acc == root
}

// ---------------------------------------------------------------- accounts

#[derive(Accounts)]
#[instruction(world_id: u64)]
pub struct CreateWorld<'info> {
    #[account(mut)]
    pub author: Signer<'info>,
    #[account(
        init,
        payer = author,
        space = 8 + World::INIT_SPACE,
        seeds = [b"world", author.key().as_ref(), &world_id.to_le_bytes()],
        bump,
    )]
    pub world: Box<Account<'info, World>>,
    pub collateral_mint: Account<'info, anchor_spl::token::Mint>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct BindEvent<'info> {
    pub author: Signer<'info>,
    #[account(mut, has_one = author @ WkError::NotAuthor)]
    pub world: Box<Account<'info, World>>,
    /// CHECK: owner, discriminator and fields validated in the handler.
    pub bet_vault: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct RevealTick<'info> {
    pub revealer: Signer<'info>,
    #[account(mut)]
    pub world: Box<Account<'info, World>>,
}

#[derive(Accounts)]
pub struct ResolveEvent<'info> {
    pub caller: Signer<'info>,
    #[account(mut)]
    pub world: Box<Account<'info, World>>,
    /// CHECK: PDA ["resolver", world]; signs the pm-AMM CPI.
    #[account(seeds = [b"resolver", world.key().as_ref()], bump = world.resolver_bump)]
    pub resolver: UncheckedAccount<'info>,
    /// CHECK: must equal world.event_vault; pm-AMM re-validates it.
    pub bet_vault: UncheckedAccount<'info>,
    /// CHECK: pm-AMM validates market == bet_vault.market.
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: fixed program id.
    #[account(address = PM_AMM_ID)]
    pub pm_amm_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct DeclareLivenessFailure<'info> {
    pub caller: Signer<'info>,
    #[account(mut)]
    pub world: Box<Account<'info, World>>,
}

// ---------------------------------------------------------------- events / errors

#[event]
pub struct WorldCreated { pub world: Pubkey, pub world_id: u64, pub merkle_root: [u8; 32] }
#[event]
pub struct EventBound { pub world: Pubkey, pub bet_vault: Pubkey, pub market_end_ts: i64 }
#[event]
pub struct TickRevealed { pub world: Pubkey, pub tick_index: u16, pub demand: u64, pub index_e6: u64, pub event_hit: bool }
#[event]
pub struct EventResolved { pub world: Pubkey, pub yes: bool, pub revealed_count: u16, pub peak_demand: u64 }
#[event]
pub struct LivenessFailed { pub world: Pubkey, pub revealed_count: u16 }

#[error_code]
pub enum WkError {
    #[msg("Invalid world rules")] InvalidRules,
    #[msg("Arithmetic overflow")] Overflow,
    #[msg("Event already bound")] AlreadyBound,
    #[msg("Account is not owned by pm-AMM")] WrongProgram,
    #[msg("Account is not a pm-AMM BetVault")] NotABetVault,
    #[msg("Bet vault resolver is not this world's resolver PDA")] ResolverMismatch,
    #[msg("Collateral mint mismatch")] MintMismatch,
    #[msg("Event market ends before the event deadline")] MarketEndsBeforeDeadline,
    #[msg("Only the world author may do this")] NotAuthor,
    #[msg("World is frozen after a liveness failure")] WorldFrozen,
    #[msg("Tick index out of range")] TickOutOfRange,
    #[msg("Tick already revealed (replay)")] TickReplay,
    #[msg("Tick revealed out of order")] TickOutOfOrder,
    #[msg("Tick not yet eligible")] TickNotYetEligible,
    #[msg("Tick value outside the world bounds")] ValueOutOfBounds,
    #[msg("Merkle proof does not match the committed root")] InvalidProof,
    #[msg("Event not in a resolvable state")] NotResolvable,
    #[msg("Wrong event vault")] WrongEventVault,
    #[msg("Predicate cannot be evaluated yet (incomplete reveals)")] PredicateIncomplete,
    #[msg("Liveness grace period has not elapsed")] LivenessGraceNotElapsed,
    #[msg("Predicate is complete; resolve instead of failing")] PredicateComplete,
    #[msg("Session error")] SessionError,
    #[msg("Insufficient accounted credit")] InsufficientCredit,
    #[msg("Vault delta does not match the accounted amount")] ReconciliationFailed,
    #[msg("Leg already settled")] AlreadySettled,
    #[msg("Not this world's perp market")] WrongPerpMarket,
    #[msg("No verified world index yet")] NoIndexYet,
    #[msg("The season is over: capacity can no longer be built")] SeasonOver,
    #[msg("The season is not complete")] SeasonIncomplete,
    #[msg("Settle the event leg before settling the city")] EventLegOpen,
    #[msg("City already settled")] CityAlreadySettled,
}
