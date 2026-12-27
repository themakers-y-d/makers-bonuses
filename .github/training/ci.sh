#!/usr/bin/env bash
# The training gift, steps 0 to 4 of one of its two editions, run the way the agent runs them. EDITION=makers (the
# default) is training/INSTALL-makers.md inside a MAKERS vault; EDITION=open is training/INSTALL.md, plain Claude Code,
# no vault, everything in ~/makers-training. Both share the app and the coach skill. Every ```bash block
# of those steps, verbatim, in order, each in a fresh shell (as Claude Code runs them), under a home folder with
# Hebrew letters and a space. The interview itself is a conversation, so its two files
# (profile.json, recipe.json, a made-up person) come from this folder, and the build command comes from the skill.
# Step 5 needs the owner's live accounts; only its paste block runs here, and only in CI (it writes to the clipboard).
# By hand on a Mac: EDITION=open bash .github/training/ci.sh <repo checkout> "<empty folder>"
set -uo pipefail
REPO="$(cd "${1:?repo checkout}" && pwd)"; BASE="${2:?empty folder}"; mkdir -p "$BASE"; BASE="$(cd "$BASE" && pwd)"
HERE="$REPO/.github/training"
export HOME="$BASE/בית עם רווח"; EDITION="${EDITION:-makers}"
case "$EDITION" in
  makers)
    GUIDE=INSTALL-makers.md; V="$HOME/Documents/MAKERS"; T="$V/3-work/now/training"; APP="$HOME/Documents/MAKERS-code/training"; PASTE=makers-training-paste
    mkdir -p "$V/2-makers/morty" "$V/4-learned" "$V/1-me" "$V/3-work/now"
    for f in CLAUDE.md 2-makers/morty/morty.md 4-learned/state.md tools.md; do echo "# seed" > "$V/$f"; done ;;
  open)  # V is only the folder the owner happened to open Claude Code in
    GUIDE=INSTALL.md; V="$HOME/Documents/עבודה"; T="$HOME/makers-training"; APP="$T/app"; PASTE=training-paste; mkdir -p "$V" ;;
  *) echo "EDITION is makers or open"; exit 2 ;;
esac
# step 1 clones from GitHub; here the clone comes from this checkout, through git's environment only
git -C "$REPO" branch -f ci-under-test HEAD >/dev/null && git clone -q --bare "$REPO" "$BASE/kit.git" && git -C "$BASE/kit.git" symbolic-ref HEAD refs/heads/ci-under-test
export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.file://$BASE/kit.git.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/themakers-y-d/makers-bonuses.git"
B="$BASE/blocks"; mkdir -p "$B"
awk -v out="$B" '
  /^## שלב [0-9]+\./ { split($0, a, " "); step = a[3]; sub(/\./, "", step); next }
  step != "" && step <= 5 && /^```bash/ { n++; f = sprintf("%s/%02d-step%s.sh", out, n, step); inb = 1; next }
  inb && /^```/ { inb = 0; close(f); next }
  inb { print > f }
' "$REPO/training/$GUIDE"
ls "$B"
LOG="$BASE/log.txt"; : > "$LOG"; DEV=""
fail() { echo "CI FAIL: $*"; tail -40 "$LOG"; [ -n "$DEV" ] && kill "$DEV" 2>/dev/null; exit 1; }
SEEDED=""
for f in "$B"/*.sh; do
  sed -i.bak -e 's/<המייל לכניסה>/ci@example.com/' "$f" && rm -f "$f.bak"
  case "$f" in *step5.sh) grep -q "$PASTE" "$f" && [ -n "${CI:-}" ] || continue ;; esac
  if [ -z "$SEEDED" ] && case "$f" in *step3.sh) true ;; *) false ;; esac; then
    cp "$HERE/profile.json" "$HERE/recipe.json" "$T/"; SEEDED=1
    # the skill's own opening lines and build command, twice in one shell: the second time must still find the place
    K="$REPO/skills/training-coach/SKILL.md"
    { grep -m1 -A2 '^VAULT="$(pwd)"' "$K"; grep -m1 'build-plan.mjs" --profile .* --recipe' "$K"; } > "$BASE/once.sh"
    cat "$BASE/once.sh" "$BASE/once.sh" > "$BASE/build.sh"
    echo "=== build (from the skill)" | tee -a "$LOG"; ( cd "$V" && bash "$BASE/build.sh" ) 2>&1 | tee -a "$LOG"
  fi
  echo "=== $(basename "$f")" | tee -a "$LOG"
  if grep -q "next dev" "$f"; then
    ( cd "$V" && exec bash "$f" ) >> "$BASE/dev.txt" 2>&1 & DEV=$!; echo "(background, pid $DEV)" | tee -a "$LOG"; continue
  fi
  ( cd "$V" && bash "$f" ) 2>&1 | tee -a "$LOG"
done
if [ "$EDITION" = makers ]; then grep -q "tools.md" "$LOG" || fail "step 0 did not list the four files"
else grep -q "בדיקה עצמית: 5 מתוך 5" "$LOG" || fail "step 0, the self check"; fi
grep -q "התקנה חדשה" "$LOG" || fail "step 0, new install"
if ! grep -q "^node ok" "$LOG"; then
  grep -q "חתימה תקינה" "$LOG" || fail "node download signature"
fi
grep -Eq "^v24\." "$LOG" || fail "portable node v24"
grep -q "הועתק אל" "$LOG" || fail "the copy of the code"
N="$(ls "$APP"/scripts/*-test.mts | wc -l | tr -d ' ')"
[ "$N" -gt 0 ] && [ "$(grep -c '^PASS ' "$LOG")" -eq "$N" ] || fail "expected $N PASS lines"
grep -q '^FAIL ' "$LOG" && fail "a test failed"
grep -Eq "^[0-9]+ passed" "$LOG" || fail "the plan checker's own tests"
grep -q "types ok" "$LOG" || fail "tsc"
[ "$(grep -c "^PLAN OK" "$LOG")" -eq 2 ] || fail "the program was not built twice in a row"
grep -q "program: first one" "$LOG" || fail "the program was not saved"
grep -q "^עולה" "$LOG" || { tail -30 "$BASE/dev.txt"; fail "local preview did not answer"; }
PAGE="$(curl -s http://localhost:3927/preview)"
printf '%s' "$PAGE" | grep -q "חזרה לכוח\|כל הגוף, א" || fail "the preview does not show the owner's own program"
[ -n "${CI:-}" ] && { grep -q "^בהעתקה" "$LOG" || fail "the paste block did not reach the clipboard"; }
[ -z "$(git -C "$APP" remote -v)" ] || fail "the owner's code has a remote"
case "$APP" in "$V"/*) fail "code inside the vault";; esac
kill "$DEV" 2>/dev/null; [ -n "${CI:-}" ] && pkill -f "next dev" 2>/dev/null
echo "CI OK: steps 0-4 of $GUIDE, $(uname -s), home: $HOME"
