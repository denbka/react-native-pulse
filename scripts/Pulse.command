#!/bin/sh
set -eu
cd "$(dirname "$0")"
port="${PULSE_PORT:-7391}"
url="http://127.0.0.1:$port"
if curl -fsS --max-time 1 "$url/api/v1/sessions" >/dev/null 2>&1; then
  open "$url"
  exit 0
fi
(
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    sleep 0.3
    if curl -fsS --max-time 1 "$url/api/v1/sessions" >/dev/null 2>&1; then
      open "$url"
      break
    fi
  done
) &
exec ./pulse-rn
