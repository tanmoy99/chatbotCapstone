#!/usr/bin/env bash
#
# Deploy the latest code from GitHub (branch main) to the VPS.
# Touches only the chatbot: IIM's other sites, nginx and Docker
# are left alone.
#
# Usage (as root):  bash /opt/iim-chatbot/deploy/update.sh
#
# Live knowledge, enquiries, settings and ratings live in
# /var/lib/iim-chatbot, outside the git folder, so an update never
# touches them. If the new version fails its checks or does not
# start, the previous version is put back automatically.

set -Eeuo pipefail

APP_USER="iimbot"
APP_DIR="/opt/iim-chatbot"
LIVE_KB="/var/lib/iim-chatbot/knowledge-base.json"

# Run a command as the app user, with its own Node.js and pm2
# (installed with nvm on IIM's server; system-wide elsewhere).
# The folder and command are passed as arguments, not pasted into a
# string ("sudo -i" re-quotes commands and breaks "$variables").
# Standard input is closed so no step can wait for input.
as_app() {
  sudo -u "$APP_USER" -H bash -c '
    if [ -s "$HOME/.nvm/nvm.sh" ]; then . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1; fi
    cd "$1" && eval "$2"' as_app "$APP_DIR" "$1" </dev/null
}

health() {
  for attempt in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:3100/api/health; then
      echo
      return 0
    fi
    sleep 1
  done
  return 1
}

# Everything runs inside main(), so bash has read the whole script
# before "git pull" replaces this file with a newer version.
main() {
  if [[ $EUID -ne 0 ]]; then
    echo "Run as root: bash $APP_DIR/deploy/update.sh" >&2
    exit 1
  fi

  PREVIOUS="$(as_app 'git rev-parse HEAD')"
  echo "==> Current version: $(as_app 'git log --oneline -1')"

  rollback() {
    echo
    echo "!!! Update failed. Putting back the previous version ($PREVIOUS)."
    as_app "git checkout -q main && git reset -q --hard $PREVIOUS && npm ci --omit=dev && pm2 reload iim-chatbot" || true
    health >/dev/null && echo "Previous version is running again." \
      || echo "The previous version did not answer either. Check: pm2 logs iim-chatbot"
    exit 1
  }

  echo "==> Fetching code"
  as_app "git checkout -q main && git pull --ff-only"

  if [[ "$(as_app 'git rev-parse HEAD')" == "$PREVIOUS" ]]; then
    echo "Already up to date. Nothing to do."
    exit 0
  fi

  trap rollback ERR

  echo "==> Installing dependencies"
  as_app "npm ci --omit=dev"

  echo "==> Checking the knowledge base and syntax"
  as_app "node scripts/validate-kb.js"
  # The live copy (admin edits) is checked too, but only warns: the app
  # still runs, and affected questions fall back to the AI model.
  if [[ -f "$LIVE_KB" ]]; then
    as_app "node scripts/validate-kb.js '$LIVE_KB'" \
      || echo "WARNING: the live knowledge base has problems (see above). Fix them in /admin/."
  fi
  as_app "for file in *.js; do node --check \"\$file\"; done"

  echo "==> Reloading the chatbot (answers in progress are allowed to finish)"
  as_app "pm2 reload iim-chatbot"

  if ! health; then
    echo "The new version did not answer its health check. Recent logs:"
    as_app "pm2 logs iim-chatbot --lines 30 --nostream" || true
    false
  fi

  trap - ERR
  as_app "pm2 save --force >/dev/null"
  echo "Update complete: $(as_app 'git log --oneline -1')"
}

main "$@"
exit
