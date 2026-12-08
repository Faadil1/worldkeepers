#!/usr/bin/env bash
# Read-only exposure check for the public demo host. Changes nothing, reads no secrets.
# Usage: sudo bash deploy/public-check.sh
set -u
say() { printf '\n== %s\n' "$*"; }
bad=0; warn() { echo "PROBLEM: $*"; bad=1; }
say "Services"
for u in worldkeepers-validator worldkeepers-public worldkeepers-tunnel worldkeepers-game; do printf '%-26s %s\n' "$u" "$(systemctl is-active "$u" 2>/dev/null)"; done
systemctl is-active --quiet worldkeepers-game && systemctl is-active --quiet worldkeepers-public && warn "invite-only and public games both active"
say "Network isolation of the game (systemd)"
systemctl show worldkeepers-public -p IPAddressDeny -p IPAddressAllow -p User -p ProtectSystem -p NoNewPrivileges 2>/dev/null
say "Listening TCP sockets"
ss -ltnpH 2>/dev/null | awk '{print $4, $6}' | sort -u
while read -r addr proc; do
  port="${addr##*:}"; ip="${addr%:*}"
  case "$ip" in 127.*|"[::1]"|"[::ffff:127."*) continue;; esac
  case "$port" in
    8899|8900|9900|9000|92[0-5][0-9]|9260) echo "note: validator port $port on $ip (its unit allows loopback peers only; WSL NAT or the firewall keeps it off the LAN)";;
    5180|20241) warn "$port is listening on $ip; it must be 127.0.0.1 only";;
    *) echo "note: $addr ($proc) is listening beyond loopback; not Worldkeepers";;
  esac
done < <(ss -ltnpH 2>/dev/null | awk '{print $4, $6}')
say "WSL networking"
if grep -qi microsoft /proc/version 2>/dev/null; then
  mode="$(wslinfo --networking-mode 2>/dev/null || echo unknown)"; echo "mode: $mode"
  [ "$mode" = "mirrored" ] && warn "mirrored networking puts the validator ports on the LAN; use NAT (default) or load deploy/nftables-public.conf"
else echo "not WSL: the host firewall below must drop inbound traffic"; fi
say "Firewall"
if command -v nft >/dev/null; then nft list ruleset 2>/dev/null | grep -A3 'hook input' | head -8 || true; else echo "nftables not installed"; fi
say "Public endpoint"
H="$(sed -n 's/^WK_PUBLIC_HOST=//p' /etc/worldkeepers/public.env 2>/dev/null)"
if [ -n "$H" ] && systemctl is-active --quiet worldkeepers-tunnel; then
  echo "URL: https://$H/"
  curl -s -m 8 "https://$H/healthz"; echo
  r="$(curl -s -m 8 -X POST -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' "https://$H/")"
  echo "$r" | grep -q jsonrpc && warn "a Solana RPC answer came back through the public URL" || echo "no Solana RPC through the public URL: OK"
else echo "tunnel not running"; fi
[ -f /var/lib/worldkeepers-public/PAUSE ] && echo "KILL SWITCH: live world paused" || true
echo; [ $bad -eq 0 ] && echo "public-check: no problems found" || { echo "public-check: PROBLEMS FOUND"; exit 1; }
