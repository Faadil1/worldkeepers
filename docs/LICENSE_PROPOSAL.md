# Proposed license change: Apache-2.0 (awaiting co-owner approval, not applied)

**Status:** prepared, **not applied**. Until both co-owners approve, the repository says that
no license has been chosen.

## What the change does
| File | Change |
|---|---|
| `LICENSE` (new) | The canonical Apache License 2.0 text from `https://www.apache.org/licenses/LICENSE-2.0.txt` (sha256 `cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30`) |
| `NOTICE` (new) | Copyright line, plus a statement that the third-party binaries in `fixtures/programs/` are **not** covered and keep their own licenses |
| `README.md` | The Licensing section states Apache-2.0 for the Worldkeepers source and lists the third-party licenses |
| `THIRD_PARTY_NOTICES.md` | One line: the Worldkeepers source is Apache-2.0; the listed components are not |

Third-party terms are unchanged:
- pm-AMM: MIT;
- Percolator: Apache-2.0;
- Metaplex Token Metadata: Metaplex NFT OSL 1.0.

Their full texts stay in `licenses/`.

## Decisions needed from the co-owners
1. **Approve Apache-2.0** (or choose MIT instead).
2. **Copyright holder.** The prepared `NOTICE` says "Copyright 2026 The Worldkeepers authors". Replace it with the legal names or entity you want.
3. **Contributions.** Confirm that everyone who contributed code agrees to release it under Apache-2.0.

## Why Apache-2.0
- It is compatible with every dependency (MIT, Apache-2.0, MIT OR Apache-2.0).
- It matches Percolator's license.
- It includes an explicit patent grant.
- It is common for Solana programs and hackathon submissions.

## How to apply after approval (2 minutes)
```bash
curl -sS -o LICENSE https://www.apache.org/licenses/LICENSE-2.0.txt
sha256sum LICENSE   # must print cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30
# create NOTICE (text below), update the README Licensing section and the first line of THIRD_PARTY_NOTICES.md
git add LICENSE NOTICE README.md THIRD_PARTY_NOTICES.md && git commit -m "License the Worldkeepers source under Apache-2.0"
```

`NOTICE`:
```
Worldkeepers
Copyright 2026 The Worldkeepers authors

This product includes, unmodified, third-party Solana program binaries under their own
licenses. They are NOT covered by the Apache License of this repository:
- pm-AMM (MIT), fixtures/programs/pm_amm_devnet_GV1F.so, see licenses/pm-amm-MIT.txt
- Percolator (Apache-2.0), fixtures/programs/percolator_prog_121d73a.so,
  see licenses/percolator-Apache-2.0.txt
- Metaplex Token Metadata (Metaplex(TM) NFT Open Source License 1.0),
  fixtures/programs/mpl_token_metadata_devnet_metaq.so,
  see licenses/mpl-token-metadata-METAPLEX-NFT-OSL-1.0.txt
Details: THIRD_PARTY_NOTICES.md
```

README Licensing section after the change:
```
- The Worldkeepers source in this repository is licensed under the **Apache License 2.0** (`LICENSE`, `NOTICE`).
- The third-party binaries in `fixtures/programs/` keep their own licenses (MIT, Apache-2.0, Metaplex NFT OSL 1.0).
  The Apache License of this repository does not apply to them.
```

The same change is also prepared as a commit on a local branch, `license-apache-2.0`. It is not pushed.
