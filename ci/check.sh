#!/bin/sh
set -eu
cargo build --release --locked
./target/release/pulse-rn check "${1:-runs.json}" "${2:-ci/budgets.json}" > pulse-report.json || {
  status=$?
  cat pulse-report.json
  exit "$status"
}
cat pulse-report.json
