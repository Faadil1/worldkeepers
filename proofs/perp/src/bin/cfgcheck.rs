// Host-side check of Percolator engine config validity (same construction as handle_init_market).
use percolator::V16Config;
fn main() {
    for &(mm, im, mv, dt, fr, life, liq, mmr) in &[
        (1000u64, 2000u64, 10u64, 8u64, 10_000u64, 8u64, 100u64, 1_000_000u128),
        (1000, 2000, 10, 8, 10_000, 20, 100, 1_000_000),
        (1000, 2000, 20, 4, 10_000, 8, 100, 1_000_000),
        (1000, 2000, 2, 20, 10_000, 20, 100, 100_000),
        (1000, 2000, 5, 20, 10_000, 20, 0, 1),
        (1000, 2000, 4, 20, 10_000, 20, 0, 1),
        (1000, 2000, 3, 20, 10_000, 20, 0, 1),
        (1000, 2000, 2, 20, 10_000, 20, 50, 1_000_000),
        (1000, 2000, 2, 20, 10_000, 20, 10, 1_000_000),
    ] {
        let mut c = V16Config::public_user_fund(1, 0, 10);
        c.min_nonzero_mm_req = mmr; c.min_nonzero_im_req = mmr*2; c.maintenance_margin_bps = mm; c.initial_margin_bps = im; c.max_trading_fee_bps = 10_000;
        c.liquidation_fee_bps = liq; c.liquidation_fee_cap = 1_000_000_000; c.min_liquidation_abs = 0;
        c.max_price_move_bps_per_slot = mv; c.max_accrual_dt_slots = dt; c.max_abs_funding_e9_per_slot = fr;
        c.min_funding_lifetime_slots = life; c.max_bankrupt_close_lifetime_slots = 100;
        println!("mm={mm} im={im} move={mv} dt={dt} fund={fr} life={life} liq={liq} -> {:?}", c.validate_public_user_fund());
    }
}
