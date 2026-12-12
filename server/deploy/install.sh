#!/bin/bash
set -euo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

readonly SOURCE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
readonly PUBKEY_FILE="${1:-$SOURCE_DIR/deploy-key.pub}"
readonly DEPLOY_USER=seo-tools-deploy
readonly DEPLOY_HOME=/home/seo-tools-deploy
readonly LIB_DIR=/usr/local/lib/seo-tools
readonly STATE_DIR=/var/lib/seo-tools
readonly SITE=seo-tools.perfromancelab.online
readonly SITE_USER=seo-tools.dev
readonly RRSYNC=/usr/bin/rrsync
readonly VHOST_FILE=/etc/nginx/vhosts/seo-tools.dev/$SITE.conf
readonly NGINX_INCLUDE=/etc/nginx/vhosts-resources/$SITE/seo-tools-api.conf
readonly SUDOERS_FILE=/etc/sudoers.d/seo-tools-deploy

step() { printf '\n== %s\n' "$*"; }
fail() {
  echo "install: $*" >&2
  exit 1
}

find_source() {
  local name="$1" dir
  for dir in "$SOURCE_DIR" "$SOURCE_DIR/.."; do
    if [[ -f "$dir/$name" ]]; then
      echo "$dir/$name"
      return 0
    fi
  done
  fail "$name not found next to install.sh"
}

step "preflight"
((EUID == 0)) || fail "run as root"
for cmd in docker curl flock visudo nginx iptables ip6tables systemctl sudo useradd python3; do
  command -v "$cmd" >/dev/null || fail "$cmd is not installed"
done
[[ -f "$VHOST_FILE" ]] || fail "$VHOST_FILE not found"
[[ -d "$(dirname "$NGINX_INCLUDE")" ]] || fail "$(dirname "$NGINX_INCLUDE") not found"
[[ -f "$PUBKEY_FILE" ]] || fail "public key file $PUBKEY_FILE not found"
pubkey="$(<"$PUBKEY_FILE")"
[[ "$pubkey" =~ ^ssh-ed25519\ [A-Za-z0-9+/]+=*(\ [A-Za-z0-9@._-]+)?$ ]] ||
  fail "$PUBKEY_FILE must contain exactly one ssh-ed25519 public key"
dockerfile="$(find_source Dockerfile)"
for name in receive seo-tools-deploy egress-firewall seo-tools-api.service nginx-api.conf.template; do
  find_source "$name" >/dev/null
done

mapfile -t auth_files < <(sed -n 's/^[[:space:]]*auth_basic_user_file[[:space:]]\{1,\}\([^;]*\);.*$/\1/p' "$VHOST_FILE" | sort -u)
((${#auth_files[@]} == 1)) ||
  fail "expected one auth_basic_user_file in $VHOST_FILE, found ${#auth_files[@]}: enable password protection for the site in ISPmanager first"
auth_file="${auth_files[0]}"
[[ -f "$auth_file" ]] || fail "$auth_file does not exist"

[[ -x "$RRSYNC" ]] || fail "$RRSYNC not found: install the rsync package"
mapfile -t doc_roots < <(sed -n 's/^[[:space:]]*set[[:space:]]\{1,\}\$root_path[[:space:]]\{1,\}\([^;]*\);.*$/\1/p' "$VHOST_FILE" | sort -u)
((${#doc_roots[@]} == 1)) || fail "expected one \$root_path in $VHOST_FILE, found ${#doc_roots[@]}"
doc_root="${doc_roots[0]}"
[[ "$doc_root" =~ ^/[A-Za-z0-9._/-]+$ && -d "$doc_root" ]] || fail "unexpected document root $doc_root"
site_keys="$(getent passwd "$SITE_USER" | cut -d: -f6)/.ssh/authorized_keys"
[[ -f "$site_keys" ]] || fail "$site_keys not found"
key_blob="$(awk '{print $2}' <<<"$pubkey")"
grep -qF "$key_blob" "$site_keys" || fail "the deploy key is not in $site_keys"
echo "ok"

step "user $DEPLOY_USER"
if ! id "$DEPLOY_USER" >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "$DEPLOY_HOME" --no-create-home --shell /bin/bash "$DEPLOY_USER"
fi
usermod --password '*' "$DEPLOY_USER"
if id -nG "$DEPLOY_USER" | tr ' ' '\n' | grep -qxE 'docker|sudo|admin'; then
  fail "$DEPLOY_USER must not be in the docker, sudo or admin group"
fi
install -d -o root -g root -m 0755 "$DEPLOY_HOME" "$DEPLOY_HOME/.ssh"
printf 'restrict,command="%s/receive" %s\n' "$LIB_DIR" "$pubkey" >"$DEPLOY_HOME/.ssh/authorized_keys"
chown root:root "$DEPLOY_HOME/.ssh/authorized_keys"
chmod 0644 "$DEPLOY_HOME/.ssh/authorized_keys"
id "$DEPLOY_USER"

step "files"
install -d -o root -g root -m 0755 "$LIB_DIR" "$STATE_DIR"
install -o root -g root -m 0755 "$(find_source receive)" "$LIB_DIR/receive"
install -o root -g root -m 0755 "$(find_source egress-firewall)" "$LIB_DIR/egress-firewall"
install -o root -g root -m 0644 "$dockerfile" "$LIB_DIR/Dockerfile"
install -o root -g root -m 0755 "$(find_source seo-tools-deploy)" /usr/local/sbin/seo-tools-deploy
install -o root -g root -m 0644 "$(find_source seo-tools-api.service)" /etc/systemd/system/seo-tools-api.service
ls -la "$LIB_DIR" /usr/local/sbin/seo-tools-deploy /etc/systemd/system/seo-tools-api.service

step "sudoers"
sudoers_tmp="$(mktemp)"
site_keys_tmp="$(mktemp)"
trap 'rm -f "$sudoers_tmp" "$site_keys_tmp"' EXIT
printf 'Defaults!/usr/local/sbin/seo-tools-deploy !use_pty\n%s ALL=(root) NOPASSWD: /usr/local/sbin/seo-tools-deploy deploy *\n' "$DEPLOY_USER" >"$sudoers_tmp"
visudo -cf "$sudoers_tmp" >/dev/null || fail "generated sudoers rule is invalid"
install -o root -g root -m 0440 "$sudoers_tmp" "$SUDOERS_FILE"
visudo -c >/dev/null || {
  rm -f "$SUDOERS_FILE"
  fail "sudoers became invalid, rule removed"
}
sudo -l -U "$DEPLOY_USER" | tail -n 2

step "site deploy key: rsync into $doc_root only"
while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ "$line" == *"$key_blob"* ]]; then
    printf 'restrict,command="%s -wo -munge %s" %s\n' "$RRSYNC" "$doc_root" "$pubkey"
  else
    printf '%s\n' "$line"
  fi
done <"$site_keys" >"$site_keys_tmp"
install -o "$SITE_USER" -g "$(id -gn "$SITE_USER")" -m 0600 "$site_keys_tmp" "$site_keys"
grep -F "$key_blob" "$site_keys" | sed 's/ ssh-ed25519 .*//'

step "egress firewall"
"$LIB_DIR/egress-firewall" apply
iptables -S SEO-TOOLS-EGRESS | head -n 4
iptables -S DOCKER-USER
iptables -S INPUT | grep -F br-seo-tools

step "nginx /api/"
template="$(<"$(find_source nginx-api.conf.template)")"
printf '%s\n' "${template//@AUTH_BASIC_USER_FILE@/$auth_file}" >"$NGINX_INCLUDE"
chmod 0644 "$NGINX_INCLUDE"
if ! nginx -t 2>&1; then
  rm -f "$NGINX_INCLUDE"
  fail "nginx config test failed, $NGINX_INCLUDE removed"
fi
systemctl reload nginx

step "systemd"
systemctl daemon-reload
systemctl enable seo-tools-api.service
if [[ -f "$STATE_DIR/release.env" ]]; then
  systemctl restart seo-tools-api.service
  echo "restarted with $(cat "$STATE_DIR/release.env")"
else
  echo "the service starts on the first deploy"
fi

step "done"
