#!/usr/bin/env bash
# The dashboard gift, the blocks of dashboard/INSTALL-makers.md that run on the owner's own computer (steps 0, 3,
# 4 fallback, 5 clipboard, 7 key loading), verbatim, each in a fresh shell, under a home folder with Hebrew letters
# and a space, with the kit dragged into 3-work/in inside a folder in a folder of the same name (a Windows unzip).
# Every bash block runs as written (Git Bash on Windows, bash on the Mac). On Windows every PowerShell block also
# runs as written, in Windows PowerShell 5.1 and in PowerShell 7, in a second clean home. Steps that need the
# owner's live Supabase or Vercel account are listed at the end as not covered.
# By hand on a Mac: bash .github/dashboard/ci.sh <repo checkout> "<empty folder>"
set -uo pipefail
REPO="$(cd "${1:?repo checkout}" && pwd)"; BASE="${2:?empty folder}"; mkdir -p "$BASE"
G="$REPO/dashboard/INSTALL-makers.md"; OS="$(uname -s)"
FAKE="sb_secret_ci0000000000000000000000000000ci"
B="$BASE/blocks"; mkdir -p "$B"
# every fenced bash and powershell block, named by its line in the guide
awk -v out="$B" '
  /^```(bash|powershell)$/ { lang = substr($0, 4); f = sprintf("%s/%04d.%s", out, NR, lang == "bash" ? "sh" : "ps1"); inb = 1; next }
  inb && /^```/ { inb = 0; close(f); next }
  inb { print > f }
' "$G"
blk() { grep -l -- "$2" "$B"/*."$1" | head -1; }   # the block of a language that holds a fixed string
FAILS=0; LOG="$BASE/log.txt"; : > "$LOG"
ok()   { echo "PASS $*" | tee -a "$LOG"; }
bad()  { echo "FAIL $*" | tee -a "$LOG"; FAILS=$((FAILS+1)); }
seed() { # a MAKERS vault in a fresh home, the kit dragged into 3-work/in the way a Windows unzip leaves it
  local H="$1"; V="$H/Documents/MAKERS"
  mkdir -p "$V/1-me" "$V/2-makers/morty" "$V/3-work/now" "$V/4-learned"
  local K="$V/3-work/in/makers-dashboard-kit/makers-dashboard-kit"; mkdir -p "$K"
  cp -R "$REPO/dashboard/." "$K/"
}
clip_get() { case "$OS" in Darwin) pbpaste ;; *) powershell.exe -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw" | tr -d '\r' ;; esac; }

PY="python3"; [ "$OS" = Darwin ] || PY=python
standin() { rm -f "$BASE/port"; "$PY" "$REPO/.github/dashboard/stand-in.py" "$FAKE" "$BASE/port" & SRV=$!
            for _ in $(seq 50); do [ -s "$BASE/port" ] && break; sleep 0.2; done; URL="http://127.0.0.1:$(cat "$BASE/port")"; }
rows() { printf '%s' '[{"owner_id":"00000000-0000-0000-0000-000000000001","date":"2026-09-01","type":"lead","source":"אינסטגרם","name":"רונית","amount":0,"status":"חדש"},{"owner_id":"00000000-0000-0000-0000-000000000001","date":"2026-09-03","type":"sale","source":"המלצה","name":"דנה","amount":1200,"status":"נסגר"}]' > "$HOME/makers-dashboard/import.json"; }
sub() { local t; t="$(cat "$1")"; printf '%s\n' "${t//"$2"/"$3"}" > "$4"; }   # literal, so a Windows path keeps its backslashes
url() { sub "$1" "<כתובת הפרויקט>" "$URL" "$2"; }
same() { cmp -s <(sed -e :a -e '/^\n*$/{$d;N;ba' -e '}' "$1") <(sed -e :a -e '/^\n*$/{$d;N;ba' -e '}' "$2"); }   # equal, trailing blank lines aside
nonl() { printf 'SUPABASE_SECRET_KEY=%s' "$2" | cmp -s - "$1"; }   # byte for byte, so a trailing newline fails
clip_set() { case "$OS" in Darwin) printf '%s' "$1" | pbcopy ;; *) powershell.exe -NoProfile -Command "Set-Clipboard -Value '$1'" ;; esac
             [ "$(clip_get)" = "$1" ] || bad "the clipboard of this machine did not take a value, so the clipboard checks below mean nothing"; }
trap '[ -n "${SRV:-}" ] && kill "$SRV" 2>/dev/null' EXIT

# ---------- bash, as Claude Code runs it (Git Bash on Windows) ----------
export HOME="$BASE/bash/בית עם רווח"; seed "$HOME"
[ "$OS" = Darwin ] || export USERPROFILE="$(cygpath -w "$HOME")"   # in Git Bash HOME and USERPROFILE are one folder
run() { ( cd "$V" && bash "$1" ) 2>&1; }
F=$(blk sh 'vibecoder'); O=$(run "$F"); [ "$O" = "מצב: בלי ווייבקודר" ] && ok "bash step 0 mode line" || bad "bash step 0 mode line: $O"
SC=$(blk sh 'בדיקה עצמית'); O=$(run "$SC"); [ "$O" = "בדיקה עצמית: 5 מתוך 5" ] && ok "bash step 0 self-check, kit in 3-work/in" || bad "bash step 0 self-check, kit in 3-work/in: $O"
F=$(grep -lx 'find 3-work/in -maxdepth 3 -name INSTALL-makers.md' "$B"/*.sh | head -1); O=$(run "$F")
case "$O" in */makers-dashboard-kit/makers-dashboard-kit/INSTALL-makers.md) ok "bash step 0 find, folder in a folder";; *) bad "bash step 0 find: $O";; esac
KD="$(dirname "$O")"
F=$(blk sh 'mv "<'); sub "$F" "<התיקייה שמצאת>" "$KD" "$BASE/mv.sh"; run "$BASE/mv.sh" >/dev/null
[ -s "$HOME/makers-dashboard/INSTALL-makers.md" ] && [ ! -e "$V/$KD/INSTALL-makers.md" ] && ok "bash step 0 move to ~/makers-dashboard" || bad "bash step 0 move"
O=$(run "$BASE/mv.sh"); [ -z "$O" ] && ok "bash step 0 move again is a no-op" || bad "bash step 0 move again: $O"
O=$(run "$SC"); [ "$O" = "בדיקה עצמית: 5 מתוך 5" ] && ok "bash step 0 self-check, kit in ~/makers-dashboard" || bad "bash self-check after the move: $O"
KF="$HOME/.config/makers-dashboard/supabase.env"
F=$(blk sh "printf 'SUPABASE_SECRET_KEY=' >"); run "$F" >/dev/null
nonl "$KF" "" && ok "bash step 3 key file starts the line, no newline" || bad "bash step 3 key file: $(cat "$KF" 2>&1)"
printf 'SUPABASE_SECRET_KEY=%s' "$FAKE" > "$KF"; run "$F" >/dev/null
nonl "$KF" "$FAKE" && ok "bash step 3 again keeps a pasted key" || bad "bash step 3 again overwrote the key"
: > "$KF"; clip_set "$FAKE"
F=$(blk sh 'pbpaste'); O=$(run "$F")
nonl "$KF" "$FAKE" && ok "bash step 4 key from the clipboard" || bad "bash step 4 key from the clipboard ($OS): ${O:-file holds $(wc -c < "$KF") bytes}"
F=$(blk sh "grep -c '^SUPABASE_SECRET_KEY="); O=$(run "$F"); [ "$O" = 1 ] && ok "bash step 4 the key check prints 1" || bad "bash step 4 key check: $O"
F=$(blk sh 'Set-Clipboard'); run "$F" >/dev/null; clip_get > "$BASE/clip.sql"
same "$BASE/clip.sql" "$HOME/makers-dashboard/db/schema.sql" && ok "bash step 5 schema on the clipboard, Hebrew intact" || bad "bash step 5 schema clipboard differs ($(wc -c < "$BASE/clip.sql") vs $(wc -c < "$HOME/makers-dashboard/db/schema.sql") bytes)"
if [ "$OS" = Darwin ]; then  # the same clipboard block in a shell with no locale, as Claude Code may start one
  printf 'x' | pbcopy; ( cd "$V" && env -u LANG -u LC_ALL -u LC_CTYPE bash "$F" ); clip_get > "$BASE/clip.sql"
  same "$BASE/clip.sql" "$HOME/makers-dashboard/db/schema.sql" && ok "bash step 5 schema clipboard, no locale set" || bad "bash step 5 schema clipboard, no locale set"
fi
standin; rows
url "$(blk sh 'rest/v1/entries" \\')" "$BASE/w.sh"; O=$(run "$BASE/w.sh"); [ "$O" = 201 ] && ok "bash step 7 write returns 201" || bad "bash step 7 write: $O"
url "$(blk sh 'order=date.desc')" "$BASE/r.sh"; O=$(run "$BASE/r.sh")
case "$O" in *דנה*רונית*) ok "bash step 7 read back, both rows, Hebrew intact";; *) bad "bash step 7 read back: $O";; esac
kill "$SRV" 2>/dev/null; SRV=""

# ---------- PowerShell, as written, Windows only ----------
if [ "$OS" != Darwin ]; then
  for PS in powershell.exe pwsh.exe; do
    command -v "$PS" >/dev/null || { bad "$PS not on this machine"; continue; }
    export HOME="$BASE/$PS/בית עם רווח"; seed "$HOME"; export USERPROFILE="$(cygpath -w "$HOME")"
    # the block text goes in as one command, exactly as written; nothing is added before it, so a block that
    # prints Hebrew without the guide's own UTF-8 output line fails here as it would garble for the owner
    prun() { cat "$1" | iconv -f UTF-8 -t UTF-16LE | base64 -w0 > "$BASE/enc"
             # stdout is what the block prints; stderr is kept apart, because 5.1 writes its progress records there as
             # CLIXML when output is redirected, and only a real error record from it is shown
             ( cd "$V" && "$PS" -NoProfile -NonInteractive -EncodedCommand "$(cat "$BASE/enc")" ) 2> "$BASE/ps.err" | tr -d '\r'
             grep -q 'S="Error"\|^[^#<].*' "$BASE/ps.err" && { echo "[stderr of $(basename "$1")]" >> "$LOG"; head -c 600 "$BASE/ps.err" >> "$LOG"; echo >> "$LOG"; }; return 0; }
    O=$(printf '[Console]::OutputEncoding=[Text.Encoding]::UTF8\n$HOME' > "$BASE/h.ps1"; prun "$BASE/h.ps1"); [ "$O" = "$USERPROFILE" ] || { bad "$PS: \$HOME is $O, not the test home"; continue; }
    F=$(blk ps1 'vibecoder'); O=$(prun "$F"); [ "$O" = "מצב: בלי ווייבקודר" ] && ok "$PS step 0 mode line" || bad "$PS step 0 mode line: $O"
    PSC=$(blk ps1 'בדיקה עצמית'); O=$(prun "$PSC"); [ "$O" = "בדיקה עצמית: 5 מתוך 5" ] && ok "$PS step 0 self-check, kit in 3-work\\in" || bad "$PS step 0 self-check: $O"
    F=$(blk ps1 'ExpandProperty DirectoryName'); O=$(prun "$F")
    case "$O" in *\\makers-dashboard-kit\\makers-dashboard-kit) ok "$PS step 0 find, folder in a folder";; *) bad "$PS step 0 find: $O";; esac
    F=$(blk ps1 'Move-Item "<'); sub "$F" "<התיקייה שמצאת>" "$O" "$BASE/mv.ps1"; prun "$BASE/mv.ps1" >/dev/null
    [ -s "$HOME/makers-dashboard/INSTALL-makers.md" ] && ok "$PS step 0 move" || bad "$PS step 0 move"
    O=$(prun "$PSC"); [ "$O" = "בדיקה עצמית: 5 מתוך 5" ] && ok "$PS step 0 self-check, kit in ~\\makers-dashboard" || bad "$PS self-check after the move: $O"
    KF="$HOME/.config/makers-dashboard/supabase.env"
    F=$(blk ps1 "'SUPABASE_SECRET_KEY='"); prun "$F" >/dev/null
    nonl "$KF" "" && ok "$PS step 3 key file starts the line, no newline" || bad "$PS step 3 key file: $(od -c "$KF" 2>&1 | head -2)"
    printf 'SUPABASE_SECRET_KEY=%s' "$FAKE" > "$KF"; prun "$F" >/dev/null
    nonl "$KF" "$FAKE" && ok "$PS step 3 again keeps a pasted key" || bad "$PS step 3 again overwrote the key"
    : > "$KF"; clip_set "$FAKE"; F=$(blk ps1 'Get-Clipboard'); prun "$F" >/dev/null
    nonl "$KF" "$FAKE" && ok "$PS step 4 key from the clipboard" || bad "$PS step 4 key from the clipboard: $(od -c "$KF" | head -2)"
    F=$(blk ps1 "Select-String"); O=$(prun "$F"); [ "$O" = 1 ] && ok "$PS step 4 the key check prints 1" || bad "$PS step 4 key check: $O"
    grep -o 'ב-PowerShell: `Get-Content -Raw -Encoding UTF8 [^`]*`' "$G" | sed 's/^ב-PowerShell: `//; s/`$//' > "$BASE/clip.ps1"
    [ -s "$BASE/clip.ps1" ] || bad "$PS step 5: the inline PowerShell clipboard line was not found"
    prun "$BASE/clip.ps1" >/dev/null; clip_get > "$BASE/clip.sql"
    same "$BASE/clip.sql" "$HOME/makers-dashboard/db/schema.sql" && ok "$PS step 5 schema on the clipboard, Hebrew intact" || bad "$PS step 5 schema clipboard differs"
    standin; rows
    url "$(blk ps1 'rest/v1/entries" -H')" "$BASE/w.ps1"; O=$(prun "$BASE/w.ps1"); [ "$O" = 201 ] && ok "$PS step 7 write returns 201" || bad "$PS step 7 write: $O"
    url "$(blk ps1 'order=date.desc')" "$BASE/r.ps1"; O=$(prun "$BASE/r.ps1")
    case "$O" in *דנה*רונית*) ok "$PS step 7 read back, both rows, Hebrew intact";; *) bad "$PS step 7 read back: $O";; esac
    kill "$SRV" 2>/dev/null; SRV=""
  done
fi

echo "לא נבדק כאן: ההרשמות ל-Supabase ול-Vercel והמסכים שלהן, ההדבקה בעורך ה-SQL ושער האבטחה (שלב 5), הכתיבה והקריאה מול פרויקט Supabase אמיתי (שלב 7 נבדק כאן מול שרת מדומה שבודק רק מה הפקודות שולחות), npx vercel והפריסה (שלב 9), הכניסה במייל (שלב 10), וכל מה שהמתקין אומר בעל פה."
[ "$FAILS" = 0 ] && { echo "CI OK: $(grep -c '^PASS ' "$LOG") checks, $OS, home: $HOME"; exit 0; } || { echo "CI FAIL: $FAILS of $(( $(grep -c '^PASS ' "$LOG") + FAILS ))"; exit 1; }
