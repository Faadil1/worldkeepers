#!/usr/bin/env bash
# Build an SBF program with platform-tools v1.52 (rustc 1.89).
# cargo-build-sbf 3.0.14 re-points its platform-tools symlink to v1.51 after each run,
# so re-pin before every build and serialise builds with a lock.
set -euo pipefail
. "$(dirname "$0")/env.sh"
DEP="$WK_ROOT/toolchain/solana-release/bin/platform-tools-sdk/sbf/dependencies"
PT="$HOME/.cache/solana/$WK_PT_VERSION/platform-tools"
exec 9>"$WK_ROOT/.sbf-build.lock"; flock 9
ln -sfn "$PT" "$DEP/platform-tools"; rm -f "$DEP"/platform-tools-v*.md; touch "$DEP/platform-tools-$WK_PT_VERSION.md"
rustup toolchain link "1.89.0-sbpf-solana-$WK_PT_VERSION" "$PT/rust" >/dev/null
cd "${1:?program dir}"; shift
cargo-build-sbf --tools-version "$WK_PT_VERSION" --skip-tools-install "$@"
