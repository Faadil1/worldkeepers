// Read-only localnet inspection of a Percolator portfolio's health certificate and close ledger.
use percolator_prog::state;
use solana_client::rpc_client::RpcClient;
use solana_sdk::pubkey::Pubkey;
use std::str::FromStr;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let rpc = RpcClient::new(a[1].clone());
    assert!(a[1].contains("127.0.0.1"));
    for k in &a[2..] {
        let acc = rpc.get_account(&Pubkey::from_str(k).unwrap()).unwrap();
        let p = state::read_portfolio(&acc.data).unwrap();
        println!("{k}\n health_cert={:?}\n close_progress={:?}\n capital={} pnl={} active_bitmap={:?}", p.health_cert, p.close_progress, p.capital.get(), p.pnl.get(), p.active_bitmap);
    }
}
