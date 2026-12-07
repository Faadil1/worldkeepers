#!/usr/bin/env bash
# Foreground validator for the hosted playtest. Verifies fixtures and the verified Worldkeepers build.
# --bind-address 127.0.0.1 applies to gossip/TPU. The ledger keeps about 1M shreds (at most ~1.2 GB), so a season's
# signatures can still be checked after it ends (the default of 10k shreds prunes within minutes).
# RPC, websocket and faucet always listen on 0.0.0.0 (no option exists): the systemd unit's IPAddressDeny/IPAddressAllow
# and the host firewall keep them unreachable from outside.
set -euo pipefail
cd "$(dirname "$0")/.."
. scripts/env.sh
sha256sum -c fixtures/programs/SHA256SUMS
# The Worldkeepers program is loaded from the committed, verified build (no Anchor toolchain needed on the host).
WK_SO=evidence/v0.4/binaries/worldkeepers-v0.4-8a1fc5c4.so
(cd evidence/v0.4/binaries && sha256sum -c SHA256SUMS)
LEDGER="${WK_ROOT:-$PWD/..}/.ledger-hosted"
rm -rf "$LEDGER"   # a restart always starts a fresh local chain; the game reports old seasons as interrupted
exec solana-test-validator --reset --quiet --ledger "$LEDGER" --bind-address 127.0.0.1 --rpc-port 8899 --faucet-port 9900 \
  --gossip-port 9000 --dynamic-port-range 9200-9260 \
  --limit-ledger-size 1000000 \
  --bpf-program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y fixtures/programs/pm_amm_devnet_GV1F.so \
  --bpf-program metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s fixtures/programs/mpl_token_metadata_devnet_metaq.so \
  --bpf-program Perco1ator111111111111111111111111111111111 fixtures/programs/percolator_prog_121d73a.so \
  --bpf-program 2n68r4p2UG5bLw983rSWdYd6ChgHavccN3VKekhJreM2 "$WK_SO"
