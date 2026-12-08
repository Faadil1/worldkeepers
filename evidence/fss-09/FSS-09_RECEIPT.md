# FSS-09: public deployment and hackathon access: receipt

**Branch:** `fss-09-public`, built on FSS-08 (`7ebc6cb`, branch `fss-08-responsive`). FSS-08 stays the verified
fallback.

**Environment:** local Solana validator (Agave 3.0.14), test tokens.
- No devnet, no mainnet, no real funds, no spending.
- No protocol, program, timing or settlement-rule change.

## Deployment addendum — December 8, 2026

The development receipt below preserves the original FSS-09 test environment and results. Its pre-deployment status statements describe the time of that rehearsal, not the current public release.

- Stable public demo: https://worldkeepers.pages.dev/ (published by the owner; Practice, Learn and Recorded Replay work independently of the live host).
- Live World: the owner launched public guest mode on the OptiPlex through Cloudflare Quick Tunnel and enabled its link on Pages. The initial window expires December 11, 2026 at 15:53 UTC. The tunnel may change or become unavailable; use the stable Pages URL.
- Host results supplied by the owner: guest gate 76/76 (browser section skipped on this host; exercised in development), invite-only regression 43/43, healthy Agave 3.0.14 validator, WSL NAT and systemd loopback restrictions configured. No devnet, mainnet or real funds.
- External AI review (Grok, reported December 8): the reviewer reports reaching Pages, completing two off-chain Practice runs, viewing lessons and Replay, and receiving a healthy guest endpoint response via GET. It did not start a live season or independently rerun the protocol or host checks.
- Still pending: independent full live season from an external network, real-device checks, and independent human playtest. AI review is not human adoption evidence.

See [current public runbook](../../docs/PUBLIC_DEMO.md) and [submission pack](../../docs/SUBMISSION.md). Historical development results and raw evidence remain unchanged.

## Original development receipt

**Status at development rehearsal: prepared and tested here, not yet deployed.**
- No public URL exists yet. The stable site and the Live World both need the owner to run
  [`docs/PUBLIC_DEMO.md`](../../docs/PUBLIC_DEMO.md):
  - Part A: the owner's free Cloudflare account;
  - Part B: the OptiPlex.
- Every result below comes from the development container:
  - real servers on loopback with a self-signed certificate, as a rehearsal of Cloudflare's HTTPS;
  - automated browsers.
- Nothing was checked from outside, over a real tunnel, or on a phone. Those checks are marked NOT TESTED.
- People tested: 0.

## What was built

### P0: public guest mode (`WK_PUBLIC_GUEST=1`, `app/server.js`)
A third mode, separate from the unrestricted local mode and from invite-only hosted mode. The server refuses to
start if it is mixed with hosted mode.

**Startup refusals.** The server will not start if any of these holds:
- it binds anywhere but `127.0.0.1`;
- `WK_PUBLIC_HOST` is missing;
- the expiry is missing or more than 31 days ahead;
- the RPC is not on loopback;
- a testing switch or timing override is set.

**Sessions**
- No account, invite, email or wallet.
- A session is created only when a visitor presses Start.
- The id is 32 random bytes, in an `HttpOnly; Secure; SameSite=Strict` cookie.
- One season per session.
- Hidden-season protections, action validation and transaction guards are unchanged from FSS-08.

**Request checks**
- State-changing requests need `x-wk: 1` and an `Origin` equal to the public host.
- `Sec-Fetch-Site` must be same-origin when the browser sends it.
- An action type that is an inherited key (`__proto__`, `constructor`) is refused with 400. The server used to
  answer 500.

**Visitor address.** `CF-Connecting-IP` counts only from trusted loopback peers (cloudflared on the same machine).
Spoofed `X-Forwarded-For`, `X-Real-IP` and `Forwarded` headers are ignored.

**Limits**

| What | Limit |
|---|---|
| Live seasons at once | 1 |
| Sessions held at once | 300; the longest-idle session without a running season is evicted to make room |
| Seasons per deployment | 150 |
| Season starts | 6 per hour per address; 30 per hour overall |
| New sessions | 10 per hour per address; 300 per hour overall |
| Actions per player | 40 per minute |
| Reads per player | 240 per minute |
| Anonymous reads per address | 120 per minute |
| Requests per address, overall | 600 per minute |
| Open connections | 256 |

- The rate-limit table is bounded at 50k entries.
- Season views are cached per phase, so many readers do not multiply chain reads.

**Reclaiming abandoned seasons**
- If a player has been away for 180 s:
  - a season before settlement is halted and removed;
  - a season in settlement is closed on chain exactly as the player would close it: repairs paid, report written.
- A returning player is told what happened.
- Idle sessions are forgotten after 30 minutes.

**Busy, paused and expired**
- When the world is full, the visitor gets a friendly busy message with the expected wait, plus one-tap Practice
  and Replay.
- Kill switch: a `PAUSE` file makes the live world answer "paused" at once; static pages keep working.
- After the expiry, every request gets 410 and the server exits.

### P0: stable static package (`deploy/build-static.js`, `deploy/verify-static.js`)
**Contents**
- the start screen;
- the Practice Challenge and the Recorded Season Replay (reusing `practice.js` and `replay.js`);
- the three lessons, on `model.json`, a frozen copy of the published `/api/model`;
- the fonts;
- `_headers` (CSP and related headers);
- `live.json` (the Live World link, or none);
- `SHA256SUMS`.

It contains no server code, no evidence folders, no keys or private material, and makes no `/api` request.

**Labels.** Each start card names its kind:
- "Off-chain simulation in your browser";
- "Real transactions on a local Solana validator";
- "a past live season, replayed from its record".

Without a live link, the Live World card says "Not online right now".

### P0: tunnel, systemd and firewall (owner commands in `docs/PUBLIC_DEMO.md`)

| File | What it does |
|---|---|
| `deploy/worldkeepers-public.service` | Runs the guest game as user `worldkeepers`, loopback only (`IPAddressDeny=any`, `IPAddressAllow=localhost`). Sandboxed: `ProtectSystem=strict`, no capabilities, memory and task caps. Conflicts with the invite-only unit |
| `deploy/worldkeepers-tunnel.service` | A Cloudflare **quick tunnel**: no account, no access policy. It routes only `http://127.0.0.1:5180`. Runs as `DynamicUser`, with any named-tunnel config hidden, no capabilities, and metrics on loopback |
| Boot behaviour | Neither unit is enabled at boot, so a reboot never republishes the game |
| `deploy/public.env.example` | The environment template |
| `deploy/nftables-public.conf` | No inbound ports at all |
| `deploy/public-check.sh` | Read-only check of listeners, isolation, WSL networking mode and the public endpoint |

`deploy/public-up.sh` is the launch gate. It refuses to start unless `deploy/gate-ok.js` confirms all of these:
- a passing `scripts/guest-check.js` result;
- on exactly this code (SHA-256 over `app/server.js`, `app/season.js`, `app/public/app.js` and `index.html`);
- less than 14 days old;
- nothing skipped except the browser section on a host without Playwright.

`public-down.sh` stops the tunnel and the game.

### P0: external validation tooling
`deploy/remote-check.js --guest` is run from another network. It checks:
- a trusted certificate;
- that the game opens with no account;
- that the health endpoint shows public fields only;
- forged and missing sessions refused;
- cross-origin requests and requests without the CSRF header refused;
- no admin, server or evidence path served;
- no Solana RPC through the URL;
- that the chain and SSH ports are closed.

It does not take the live slot unless `WK_REMOTE_START=1`.

The phone-on-cellular steps are in `PUBLIC_DEMO.md` B6.

## Results (final code; code SHA-256 `b67b838ded2d…`)

| Check | Result | Evidence |
|---|---|---|
| Public guest security gate, `scripts/guest-check.js --long` | **PASS 86/86** | [`integrity/guest-check.txt`](integrity/guest-check.txt), [`.json`](integrity/guest-check.json) |
| → server boot (1), config refusals (10), anonymous access and headers (18), CSRF (6), sessions and capacity (4), planning and secrecy (4), validation and errors (12) | PASS | same |
| → rate limits and proxy spoofing (5), reclaim of an abandoned season (2), isolation between two anonymous players (6) | PASS | same |
| → two independent browsers (7): busy notice with Practice, no session while busy, independent sessions, cookie hidden from scripts | PASS | same |
| → kill switch (4), total-season and session caps (2), per-address start limit (1), expiry (1) | PASS | same |
| → `--long`: a season abandoned at settlement is closed on chain (`reported`, `reclaimed: closed`) and its books balance | PASS | same; record [`playtest/run-…14-55-45…`](playtest/) |
| Launch gate accepts that result for this code (`deploy/gate-ok.js`) | PASS | "GATE PASSED: 86/86 … code b67b838ded2d" |
| Launch gate refuses a result for other code, and a missing result | PASS | (exercised during development) |
| Invite-only hosted-mode regression, `scripts/hosted-check.js` | **PASS 43/43** | [`integrity/hosted-check.txt`](integrity/hosted-check.txt) |
| **A public guest completes a real localnet season through the browser.** TLS on loopback, no cookie given in advance: the session came from pressing Start. Plan, build after day 2, reduce protection after day 4, settle | **PASS**: every action landed, 0 errors, 1 detached-button retry | [`integrity/guest-season-drive.log`](integrity/guest-season-drive.log), [`guest-season/`](guest-season/) |
| Treasury reconciliation, guest season: 100 − 39.715 − 25 − 15 + 0 + 13.025334 − 0 = 33.310334 | **PASS**: difference 0.000000; vault balance 33.310334 matches | [`integrity/reconcile-run-…15-03-06…json`](integrity/) |
| Treasury reconciliation, reclaimed season: nothing built, repairs 100.000000 paid, 0 left | PASS: difference 0; vault matches | [`integrity/reconcile-run-…14-55-45…json`](integrity/) |
| Hidden-state leak audit of the guest season: 636 responses, 601 API | **PASS: 0 findings** | [`integrity/leak-audit.txt`](integrity/leak-audit.txt) |
| Offline evidence verifier on both new season records | PASS 16/16 (file integrity only, as the tool states) | [`integrity/verify-offline.txt`](integrity/verify-offline.txt) |
| Static site, no backend, no live link: start, lessons on the frozen model, Practice to result, Replay to end, at 390×844 and 1366×768 | **PASS 31/31** (includes axe WCAG 2.2 AA: 0 violations; no overflow; every asset 200; no `/api` calls; no console errors; nothing private in the package) | [`static/offline-card/`](static/offline-card/) |
| Static site with a Live World link | **PASS 31/31** | [`static/with-live-link/`](static/with-live-link/) |
| `remote-check.js --guest` against a loopback guest server | 17/17 guest checks PASS. The certificate check (it dials port 443) and the port probes (this sandbox blocks raw outbound TCP) are meaningful only from outside | not kept |
| systemd units (`systemd-analyze verify`) and firewall (`nft -c`) | PASS. The only complaint was `/usr/bin/node` missing in this container | — |

## Bugs found and fixed in this sprint
1. **`__proto__` as an action type returned 500.**
   - Fix: the action lookup uses `Object.hasOwn`. It now answers 400.
2. **Stale view after settlement.**
   - Cause: the view cache picked its lifetime from the season's *current* phase. A view computed just before
     settlement was then served for up to 60 s after the report.
   - Fix: the cache is keyed to the phase it was computed in, and actions clear it.
   - Found by the `--long` reclaim check.
3. **Test-only: isolation checks hit the rate limiter.** They reused a player whose per-minute action budget the
   rate-limit section had just spent. The refusals came back as 429 instead of the isolation answers (409, 503),
   which tested the wrong control.
   - Fix: the test now waits out that minute.
4. **Copy.** "one player at a time" appeared twice on the static Live card, and a separator was left dangling when
   the links wrapped on phones.

## Release gate

| Requirement | Status |
|---|---|
| Public guest mode: no email, invite or wallet; random session ids; Secure, HttpOnly, SameSite cookies; isolated seasons and treasuries; strict Origin and CSRF checks; trusted-proxy client address | **PASS** (local) |
| Existing validation, transaction guards and hidden-season protections preserved | **PASS** (guest 86/86, hosted 43/43, leak audit 0) |
| Session and season limits, one live season, rate limits, bounded memory, total season budget | **PASS** (local) |
| Abandoned sessions and seasons reclaimed; never a permanent block | **PASS** (local, including settlement close on chain) |
| Busy state with immediate Practice and Replay | **PASS** (browser check) |
| Expiry and owner kill switch | **PASS** (local) |
| Unrestricted local mode not exposed | **PASS** (by design: the public units run guest mode only; guest refuses local switches) |
| Static Practice, Replay, Learn and Live link work with the backend offline | **PASS** (31/31 twice) |
| Off-chain, historical and live labels distinct | **PASS** |
| Tunnel exposes only the guest app on 5180; validator, faucet and SSH private; systemd isolation; firewall | **PREPARED, NOT TESTED ON THE HOST** |
| Gate enforced before launch | **PASS** (`gate-ok.js`), not yet run on the host |
| Two real anonymous browsers isolated | **PASS** (local browsers) |
| A public guest completes a real localnet season; exact treasury reconciliation | **PASS** (local, through HTTPS on loopback) |
| External access: a phone on cellular data, `remote-check.js` from another network | **NOT TESTED**: no URL exists yet |
| Stable public demo URL | **NOT AVAILABLE**: owner runs `PUBLIC_DEMO.md` Part A |
| Live World URL | **NOT AVAILABLE**: owner runs Part B; it changes on every tunnel restart |

**Verdict: ready for the owner to deploy.** Do not call it live until B6 passes from outside.

**Fallback (as instructed):** if the host steps or the external checks cannot pass before the deadline:
- submit the static Practice and Replay site alone;
- keep invite-only hosted mode as the labelled secondary option.

## Reproduce
```
bash scripts/localnet.sh start                                   # or the validator service
node scripts/guest-check.js <dir> [--long]                       # public guest gate (port 5444, its own servers)
node scripts/hosted-check.js <dir>                               # invite-only regression (port 5443)
node deploy/gate-ok.js <dir>/guest-check.json                    # launch gate
node deploy/build-static.js <site> [--live-url https://…/]       # static package
AXE_DIR=<dir with axe-core> node deploy/verify-static.js <site> <out>
# a full guest season: start a guest server (see docs/PUBLIC_DEMO.md, fallback), then
WK_PLAY_URL=https://127.0.0.1:5444/ WK_INSECURE_TLS=1 node scripts/playtest.js <out>
node scripts/leak-audit.js <out> <season-record.json>
node evidence/fss-09/tools/reconcile.js <season-record.json>
node scripts/verify-offline.js <season-record.json>…
```
Hosted-check output was kept outside the repository: it holds throwaway invite codes and a TLS key. Cookie values
are never written by the tools.
