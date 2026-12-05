#!/usr/bin/env bash
# Run on the VM as fsops: install deploy/nginx/familyshield.kr.conf. Keeps the previous file and restores it
# automatically if `nginx -t` fails, so a bad config never stays installed.
#   ssh fs-ncp 'bash /srv/family-shield/repo/deploy/remote/17-nginx-conf.sh'
set -euo pipefail
DOMAIN=familyshield.kr
CONF=/etc/nginx/conf.d/$DOMAIN.conf
NEW=/srv/family-shield/repo/deploy/nginx/$DOMAIN.conf
BAK=/etc/nginx/$DOMAIN.conf.bak
sudo -n cp -p "$CONF" "$BAK"
sudo -n install -m 644 "$NEW" "$CONF"
if ! sudo -n nginx -t 2>&1 | tail -n 2; then :; fi
if sudo -n nginx -t >/dev/null 2>&1; then
  sudo -n systemctl reload nginx
  echo "nginx: new config active (previous kept at $BAK)"
else
  sudo -n cp -p "$BAK" "$CONF"
  echo "nginx: config test FAILED, previous config restored, nothing reloaded"; exit 1
fi
