#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 server for the server web app and its agents:
# Node.js 24, nginx, ufw, certbot, the ai-server command, the ai user and a deploy user for GitHub Actions.
#
#   wget -qO- https://raw.githubusercontent.com/IT-Kamianets/ai-constructor-server/master/setup.sh \
#     | sudo bash -s -- --domain agents.example.com --email you@example.com --deploy-key "ssh-ed25519 AAAA..."
#
# Every option can be left out and added by running it again: it is safe to run more than once.
#   --domain <name>       the site's domain; with --email, certbot gets an HTTPS certificate
#   --email <address>     for Let's Encrypt notices
#   --deploy-key <key>    the public SSH key GitHub Actions deploys with (user "deploy")
#   --path <folder>       where the web app is deployed (default /var/www/ai-server)
#   --no-firewall         leave ufw alone (a cloud firewall or your own rules)
# AI_SERVER_PACKAGE=<npm spec or .tgz> installs another ai-server build (for testing).
set -euo pipefail

DOMAIN=""
EMAIL=""
DEPLOY_KEY=""
DEPLOY_PATH="/var/www/ai-server"
FIREWALL=1
NODE_MAJOR=24
SITE=/etc/nginx/sites-available/ai-server

while [ $# -gt 0 ]; do
	case "$1" in
		--domain) DOMAIN="${2:-}"; shift 2 ;;
		--email) EMAIL="${2:-}"; shift 2 ;;
		--deploy-key) DEPLOY_KEY="${2:-}"; shift 2 ;;
		--path) DEPLOY_PATH="${2:-}"; shift 2 ;;
		--no-firewall) FIREWALL=0; shift ;;
		-h|--help) sed -n '2,16p' "$0" 2>/dev/null || true; exit 0 ;;
		*) echo "Unknown option $1" >&2; exit 2 ;;
	esac
done

step() { printf '\n==> %s\n' "$1"; }

if [ "$(id -u)" -ne 0 ]; then
	echo "Run it as root: ... | sudo bash -s -- <options>" >&2
	exit 1
fi
. /etc/os-release
if [ "${ID:-}" != "ubuntu" ]; then
	echo "This script is for Ubuntu (24.04); found ${PRETTY_NAME:-unknown}." >&2
	exit 1
fi
[ "${VERSION_ID:-}" = "24.04" ] || echo "Warning: tested on Ubuntu 24.04, this is ${VERSION_ID:-unknown}."

export DEBIAN_FRONTEND=noninteractive

step "System packages: nginx, ufw, certbot, rsync, git"
apt-get update -q
apt-get install -y -q ca-certificates curl gnupg nginx ufw certbot python3-certbot-nginx rsync git unattended-upgrades

step "Node.js ${NODE_MAJOR}"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
	install -d -m 0755 /etc/apt/keyrings
	curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
	echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_${NODE_MAJOR}.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
	apt-get update -q
	apt-get install -y -q nodejs
fi
node --version

step "The ai-server command"
npm install -g --no-audit --no-fund "${AI_SERVER_PACKAGE:-@wawjs/ai-server@latest}"
AI_SERVER_DIR="$(npm root -g)/@wawjs/ai-server"

step "The web app folder and the deploy user"
id -u deploy >/dev/null 2>&1 || useradd --create-home --shell /bin/bash deploy
install -d -o deploy -g deploy -m 0755 "$DEPLOY_PATH" "$DEPLOY_PATH/browser" "$DEPLOY_PATH/nginx"
if [ ! -f "$DEPLOY_PATH/nginx/ai-server.conf" ]; then
	install -o deploy -g deploy -m 0644 "$AI_SERVER_DIR/nginx/ai-server.conf" "$DEPLOY_PATH/nginx/ai-server.conf"
fi
if [ ! -f "$DEPLOY_PATH/browser/index.html" ]; then
	cat > "$DEPLOY_PATH/browser/index.html" <<'HTML'
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Waiting for the first deploy</title></head>
<body style="font-family:system-ui,sans-serif;max-width:40rem;margin:4rem auto;padding:0 1rem;line-height:1.6">
<h1>The server is ready</h1><p>The web app appears here after its first deploy from GitHub Actions.</p></body></html>
HTML
	chown deploy:deploy "$DEPLOY_PATH/browser/index.html"
fi
if [ -n "$DEPLOY_KEY" ]; then
	install -d -o deploy -g deploy -m 0700 /home/deploy/.ssh
	touch /home/deploy/.ssh/authorized_keys
	grep -qxF "$DEPLOY_KEY" /home/deploy/.ssh/authorized_keys || echo "$DEPLOY_KEY" >> /home/deploy/.ssh/authorized_keys
	chown deploy:deploy /home/deploy/.ssh/authorized_keys
	chmod 0600 /home/deploy/.ssh/authorized_keys
fi
# The deploy may check and reload nginx, nothing else.
cat > /etc/sudoers.d/ai-server-deploy <<'SUDO'
deploy ALL=(root) NOPASSWD: /usr/sbin/nginx -t, /usr/bin/systemctl reload nginx
SUDO
chmod 0440 /etc/sudoers.d/ai-server-deploy
visudo -cf /etc/sudoers.d/ai-server-deploy >/dev/null

step "ai-server: the ai user, the server key and the nginx variables"
ai-server init

step "The nginx site"
SERVER_NAME="${DOMAIN:-_}"
if [ ! -f "$SITE" ]; then
	cat > "$SITE" <<NGINX
server {
	listen 80;
	listen [::]:80;
	server_name ${SERVER_NAME};
	root ${DEPLOY_PATH}/browser;
	include ${DEPLOY_PATH}/nginx/ai-server.conf;
}
NGINX
elif [ -n "$DOMAIN" ]; then
	sed -i "0,/server_name .*;/s//server_name ${DOMAIN};/" "$SITE"
fi
ln -sf "$SITE" /etc/nginx/sites-enabled/ai-server
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl enable --now nginx
systemctl reload nginx

if [ "$FIREWALL" = 1 ]; then
	step "Firewall: SSH and HTTP(S) only"
	ufw allow OpenSSH >/dev/null
	ufw allow 'Nginx Full' >/dev/null
	ufw --force enable >/dev/null
	ufw status | sed -n '1,8p'
fi

SITE_URL="http://${DOMAIN:-<this server>}"
if [ -n "$DOMAIN" ] && [ -n "$EMAIL" ]; then
	step "HTTPS certificate for ${DOMAIN}"
	if certbot --nginx -d "$DOMAIN" -m "$EMAIL" --agree-tos --non-interactive --redirect; then
		SITE_URL="https://${DOMAIN}"
		echo "Certificates renew on their own (certbot.timer)."
	else
		echo "certbot failed (its message is above): check that ${DOMAIN} points at this server, that ports 80 and 443 are open and that the email is real, then run this script again." >&2
	fi
fi

step "Done"
cat <<DONE
Next:
  1. Add agents:          sudo ai-server add waw-code
  2. Give them a model:   sudo ai-server env waw-code ANTHROPIC_API_KEY=...
  3. Open the site:       ${SITE_URL}
     and sign in with:    sudo ai-server key
  4. Deploys: add the GitHub secrets SSH_HOST, SSH_USER (deploy) and SSH_PRIVATE_KEY to the web app repository.
DONE
