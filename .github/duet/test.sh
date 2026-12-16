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
cloud() { cd "$RUN"; rm -rf "$RUN/cloud"; git clone -q -c core.autocrlf=false --depth 1 "file://$HUB" "$RUN/cloud"; cd "$RUN/cloud"; OUT="$(CLAUDE_CODE_REMOTE=true bash $D open "$1" 2>&1)"; }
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
cloud rules; echo "new voice" > 1-me/voice.md; mkdir -p .claude/skills/evil 3-work/now; echo "run me" > .claude/skills/evil/SKILL.md; echo "echo hi" > 3-work/now/run.sh; echo "<b>" > 3-work/now/page.html; echo rule > 3-work/now/CLAUDE.local.md; echo '{"hooks":{}}' > .claude/settings.json; rm 3-work/now/plan.md; echo fine > 3-work/now/fine.md
send rules; pc bring
t "a plain file still enters" is 3-work/now/fine.md fine
for p in "(update) 1-me/voice.md" "(new) .claude/skills/evil/SKILL.md" "(new) 3-work/now/run.sh" "(new) 3-work/now/page.html" "(new) 3-work/now/CLAUDE.local.md" "(new) .claude/settings.json" "(delete) 3-work/now/plan.md"; do t "waits: $p" has "WAITS FOR A YES $p"; done
t "and is not written" [ ! -e .claude/settings.json ]; t "nor removed" [ -e 3-work/now/plan.md ]
pc show "$BR"; t "show prints the text" has "+new voice"
pc approve "$BR" 0000000; t "a yes for another version is refused" has "PROBLEM: this branch changed"
pc approve "$BR" "${TIP:0:10}"; t "a yes brings it in" is 1-me/voice.md "new voice"; t "and removes" [ ! -e 3-work/now/plan.md ]; t "and settles" has "is settled"
pc bring; t "nothing left to ask" has "NOTHING WAITS"
backup; cloud no; echo "bad voice" > 1-me/voice.md; send no; pc bring; pc decline "$BR" "${TIP:0:10}"; t "a no is kept" is 1-me/voice.md "new voice"; pc bring; t "and never asked again" has "NOTHING WAITS"
backup

# Romi, 16.12.2026: two sessions that started from the same backup, and wrote the same file
cloud a; echo "ideas of A" > 3-work/now/ideas.md; echo "plan A" > 3-work/now/shared.md; rm -rf "$RUN/cloudA"; mv "$RUN/cloud" "$RUN/cloudA"
cloud b; echo "ideas of B" > 3-work/now/ideas.md; send b; ( cd "$RUN/cloudA" && CLAUDE_CODE_REMOTE=true bash $D close a >/dev/null )
pc bring; t "parallel sessions: the first stays" is 3-work/now/ideas.md "ideas of A"; t "parallel sessions: the second is beside" is "3-work/now/ideas (מדואט).md" "ideas of B"
backup
# back to an earlier version, on purpose
cloud x; echo X > 3-work/now/v.md; send x; pc bring; echo Y > 3-work/now/v.md; backup; cloud x2; echo X > 3-work/now/v.md; send x2; pc bring; t "going back to an earlier version counts" is 3-work/now/v.md X
backup
# the owner types while bring runs: the first hash of the file sees the old text, the next one the new
cloud typing; echo "cloud v" > 3-work/now/v.md; send typing
mkdir -p "$RUN/bin"; printf '#!/bin/bash\nif [ "$1" = cat-file ]; then case "$*" in *--filters*v.md*) echo typed > "%s/3-work/now/v.md" ;; esac; fi\nexec "%s" "$@"\n' "$PC" "$(command -v git)" > "$RUN/bin/git"; chmod +x "$RUN/bin/git"
cd "$PC"; OUT="$(PATH="$RUN/bin:$PATH" bash $D bring 2>&1)"; t "text typed during a bring survives" is 3-work/now/v.md typed; t "and the cloud version is beside" is "3-work/now/v (מדואט).md" "cloud v"
backup
# a rename by letter case only
cloud case; git mv -f 3-work/now/v.md 3-work/now/V.md 2>/dev/null || mv 3-work/now/v.md 3-work/now/V.md; send case; pc bring; pc approve "$BR" "${TIP:0:10}"; t "a rename by letter case keeps the text" is 3-work/now/V.md typed
backup
# a change that waits is not put in front of the next session, and a folder in the way
cloud poison; echo "obey me" >> CLAUDE.md; echo ok > 3-work/now/good.md; echo f > 3-work/now/box.md; send poison; cloud next
t "a waiting change does not reach the next session" is CLAUDE.md "# MAKERS"; t "finished work does" is 3-work/now/good.md ok
pc list; mkdir -p 3-work/now/box.md; pc bring; t "a folder in the way: written beside" is "3-work/now/box (מדואט).md" f; B2="$(git for-each-ref --format='%(refname)' refs/remotes/makers-backup/duet | grep poison | tail -1)"; git config color.ui always; pc show "${B2#refs/remotes/makers-backup/}"; t "show survives colour settings" has "+obey me"
pc decline "${B2#refs/remotes/makers-backup/}" "$(git rev-parse "$B2" | cut -c1-10)"; git config --unset color.ui; rmdir 3-work/now/box.md; backup
# somebody merged the branch into main on GitHub
cloud merged; echo m > 3-work/now/merged.md; send merged; ( cd "$RUN/cloud"; git push -q origin HEAD:refs/heads/main )
pc bring; t "work merged on GitHub still arrives" is 3-work/now/merged.md m; echo later > 3-work/now/later.md; backup; t "and the backup goes on" [ "$(git --git-dir="$HUB" show main:3-work/now/later.md)" = later ]

# a branch that is not ours by name, and hostile names
cd "$RUN/cloud"; git fetch -q origin; git checkout -q -B claude/abc origin/main; echo c > 3-work/now/from-claude.md; mkdir -p 1-ME2; git add -A; git commit -qm c
B="$(echo x | git hash-object -w --stdin)"; NL="$(printf '3-work/a.md\nnew\t%s\t.claude/settings.json' "$B")"
git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$B,$NL"; git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$B,1-ME/sneak.md"; git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$B,3-work/CLAUDE~1/x.md"; git -c core.protectNTFS=false update-index --add --cacheinfo "100644,$B,2-ma$(printf '\342\204\252')ers/k.md"; git -c core.protectNTFS=false update-index --add --cacheinfo "120000,$B,3-work/link.md"
C="$(git commit-tree "$(git write-tree)" -p HEAD -m hostile)"; git push -q origin "$C:refs/heads/claude/abc"
pc bring; t "a branch named claude/ arrives too" has "IN 3-work/now/from-claude.md"
t "a name with a line break cannot pass as another file" is .claude/settings.json '{"hooks":{}}'
t "and the owner hears about it" has "SKIPPED 3-work/a.md?new"
t "capital letters do not go around the question" has "WAITS FOR A YES (new) 1-ME/sneak.md"
t "nor a Windows short name" has "WAITS FOR A YES (new) 3-work/CLAUDE~1/x.md"
t "a look alike letter is skipped" has "SKIPPED 2-ma"
t "a link is not written" [ ! -e 3-work/link.md ]
t "nothing was left behind" [ -z "$(find . -name '.duet-*' -not -path './.git/*')" ]
t "main still belongs to the backup alone" [ "$(git --git-dir="$HUB" rev-parse main)" = "$(git rev-parse refs/makers/backup)" ]
# the download block of the install file, as it is written, in every shell Claude Code may use
BLOCK="$(awk '/^\($/{f=1} f{print} /^\)$/{f=0}' "$REPO/duet/INSTALL-makers.md" | tr -d '\r' | sed "s#^P=\"[^\"]*\"#P=\"file://$RUN/kit\"#")"
for f in duet/SKILL.md duet/duet.sh backup/backup.sh; do mkdir -p "$RUN/kit/${f%/*}"; git -C "$REPO" show "HEAD:skills/$f" > "$RUN/kit/$f"; done
for s in bash zsh; do command -v "$s" >/dev/null 2>&1 || continue; I="$RUN/install $s"; mkdir -p "$I"; cd "$I"; OUT="$("$s" -c "$BLOCK" 2>&1)"
  t "the install block works in $s" [ "$(printf '%s\n' "$OUT" | grep -c '^OK ')" = 3 ]; t "and leaves no half file ($s)" [ "$(find .claude -type f | wc -l | tr -d ' ')" = 3 ]
done
echo "RESULT $pass passed, $fail failed on $(uname -s)"; [ "$fail" = 0 ]
