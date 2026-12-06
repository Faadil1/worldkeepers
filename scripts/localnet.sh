#!/usr/bin/env bash
# Start a clean local validator with the DUMPED devnet pm-AMM + Metaplex binaries
# the pinned Percolator build (source-built, 121d73a) and the locally built Worldkeepers program. Localnet only. Usage: localnet.sh start|stop
set -euo pipefail
. "$(dirname "$0")/env.sh"
REPO="$(cd "$(dirname "$0")/.." && pwd)"
NAME="${WK_LOCALNET_NAME:-main}"; PORT="${WK_RPC_PORT:-8899}"
LEDGER="$WK_ROOT/.ledger-$NAME"
case "${1:-start}" in
  start)
    (cd "$REPO" && sha256sum -c fixtures/programs/SHA256SUMS)
    rm -rf "$LEDGER"
    nohup solana-test-validator --reset --quiet --ledger "$LEDGER" --rpc-port "$PORT" --faucet-port $((PORT+1001)) --gossip-port $((PORT+1101)) --dynamic-port-range $((PORT+1200))-$((PORT+1260)) \
      --bpf-program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y "$REPO/fixtures/programs/pm_amm_devnet_GV1F.so" \
      --bpf-program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s "$REPO/fixtures/programs/mpl_token_metadata_devnet_metaq.so" \
      --bpf-program Perco1ator111111111111111111111111111111111 "$REPO/fixtures/programs/percolator_prog_121d73a.so" \
      --bpf-program 2n68r4p2UG5bLw983rSWdYd6ChgHavccN3VKekhJreM2 "$REPO/target/deploy/worldkeepers.so" \
      ${WK_EXTRA_PROGRAMS:-} > "$WK_ROOT/logs/validator-$NAME.log" 2>&1 &
    for i in $(seq 1 60); do solana -u http://127.0.0.1:$PORT cluster-version >/dev/null 2>&1 && break; sleep 1; done
    solana -u http://127.0.0.1:$PORT genesis-hash ;;
  stop) pkill -f "ledger $LEDGER" || true ;;
esac
