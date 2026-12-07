# Hosted playtest: deployment package and status

**Status (2026-12-07): NOT DEPLOYED.** No authorized, zero-cost host that can run the whole
stack persistently was available to this project. See "Why it is not deployed" below. This
document and `deploy/` are a ready-to-use package. The hosted mode was **rehearsed** in the
development container, over HTTPS with a self-signed certificate on loopback only:
- `scripts/hosted-check.js`: 41/41 security and isolation checks passed;
- one full season was played through the HTTPS server with an invite cookie, and its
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
| Testing switches | `WK_SCENARIO` and `WK_TEST_UNLAUNCHABLE` are refused: hosted seasons are always random |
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
   follow the README "Reproduce" steps: the pinned toolchain, `anchor build`, `npm ci` in
   `proofs/`, and `cargo build --release` in `proofs/perp/` for `wk_perp_tool`.
3. `useradd --system worldkeepers` and give it `/opt/worldkeepers`.
4. Invites: `node deploy/invite.js benita` (shown once). Put the printed JSON lines into
   `/etc/worldkeepers/invites.json` as an array (chmod 600).
5. `cp deploy/playtest.env.example /etc/worldkeepers/playtest.env` and set `WK_EXPIRES_AT`.
6. Install `deploy/*.service` into `/etc/systemd/system/`, then
   `systemctl enable --now worldkeepers-validator worldkeepers-game`.
7. Install Caddy, put `deploy/Caddyfile` in place with your host name, and reload Caddy.
8. Load `deploy/nftables.conf` and check that only 22, 80 and 443 are open (`ss -ltnp`).
9. Play one full season yourself through the HTTPS URL before sending any invite.

## Why it is not deployed
| Option considered | Why not |
|---|---|
| This development container | It is ephemeral, accepts no inbound connections and is reclaimed when idle |
| A static host (GitHub Pages, Claude artifacts) | It cannot run the validator and keeper. A static front end alone would not be a working product |
| A quick tunnel from a development machine | It would be unprotected, or need a new third-party account and access policy that the owner has not authorized. It is also not persistent |
| A paid VM or PaaS | No additional spending is authorized |

**Unblocking needs one owner decision:** provide an authorized machine (an existing server or
VM), or approve a specific zero-cost provider and account. Then follow "Install".

## Capacity notes
- One season uses about 1 vCPU of validator and keeper work. During the FSS-02 reruns,
  script I failed once while three heavy proof scripts ran at the same time on 4 vCPUs.
  Hence `WK_MAX_SEASONS=1` by default.
- A season takes about 10 minutes: 4 minutes of planning, 8 days of 30 seconds, then pm-AMM's
  minimum market duration.
