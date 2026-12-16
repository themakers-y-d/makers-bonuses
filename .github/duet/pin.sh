#!/bin/bash
# Writes the commit of the skill files and their fingerprints into the install file.
# Run after committing skills/duet and skills/backup. Placeholders or older pins are replaced alike.
set -eu; cd "$(git rev-parse --show-toplevel)"
PIN="$(git log -1 --format=%H -- skills/duet skills/backup)"; F=duet/INSTALL-makers.md
h() { git show "$PIN:skills/$1" | shasum -a 256 | cut -d' ' -f1; }
sed -i.bak -E "s#(makers-bonuses/)[^/]+(/skills\"; S=)#\1$PIN\2#; s#^(get duet/SKILL.md ).*#\1$(h duet/SKILL.md)#; s#^(get duet/duet.sh ).*#\1$(h duet/duet.sh)#; s#^(get backup/backup.sh ).*#\1$(h backup/backup.sh)#; s#^(get backup/SKILL.md ).*#\1$(h backup/SKILL.md)#" "$F"; rm -f "$F.bak"
grep -nE "makers-bonuses/[0-9a-f]{40}/|^get " "$F"
