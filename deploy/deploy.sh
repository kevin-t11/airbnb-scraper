#!/usr/bin/env bash
# Installs Bun if missing, installs dependencies, and (re)starts the `airbnb-scraper` systemd service on Ubuntu.
# Settings come only from .env: the first run creates it from .env.example and stops.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUN="$HOME/.bun/bin/bun"
cd "$APP_DIR"

echo "==> packages (curl, unzip, Bun; skipped when installed)"
if ! command -v curl >/dev/null || ! command -v unzip >/dev/null; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl unzip >/dev/null
fi
[ -x "$BUN" ] || curl -fsSL https://bun.sh/install | bash >/dev/null

echo "==> dependencies"
"$BUN" install --frozen-lockfile >/dev/null

if [ ! -f .env ]; then
  cp .env.example .env
  sed -i -E "s/^API_KEY=[^#]*/API_KEY=$(openssl rand -hex 16)   /" .env
  chmod 600 .env
  echo "==> created .env with a generated API_KEY; set PROXY_URL / PROXY_SLOTS, then run this again:"
  echo "    nano $APP_DIR/.env && bash deploy/deploy.sh"
  exit 0
fi

echo "==> service"
sed -e "s|__USER__|$(whoami)|" -e "s|__APP_DIR__|$APP_DIR|" -e "s|__BUN__|$BUN|" deploy/airbnb.service \
  | sudo tee /etc/systemd/system/airbnb-scraper.service >/dev/null
sudo systemctl daemon-reload
sudo systemctl enable -q airbnb-scraper
sudo systemctl restart airbnb-scraper

echo "==> deployed $(git rev-parse --short HEAD)"
echo "    check: bash deploy/check.sh · logs: bash deploy/logs.sh"
