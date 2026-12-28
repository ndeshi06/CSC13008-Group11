#!/bin/sh
set -eu

MAILPIT_PID=""
if [ "${EMBEDDED_MAILPIT:-}" = "true" ]; then
  # Render probes every local TCP listener with HTTP HEAD requests. Keep SMTP on
  # a Unix socket so probes cannot reach it and trigger syntax-error logs/toasts.
  MAIL_SMTP_SOCKET="${MAIL_SMTP_SOCKET:-/tmp/mailpit-smtp.sock}"
  export MAIL_SMTP_SOCKET
  rm -f "$MAIL_SMTP_SOCKET"

  /usr/local/bin/mailpit \
    --listen 127.0.0.1:8025 \
    --smtp "unix:${MAIL_SMTP_SOCKET}:600" \
    --disable-version-check &
  MAILPIT_PID=$!

  attempt=0
  while ! /usr/local/bin/mailpit readyz --listen 127.0.0.1:8025 >/dev/null 2>&1; do
    attempt=$((attempt + 1))
    if ! kill -0 "$MAILPIT_PID" 2>/dev/null || [ "$attempt" -ge 50 ]; then
      echo "Notification Service startup error: Mailpit did not become ready." >&2
      kill "$MAILPIT_PID" 2>/dev/null || true
      exit 1
    fi
    sleep 0.1
  done
fi

node services/notification/src/server.js &
NODE_PID=$!

shutdown() {
  kill "$NODE_PID" 2>/dev/null || true
  if [ -n "$MAILPIT_PID" ]; then
    kill "$MAILPIT_PID" 2>/dev/null || true
  fi
  wait "$NODE_PID" 2>/dev/null || true
  if [ -n "$MAILPIT_PID" ]; then
    wait "$MAILPIT_PID" 2>/dev/null || true
  fi
}

trap 'shutdown; exit 0' TERM INT

set +e
wait "$NODE_PID"
STATUS=$?
set -e

shutdown
exit "$STATUS"
