#!/usr/bin/env bash
# Source this file. Gives libpq the DB password through an owner-only temporary file (PGPASSFILE),
# so the password is never on a command line, and removes it from the environment.
# Security scan 2026-12-04 (#1). Call pg_auth_cleanup on exit.
pg_auth_setup() {
  umask 077
  PG_AUTH_FILE="$(mktemp)"
  local pw
  # printf is a shell builtin, so the password reaches sed through a pipe, not its arguments
  pw="$(printf '%s' "$DATABASE_PASSWORD" | sed -e 's/\\/\\\\/g' -e 's/:/\\:/g')"
  printf '%s:%s:%s:%s:%s\n' "$DATABASE_HOST" "$DATABASE_PORT" "$DATABASE_NAME" "$DATABASE_USER" "$pw" > "$PG_AUTH_FILE"
  export PGPASSFILE="$PG_AUTH_FILE"
  unset DATABASE_PASSWORD PGPASSWORD
}
pg_auth_cleanup() { [ -n "${PG_AUTH_FILE:-}" ] && rm -f -- "$PG_AUTH_FILE"; return 0; }
