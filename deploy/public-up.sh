#!/usr/bin/env bash
# Start the PUBLIC Worldkeepers demo: guest game on 127.0.0.1:5180 behind a Cloudflare quick tunnel.
# Refuses to start unless the public-guest security gate passed on exactly this code (deploy/gate-ok.js).
# Usage (in /opt/worldkeepers):  sudo bash deploy/public-up.sh [hours-until-expiry, default 72, max 744]
#   WK_GATE=/path/to/guest-check.json overrides the gate result location.
set -euo pipefail
cd "$(dirname "$0")/.."
HOURS="${1:-72}"; GATE="${WK_GATE:-/var/lib/worldkeepers-gate/guest-check.json}"
die() { echo "REFUSED: $*" >&2; exit 1; }
say() { printf '\n== %s\n' "$*"; }
[ "$(id -u)" -eq 0 ] || die "run with sudo"
[[ "$HOURS" =~ ^[0-9]+$ ]] && [ "$HOURS" -ge 1 ] && [ "$HOURS" -le 744 ] || die "hours must be 1..744 (31 days)"

say "1. Security gate"
node deploy/gate-ok.js "$GATE" || die "the security gate has not passed for this code"

say "2. Services"
for u in worldkeepers-validator worldkeepers-public worldkeepers-tunnel; do systemctl cat "$u" >/dev/null 2>&1 || die "$u.service is not installed (see docs/PUBLIC_DEMO.md step 2)"; done
command -v cloudflared >/dev/null || die "cloudflared is not installed"
if systemctl is-active --quiet worldkeepers-game; then die "the invite-only game (worldkeepers-game) is running on the same port; stop it first"; fi
systemctl start worldkeepers-validator
for i in $(seq 1 120); do
  curl -s -m 2 -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' http://127.0.0.1:8899 | grep -q '"ok"' && break
  [ "$i" -eq 120 ] && die "validator not healthy after 2 minutes (journalctl -u worldkeepers-validator)"; sleep 1
done
echo "validator: healthy (loopback only)"

say "3. Tunnel (new random URL)"
systemctl restart worldkeepers-tunnel
HOST=""
for i in $(seq 1 60); do
  HOST="$(curl -s -m 2 http://127.0.0.1:20241/quicktunnel | sed -n 's/.*"hostname":"\([^"]*\)".*/\1/p')" || true
  [ -n "$HOST" ] || HOST="$(journalctl -u worldkeepers-tunnel --since '-3min' --no-pager 2>/dev/null | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1 | sed 's|https://||')" || true
  [ -n "$HOST" ] && break; sleep 1
done
[[ "$HOST" =~ ^[a-z0-9-]+\.trycloudflare\.com$ ]] || { systemctl stop worldkeepers-tunnel; die "no tunnel URL (journalctl -u worldkeepers-tunnel)"; }
echo "tunnel: https://$HOST/"

say "4. Guest game"
EXP="$(date -u -d "+${HOURS} hours" +%Y-%m-%dT%H:%M:%SZ)"
install -d -m 700 /etc/worldkeepers
( umask 077; sed -e "s|^WK_PUBLIC_HOST=.*|WK_PUBLIC_HOST=$HOST|" -e "s|^WK_EXPIRES_AT=.*|WK_EXPIRES_AT=$EXP|" deploy/public.env.example > /etc/worldkeepers/public.env )
install -d -o worldkeepers -g worldkeepers -m 700 /opt/worldkeepers/keys
systemctl restart worldkeepers-public
for i in $(seq 1 30); do curl -s -m 2 http://127.0.0.1:5180/healthz | grep -q '"mode":"guest"' && break
  [ "$i" -eq 30 ] && { systemctl stop worldkeepers-tunnel; die "the game did not start (journalctl -u worldkeepers-public)"; }; sleep 1; done
rm -f /var/lib/worldkeepers-public/PAUSE
echo "game: guest mode on 127.0.0.1:5180, expires $EXP"

say "5. Reachable through Cloudflare"
ok=""; for i in $(seq 1 60); do curl -s -m 5 "https://$HOST/healthz" | grep -q '"mode":"guest"' && { ok=1; break; }; sleep 2; done
[ -n "$ok" ] || echo "WARNING: https://$HOST/ did not answer yet (new quick-tunnel names can take a minute); retry: curl -s https://$HOST/healthz"
echo "$(date -u +%FT%TZ) up https://$HOST/ expires $EXP" >> /var/lib/worldkeepers-public/launches.log

cat <<MSG

LIVE WORLD URL:  https://$HOST/
Expires:         $EXP (then every request gets 410 and the game stops)
Pause (kill):    sudo touch /var/lib/worldkeepers-public/PAUSE     resume: sudo rm /var/lib/worldkeepers-public/PAUSE
Shut down:       sudo bash deploy/public-down.sh
Check exposure:  sudo bash deploy/public-check.sh

Next: verify from a phone on cellular data (docs/PUBLIC_DEMO.md step 5), then point the static site at this URL:
  node deploy/build-static.js ~/wk-site --live-url https://$HOST/ && npx wrangler pages deploy ~/wk-site --project-name worldkeepers
MSG
