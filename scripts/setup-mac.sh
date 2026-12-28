#!/bin/bash
# Gets a new Mac ready for this repository. Safe to run again.
#
#   bash scripts/setup-mac.sh                       # the app, against cinepixo.com
#   bash scripts/setup-mac.sh --server user@host:port   # and deploying from this Mac
set -euo pipefail
cd "$(dirname "$0")/.."
say() { printf '\n\033[1m%s\033[0m\n' "$1"; }
stop() { printf '\n\033[31m%s\033[0m\n' "$1" >&2; exit 1; }
[ "$(uname)" = Darwin ] || stop "This is for a Mac."

xcodebuild -version > /dev/null 2>&1 || stop "Install Xcode from the App Store, open it once, then run: sudo xcode-select -s /Applications/Xcode.app"
command -v brew > /dev/null || stop "Install Homebrew from https://brew.sh, open a new terminal, and run this again."

say "Tools"
command -v xcodegen > /dev/null || brew install xcodegen
if ! node -e 'process.exit(process.versions.node.split(".")[0] >= 22 ? 0 : 1)' 2> /dev/null; then
  brew install node@22 && brew link --overwrite --force node@22
fi
echo "node $(node -v), $(xcodebuild -version | head -1)"

say "The live server"
curl -fsS -m 15 https://cinepixo.com/api/v1/app/config > /dev/null && echo "cinepixo.com answers this Mac"

if [ "${1:-}" = --server ]; then
  target=${2:-}; [[ "$target" =~ ^([^@:]+)@([^@:]+):([0-9]+)$ ]] || stop "Write it as user@host:port"
  user=${BASH_REMATCH[1]} host=${BASH_REMATCH[2]} port=${BASH_REMATCH[3]}
  say "Signing in to the server from this Mac"
  key=~/.ssh/cinepixo_ed25519
  mkdir -p ~/.ssh && chmod 700 ~/.ssh
  # This Mac gets a key of its own, so that it can be taken away alone if it is lost.
  [ -f "$key" ] || ssh-keygen -t ed25519 -f "$key" -C "cinepixo-mac"
  if ! grep -q '^Host oneday-server$' ~/.ssh/config 2> /dev/null; then
    printf '\nHost oneday-server\n  HostName %s\n  Port %s\n  User %s\n  IdentityFile %s\n  AddKeysToAgent yes\n  UseKeychain yes\n  ServerAliveInterval 30\n' "$host" "$port" "$user" "$key" >> ~/.ssh/config
    chmod 600 ~/.ssh/config
  fi
  ssh -o BatchMode=yes -o ConnectTimeout=10 oneday-server true 2> /dev/null || ssh-copy-id -i "$key.pub" -p "$port" "$user@$host"
  ssh oneday-server 'echo "Signed in. Live now: $(cut -c1-7 ~/cinepixo/.deployed)"'
fi

say "The website's packages, and its tests"
npm ci --no-audit --no-fund
npm run db:generate > /dev/null
npm test

say "The app"
bash apps/ios/setup.sh
