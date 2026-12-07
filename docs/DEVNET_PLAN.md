# Devnet readiness (plan only, nothing executed)

Status: **not authorized**. No devnet or mainnet transaction has been sent. The facts below
come from read-only `getAccountInfo` queries against `api.devnet.solana.com` on 2026-12-07.

## What already exists on devnet

| Program | Devnet | Matches what we tested? |
|---|---|---|
| pm-AMM `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` | yes (upgradeable, last deployed at slot 511269300) | **yes**: the program data is byte-identical to `fixtures/programs/pm_amm_devnet_GV1F.so` (sha256 `f8c52a12…`) |
| Metaplex Token Metadata `metaqbxx…` | yes (upgradeable, slot 363279440) | **yes**: byte-identical to the fixture (sha256 `bb0842f6…`) |
| Percolator `Perco1ator111…` | **no** | — |
| Worldkeepers `2n68r4p2…` | **no** | — |

pm-AMM is upgradeable by its owner. It can change between our checks and a deployment, so
the hash must be compared again right before any devnet run.

## What would need deploying

1. **Percolator** (`aeyakovenko/percolator-prog@121d73a`, Apache-2.0). Its source declares the
   vanity id `Perco1ator111…`, for which we have no keypair. A devnet deployment needs a new
   program id. That changes the binary, so it is no longer the one the localnet proofs ran.
   Upstream describes it as experimental and unaudited, not for real funds. Deploying it
   ourselves makes us the operator of an unaudited perp engine, even on devnet.
2. **Worldkeepers**. `PERCOLATOR_ID` is a compile-time constant in `programs/worldkeepers/src/perp.rs`,
   so the program must be rebuilt against the new Percolator id. That too produces a binary
   other than the verified V0.4 build (`8a1fc5c4`).

Both rebuilt binaries must pass scripts A, S and I on localnet first, with the new ids loaded
at those addresses, before anything goes to devnet.

## Funding (devnet SOL only, no real funds)

| Item | Approx. SOL |
|---|---|
| Worldkeepers program data, 467,784 bytes, rent-exempt | ~3.3 |
| Percolator program data, 1,456,680 bytes, rent-exempt | ~10.1 |
| Deploy buffers (temporary, refunded after deploy) | ~13.4 at peak |
| Accounts per season (world, bet vault, markets, sessions, portfolios) and fees | < 1 |

Devnet faucets are rate-limited to a few SOL per request and per day. Gathering ~14–28 SOL is
a practical blocker. Test tokens are a self-created SPL mint (no external token needed).

## Known blockers and risks

- **No security review.** Worldkeepers is unaudited. Percolator is unaudited by its authors' own
  description.
- **Unconvertible profit after a liquidation.** An open integration observation, followed up
  privately: after a liquidation, winners' profit conversion can be blocked. The game shows such profit as
  "not credited". That only reports the issue honestly; it does not fix it.
- **pm-AMM launch window.** A bet vault must launch with at least 5 minutes of market left.
  A keeper must run promptly, or stakes fall back to `refund_event_leg`.
- **Keeper and counterparties.** A devnet demo needs a running keeper, the scripted market
  maker and the underwriter. Those keys would be live on devnet. They must stay out of the repo.
- **Clock.** Devnet slot times vary, and ticks use the chain clock. The 30-second tick game may
  need longer ticks there.
- **Upgrade authority.** Who holds the upgrade authority of a devnet Worldkeepers deployment,
  and whether to make it immutable, is an owner decision.

## Can the integrated product be demonstrated safely on devnet?

Technically yes, with test tokens and devnet SOL only. But it needs:
- the two rebuilt binaries above;
- a re-run of the localnet proofs on them;
- devnet SOL funding;
- your explicit authorization.

It would not add evidence about mainnet safety. Localnet remains the place where the full
season is verified.

## Exact evidence a devnet run would produce

1. Program ids, deploy signatures and sha256 of the deployed Worldkeepers and Percolator binaries.
   The pm-AMM program-data hash is recorded at run time.
2. Script A, S and I runs against devnet (`WK_RPC` devnet; the genesis guard opened for that
   run only by an explicit flag), each with its JSON of signatures, balances and pass/fail checks.
3. One full UI season: the chronicle's signatures, resolvable in a devnet explorer.
4. Token conservation and ledger reconciliation checks, the same as on localnet.

The guards in `proofs/lib/common.js` refuse the devnet genesis hash today. Enabling devnet is a
deliberate code change in its own commit.
