# Hosted playtest: deployment package and status

**Status (FSS-04, 2026-12-07): NOT DEPLOYED.** The owner's OptiPlex (WSL2 Debian) is the
proposed host. It could not be reached from the session that prepared this package, so nothing
has been installed on it and no URL exists. Steps are in "Temporary host" below.

**FSS-04 fixes to this package, found by running it:**
- `deploy/run-validator.sh` passed `--gossip-host`, which Agave 3.0.14's test validator rejects,
  so the hosted validator could not start. Removed. The script now starts and serves the
  committed verified Worldkeepers build: the dumped program is byte-identical, sha256
  `8a1fc5c4…`.
- The validator unit did not set `WK_ROOT`, so the toolchain and ledger paths pointed at a
  developer's home directory. It now sets `WK_ROOT=/opt/worldkeepers`.
- New: `WK_PUBLIC_HOST`, the host name a browser's Origin must match behind a tunnel (tested);
  `deploy/host-check.sh` (read-only host survey); `deploy/cloudflared-config.yml.example`;
  `deploy/remote-check.js` (external validation).

**Earlier status (FSS-03):** No authorized, zero-cost host that can run the whole
stack persistently was available to this project. See "Why it is not deployed" below. This
document and `deploy/` are a ready-to-use package. The hosted mode was **rehearsed** in the
development container, over HTTPS with a self-signed certificate on loopback only:
- `scripts/hosted-check.js`: 41/41 security and isolation checks passed;
- two full seasons were played through the HTTPS server with an invite cookie, and their
  signatures and treasury were checked on the validator.

Evidence is in `evidence/v0.4/fss-03/hosted/`. That rehearsal is **not** a deployment. Caddy,
systemd and nftables in `deploy/` were **not** exercised (the container has no systemd or
inbound network). No URL exists and nothing has been shared with anyone.

## What a hosted playtest is, honestly
- The game, its keeper and a **Solana test validator run on one host**. Every action is a real
  transaction on that **hosted local validator**: not devnet, not mainnet, no real funds. Test
  tokens are minted by the game itself.
- The market maker, insurance underwriter and keeper are **scripted** accounts.
- The server holds each tester's **disposable** session key and signs for them (no wallet).
- Restarting the host starts a **fresh chain**. Seasons in progress are lost, and the tester is told
  so (see "Restart and recovery").

## Architecture
```
tester's browser ──HTTPS──▶ Caddy :443 (automatic certificate)
                               │ reverse proxy, loopback only
                               ▼
                       node app/server.js  (WK_HOSTED=1, 127.0.0.1:5180)
                        │  invite sign-in · one season per invite · validation · rate limits
                        │  keeper loop and scripted counterparties (in-process)
                        ▼
              solana-test-validator  (127.0.0.1:8899 RPC, 8900 ws, 9900 faucet)
```
Only ports 22, 80 and 443 are reachable from outside (`deploy/nftables.conf`). The game server
listens on 127.0.0.1 only. **The test validator cannot be told to do the same:**
`solana-test-validator` (Agave 3.0.14) always listens on 0.0.0.0 for RPC, websocket and faucet.
We verified this on 2026-12-07; `--bind-address` moves only gossip and TPU. Two independent
host controls keep those ports private:
- the validator's systemd unit has `IPAddressDeny=any` and `IPAddressAllow=localhost`, so the
  kernel drops any non-local packet for it;
- the host firewall drops every inbound port except 22, 80 and 443.

## Security controls in hosted mode (`WK_HOSTED=1`)
| Requirement | How it is met |
|---|---|
| HTTPS | Caddy terminates TLS (`deploy/Caddyfile`). The server can also terminate TLS itself (`WK_TLS_CERT`, `WK_TLS_KEY`), as used in the rehearsal. Cookies are `Secure` and HSTS is sent |
| Access for invited testers only | Invite codes made by `deploy/invite.js`. Only their SHA-256 hashes are stored (`WK_INVITES_FILE`), compared in constant time. Sign-in gives an `HttpOnly; SameSite=Strict` session cookie. Signing in again with the same code ends the earlier browser session |
| No public unauthenticated write endpoints | Every `/api/*` call needs a session. `POST` also needs the `x-wk: 1` header and a matching `Origin` (CSRF). Unauthenticated `GET /` redirects to sign-in. Only static assets, `/login` and `/healthz` are public |
| Validator RPC private, no faucet or admin exposed | The validator's systemd unit allows only localhost traffic. The firewall drops everything but 22/80/443. The game refuses to start if `WK_RPC` is not a loopback URL. The Caddyfile has no route to the validator. (The validator itself listens on 0.0.0.0; see Architecture) |
| No private keys exposed | Keys stay in server memory and in the git-ignored `keys/` directory on the host. No endpoint returns a key |
| No real funds | Local validator with locally minted test tokens. The common connection guard refuses devnet and mainnet genesis hashes |
| Request validation | Action whitelist. Integers only, with bounds (stake 1–100, size 1–200, deposit 0–100, units 1–20). Bodies are limited to 4 KB |
| Rate limits | Sign-in: 8 attempts per IP per 10 min. Actions: 40 per minute per tester. Reads: 240 per minute per tester |
| Safe error handling | Chain errors are mapped to plain messages. Stack traces and internal errors stay in the server log. A failed season shows a generic message |
| Session ownership and isolation | One season per invite, keyed by the invite ID. A tester can only read or act on their own season |
| No concurrent users on one treasury | Each season has its own world, treasury and keys. `WK_MAX_SEASONS` (default 1) caps how many run at once; others get "try again in about 10 minutes" |
| Testing switches | `WK_SCENARIO`, `WK_SEASON_SEED` and `WK_TEST_UNLAUNCHABLE` are refused: hosted seasons are always freshly drawn |
| Health checks | `GET /healthz` (public) returns only `ok`, validator `ok`/`unreachable`, the mode and the expiry time |
| Expiry / shutdown | `WK_EXPIRES_AT` is required. After it, every request gets `410` and the process exits with code 0, so systemd does not restart it. To stop early: `systemctl stop worldkeepers-game worldkeepers-validator` |
| Security headers | CSP `default-src 'self'` (no inline script or style), `frame-ancestors 'none'`, `nosniff`, `no-referrer` |

## Restart and recovery
- The game server keeps a small registry (`WK_STATE_DIR/seasons.json`) of each tester's season.
- **After a restart, no season is resumed.** A tester whose season was running sees: "Your
  previous season … was interrupted by a server restart and cannot be resumed", then starts a
  new one. Credits are never re-created or guessed.
- The validator unit starts a fresh ledger on every start. Restart order: validator, then game.
- Procedure: `systemctl restart worldkeepers-validator worldkeepers-game`, then
  `curl -s https://<host>/healthz` should show `"validator":"ok"`.

## Install (on a host you control; nothing here was run on a real host)
1. A Linux VM with at least 4 vCPU and 8 GB RAM, plus a DNS name. **This costs money or needs an
   existing authorized machine: owner decision.**
2. `git clone --branch v0.4 https://github.com/Faadil1/worldkeepers.git /opt/worldkeepers`, then
   install Node ≥ 20, Rust **1.99.0** and Agave 3.0.14, then `npm ci` in `proofs/` and
   `cargo +1.99.0 build --release --locked` in `proofs/perp/` for `wk_perp_tool`. Anchor is not
   needed: the program binary and its IDL are committed in `evidence/v0.4/binaries/`.
3. `useradd --system worldkeepers` and give it `/opt/worldkeepers`.
4. Invites: `node deploy/invite.js benita` (shown once). Put the printed JSON lines into
   `/etc/worldkeepers/invites.json` as an array (chmod 600).
5. `cp deploy/playtest.env.example /etc/worldkeepers/playtest.env` and set `WK_EXPIRES_AT`.
6. Install `deploy/*.service` into `/etc/systemd/system/`, then
   `systemctl enable --now worldkeepers-validator worldkeepers-game`.
7. Install Caddy, put `deploy/Caddyfile` in place with your host name, and reload Caddy.
8. Load `deploy/nftables.conf` and check that only 22, 80 and 443 are open (`ss -ltnp`).
9. Play one full season yourself through the HTTPS URL before sending any invite.

## Temporary host: the owner's Windows 11 OptiPlex with WSL2 Debian (FSS-04)
**Status: not set up.** The cloud session that prepared this package could not reach the
machine, so nothing below has been run on it. Every step marked *owner approval* needs one.

**Why it fits:**
- 16 GB RAM: WSL2 gets 8 GB by default, and one season needs about 2–3 GB.
- No inbound port is needed: Cloudflare Tunnel and Tailscale both dial out.
- WSL2's default NAT networking keeps the validator's 0.0.0.0 ports off the LAN. Windows
  forwards only `localhost` into WSL.
- **Do not switch WSL to mirrored networking for this.**

### 0. Check the host (read only)
In the WSL2 Debian shell, from the repository root:
```bash
bash deploy/host-check.sh | tee host-check.txt
```
It reports:
- CPU, memory and disk;
- systemd and WSL networking mode;
- the toolchain;
- listening sockets;
- whether `cloudflared` or `tailscale` is installed;
- outbound reachability.

It changes nothing and reads no secrets.

### 1. Prepare WSL2 (*owner approval*: this changes the WSL distribution)
1. **systemd.** Put this in `/etc/wsl.conf`:
   ```
   [boot]
   systemd=true
   ```
   Then run `wsl.exe --shutdown` from Windows. **This restarts every WSL distribution.**
2. **Toolchain.** Node ≥ 20; **Rust 1.99.0** (for `wk_perp_tool`); the Agave 3.0.14 release
   (`solana-test-validator`), as in the README "Reproduce" steps.
   - **Rust 1.99.0 is the compatible host toolchain** (`rustup toolchain install 1.99.0`).
     Rust 1.100.1 fails to compile `solana-client` 1.18.26 (a never-type inference change).
     Confirmed on the OptiPlex host: 1.99.0 with `--locked` builds; 1.100.1 does not.
   - **Anchor is not needed.** The validator loads the committed, hash-checked build in
     `evidence/v0.4/binaries/` (`deploy/run-validator.sh` verifies it). The app and the proof
     scripts load the committed IDL from the same folder,
     `worldkeepers-v0.4-idl-ff7333f2.json`, and check its SHA-256 before use. `target/` is not
     needed. To use a locally rebuilt IDL instead, set `WK_IDL=target/idl/worldkeepers.json`
     (no checksum check then).
3. **Build and dependencies:**
   - `cargo +1.99.0 build --release --locked` in `proofs/perp/`;
   - `npm ci` in `proofs/`.
4. **Keep Windows awake during the playtest.** Set sleep to "never" on AC power, and keep one
   WSL terminal open: WSL may stop an idle distribution.

### 2. Install the services
Follow "Install" steps 3–6 below, with these changes:
- In `/etc/worldkeepers/playtest.env`, set `WK_PUBLIC_HOST` to the public host name.
- Set `WK_EXPIRES_AT` to the end of the playtest window.
- Skip Caddy and `nftables`. With a tunnel, nothing listens publicly. The tunnel routes only to
  `127.0.0.1:5180`, and WSL NAT keeps the validator ports off the LAN.

### 3. Make two private invites
```bash
node deploy/invite.js owner
node deploy/invite.js benita
```
Each code is printed once. Send it privately (not by email together with the URL). Never put it
in GitHub, logs or docs. Only the hashes go into `/etc/worldkeepers/invites.json`.

### 4. Publish over HTTPS: pick one (*owner approval*: accounts and access policy)
**A. Cloudflare Tunnel with Cloudflare Access (preferred).** It needs a domain already on the
owner's Cloudflare account. Access is free for small teams.
1. Create an Access application for the host name. The policy allows only the owner's and
   Benita's email addresses (one-time PIN).
2. Create the tunnel: `cloudflared tunnel login`, then
   `cloudflared tunnel create worldkeepers`, then
   `cloudflared tunnel route dns worldkeepers play.<domain>`.
3. Install `deploy/cloudflared-config.yml.example` as the config, then run
   `cloudflared service install`.
   - Only the game is routed; everything else gets 404.
   - The certificate is Cloudflare's (publicly trusted).
4. Testers pass two locks: Cloudflare Access (their email), then the game invite.

**B. Tailscale Serve (private, no domain needed).**
1. `tailscale up`, then `tailscale serve --bg 5180`.
   - The game is served at `https://<machine>.<tailnet>.ts.net` with a Let's Encrypt
     certificate.
   - **Only members of the tailnet** can reach it.
2. Benita needs a Tailscale account, and the owner shares this one machine with her.
3. **Do not use Tailscale Funnel**: it would make the URL public.

### 5. Verify before sending any invite
Do all of this from **another network** (for example a laptop on a phone hotspot), not from
the OptiPlex:
1. Run `node deploy/remote-check.js https://<host>/ remote-check-out`. It checks:
   - trusted TLS;
   - that unauthenticated requests are refused;
   - that there is no Solana RPC on the host name;
   - that ports 22, 80, 3389, 5180, 8899, 8900 and 9900 are closed.
   Then run it again with `WK_REMOTE_COOKIE` set to a signed-in tester's cookies.
2. **Full season.** Run
   `WK_PLAY_URL=https://<host>/ WK_PLAY_COOKIE="<cookies>" node scripts/playtest.js out/`.
   Then compare the session vault on the hosted validator with the displayed treasury (see
   FSS-03 evidence, `https-vault.json`).
3. **Phone.** Sign in with the second invite on a phone and play. Check that each tester sees
   only their own season.
4. **Shutdown.** `systemctl stop worldkeepers-game worldkeepers-validator` must make the URL
   stop serving the game. Expiry (`WK_EXPIRES_AT`) must make it answer `410`, then stop.

Only after all of this passes may the deployment be called live and the URL be sent to Benita,
after the owner has reviewed it.

## Why it is not deployed
| Option considered | Why not |
|---|---|
| This development container | It is ephemeral, accepts no inbound connections and is reclaimed when idle |
| A static host (GitHub Pages, Claude artifacts) | It cannot run the validator and keeper. A static front end alone would not be a working product |
| A quick tunnel from a development machine | It would be unprotected, or need a new third-party account and access policy that the owner has not authorized. It is also not persistent. FSS-04: the owner's OptiPlex is the candidate; see the section above |
| A paid VM or PaaS | No additional spending is authorized |

**Unblocking needs one owner decision:** provide an authorized machine (an existing server or
VM), or approve a specific zero-cost provider and account. Then follow "Install".

## Capacity notes
- One season uses about 1 vCPU of validator and keeper work. During the FSS-02 reruns,
  script I failed once while three heavy proof scripts ran at the same time on 4 vCPUs.
  Hence `WK_MAX_SEASONS=1` by default.
- A season takes about 10 minutes: 4 minutes of planning, 8 days of 30 seconds, then pm-AMM's
  minimum market duration.
