#!/usr/bin/env bash
# run-daily.sh — what the 07:00 LaunchAgent runs. Writes a log and, on success,
# a last-success file the agent can read: ~/Library/Logs/hotzaot-card-sync.log
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
LOG="$HOME/Library/Logs/hotzaot-card-sync.log"
OK="$HOME/Library/Logs/hotzaot-card-sync.last-success"
# A private Node from an install (MAKERS: ~/.makers-node); launchd starts with a bare PATH.
export PATH="$HOME/.makers-node/bin:$HOME/.expenses-node/bin:/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
mkdir -p "$(dirname "$LOG")"
cd "$HERE" || exit 1
run() { echo "=== $(date '+%F %T')" >> "$LOG"; OUT="$(node import.mjs --months 2 --post 2>&1)"; rc=$?; echo "$OUT" >> "$LOG"; }
run
# The one exception to "never retry": Isracard's bot wall refusing the LOGIN PAGE
# itself (HTTP 403), before any password was sent. In the system this came from
# it happened on 5 of 13 mornings and always healed by itself. One more try an
# hour later; anything else (a wrong password, an SMS code) is never retried.
if [ "$rc" -eq 2 ] && printf '%s' "$OUT" | grep -q "status code: 403"; then
  echo "bot wall (403 on the login page), one more try in an hour" >> "$LOG"
  sleep 3600
  run
fi
[ "$rc" -eq 0 ] && date '+%F %T' > "$OK"
exit "$rc"
