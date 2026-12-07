#!/usr/bin/env bash
# Read-only feasibility check for a temporary Worldkeepers host (WSL2 Debian on Windows, or any Linux).
# It changes nothing: no installs, no firewall or service changes, no network listeners.
# Usage (inside the WSL2 Debian shell, from the repository root):  bash deploy/host-check.sh | tee host-check.txt
# Share host-check.txt with the deployer. It contains no secrets (it does not read keys, invites or tokens).
set -u
say() { printf '\n== %s\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

say "Platform"
uname -srm
[ -r /etc/os-release ] && . /etc/os-release && echo "distro: ${PRETTY_NAME:-?}"
if grep -qi microsoft /proc/version 2>/dev/null; then echo "WSL: yes ($(grep -o 'WSL2\|microsoft-standard[^ ]*' /proc/version | head -1))"; else echo "WSL: no"; fi
have wslinfo && wslinfo --networking-mode 2>/dev/null | sed 's/^/WSL networking mode: /'

say "CPU, memory, disk"
echo "cpus: $(nproc)"; grep -m1 'model name' /proc/cpuinfo
free -h | sed -n 1,3p
df -h "$PWD" / 2>/dev/null | sort -u
echo "need: >= 4 CPUs, >= 6 GB free memory for WSL, >= 15 GB free disk"

say "systemd"
echo "PID 1: $(ps -p 1 -o comm= 2>/dev/null)"
[ -r /etc/wsl.conf ] && { echo "/etc/wsl.conf:"; sed 's/^/  /' /etc/wsl.conf; } || echo "/etc/wsl.conf: absent (systemd is off unless [boot] systemd=true)"
have systemctl && systemctl is-system-running 2>/dev/null | sed 's/^/systemctl: /'

say "Windows-side WSL settings (read only)"
for f in /mnt/c/Users/*/.wslconfig; do [ -r "$f" ] && { echo "$f:"; sed 's/^/  /' "$f"; }; done 2>/dev/null
echo "(no file listed = WSL defaults: NAT networking, memory = 50% of RAM)"

say "Toolchain"
[ -r scripts/env.sh ] && . scripts/env.sh 2>/dev/null   # the pinned toolchain path, if installed as in the README
for c in node npm cargo rustc solana solana-test-validator anchor git; do
  if have "$c"; then printf '%-22s %s\n' "$c" "$("$c" --version 2>&1 | head -1)"; else printf '%-22s MISSING\n' "$c"; fi
done
have openssl && printf '%-22s %s\n' openssl "$(openssl version)"
echo "need: node >= 20, Rust 1.99.0 (1.100.x fails on solana-client 1.18.26), Agave solana-test-validator 3.0.14."
echo "      Anchor is NOT needed on the host: the program binary (sha256 8a1fc5c4...) and its IDL"
echo "      (sha256 ff7333f2...) are committed in evidence/v0.4/binaries."
have rustup && { rustup toolchain list | grep -q '^1\.99\.0' && echo "rust 1.99.0: installed" || echo "rust 1.99.0: missing (rustup toolchain install 1.99.0)"; }
[ -x proofs/perp/target/release/wk_perp_tool ] && echo "wk_perp_tool: built" || echo "wk_perp_tool: not built (cargo +1.99.0 build --release --locked in proofs/perp)"
[ -d proofs/node_modules ] && echo "proofs/node_modules: present" || echo "proofs/node_modules: missing (npm ci in proofs/)"
[ -r evidence/v0.4/binaries/SHA256SUMS ] && (cd evidence/v0.4/binaries && sha256sum -c SHA256SUMS 2>&1 | sed 's/^/verified build: /')

say "Listening sockets (anything here is reachable at least from this machine)"
if have ss; then ss -ltnH 2>/dev/null | awk '{print $4}' | sort -u; else echo "ss not installed"; fi
echo "Worldkeepers will add: 127.0.0.1:5180 (game), and the validator on 0.0.0.0:8899/8900/9900 (WSL NAT keeps these off the LAN)"

say "Firewall inside WSL"
if have nft; then nft list ruleset 2>/dev/null | head -20 || echo "nft: needs root to read"; else echo "nftables not installed"; fi

say "Tunnel and VPN clients (presence only; no account details are read)"
for c in cloudflared tailscale; do have "$c" && echo "$c: $("$c" --version 2>&1 | head -1)" || echo "$c: not installed"; done
have tailscale && tailscale status --peers=false 2>/dev/null | head -3
[ -d "$HOME/.cloudflared" ] && echo "~/.cloudflared exists (a tunnel may already be configured)" || true

say "Outbound reachability (needed by a tunnel; nothing is opened inbound)"
for u in https://api.cloudflare.com https://controlplane.tailscale.com https://registry.npmjs.org; do
  printf '%-40s ' "$u"; curl -s -o /dev/null -m 8 -w '%{http_code}\n' "$u" || echo unreachable
done
echo; echo "Done. Nothing was changed."
