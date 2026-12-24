#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if [[ $# -eq 0 ]]; then
  set -- up -d --build --wait --wait-timeout 180
fi

exec docker compose -f compose.yaml -f compose.integration.yaml "$@"
