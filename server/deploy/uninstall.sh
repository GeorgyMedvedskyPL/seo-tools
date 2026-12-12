#!/bin/bash
set -uo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

readonly SITE=seo-tools.perfromancelab.online

((EUID == 0)) || {
  echo "uninstall: run as root" >&2
  exit 1
}

systemctl disable --now seo-tools-api.service 2>/dev/null
docker rm --force seo-tools-api >/dev/null 2>&1
rm -f /etc/systemd/system/seo-tools-api.service
systemctl daemon-reload

rm -f "/etc/nginx/vhosts-resources/$SITE/seo-tools-api.conf"
nginx -t && systemctl reload nginx

if [[ -x /usr/local/lib/seo-tools/egress-firewall ]]; then
  /usr/local/lib/seo-tools/egress-firewall remove
fi
docker network rm seo-tools >/dev/null 2>&1
docker image ls seo-tools-server --format '{{.Repository}}:{{.Tag}}' | xargs -r docker image rm >/dev/null 2>&1

rm -f /etc/sudoers.d/seo-tools-deploy /usr/local/sbin/seo-tools-deploy
rm -rf /usr/local/lib/seo-tools /var/lib/seo-tools /home/seo-tools-deploy
userdel seo-tools-deploy 2>/dev/null

echo "uninstall: done"
