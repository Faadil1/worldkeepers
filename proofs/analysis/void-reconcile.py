"""Reconcile the W-VOID scenario of proof script A from its raw evidence JSON (no RPC needed).
Usage: python3 -I void-reconcile.py <evidence/predict-script-a/run-*.json>"""
import json, sys
d = json.load(open(sys.argv[1]))
fin = next(s for s in d['steps'] if s.get('label') == 'final balances')
before = {r['account']: int(r['amount']) for r in fin['snapshotBeforeResolve']['rows']}
after = {r['account']: (int(r['amount']), r['label']) for r in fin['snapshotFinal']['rows']}
lab = {a: l for a, (_, l) in after.items()}
acct = {l: a for a, l in lab.items() if l}
mv = acct['W-VOID market vault']; bv = acct['W-VOID bet vault (owner)']
lia = next(l for l in d['liabilities'] if l['world'] == 'W-VOID')
refunds = {k: int(v) for k, v in d['voidClaims'].items()}
stakes = {'playerA': 60_000_000, 'playerB': 40_000_000}
trades_in = {'traderC': 5_000_000, 'traderD': 5_000_000}
dao_fee_per_market = 100_000           # 1% of 10 tokens traded (DAO ATA = 3 markets x 0.1 = 0.3)
creator_fee = 100_000                   # 1% to market.authority = the bet vault PDA -> returned to committers
pre_total = before[mv] + before[bv]
inflow = sum(stakes.values()) + sum(trades_in.values())
refund_total = sum(refunds.values())
locked = after[mv][0]
yes, no = int(lia['yesSupply']), int(lia['noSupply'])
out = {
  'inflow_committers_plus_traders': inflow,
  'pre_resolution_market_vault_plus_bet_vault': pre_total,
  'dao_fee': dao_fee_per_market,
  'identity_inflow_eq_vaults_plus_dao_fee': inflow == pre_total + dao_fee_per_market,
  'committer_refunds': refunds, 'committer_refund_total': refund_total,
  'committer_net_loss': {k: stakes[k] - refunds[k] for k in stakes},
  'committer_loss_split_pro_rata': abs((stakes['playerA'] - refunds['playerA']) * 40 - (stakes['playerB'] - refunds['playerB']) * 60) <= 100,
  'locked_in_market_vault_after_void': locked,
  'identity_vaults_eq_refunds_plus_locked': pre_total == refund_total + locked,
  'locked_decomposition': {
     'traders_net_inflow_after_fees': sum(trades_in.values()) - dao_fee_per_market - creator_fee,
     'committers_liquidity_left_in_market': locked - (sum(trades_in.values()) - dao_fee_per_market - creator_fee),
     'check_committer_loss_eq_liquidity_left_minus_creator_fee': (inflow - pre_total) is not None and
        (sum(stakes.values()) - refund_total) == (locked - (sum(trades_in.values()) - dao_fee_per_market - creator_fee)) - creator_fee,
  },
  'outstanding_single_side_tokens': {'YES_traderC': yes, 'NO_traderD': no},
  'redeemable_only_as_complete_pairs': min(yes, no),
  'unredeemable_surplus_even_if_pairs_combined': locked - max(yes, no) + (max(yes, no) - min(yes, no)),
  'claim_winnings_after_void': {k: v['err'][:90] for k, v in d['singleSideAfterVoid'].items()},
}
print(json.dumps(out, indent=1))
