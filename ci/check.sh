#!/bin/sh
set -eu
cargo build --release --locked
./target/release/pulse-rn check "${1:-baseline.json}" "${2:-candidate.json}" "${3:-ci/budgets.json}" > pulse-report.json || {
  status=$?
  cat pulse-report.json
  exit "$status"
}
cat pulse-report.json
