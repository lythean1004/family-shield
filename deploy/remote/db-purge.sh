#!/usr/bin/env bash
# Invoked by family-shield-purge.service. Deletes expired rows. No secrets or content in output.
set -euo pipefail
source "$(dirname "$0")/pg-auth.sh"
pg_auth_setup
trap pg_auth_cleanup EXIT
# purge_expired() is SECURITY DEFINER; fs_app may run it only after switching to service_role
/usr/bin/psql -X -q -A -t -v ON_ERROR_STOP=1 -h "$DATABASE_HOST" -p "$DATABASE_PORT" -U "$DATABASE_USER" -d "$DATABASE_NAME" \
  -c "begin; set local role service_role; select table_name || '=' || deleted from private.purge_expired(); commit;"
