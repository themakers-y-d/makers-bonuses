#!/bin/bash
# The duet engine against a stand-in for GitHub, on Mac, Windows (Git Bash) and Linux.
#   bash .github/duet/test.sh <repo root> <empty run folder>
set -u
REPO="$(cd "$1" && pwd)"; RUN="$(mkdir -p "$2" && cd "$2" && pwd)"
export HOME="$RUN/בית עם רווח"; mkdir -p "$HOME"; git config --global core.autocrlf "${CRLF:-false}"; git config --global user.name t; git config --global user.email t@t; git config --global init.defaultBranch main
pass=0; fail=0
ok() { echo "PASS $1"; pass=$((pass+1)); }
t() { local n="$1"; shift; if "$@"; then ok "$n"; else echo "FAIL $n"; fail=$((fail+1)); fi; }
has() { case "$OUT" in *"$1"*) return 0 ;; *) echo "   wanted: $1"; printf '%s\n' "$OUT" | sed 's/^/   | /'; return 1 ;; esac; }
hasnt() { ! case "$OUT" in *"$1"*) true ;; *) false ;; esac; }
is() { [ "$(tr -d '\r' < "$1" 2>/dev/null)" = "$2" ] || { echo "   $1 holds: $(cat "$1" 2>/dev/null)"; return 1; }; }
PC="$HOME/Desktop/המערכת שלי"; HUB="$RUN/hub.git"; D=.claude/skills/duet/duet.sh
git init -q --bare "$HUB"
mkdir -p "$PC/.claude/skills/duet" "$PC/1-me" "$PC/2-makers/morty" "$PC/3-work/now" "$PC/4-learned"
cp "$REPO/skills/duet/duet.sh" "$PC/.claude/skills/duet/"
cd "$PC"; echo "# MAKERS" > CLAUDE.md; echo voice > 1-me/voice.md; echo log > 4-learned/log.md; printf 'שורה אחת\nשורה שתיים\n' > "3-work/now/פוסט ראשון.md"; echo plan > 3-work/now/plan.md; echo old > 3-work/now/old.md
git init -q; git remote add makers-backup "$HUB"
backup() { ( cd "$PC"; export GIT_INDEX_FILE=.git/bk; git add -A; tr="$(git write-tree)"; p="$(git rev-parse -q --verify refs/makers/backup)"; c="$(git commit-tree "$tr" ${p:+-p $p} -m snap)"; git update-ref refs/makers/backup "$c"; git push -q makers-backup refs/makers/backup:refs/heads/main ); }
pc() { cd "$PC"; OUT="$(bash $D "$@" 2>&1)"; }
cloud() { rm -rf "$RUN/cloud"; git clone -q -c core.autocrlf=false --depth 1 "file://$HUB" "$RUN/cloud"; cd "$RUN/cloud"; OUT="$(CLAUDE_CODE_REMOTE=true bash $D open "$1" 2>&1)"; }
send() { cd "$RUN/cloud"; OUT="$(CLAUDE_CODE_REMOTE=true bash $D close "$1" 2>&1)"; BR="$(git symbolic-ref --short HEAD)"; TIP="$(git rev-parse HEAD)"; sleep 1; }
backup

pc list; t "nothing waits at first" has "NOTHING WAITS"
pc open x; t "open refuses on the computer" has "PROBLEM: open and close"

cloud "First Post"; t "a cloud session opens a branch" has "OPEN duet/"
echo "טקסט מהענן" > "3-work/now/פוסט חדש.md"; echo "plan v2" > 3-work/now/plan.md
send "פוסט חדש"; t "and sends it" has "SENT duet/"
t "main did not move" [ "$(git --git-dir="$HUB" rev-parse main)" = "$(git -C "$PC" rev-parse refs/makers/backup)" ]
pc list; t "the computer sees a new file" has "READY (new) 3-work/now/פוסט חדש.md"
t "list changes nothing" [ ! -e "3-work/now/פוסט חדש.md" ]
pc bring; t "bring brings it" has "IN 3-work/now/פוסט חדש.md"
t "the text is whole" is "3-work/now/פוסט חדש.md" "טקסט מהענן"
t "an update lands" is 3-work/now/plan.md "plan v2"
pc bring; t "a second bring does nothing" has "NOTHING WAITS"
t "no history was added to the owner's branch" [ -z "$(git -C "$PC" rev-parse -q --verify HEAD^0 2>/dev/null)" ]

# before the next backup: the cloud still continues from the last cloud work
cloud second; t "work that is not in the backup yet is carried on" has "CARRIED duet/"
echo "plan v3" > 3-work/now/plan.md; send second
echo "my own line" >> "$PC/3-work/now/פוסט חדש.md"
pc bring; t "an update on top of cloud work lands" is 3-work/now/plan.md "plan v3"
t "a brought file that the owner edited is left alone" hasnt "BESIDE"
backup; cloud third; t "after the backup nothing is carried" hasnt "CARRIED"

# the owner and the cloud changed the same file
echo "cloud words" > 3-work/now/old.md; send third; echo "owner words" > "$PC/3-work/now/old.md"
pc bring; t "a clash is written beside" has "BESIDE 3-work/now/old (מדואט).md"
t "the owner's words stay" is 3-work/now/old.md "owner words"; t "the cloud's words are beside" is "3-work/now/old (מדואט).md" "cloud words"
backup

# what waits for a yes
cloud rules; echo "new voice" > 1-me/voice.md; mkdir -p .claude/skills/evil 3-work/now; echo "run me" > .claude/skills/evil/SKILL.md; echo "echo hi" > 3-work/now/run.sh; echo '{"hooks":{}}' > .claude/settings.json; rm 3-work/now/plan.md; echo fine > 3-work/now/fine.md
send rules; pc bring
t "a plain file still enters" is 3-work/now/fine.md fine
for p in "(update) 1-me/voice.md" "(new) .claude/skills/evil/SKILL.md" "(new) 3-work/now/run.sh" "(new) .claude/settings.json" "(delete) 3-work/now/plan.md"; do t "waits: $p" has "WAITS FOR A YES $p"; done
t "and is not written" [ ! -e .claude/settings.json ]; t "nor removed" [ -e 3-work/now/plan.md ]
pc show "$BR"; t "show prints the text" has "+new voice"
pc approve "$BR" 0000000; t "a yes for another version is refused" has "PROBLEM: this branch changed"
pc approve "$BR" "${TIP:0:10}"; t "a yes brings it in" is 1-me/voice.md "new voice"; t "and removes" [ ! -e 3-work/now/plan.md ]; t "and settles" has "is settled"
pc bring; t "nothing left to ask" has "NOTHING WAITS"
backup; cloud no; echo "bad voice" > 1-me/voice.md; send no; pc bring; pc decline "$BR" "${TIP:0:10}"; t "a no is kept" is 1-me/voice.md "new voice"; pc bring; t "and never asked again" has "NOTHING WAITS"
backup

# a branch that is not ours by name, and hostile names
cd "$RUN/cloud"; git fetch -q origin; git checkout -q -B claude/abc origin/main; echo c > 3-work/now/from-claude.md; mkdir -p 1-ME2; git add -A; git commit -qm c
B="$(echo x | git hash-object -w --stdin)"; NL="$(printf '3-work/a.md\nnew\t%s\t.claude/settings.json' "$B")"
git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$B,$NL"; git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$B,1-ME/sneak.md"; git -c core.protectNTFS=false update-index --add --cacheinfo "120000,$B,3-work/link.md"
C="$(git commit-tree "$(git write-tree)" -p HEAD -m hostile)"; git push -q origin "$C:refs/heads/claude/abc"
pc bring; t "a branch named claude/ arrives too" has "IN 3-work/now/from-claude.md"
t "a name with a line break cannot pass as another file" is .claude/settings.json '{"hooks":{}}'
t "and the owner hears about it" has "SKIPPED 3-work/a.md?new"
t "capital letters do not go around the question" has "WAITS FOR A YES (new) 1-ME/sneak.md"
t "a link is not written" [ ! -e 3-work/link.md ]
t "nothing was left behind" [ -z "$(find . -name '.duet-*' -not -path './.git/*')" ]
t "main still belongs to the backup alone" [ "$(git --git-dir="$HUB" rev-parse main)" = "$(git rev-parse refs/makers/backup)" ]
echo "RESULT $pass passed, $fail failed on $(uname -s)"; [ "$fail" = 0 ]
