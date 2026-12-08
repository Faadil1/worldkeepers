# Remote playtest on the owner's OptiPlex (FSS-05): runbook

**Status: NOT VALIDATED.** The build session runs in a cloud container. The OptiPlex is not shared with it, so
nothing below has been run on that machine. There is no public URL, and none will be claimed until the checks
in step 5 pass from an outside network. Nothing here spends money.

This reuses the hosted mode that is already tested (`WK_HOSTED=1`: invite sign-in, one season per invite, CSRF
origin pin, rate limits, expiry; see [`DEPLOYMENT.md`](DEPLOYMENT.md)). The new part is the tunnel. The owner
proposed **ngrok's free plan** as the zero-cost option. Cloudflare Tunnel and Tailscale Serve remain the
documented alternatives.

## What is exposed, and what is not
- **Exposed:** only the game server, `127.0.0.1:5180`, through the tunnel. Everything on that port requires an
  invite session, except the sign-in page, the static assets and the read-only replay page.
- **Not exposed:**
  - the validator RPC (8899), websocket (8900) and faucet (9900): they bind to `127.0.0.1` and the tunnel never
    forwards them;
  - SSH, RDP and any admin endpoint: nothing is forwarded but 5180.
- **No public unauthenticated write endpoint:** every `POST /api/*` needs an invite session, the `x-wk: 1`
  header and an Origin that matches `WK_PUBLIC_HOST`.

## ngrok free plan: evaluation
Check each point against your own account first. Plans change, and this was not verified from here.
- **Free plan features:**
  - HTTPS with a trusted certificate on an ngrok-provided domain;
  - one free static domain per account, so the URL survives restarts;
  - an agent that only dials out, so no firewall port is opened.
- **Free plan limits:**
  - Browsers first see an ngrok warning page, which the tester must click through. Testers should expect it.
  - Bandwidth and connection limits apply. They are ample for two testers playing one season at a time
    (`WK_MAX_SEASONS=1`).
  - The ngrok account is a third party in the path: it sees traffic metadata.
- **Optional second lock:** ngrok's own edge authentication (basic auth or OAuth in a traffic policy). It is not
  required, because the game already demands an invite. If you add it, testers pass two locks, as with
  Cloudflare Access.
- **Owner decisions:** creating the ngrok account, adding its auth token to the machine, and choosing to expose
  the game. Approve each before step 3.

## 1. Start the local stack (WSL2 Debian, as for v0.4)
```bash
cd /opt/worldkeepers            # or your checkout
git fetch origin fss-05-experience && git checkout fss-05-experience
deploy/run-validator.sh &       # localnet validator, 127.0.0.1 only; checks the committed program hash first
```

## 2. Game server in hosted mode
Fill in `/etc/worldkeepers/playtest.env` from `deploy/playtest.env.example`:
- `WK_PUBLIC_HOST=<your-static-domain>.ngrok-free.app`, the exact host name, with no scheme.
- `WK_BEHIND_HTTPS=1`, so session cookies are marked `Secure`; ngrok terminates TLS.
- `WK_EXPIRES_AT`: the end of the playtest window.

Make two invites. Each code is printed once, so send it privately: never in GitHub, logs or docs.
```bash
node deploy/invite.js owner
node deploy/invite.js benita
```
Put the printed hash lines into `/etc/worldkeepers/invites.json` (chmod 600).

Start the server: `set -a; . /etc/worldkeepers/playtest.env; set +a; node app/server.js`.
The server refuses to start in hosted mode if a testing switch is set (`WK_SCENARIO`, `WK_SEASON_SEED`,
`WK_TEST_UNLAUNCHABLE`).

## 3. Tunnel (owner approval)
```bash
ngrok config add-authtoken <token>          # once; the token stays on the machine
ngrok http 127.0.0.1:5180 --url https://<your-static-domain>.ngrok-free.app
```
Forward only port 5180. Never run `ngrok tcp 22` or a tunnel to 8899, 8900 or 9900.

## 4. Safe shutdown
- Stop ngrok first (Ctrl-C), then the game server, then the validator.
- `WK_EXPIRES_AT` also stops the server by itself.
- Revoking access: delete the invite lines from `invites.json` and restart the server.

## 5. Validation before sending any invite (from another network, such as a phone hotspot)
Run `node deploy/remote-check.js https://<domain>/ evidence/fss-05/remote` from a machine outside the home network. It checks:
- a trusted certificate;
- that signed-out requests are refused (401 and 303);
- that there is no RPC on the host name;
- that POST requires the header and the matching Origin (CSRF);
- that rate limits return 429;
- that the closed ports are closed.

Then:
1. Play a full season with the owner's invite in a browser, including the settlement.
2. Reconcile the treasury from the season record (`evidence/fss-05/playtest/run-*.json`): 100 minus infrastructure,
   stake and lock, plus insurance proceeds and the hedge returned, minus repairs paid, must equal `available`.
3. Sign in with the second invite on a phone. Check that it cannot see or act on the first season (invite isolation).
4. Run `node scripts/verify-offline.js` on the new record.
5. Shut down safely as in step 4 and confirm that the URL stops answering.

Record each result in `evidence/fss-05/remote/` with dates. Only then may a URL go in the README.
