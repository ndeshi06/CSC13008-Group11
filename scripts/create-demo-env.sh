#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ -e .env || -L .env ]]; then
  printf '%s\n' '.env already exists. Add any missing demo settings from .env.example.' >&2
  exit 1
fi

umask 077
demo_env=$(mktemp)
trap 'rm -f -- "$demo_env"' EXIT

private_key=$(openssl genpkey -algorithm Ed25519)
public_key=$(printf '%s\n' "$private_key" | openssl pkey -pubout)

while IFS= read -r line || [[ -n "$line" ]]; do
  case "$line" in
    CORE_DB_PASSWORD=|PAYMENT_DB_PASSWORD=|NOTIFICATION_DB_PASSWORD=|\
    GUEST_TOKEN_SECRET=|JWT_SECRET=|TICKET_QR_SECRET=|PAYMENT_WEBHOOK_SECRET=|\
    PAYMENT_SERVICE_API_KEY=|NOTIFICATION_SERVICE_API_KEY=|\
    DEMO_ADMIN_PASSWORD=|DEMO_MANAGER_PASSWORD=|DEMO_STAFF_PASSWORD=|DEMO_CUSTOMER_PASSWORD=)
      secret=$(openssl rand -hex 32)
      printf '%s%s\n' "$line" "$secret"
      ;;
    CORE_SERVICE_PRIVATE_KEY=)
      printf "%s'%s'\n" "$line" "${private_key//$'\n'/\\n}"
      ;;
    CORE_SERVICE_PUBLIC_KEY=)
      printf "%s'%s'\n" "$line" "${public_key//$'\n'/\\n}"
      ;;
    *)
      printf '%s\n' "$line"
      ;;
  esac
done < .env.example > "$demo_env"

set -o noclobber
cat "$demo_env" > .env
printf '%s\n' 'Created .env with local demo credentials.'
