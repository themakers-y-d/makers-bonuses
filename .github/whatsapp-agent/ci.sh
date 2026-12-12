#!/usr/bin/env bash
# The WhatsApp agent guide for plain Claude Code (whatsapp-agent/INSTALL-claude-code.md), the blocks that run
# on the owner's computer without any account: step 0 (folder + self-check) and the step 5 brain count, verbatim,
# under a home folder with Hebrew letters and a space; then the tests of the server and of the group bridge.
# Everything that needs Flow, Claude, Vercel or a phone is not run here, and the last line says so.
set -uo pipefail
REPO="$(cd "${1:?repo}" && pwd)"; WORK="${2:?work dir}"
G="$REPO/whatsapp-agent/INSTALL-claude-code.md"
PY=python3; command -v python3 >/dev/null 2>&1 || PY=python
fail=0; ok() { echo "ok: $1"; }; bad() { echo "FAIL: $1"; fail=1; }
blk() { "$PY" "$REPO/.github/whatsapp-agent/blocks.py" "$G" "$1"; }

export HOME="$WORK/בית עם רווח"; mkdir -p "$HOME/תיקייה ריקה" "$HOME/תיקייה מלאה"; echo x > "$HOME/תיקייה מלאה/a.txt"
export LANG=en_US.UTF-8

# step 0 in an empty folder: the project is the folder itself
out="$(cd "$HOME/תיקייה ריקה" && bash -c "$(blk 0)" 2>&1)"
echo "$out" | grep -q 'בדיקה עצמית: 4 מתוך 4' && ok "step 0 self-check, empty folder" || bad "step 0 self-check, empty folder: $out"
[ "$(cat "$HOME/.whatsapp-agent")" = "$(cd "$HOME/תיקייה ריקה" && pwd)" ] && ok "empty folder is the project" || bad "project path, empty folder: $(cat "$HOME/.whatsapp-agent")"

# step 0 in a folder with files: the project is a new whatsapp-agent folder inside it
out="$(cd "$HOME/תיקייה מלאה" && bash -c "$(blk 0)" 2>&1)"
echo "$out" | grep -q 'בדיקה עצמית: 4 מתוך 4' && ok "step 0 self-check, folder with files" || bad "step 0, folder with files: $out"
P="$(cat "$HOME/.whatsapp-agent")"
[ "$P" = "$(cd "$HOME/תיקייה מלאה" && pwd)/whatsapp-agent" ] && [ -d "$P/_process" ] && ok "project folder created inside" || bad "project path, folder with files: $P"

# resume: once install-in-progress.md exists, step 0 run again keeps the same project, from the same folder or from any other
echo 'שלב: 5' > "$P/_process/install-in-progress.md"
for from in "$HOME/תיקייה מלאה" "$P" "$HOME/תיקייה ריקה"; do
  out="$(cd "$from" && bash -c "$(blk 0)" 2>&1)"
  [ "$(cat "$HOME/.whatsapp-agent")" = "$P" ] && echo "$out" | grep -q 'התקנה שהתחילה: כן' && ok "resume from $(basename "$from")" || bad "resume from $from: $(cat "$HOME/.whatsapp-agent") / $out"
done

# the opening line reads the project back
out="$(bash -c "$(blk 1)"'; echo "$PROJ"')"
[ "$out" = "$P" ] && ok "opening line" || bad "opening line: $out"

# step 5 brain count: a Hebrew brain under the cap, no curly role headings left
printf 'כלל פתיחה: רק בהודעה הראשונה בשיחה.\nעובדות:\nשיעור ניסיון עולה 50 ש"ח.\n' > "$P/brain.txt"
out="$(bash -c "$(blk 2)" 2>&1)"
echo "$out" | grep -q 'מתחת לתקרה' && echo "$out" | tail -1 | grep -qx '0' && ok "brain count, clean brain" || bad "brain count: $out"
printf '{מכירות} איך מנהלים שיחה\n' >> "$P/brain.txt"
out="$(bash -c "$(blk 2)" 2>&1)"
echo "$out" | tail -1 | grep -qx '1' && ok "brain count catches a role heading left in" || bad "role heading not caught: $out"

# server and group tests
for d in server group; do
  full="$(cd "$REPO/whatsapp-agent/$d" && node --test 2>&1)"
  r="$(echo "$full" | grep -E '^(ℹ|#) (pass|fail)')"
  echo "$r" | grep -Eq '(ℹ|#) fail 0' && ok "$d tests ($(echo "$r" | tr '\n' ' '))" || { bad "$d tests: $r"; echo "$full" | grep -E -A12 '^(not ok|✖)' | head -60; }
done

echo "לא נבדק כאן: הרשמה ל-Flow, סריקת QR, מפתח Claude, Try it, תשובה בוואטסאפ, Vercel, --find-group, launchd ותיקיית ההפעלה של ווינדוס, Full Disk Access."
[ "$fail" = 0 ] && echo "whatsapp-agent ci: עבר" || { echo "whatsapp-agent ci: נכשל"; exit 1; }
