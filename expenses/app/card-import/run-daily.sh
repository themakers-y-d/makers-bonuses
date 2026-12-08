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
# Isracard first, when its login is stored (an owner with only other cards has none).
rc=0
if security find-generic-password -s hotzaot-isracard -a owner >/dev/null 2>&1; then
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
fi

# Then every other connection (providers.mjs due): the other cards first, then the
# banks, each only after its first successful run with a window (its ready file).
# One attempt each, never a retry: a few failed logins lock the online account. If a
# site asks for a code again, this fails and the log says so; run
# connect.mjs --provider <id> --show-browser.
orc=0
# If the list itself fails, say so and fail the morning: an empty list would look like a quiet success.
if ! DUE="$(node providers.mjs due 2>>"$LOG")"; then echo "providers.mjs due failed: no connection ran" >> "$LOG"; orc=1; DUE=""; fi
for id in $DUE; do
  echo "=== $id $(date '+%F %T')" >> "$LOG"
  node connect.mjs --provider "$id" --months 2 --post >> "$LOG" 2>&1; r=$?
  if [ "$id" = hapoalim ]; then okf="$HOME/Library/Logs/hotzaot-bank-sync.last-success"; else okf="$HOME/Library/Logs/hotzaot-$id-sync.last-success"; fi
  if [ "$r" -eq 0 ]; then date '+%F %T' > "$okf"; elif [ "$orc" -eq 0 ]; then orc=$r; fi
done
[ "$rc" -ne 0 ] && exit "$rc"
exit "$orc"
