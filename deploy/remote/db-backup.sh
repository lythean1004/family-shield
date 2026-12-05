#!/usr/bin/env bash
# Invoked by family-shield-backup.service. No secrets or message content in output.
set -euo pipefail
umask 077
source "$(dirname "$0")/pg-auth.sh"
pg_auth_setup
args=(-h "$DATABASE_HOST" -p "$DATABASE_PORT" -U "$DATABASE_USER" -d "$DATABASE_NAME")
backup_dir=/srv/family-shield/backup
test -d "$backup_dir"
# Same lock as backup-expire.sh, so expiry never deletes a file this run is still writing
exec 9>"$backup_dir/.lock"
flock 9
# A failed purge must prevent the dump. Expired rows must not enter a new backup.
trap pg_auth_cleanup EXIT
/usr/bin/psql -X -q -A -t -v ON_ERROR_STOP=1 "${args[@]}" \
  -c 'begin; set local role service_role; select count(*) from private.purge_expired(); commit;' >/dev/null
temporary="$(mktemp "$backup_dir/.familyshield-XXXXXX")"
trap 'rm -f -- "$temporary"; pg_auth_cleanup' EXIT
# Unused login codes, parent invites and rate-limit rows are not backed up: a restore must not revive a code
# that was already used (security scan #63). Sessions are kept so participants stay logged in after a
# restore; the restore procedure in docs/operations.md handles logged-out sessions (#87).
/usr/bin/pg_dump -Fc "${args[@]}" -f "$temporary"   --exclude-table-data=private.demo_codes --exclude-table-data=private.parent_invites   --exclude-table-data=private.auth_limits
test -s "$temporary"
output="$backup_dir/familyshield-$(date -u +%Y%m%d-%H%M%S).dump"
mv -- "$temporary" "$output"
# Expiry also runs hourly on its own timer (backup-expire.sh); this is a second chance only.
find "$backup_dir" -maxdepth 1 -type f -name 'familyshield-*.dump' -mmin +10020 -delete
echo 'backup completed (7-day retention)'
