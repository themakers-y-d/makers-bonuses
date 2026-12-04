#!/bin/bash
# The 05.12.2026 skill-defect fixes, run the way an owner's agent runs them, in a folder with Hebrew letters and a space.
#   agent-map: the zip that ships on themakers.co.il/map (sha256 from install.txt), extracted with python -m zipfile,
#              build_map.py --help, a map from a sample map.json, then the browser checks in check.cjs
#   inline-editor: the zip that ships on themakers.co.il/editor, add_editor.py on a sample landing page, then edit,
#              export and check the exported file is the page without any editor residue,
#              and that the exported page given the editor again gets its own storage key
# Usage: bash ci/skill-defects/run.sh "<empty work folder>"     Also runs by hand on a Mac.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
W="$1/עבודה של דנה"; mkdir -p "$W"
LOG="$PWD/audit-logs"; mkdir -p "$LOG"; R="$LOG/results.md"; echo "| step | result |" > "$R"; echo "|---|---|" >> "$R"
row(){ echo "| $1 | $2 |" >> "$R"; echo "[$2] $1"; }
PY=python3; command -v python3 >/dev/null 2>&1 && python3 -c 'import sys' 2>/dev/null || PY=python
$PY --version
if command -v shasum >/dev/null 2>&1; then SHA(){ shasum -a 256 "$1" | cut -d' ' -f1; }; else SHA(){ sha256sum "$1" | cut -d' ' -f1; }; fi

# ---- agent-map
want=$(grep -oE '[0-9a-f]{64}' "$HERE/install.txt" | head -1); got=$(SHA "$HERE/agent-map.zip")
[ "$want" = "$got" ] && row "map: zip sha256 matches install.txt" PASS || row "map: zip sha256 $got, install.txt says $want" FAIL
S="$W/skills"; mkdir -p "$S"
$PY -m zipfile -e "$HERE/agent-map.zip" "$S" && row "map: extract" PASS || row "map: extract" FAIL
$PY "$S/agent-map/scripts/build_map.py" --help >/dev/null && row "map: build_map.py --help" PASS || row "map: build_map.py --help" FAIL
cp "$HERE/map.json" "$W/map.json"
if $PY "$S/agent-map/scripts/build_map.py" "$W/map.json" --out "$W/המפה" > "$LOG/build_map.json"; then row "map: build from map.json" PASS; else row "map: build from map.json" FAIL; cat "$LOG/build_map.json"; fi
if [ -f "$W/המפה/my-agent-map.html" ]; then
  node "$HERE/check.cjs" map "$W/המפה/my-agent-map.html" | tee "$LOG/map-checks.txt"
  while read -r st name; do row "$name" "$st"; done < <(sed -E 's/^(PASS|FAIL) (.*)$/\1 \2/' "$LOG/map-checks.txt")
  cp "$W/המפה/capture.png" "$LOG/map-capture.png" 2>/dev/null
fi

# ---- inline-editor
$PY -m zipfile -e "$HERE/inline-editor.zip" "$S" && row "editor: extract" PASS || row "editor: extract" FAIL
mkdir -p "$W/landing" && cp "$HERE/editor-landing.html" "$W/landing/index.html"
$PY "$S/inline-editor/tools/add_editor.py" "$W/landing/index.html" && row "editor: add_editor.py" PASS || row "editor: add_editor.py" FAIL
if [ -f "$W/landing/index-editable.html" ]; then
  node "$HERE/check.cjs" editor "$W/landing/index-editable.html" "$LOG" | tee "$LOG/editor-checks.txt"
  while read -r st name; do row "$name" "$st"; done < <(sed -E 's/^(PASS|FAIL) (.*)$/\1 \2/' "$LOG/editor-checks.txt")
  if [ -f "$LOG/exported-index.html" ]; then
    mkdir -p "$W/again" && cp "$LOG/exported-index.html" "$W/again/index.html"
    $PY "$S/inline-editor/tools/add_editor.py" "$W/again/index.html" && row "editor: the exported page takes the editor again" PASS || row "editor: the exported page takes the editor again" FAIL
    k1=$(grep -o "EDITOR_STORAGE_KEY = '[^']*'" "$W/landing/index-editable.html"); k2=$(grep -o "EDITOR_STORAGE_KEY = '[^']*'" "$W/again/index-editable.html" 2>/dev/null)
    [ -n "$k2" ] && [ "$k1" != "$k2" ] && row "editor: the page given the editor again starts clean (own storage key)" PASS || row "editor: storage key reused on the re-edited page ($k1 / $k2)" FAIL
  fi
fi
cat "$R"
! grep -q '| FAIL |' "$R"
