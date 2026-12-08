#!/usr/bin/env bash
# Stop the public demo: tunnel first (the URL stops answering), then the guest game.
# Usage: sudo bash deploy/public-down.sh [--validator]   (--validator also stops the local chain)
set -uo pipefail
[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 1; }
systemctl stop worldkeepers-tunnel worldkeepers-public
[ "${1:-}" = "--validator" ] && systemctl stop worldkeepers-validator
sleep 1
if curl -s -m 2 http://127.0.0.1:5180/healthz >/dev/null; then echo "WARNING: something still answers on 127.0.0.1:5180"; exit 1; fi
systemctl is-active --quiet worldkeepers-tunnel && { echo "WARNING: tunnel still active"; exit 1; }
echo "$(date -u +%FT%TZ) down" >> /var/lib/worldkeepers-public/launches.log 2>/dev/null || true
echo "Stopped: the tunnel URL no longer reaches this machine; the game is not listening."
echo "The static Practice and Replay site (Cloudflare Pages) keeps working; its Live World card should be cleared:"
echo "  node deploy/build-static.js ~/wk-site && npx wrangler pages deploy ~/wk-site --project-name worldkeepers"
