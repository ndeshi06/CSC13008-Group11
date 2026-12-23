#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
umask 077

# Serialize runs so all services use the same credentials, even on first setup.
work_dir=.create-demo-env.lock
if ! mkdir "$work_dir"; then
  printf '%s\n' 'Could not acquire the demo environment setup lock.' >&2
  exit 1
fi
trap 'rm -r -- "$work_dir"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

root_source=.env.example
if [[ -e .env || -L .env ]]; then
  root_source=.env
fi
cp "$root_source" "$work_dir/root"

# Read dotenv assignments as data and retain their quoting for the service files.
root_value() {
  awk -v name="$1" -v mode="${2:-}" '
    { sub(/\r$/, "") }
    multiline {
      if (capture) value = value "\n" $0
      if (index($0, quote)) multiline = 0
      next
    }
    /^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*[[:space:]]*=/ {
      capture = $0 ~ "^[[:space:]]*(export[[:space:]]+)?" name "[[:space:]]*="
      assignment = substr($0, index($0, "=") + 1)
      sub(/^[[:space:]]*/, "", assignment)
      quote = substr(assignment, 1, 1)
      multiline = (quote == "\047" || quote == "\"") && !index(substr(assignment, 2), quote)
      if (capture) {
        value = assignment
        found = 1
      }
    }
    END {
      if (mode == "exists") exit !found
      if (value !~ /^(""|\047\047)?[[:space:]]*(#.*)?$/) print value
    }
  ' "$work_dir/root"
}

secrets=(
  CORE_DB_PASSWORD PAYMENT_DB_PASSWORD NOTIFICATION_DB_PASSWORD
  GUEST_TOKEN_SECRET JWT_SECRET TICKET_QR_SECRET PAYMENT_WEBHOOK_SECRET
  PAYMENT_SERVICE_API_KEY NOTIFICATION_SERVICE_API_KEY
  DEMO_ADMIN_PASSWORD DEMO_MANAGER_PASSWORD DEMO_STAFF_PASSWORD DEMO_CUSTOMER_PASSWORD
)

private_key=$(root_value CORE_SERVICE_PRIVATE_KEY)
public_key=$(root_value CORE_SERVICE_PUBLIC_KEY)
if [[ -z "$private_key" && -n "$public_key" ]]; then
  printf '%s\n' 'Set CORE_SERVICE_PRIVATE_KEY in .env to match CORE_SERVICE_PUBLIC_KEY.' >&2
  exit 1
fi

{
  for name in "${secrets[@]}"; do
    if [[ -z "$(root_value "$name")" ]]; then
      secret=$(openssl rand -hex 32)
      printf '%s=%s\n' "$name" "$secret"
    fi
  done
  if [[ -z "$private_key" ]]; then
    pem=$(openssl genpkey -algorithm Ed25519)
    printf "CORE_SERVICE_PRIVATE_KEY='%s'\n" "${pem//$'\n'/\\n}"
  fi
  if [[ -z "$public_key" ]]; then
    if [[ -n "$private_key" ]]; then
      pem=${private_key#*-----BEGIN PRIVATE KEY-----}
      pem=${pem%%-----END PRIVATE KEY-----*}
      pem="-----BEGIN PRIVATE KEY-----${pem//\\n/$'\n'}-----END PRIVATE KEY-----"
    fi
    public_key=$(printf '%s\n' "$pem" | openssl pkey -pubout)
    printf "CORE_SERVICE_PUBLIC_KEY='%s'\n" "${public_key//$'\n'/\\n}"
  fi
  if [[ ! -L .env ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      line=${line%$'\r'}
      if [[ "$line" == SEPAY_*=* ]] && ! root_value "${line%%=*}" exists; then
        printf '%s\n' "$line"
      fi
    done < .env.example
  fi
} > "$work_dir/defaults"

if [[ -s "$work_dir/defaults" ]]; then
  # Fill empty assignments in place and append settings absent from older files.
  awk '
    FNR == NR {
      key = substr($0, 1, index($0, "=") - 1)
      keys[FNR] = key
      defaults[key] = substr($0, length(key) + 2)
      next
    }
    {
      key = $0
      sub(/^[[:space:]]*(export[[:space:]]+)?/, "", key)
      sub(/[[:space:]]*=.*/, "", key)
      separator = index($0, "=")
      assignment = substr($0, separator + 1)
      if (key in defaults && assignment ~ /^[[:space:]]*(""|\047\047)?[[:space:]]*(#.*)?$/) {
        comment = match(assignment, /#/) ? " " substr(assignment, RSTART) : ""
        print substr($0, 1, separator) defaults[key] comment
        written[key] = 1
      } else print
    }
    END {
      for (i = 1; i in keys; i++) {
        key = keys[i]
        if (!(key in written)) print key "=" defaults[key]
      }
    }
  ' "$work_dir/defaults" "$work_dir/root" > "$work_dir/updated"
  mv "$work_dir/updated" "$work_dir/root"
fi

if [[ "$root_source" == .env.example ]]; then
  mv "$work_dir/root" .env
  printf '%s\n' 'Created .env with local demo credentials.'
elif [[ -s "$work_dir/defaults" ]]; then
  if [[ -L .env ]]; then
    printf '%s\n' 'Fill missing demo credentials in the file linked by .env and rerun this script.' >&2
    exit 1
  fi
  mv "$work_dir/root" .env
  printf '%s\n' 'Filled missing demo settings in .env.'
fi
cp .env "$work_dir/root"

create_service_env() {
  local dir=$1 db_password=$2 line name value
  if [[ -e "$dir/.env" || -L "$dir/.env" ]]; then
    return
  fi

  while IFS= read -r line || [[ -n "$line" ]]; do
    line=${line%$'\r'}
    if [[ "$line" =~ ^([A-Z_][A-Z_0-9]*)= ]]; then
      name=${BASH_REMATCH[1]}
      case "$name" in
        PGPASSWORD) value=$(root_value "$db_password") ;;
        PGPORT)
          value=
          if [[ "$dir" == services/api ]]; then
            value=$(root_value CORE_DB_PORT)
          fi
          ;;
        *) value=$(root_value "$name") ;;
      esac
      if [[ -n "$value" ]]; then
        line="$name=$value"
      fi
    fi
    printf '%s\n' "$line"
  done < "$dir/.env.example" > "$work_dir/service"
  mv "$work_dir/service" "$dir/.env"
  printf 'Created %s/.env.\n' "$dir"
}

create_service_env services/api CORE_DB_PASSWORD
create_service_env services/payment PAYMENT_DB_PASSWORD
create_service_env services/notification NOTIFICATION_DB_PASSWORD

if [[ ! -e apps/web/.env && ! -L apps/web/.env && ! -e apps/web/.env.local && ! -L apps/web/.env.local ]]; then
  cat apps/web/.env.example > "$work_dir/web"
  mv "$work_dir/web" apps/web/.env.local
  printf '%s\n' 'Created apps/web/.env.local.'
fi
