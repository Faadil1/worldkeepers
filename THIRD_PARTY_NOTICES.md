# Third-party components

This repository redistributes three unmodified third-party Solana program binaries.
They are loaded into a **local** test validator so the proofs can run. None of them was modified.

| Binary | Upstream | License | License text |
|---|---|---|---|
| `fixtures/programs/pm_amm_devnet_GV1F.so` | pm-AMM, `github.com/sparkfun-labs/pm-amm` (Copyright (c) 2026 MattDgn). Dumped read-only from the devnet program `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`. The source build of commit `d5b407b` is not byte-identical to it. | MIT | `licenses/pm-amm-MIT.txt` |
| `fixtures/programs/percolator_prog_121d73a.so` | Percolator, built here from `github.com/aeyakovenko/percolator-prog` at `121d73ae` with the engine `github.com/aeyakovenko/percolator` at `7a712baa`. Upstream states that it is **not audited** and must not be used with real funds. | Apache-2.0 (program and engine) | `licenses/percolator-Apache-2.0.txt` |
| `fixtures/programs/mpl_token_metadata_devnet_metaq.so` | Metaplex Token Metadata, `github.com/metaplex-foundation/mpl-token-metadata`. Dumped read-only from devnet; needed by pm-AMM market creation. | Metaplex(TM) NFT Open Source License 1.0 | `licenses/mpl-token-metadata-METAPLEX-NFT-OSL-1.0.txt` |

`fixtures/programs/SHA256SUMS` pins every binary, and `scripts/localnet.sh` checks those hashes before loading.

The JavaScript and Rust dependencies are not vendored. They are pinned by `proofs/package-lock.json` and the
`Cargo.lock` files, and each is fetched under its own license.

Product names are used only to describe where these components come from. They do not imply endorsement.
