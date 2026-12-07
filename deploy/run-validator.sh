#!/usr/bin/env bash
# Foreground validator for the hosted playtest. Verifies fixtures. Gossip and TPU ports use 127.0.0.1.
# RPC, websocket and faucet always listen on 0.0.0.0 (no option exists): the systemd unit's IPAddressDeny/IPAddressAllow
# and the host firewall keep them unreachable from outside.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/env.sh
sha256sum -c fixtures/programs/SHA256SUMS
LEDGER="${WK_ROOT:-$PWD/..}/.ledger-hosted"
rm -rf "$LEDGER"   # a restart always starts a fresh local chain; the game reports old seasons as interrupted
exec solana-test-validator --reset --quiet --ledger "$LEDGER" --bind-address 127.0.0.1 --rpc-port 8899 --faucet-port 9900 \
  --gossip-host 127.0.0.1 --gossip-port 9000 --dynamic-port-range 9200-9260 \
  --bpf-program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y fixtures/programs/pm_amm_devnet_GV1F.so \
  --bpf-program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s fixtures/programs/mpl_token_metadata_devnet_metaq.so \
  --bpf-program Perco1ator111111111111111111111111111111111 fixtures/programs/percolator_prog_121d73a.so \
  --bpf-program 2n68r4p2UG5bLw983rSWdYd6ChgHavccN3VKekhJreM2 target/deploy/worldkeepers.so
