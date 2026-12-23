#!/bin/bash
# Points INSTALL-makers.md at a commit of the skill and at the fingerprints of its files in that commit.
#   bash avatar/build-pins.sh [commit]
set -eu
cd "$(dirname "$0")/.."; C="$(git rev-parse "${1:-HEAD}")"; F=avatar/INSTALL-makers.md; L=""
for f in SKILL.md setup.md avatar.sh; do L="$L $(git show "$C:skills/avatar-video/$f" | shasum -a 256 | cut -d' ' -f1) $f"; done
awk -v c="$C" -v l="$L" '/^C=/{print "C=" c; next} /^\( cd "\$D" && printf/{print "( cd \"$D\" && printf '"'"'%s  %s\\n'"'"'" l " | if command -v shasum >/dev/null 2>&1; then shasum -a 256 -c -; else sha256sum -c -; fi ) && mkdir -p \"$T\" && cp \"$D/SKILL.md\" \"$D/setup.md\" \"$D/avatar.sh\" \"$T/\" && echo \"SKILL IN PLACE\""; next} {print}' "$F" > "$F.new" && mv "$F.new" "$F"
grep -nE '^C=|^\( cd' "$F"
