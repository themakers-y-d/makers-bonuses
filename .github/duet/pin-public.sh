#!/bin/bash
# Writes the commit of the solo skill files and their fingerprints into the public install file.
# Run after committing skills/duet-solo and skills/backup-solo. Placeholders or older pins are replaced alike.
set -eu; cd "$(git rev-parse --show-toplevel)"
bash .github/duet/make-solo.sh --check >/dev/null || { echo "the solo engines are not made from the graduates' ones; run make-solo.sh and commit"; exit 1; }
PIN="$(git log -1 --format=%H -- skills/duet-solo skills/backup-solo)"; F=duet-public/INSTALL-public.md
h() { git show "$PIN:skills/$1" | shasum -a 256 | cut -d' ' -f1; }
sed -i.bak -E "s#(makers-bonuses/)[^/]+(/skills\"; S=)#\1$PIN\2#" "$F"
for f in duet-solo/SKILL.md duet-solo/duet.sh backup-solo/SKILL.md backup-solo/backup.sh backup-solo/exclude-base; do
  sed -i.bak -E "s#^(get $f [^ ]+ ).*#\1$(h "$f")#" "$F"
done; rm -f "$F.bak"
grep -nE "makers-bonuses/[0-9a-f]{40}/|^get " "$F"
