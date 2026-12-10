#!/usr/bin/env bash
# The expenses gift, steps 0 to 4 of expenses/INSTALL-makers.md, run the way Morty runs them: every ```bash block
# of those steps, verbatim, in order, each in a fresh shell (as Claude Code runs them), inside a MAKERS vault that
# sits under a home folder with Hebrew letters and a space. Steps 5 on need the owner's live accounts; they are
# not here. Also runs by hand on a Mac: bash .github/expenses/ci.sh <repo checkout> "<empty folder>"
set -uo pipefail
REPO="$(cd "${1:?repo checkout}" && pwd)"; BASE="${2:?empty folder}"
export HOME="$BASE/בית עם רווח"; V="$HOME/Documents/MAKERS"
mkdir -p "$V/2-makers/morty" "$V/4-learned" "$V/1-me" "$V/3-work/now"
for f in CLAUDE.md 2-makers/morty/morty.md 4-learned/state.md tools.md; do echo "# seed" > "$V/$f"; done
printf '# me\nשם: בעלים בדיקה\n' > "$V/1-me/me.md"
# step 2 clones from GitHub; here the clone comes from this checkout, through git's environment only
# (a bare copy whose HEAD is the commit under test, because CI checks out a detached HEAD)
git -C "$REPO" branch -f ci-under-test HEAD >/dev/null && git clone -q --bare "$REPO" "$BASE/kit.git" && git -C "$BASE/kit.git" symbolic-ref HEAD refs/heads/ci-under-test
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$BASE/kit.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/themakers-y-d/makers-bonuses.git"
B="$BASE/blocks"; mkdir -p "$B"
awk -v out="$B" '
  /^## שלב [0-9]+\./ { split($0, a, " "); step = a[3]; sub(/\./, "", step); next }
  step != "" && step <= 4 && /^```bash/ { n++; f = sprintf("%s/%02d-step%s.sh", out, n, step); inb = 1; next }
  inb && /^```/ { inb = 0; close(f); next }
  inb { print > f }
' "$REPO/expenses/INSTALL-makers.md"
ls "$B"
LOG="$BASE/log.txt"; : > "$LOG"; DEV=""
fail() { echo "CI FAIL: $*"; tail -40 "$LOG"; [ -n "$DEV" ] && kill "$DEV" 2>/dev/null; exit 1; }
for f in "$B"/*.sh; do
  sed -i.bak -e 's/<השם שלו>/בעלים בדיקה/' -e 's/<המייל של Vercel>/ci@example.com/' "$f" && rm -f "$f.bak"
  echo "=== $(basename "$f")" | tee -a "$LOG"
  if grep -q "next dev" "$f"; then
    ( cd "$V" && bash "$f" ) >> "$BASE/dev.txt" 2>&1 & DEV=$!; echo "(background, pid $DEV)" | tee -a "$LOG"; continue
  fi
  ( cd "$V" && bash "$f" ) 2>&1 | tee -a "$LOG"
done
grep -q "^tools.md$\|tools.md" "$LOG" || fail "step 0 did not list the four files"
grep -q "חתימה תקינה" "$LOG" || fail "node download signature"
grep -Eq "^v24\." "$LOG" || fail "portable node v24"
grep -q "הועתק אל" "$LOG" || fail "copy to MAKERS-code"
[ "$(grep -c '^PASS ' "$LOG")" -eq 8 ] || fail "expected 8 PASS lines"
grep -q '^FAIL ' "$LOG" && fail "a test failed"
grep -q "types ok" "$LOG" || fail "tsc"
grep -q "^עולה" "$LOG" || { tail -30 "$BASE/dev.txt"; fail "local preview did not answer"; }
APP="$HOME/Documents/MAKERS-code/expenses"
[ -z "$(git -C "$APP" remote -v)" ] || fail "the owner's code has a remote"
case "$APP" in "$V"/*) fail "code inside the vault";; esac
kill "$DEV" 2>/dev/null; [ -n "${CI:-}" ] && pkill -f "next dev" 2>/dev/null
# The open edition (expenses/INSTALL.md, the /hotzaot page): the bash blocks of its step 0, verbatim, in order,
# each in a fresh shell, ending in the computer's self-test. Its expected line is written in the guide word for word.
S0="$BASE/open-step0"; mkdir -p "$S0"
awk -v out="$S0" '
  /^## שלב 0\./ { s = 1; next }
  /^## שלב 1\./ { s = 0 }
  s && /^```bash/ { n++; f = sprintf("%s/%02d.sh", out, n); inb = 1; next }
  inb && /^```/ { inb = 0; close(f); next }
  inb { print > f }
' "$REPO/expenses/INSTALL.md"
for f in "$S0"/*.sh; do echo "=== open $(basename "$f")" | tee -a "$LOG"; ( cd "$HOME" && bash "$f" ) 2>&1 | tee -a "$LOG" "$S0/log.txt"; done
grep -qx "בדיקה עצמית: 5 מתוך 5" "$S0/log.txt" || fail "open edition step 0 self-test"
# On the Mac, Claude Code's shell is often zsh, where a glob with no match is an error. The folder block of step 0,
# in zsh, on a new install and on an installed app: no glob error, and the right branch.
F2="$(grep -l 'my-expenses-app' "$S0"/*.sh | head -1)"
if [ "$(uname -s)" = Darwin ] && command -v zsh >/dev/null; then
  [ -n "$F2" ] || fail "zsh: the folder block of step 0 (my-expenses-app) was not found"
  mkdir -p "$HOME/expenses-app" && echo '{"name": "hotzaot"}' > "$HOME/expenses-app/package.json"
  Z="$( cd "$HOME" && zsh "$F2" 2>&1 )"; printf '%s\n' "$Z" >> "$LOG"
  case "$Z" in *"no matches found"*) fail "zsh: the step 0 folder block printed a glob error";; esac
  printf '%s\n' "$Z" | grep -q "^התקנה חדשה" || fail "zsh: step 0 folder block, new install"
  echo "# x" > "$HOME/expenses-app/2026-01-01-my-expenses-app.md"
  Z="$( cd "$HOME" && zsh "$F2" 2>&1 )"; printf '%s\n' "$Z" >> "$LOG"
  printf '%s\n' "$Z" | grep -q "^האפליקציה כבר מותקנת" || fail "zsh: step 0 folder block, installed app"
fi
echo "CI OK: steps 0-4 of INSTALL-makers.md and step 0 of INSTALL.md, $(uname -s), home: $HOME"
