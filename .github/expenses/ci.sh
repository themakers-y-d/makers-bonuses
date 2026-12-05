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
echo "CI OK: steps 0-4 of INSTALL-makers.md, $(uname -s), home: $HOME"
