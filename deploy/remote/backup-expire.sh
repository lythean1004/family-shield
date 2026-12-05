#!/usr/bin/env bash
# Invoked hourly by family-shield-backup-expire.service, independent of PostgreSQL and of whether the
# nightly dump succeeds (security scan 2026-12-04 #120 #121 #136 #142).
# - finished dumps: removed before they can pass 7 days (7 days minus one sweep interval = 167 h)
# - abandoned staging files (.familyshield-*): removed after 6 h, never while a backup is writing
set -euo pipefail
backup_dir=/srv/family-shield/backup
test -d "$backup_dir"
exec 9>"$backup_dir/.lock"
if ! flock -n 9; then echo 'backup running; expiry skipped this hour'; exit 0; fi
dumps=$(find "$backup_dir" -maxdepth 1 -type f -name 'familyshield-*.dump' -mmin +10020 -print -delete | wc -l)
staged=$(find "$backup_dir" -maxdepth 1 -type f -name '.familyshield-*' -mmin +360 -print -delete | wc -l)
echo "expired dumps=$dumps staging=$staged"
