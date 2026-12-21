#!/usr/bin/env bash
# Keep the relevant failure visible in the check summary without uploading logs.
set -euo pipefail
log="$(mktemp)"
trap 'rm -f "$log"' EXIT
if ! "$@" 2>&1 | tee "$log"; then
  # GitHub workflow commands require escaping percent signs and newlines.
  details="$(tail -n 36 "$log" | cut -c1-200)"
  details="${details//'%'/'%25'}"
  details="${details//$'\r'/'%0D'}"
  details="${details//$'\n'/'%0A'}"
  echo "::error title=Failed $1::$details"
  exit 1
fi
