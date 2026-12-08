# Public demo: Practice and Replay site, plus the Live World (FSS-09)

**Deployment status (December 8, 2026):** Published on December 8, 2026: Cloudflare Pages is public at https://worldkeepers.pages.dev/. The owner launched the anonymous Live World on an OptiPlex through Cloudflare Quick Tunnel after the host gate passed (76/76 guest checks, 43/43 invite-only checks; browser checks performed separately in development). The owner's screenshot confirms the Live World link is enabled on Pages. A full independent external-network season and real-device validation remain pending. The initial live window expires December 11, 2026 at 15:53 UTC; the tunnel can change or go offline. Use the stable Pages URL, not the temporary tunnel, as the submission link.

The original deployment steps below are retained for reproduction. Do not restart the active tunnel merely to update documentation. Complete the independent checks in B6; perform any shutdown or abandonment tests during a reserved maintenance window, not while judges or testers are playing. If the tunnel restarts, update the stable site's Live World link. External probes of a Cloudflare hostname alone do not prove origin-host port isolation.

## What the public gets

| Piece | Where it runs | What it is | Works when the OptiPlex is off? |
|---|---|---|---|
| **Practice Challenge** | Cloudflare Pages (static) | Off-chain simulation in the browser; nothing is sent anywhere | Yes |
| **Recorded season replay** | Cloudflare Pages (static) | A past live season, replayed from its committed record (historical, not live) | Yes |
| **Learn the three tools** | Cloudflare Pages (static) | Untimed off-chain lessons on a frozen copy of the published model | Yes |
| **Play the Live World** | OptiPlex via a Cloudflare quick tunnel | Real transactions on a **local** Solana chain (localnet tokens, no real money) | No: the card says "Not online right now" |

Each card on the start screen says which of the three kinds it is.

Players need no account, invitation code, email or wallet.

## Security model of the Live World (public guest mode, `WK_PUBLIC_GUEST=1`)
**Separate from the other modes.** It is its own mode, not the unrestricted local mode and not
the invite-only hosted mode. The server refuses to start if it is mixed with either of them.

**Sessions and cookies**
- A visitor gets an anonymous session only when they press Start.
- The session id is 32 random bytes.
- The cookie is `HttpOnly; Secure; SameSite=Strict`.
- Each session owns at most one season. No session can read or change another session's season.

**Requests**
- Every state-changing request needs both:
  - the `x-wk: 1` header;
  - an `Origin` equal to the tunnel's host name.
- Cross-site requests are refused.

**What the server will not do**
- It never binds beyond `127.0.0.1`.
- It refuses non-loopback RPC, testing switches and timing overrides.

**Unchanged from earlier releases**
- Every action is validated.
- Transaction guards still apply.
- Hidden-season protections (the sealed scenario, no forecast path) still apply.

**Visitor address, for rate limits.** The server uses `CF-Connecting-IP` only when the request
comes from cloudflared on the same machine. It ignores the header from anyone else.

**Limits**

| What | Limit |
|---|---|
| Live seasons at once | 1 |
| Guest sessions held at once | 300 |
| Seasons per deployment | 150 |
| Season starts per address | 6 per hour |
| Season starts overall | 30 per hour |
| New sessions per address | 10 per hour |
| New sessions overall | 300 per hour |
| Actions per player | 40 per minute |
| Reads per player | 240 per minute |
| Requests per address, overall | 600 per minute |

- Request bodies are size-limited.
- Connections are capped.

**When a player leaves**
- If a player has been gone for 3 minutes, their season is stopped. A season already in
  settlement is closed and paid out instead.
- After that, the next visitor can start, so an abandoned tab never blocks the world.
- Idle sessions are forgotten after 30 minutes.

**When the world is full.** A second visitor sees: "Someone is playing the live world right
now… Try again in about N minutes". Practice and Replay are offered on the same screen.

**Stopping the world**

| Control | How | Effect |
|---|---|---|
| Kill switch | `touch` the `PAUSE` file | The live world answers "paused" at once; static pages keep working |
| Expiry | `WK_EXPIRES_AT`, at most 31 days ahead | After it, every request gets `410` and the server stops |
| Shutdown | `public-down.sh` | The tunnel and the game stop |

**Network isolation**
- Only `127.0.0.1:5180` is routed by the tunnel.
- The validator's RPC (8899), websocket (8900), faucet (9900) and gossip ports are not routed.
- systemd confines the game to loopback (`IPAddressDeny=any`, `IPAddressAllow=localhost`).
- The tunnel runs as a throwaway user (`DynamicUser`) with no capabilities.

## Availability and capacity, honestly
- **One live season at a time.** A season takes about 9 minutes. Everyone else gets the busy
  message and can use Practice and Replay meanwhile.
- **The Live World URL is temporary.** A quick tunnel gives a random `*.trycloudflare.com`
  name, and that name changes every time the tunnel restarts. When it changes, the static
  site's Live World link must be rebuilt (A3).
- **No uptime guarantee.** Quick tunnels have no SLA, and the Live World depends on the
  OptiPlex being awake. The static site does not.
- **The chain is local.** It restarts empty when the validator restarts. Seasons in progress
  are then reported as interrupted, and nothing carries over.

## Part A: the stable static site (Cloudflare Pages)
*Owner approval: this uses the owner's free Cloudflare account. It costs nothing.*

**A1. Build** on any machine with Node 20 or later:
```bash
git clone --branch fss-09-public https://github.com/Faadil1/worldkeepers.git && cd worldkeepers
node deploy/build-static.js ~/wk-site          # no live link yet: the Live World card says "Not online right now"
```

**A2. Check** the built site (optional; needs `npm i playwright` somewhere on that machine):
```bash
node deploy/verify-static.js ~/wk-site ~/wk-site-verify   # 31 checks, phone and laptop sizes, no backend
```

The package contains only the static files:
- `index.html`, `app.js`, `city.js`, `style.css` and the fonts;
- the Practice and Replay pages;
- one season record;
- `model.json` (the frozen published model), `live.json` and `_headers`;
- `SHA256SUMS`.

It contains no server code, no evidence folders and no keys.

**A3. Publish:**
```bash
npx wrangler login                                            # once; opens a browser
npx wrangler pages deploy ~/wk-site --project-name worldkeepers
```
- The owner's published stable URL is `https://worldkeepers.pages.dev/`. The owner used the Pages dashboard Direct Upload with a ZIP containing the built files at its root; subsequent deployments reuse that project.
- When the Live World is up, rebuild with its URL and publish again:
  ```bash
  node deploy/build-static.js ~/wk-site --live-url https://<name>.trycloudflare.com/
  npx wrangler pages deploy ~/wk-site --project-name worldkeepers
  ```
- When the Live World goes down, rebuild without `--live-url` and publish again.

## Part B: the Live World on the OptiPlex (Windows 11, WSL2 Debian)
Every command runs in the WSL Debian shell.

- B1 to B3 are once-only.
- B4 and B5 run each time you go live.
- **Owner approval:** this makes the game reachable by anyone who has the URL.

### B1. Prerequisites
Follow [DEPLOYMENT.md](DEPLOYMENT.md), "Temporary host" steps 0 and 1:
- systemd on;
- Node 20 or later at `/usr/bin/node`, or an explicit systemd ExecStart override to `/usr/local/bin/node` (used on the owner's host);
- Rust 1.99.0;
- Agave 3.0.14.

`cloudflared` is already installed (2026.12.0). **Keep WSL on NAT networking, not mirrored.**

### B2. Code, build, user and services (once)
```bash
sudo useradd --system --create-home --home-dir /var/lib/worldkeepers-home worldkeepers 2>/dev/null || true
sudo git clone --branch fss-09-public https://github.com/Faadil1/worldkeepers.git /opt/worldkeepers
sudo chown -R "$USER" /opt/worldkeepers && cd /opt/worldkeepers
# build as yourself (rustup is per user); put the pinned Solana toolchain in /opt/worldkeepers/toolchain (README "Reproduce")
(cd proofs && npm ci) && (cd proofs/perp && cargo +1.99.0 build --release --locked)
sudo chown -R worldkeepers:worldkeepers /opt/worldkeepers
sudo cp deploy/worldkeepers-validator.service deploy/worldkeepers-public.service deploy/worldkeepers-tunnel.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start worldkeepers-validator
```
- The validator unit sets `WK_ROOT=/opt/worldkeepers`, so `scripts/env.sh` finds
  `solana-test-validator` under `/opt/worldkeepers/toolchain/solana-release/bin`.
- **Nothing is enabled at boot.** After a reboot nothing is public until you run B4 again, and
  then the URL is new.

### B3. Run the security gate on this machine
This uses the code that will serve the public. It takes about 5 minutes. It runs its own test
servers on `127.0.0.1:5444` against the local validator and never opens anything outside.
```bash
cd /opt/worldkeepers
sudo install -d -o worldkeepers -m 700 /var/lib/worldkeepers-gate /opt/worldkeepers/keys
sudo -u worldkeepers node scripts/guest-check.js /var/lib/worldkeepers-gate
```
- It must end with `N/N guest checks passed`.
- Without Playwright on the host, the two-browser checks are skipped and listed. They passed in
  the development run, which is recorded in `evidence/fss-09/`.
- Then run the invite-only regression. It must say `43/43`:
  ```bash
  sudo -u worldkeepers node scripts/hosted-check.js /var/lib/worldkeepers-gate/hosted
  ```
- **`public-up.sh` refuses to start unless this gate passed on exactly this code** (a SHA-256
  of the server, season and client files) within the last 14 days. After `git pull`, rerun B3.

**Firewall (optional on WSL NAT, required on any machine with a LAN address):**
```bash
sudo bash deploy/public-check.sh                 # read-only: listeners, isolation, WSL mode, firewall
# only if public-check reports a problem, or this is not WSL with NAT:
# sudo apt install nftables && sudo cp deploy/nftables-public.conf /etc/nftables.conf && sudo systemctl enable --now nftables
```

### B4. Go live
```bash
cd /opt/worldkeepers && sudo bash deploy/public-up.sh 72      # hours until it expires (max 744)
```
The script runs these steps, in order:
1. Checks the gate.
2. Checks the validator's health.
3. Starts the tunnel and reads its new URL.
4. Writes `/etc/worldkeepers/public.env` with that host name and the expiry.
5. Starts the game and waits until the URL answers.

It ends by printing the **Live World URL** and the pause and shutdown commands.

Then run A3 with `--live-url` set to that URL.

### B5. Pause, resume, shut down
```bash
sudo touch /var/lib/worldkeepers-public/PAUSE      # kill switch: live world paused at once; seasons stop being started
sudo rm /var/lib/worldkeepers-public/PAUSE         # resume
sudo bash deploy/public-down.sh                    # stop tunnel + game (add --validator to stop the chain too)
```
After shutdown, rebuild the static site without `--live-url` (A3).

**Without systemd (fallback).** Use two WSL terminals. Still run B3 first, then
`node deploy/gate-ok.js /var/lib/worldkeepers-gate/guest-check.json`.
```bash
# terminal 1 (an empty HOME, so no named-tunnel config is picked up):
HOME=$(mktemp -d) cloudflared tunnel --no-autoupdate --url http://127.0.0.1:5180
# terminal 2, with the name it printed:
cd /opt/worldkeepers && WK_PUBLIC_GUEST=1 WK_BIND=127.0.0.1 WK_PLAY_PORT=5180 WK_RPC=http://127.0.0.1:8899 \
  WK_PUBLIC_HOST=<name>.trycloudflare.com WK_EXPIRES_AT=$(date -u -d '+72 hours' +%FT%TZ) \
  WK_STATE_DIR=$HOME/.wk-public node app/server.js
```
- Ctrl-C in terminal 1 takes it offline.
- The kill-switch file is `~/.wk-public/PAUSE`.

### B6. External checks (before calling it live)
**From a laptop on a phone hotspot** (not on the OptiPlex's network):
```bash
node deploy/remote-check.js https://<name>.trycloudflare.com/ remote-out --guest
```
It checks:
- a trusted certificate;
- that the game opens with no account;
- the health endpoint shows public fields only;
- no season is visible without a cookie;
- forged and missing sessions are refused;
- foreign-origin and missing-header requests are refused;
- no admin, server or evidence paths are served;
- no Solana RPC answers through the URL;
- ports 22, 80, 3389, 5180, 8899, 8900 and 9900 are closed on the host name.

It does not take the live slot. To include one season start, set `WK_REMOTE_START=1`.

**On a phone with Wi-Fi off (cellular data):**
1. Open the Pages URL. The start screen shows four cards. Practice plays to its result, Replay
   plays to its end, and Learn shows three lessons.
2. Open the Live World URL and press Start. There should be no sign-in. Play a season to its
   report.
3. While it runs, open the Live World URL in a second browser or a private tab. It should show
   the busy message, and Practice should work there.
4. Close the first tab mid-season. Within about 4 minutes, the second browser can start.
5. On the OptiPlex, `touch` the PAUSE file. The phone shows the paused message. Remove the file
   and the phone can play again.
6. Run `public-down.sh`. The Live World URL stops answering, and the Pages site keeps working.

Write down what you saw (pass or fail per step). Only then is the deployment live.

## Troubleshooting
| Symptom | Cause, fix |
|---|---|
| `public-up.sh`: GATE NOT PASSED | Code changed since the gate ran, or a check failed: rerun B3 |
| No tunnel URL | `journalctl -u worldkeepers-tunnel`. Outbound UDP/7844 blocked: add `--protocol http2` to the unit's ExecStart |
| Browser says "Forbidden" on Start | The game's `WK_PUBLIC_HOST` is not the URL in the address bar: run `public-up.sh` again (it always writes both together) |
| Live card says "Not online right now" | The static site was built without `--live-url`, or with an old URL: A3 |
| Everyone sees "busy" for long | One season runs about 9 minutes; an abandoned one is reclaimed within about 4 minutes. `public-check.sh` shows the state |
