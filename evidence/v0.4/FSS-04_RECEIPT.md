# FSS-04 receipt: live deployment attempt, final polish and narrated demo (2026-12-07)

**Baseline:** `009fb8b`. **Result commit:** the commit that adds this file on branch `v0.4`
(`git log -- evidence/v0.4/FSS-04_RECEIPT.md`).

**Unchanged in sections 1–5** (section 6 changes how `app/season.js` and the proofs load the IDL):
- `programs/`, `fixtures/`, `proofs/`, `Anchor.toml` and `app/season.js`;
- protocol IDs, economic rules, hosted-mode isolation, invites, CSRF, rate limits, expiry and
  the localnet-only guards.

## 1. Deployment: NOT DEPLOYED (no URL)
- **The blocker: the proposed host was not reachable.** The proposed host is the owner's
  Windows 11 OptiPlex (16 GB, WSL2 Debian). This build session runs in a cloud container, and
  the machine was not shared with it: no Remote Control folder was available. So none of the
  host survey (CPU, RAM, disk, systemd, toolchain, firewall, existing tunnel accounts) could be
  run, and nothing was installed.
- **Not done, as the governance requires:**
  - no account was created;
  - no tunnel or access policy was configured;
  - no firewall was changed;
  - no invite was made for the owner or Benita, since there is no server to hold their hashes.
- **Ready for the host** (all in `deploy/` and [`docs/DEPLOYMENT.md`](../../docs/DEPLOYMENT.md),
  "Temporary host"):
  - `deploy/host-check.sh`: a read-only survey of the host. Run it first and share its output.
  - Cloudflare Tunnel with Cloudflare Access (preferred, needs a domain on the owner's
    Cloudflare account), or Tailscale Serve (tailnet only).
    `deploy/cloudflared-config.yml.example` routes only the game, and everything else gets 404.
  - `deploy/remote-check.js`: the external validation, run from another network. It checks:
    - a trusted certificate;
    - that unauthenticated requests are refused;
    - that there is no RPC on the host name;
    - that ports 22, 80, 3389, 5180, 8899, 8900 and 9900 are closed;
    - signed-in checks.
  - Then a full season with `scripts/playtest.js` (now accepts several cookies, such as the
    Access cookie plus the invite session), and a vault reconciliation.
- **Not usable as the external network:** this container cannot open raw TCP or resolve DNS
  outside its HTTPS proxy, so the port probes must run from a phone hotspot or similar.

## 2. Package defects found by running it, and fixed
| Defect | Effect | Fix | Evidence (`fss-04/hosted/`) |
|---|---|---|---|
| `run-validator.sh` passed `--gossip-host` | The hosted validator **would not start** on Agave 3.0.14 | Flag removed; ledger retention raised to 1M shreds so signatures stay checkable after a season | `run-validator-console.log` |
| Validator unit lacked `WK_ROOT` | Toolchain and ledger paths pointed at a developer home directory | `WK_ROOT=/opt/worldkeepers` | unit file |
| Validator loaded `target/deploy/worldkeepers.so` | The host would need an Anchor build | Now loads the committed verified build after a hash check. **Dumped program is byte-identical** (sha256 `8a1fc5c4…`) | `run-validator-binary-check.json` |
| CSRF origin check relied on the proxy's Host header | Could refuse every action behind a tunnel | Optional `WK_PUBLIC_HOST` pin. Tested: public host 400 (passes CSRF), own address 403, foreign 403 | `public-host-pin-check.txt` |

After these changes, `scripts/hosted-check.js` passed **41/41** again, against the validator
started by `deploy/run-validator.sh` (`hosted-check.json`).

## 3. Final visual polish (no new mechanics)
See [`docs/UX_AUDIT.md`](../../docs/UX_AUDIT.md), "FSS-04 polish".
- **Blackout told twice:** the "now" card now gives the next action, not the banner's text again.
- **Credits and debts:** the HUD has separate **Credits** and **Repairs owed** figures, and
  previews say "Credits after".
- **Phone contrast:** secondary text raised from 5.5:1 to 7.8:1 on panels.
- **Phone branding:** the wordmark is shown from 360 px up.

A full heat-wave season was played and captured at 320, 390, 768, 1280 and 1440 px with the
final code. Results:
- polish run: insurance 25 → 50.00, hedge 15 → 30.83, 4 units, repairs 71.88 paid, 28.46 left;
- final run, with the same numbers: 0 page errors, reconciled (`fss-04/playtest/`).

A fifth fix came from reviewing those screenshots: the moon sat behind the landing title on
phones, so it is now hidden there. Both landing shots were retaken after it.

**Not rerun:** the report-table regression and the proof scripts. The polish did not touch the
report code, programs or proofs. The FSS-03 results (table stays open; A/S/I 112/112) stand. Screenshots are in `fss-04/screens/`.

## 4. Narrated demo
- `media/worldkeepers-demo-narrated.mp4`: **118.6 s**, 1920×1080, H.264 + AAC, −16.1 LUFS.
- Built from the original FSS-03 recording frames (no re-recording) by `scripts/narrated-cut.py`
  with `scripts/narration-fss03.json`.
  - 5.0 s of static waiting is trimmed, in two places.
  - The end card keeps every disclosure and adds: "5 s more of waiting was cut" and "the voice
    is synthesized".
- **Voice:** SVOX Pico, local and free (Apache-2.0 code; redistributable language data).
  Better free voices could not be downloaded here.
- **Not reviewed by ear.** It was checked for timing, overlap and loudness only.
- The FSS-02 interface is not used. The footage predates the four FSS-04 polish fixes.
- Build log: `evidence/v0.4/narration-fss03-build.log`.

## 5. Still open (owner decisions)
1. **Host:**
   - share the OptiPlex with a build session (Claude desktop app, Settings → Claude Code →
     Remote Control), or run `deploy/host-check.sh` and the DEPLOYMENT steps yourself;
   - approve enabling systemd in WSL (restarts WSL);
   - approve installing the toolchain.
2. **Access path:** Cloudflare (domain, Access application with the owner's and Benita's
   emails), or Tailscale (accounts; share one machine with Benita).
3. **Invites:** make them on the host (`node deploy/invite.js owner`,
   `node deploy/invite.js benita`) and send them privately.
4. **Sharing:** with Benita only after the remote checks pass and the owner has reviewed.
5. **Other decisions:**
   - listen to the narrated cut and choose the primary video;
   - license;
   - team names;
   - merging PR #1;
   - the submission.
6. **Human playtests:** 0 completed.

## 6. Deployment blocker correction: committed IDL, Rust 1.99.0 (2026-12-07)
**Reported from the OptiPlex:**
- The host check passed. Agave 3.0.14, Node.js and the npm dependencies are installed.
- `wk_perp_tool` compiles with Rust 1.99.0 and `--locked`. Rust 1.100.1 fails, because of
  `solana-client` 1.18.26 (never-type inference).
- The blocker: `app/season.js` read `target/idl/worldkeepers.json`. `target/` is not committed,
  and producing that file would need Anchor on the host.

**The IDL.** It is committed as `evidence/v0.4/binaries/worldkeepers-v0.4-idl-ff7333f2.json`,
with its line in `SHA256SUMS`.
- Checksum: sha256 `ff7333f2993e0bc87c1f38e0ea58b5193ef06ffd65801fdbe26b6cc19447cdb3`,
  58,306 bytes, 20 instructions, 2 accounts, 31 errors. Its address is
  `2n68r4p2UG5bLw983rSWdYd6ChgHavccN3VKekhJreM2`.
- **Recovered:** it was written by the same build that produced the verified
  `worldkeepers-v0.4-8a1fc5c4.so`.
- **Regenerated independently:** `anchor idl build -p worldkeepers` in a clean git worktree
  of `78ad16e` gave a **byte-identical** file.
- **Checked against the binary:**
  - all 31 error messages and both account discriminators appear in the verified `.so`;
  - instruction discriminators are compiled into comparisons, so they are not found as raw
    bytes (0/20). That is expected and proves nothing either way;
  - the behavioural check is the season below.
  - Details: `fss-04/idl/idl-provenance.json`.

**Loading it without Anchor:**
- `proofs/lib/common.js` gains `loadIdl()`. It reads the committed IDL and refuses it if the
  SHA-256 does not match.
- `app/season.js` and proof scripts A, S and I use it. They no longer read `target/`.
- `WK_IDL=<path>` overrides it for local development builds, without the checksum check.
- `deploy/run-validator.sh` already runs `sha256sum -c` on `SHA256SUMS`, so it now verifies the
  IDL too.
- **Unchanged:** `programs/`, the program binary, protocol IDs, economic rules and the hosted
  mode.

**Validated in a clean clone** (`ae163dd`, no `target/` directory, Anchor not on `PATH` for the
server):
- `cargo +1.99.0 build --release --locked` in `proofs/perp/`: exit 0.
- `npm ci` in `proofs/`: exit 0.
- `deploy/run-validator.sh`:
  - fixture hashes OK;
  - `worldkeepers-v0.4-8a1fc5c4.so: OK`, `worldkeepers-v0.4-idl-ff7333f2.json: OK`.
- `node app/server.js`, then a **full browser heat-wave season** with `scripts/playtest.js`:
  - insurance, hedge, three builds before the season and one after day 2, hedge closed, credits
    brought home;
  - a build after the season was refused, as designed;
  - **settled on-chain**: repairs 71.875 of 71.875 paid, survived, 28.456111 credits left;
  - **page errors: none** (`errors: []`).
- Evidence: `fss-04/idl/clean-season/`.
- `scripts/hosted-check.js` against the same clean deployment: **41/41 passed** (`fss-04/idl/clean-season/hosted-check.json`).

**Rust.** Rust 1.99.0 is documented as the compatible host toolchain in `docs/DEPLOYMENT.md`,
the README and `deploy/host-check.sh`. That script now also reports whether 1.99.0 is installed.

**Still not deployed.** No external URL has been verified. Nothing was deployed to devnet or
mainnet, nothing was spent and nothing was merged.

