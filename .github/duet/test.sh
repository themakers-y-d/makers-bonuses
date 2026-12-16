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
is_n() { [ "$1" = "$2" ] || { echo "   $1 and not $2"; printf '%s\n' "$OUT" | sed 's/^/   | /'; return 1; }; }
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
# Romi, second review, 16.12.2026: with the real backup engine, on a system of its own
PC="$HOME/Desktop/שנייה"; HUB="$RUN/hub2.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
mkdir -p "$PC/.claude/skills/duet" "$PC/.claude/skills/backup" "$PC/1-me" "$PC/3-work/now"; cp "$REPO/skills/duet/duet.sh" "$PC/.claude/skills/duet/"; cp "$REPO/skills/backup/backup.sh" "$REPO/skills/backup/exclude-base" "$PC/.claude/skills/backup/"
mkdir -p "$RUN/bin2"; printf '#!/bin/bash\nexit 0\n' > "$RUN/bin2/curl"; chmod +x "$RUN/bin2/curl"
cd "$PC"; echo voice > 1-me/voice.md; echo plan > 3-work/now/plan.md; git init -q; git remote add makers-backup "$HUB"
backup() { cd "$PC"; OUT="$(PATH="$RUN/bin2:$PATH" bash .claude/skills/backup/backup.sh now 2>&1)"; }
merge() { rm -rf "$RUN/gm"; git clone -q "file://$HUB" "$RUN/gm"; ( cd "$RUN/gm"; git merge -q "$@" "origin/$BR" && git push -q origin HEAD:main ); }
backup; t "the real backup engine works here" has "BACKED UP"
cloud m1; echo phone > 3-work/now/phone.md; send m1; merge --no-ff -m "Merge pull request"; git --git-dir="$HUB" branch -q -D "$BR"; echo mine > "$PC/3-work/now/mine.md"; backup
t "a backup before bring is refused, as GitHub does" has "PROBLEM"
pc bring; t "merged, branch deleted, backup ran first: the work arrives" is 3-work/now/phone.md phone; backup; t "and the backup goes on" has "BACKED UP"
cloud m2; echo p2 > 3-work/now/p2.md; echo "new voice" > 1-me/voice.md; send m2; merge --no-ff -m "Merge pull request"; pc bring
t "merged with a change that waits: asked once" [ "$(printf '%s\n' "$OUT" | grep -c 'WAITS FOR A YES')" = 1 ]
backup; t "the backup goes on while a yes is pending" has "BACKED UP"; pc bring; t "and the question is still there" has "WAITS FOR A YES (update) 1-me/voice.md"
pc approve "$BR" "${TIP:0:10}"; t "a yes after the merge works" is 1-me/voice.md "new voice"; pc bring; t "nothing left" has "NOTHING WAITS"; backup; t "and the backup goes on after it" has "BACKED UP"
cloud ff; echo ff > 3-work/now/ff.md; send ff; pc bring; merge --ff-only; pc bring; t "a fast forward of a settled branch: no raw error" hasnt "fatal"; backup; t "and the backup goes on there too" has "BACKED UP"
cloud ow; echo "bad voice" > 1-me/voice.md; send ow; merge --no-ff -m "Merge pull request"; git --git-dir="$HUB" branch -q -D "$BR"; pc bring; M="$(printf '%s\n' "$OUT" | sed -n 's/^BRANCH \(merged[^ ]*\) .*/\1/p')"; pc show "$M"; t "a merged change can be shown" has "+bad voice"; pc decline "$M" "${M#merged/}"; pc bring; t "and declined for good" has "NOTHING WAITS"; t "the text here did not change" is 1-me/voice.md "new voice"; backup
# three sessions in a row while the computer is closed
cloud s1; echo "plan 1" > 3-work/now/plan.md; send s1; cloud s2; echo "plan 2" > 3-work/now/plan.md; send s2; cloud s3; t "the third session sees the second one's text" is 3-work/now/plan.md "plan 2"; echo "plan 3" > 3-work/now/plan.md; send s3
pc bring; t "and the last text arrives" is 3-work/now/plan.md "plan 3"; t "with nothing beside it" hasnt "BESIDE"; backup
# one session that keeps going
again() { cd "$RUN/cloud"; eval "$1"; send again; pc bring; }
cloud d1; again 'echo v2 > 3-work/now/plan.md'; again 'echo v3 > 3-work/now/plan.md'; backup; again 'echo v2 > 3-work/now/plan.md'; t "back to v2 in the same session" is 3-work/now/plan.md v2
again 'echo "plan 3" > 3-work/now/plan.md'; t "and back to where it started" is 3-work/now/plan.md "plan 3"
again 'echo d > 3-work/now/draft.md'; again 'git mv 3-work/now/draft.md 3-work/now/final.md'; t "a rename after it was brought brings the new name" is 3-work/now/final.md d; t "and asks about the old one" has "WAITS FOR A YES (delete) 3-work/now/draft.md"
backup; pc approve "$BR" "${TIP:0:10}"; t "which goes after a yes" [ ! -e 3-work/now/draft.md ]; backup
# Romi, third review: work that is undone in a later session, before the computer was open and after
cd "$PC"; echo plan > 3-work/now/plan.md; backup
cloud x1; echo v2 > 3-work/now/plan.md; send x1; cloud x2; echo plan > 3-work/now/plan.md; send x2; pc bring; pc bring; t "a later session that undoes is followed" is 3-work/now/plan.md plan; backup
cloud y1; echo v2 > 3-work/now/plan.md; send y1; pc bring; cloud y2; echo v3 > 3-work/now/plan.md; send y2; cloud y3; echo v2 > 3-work/now/plan.md; send y3; pc bring; pc bring; t "v2, v3 and v2 again in three sessions" is 3-work/now/plan.md v2; backup
cloud z1; echo post > 3-work/now/d4.md; send z1; cloud z2; git mv 3-work/now/d4.md 3-work/now/f4.md; send z2; W="$BR"; WT="$TIP"; cloud z3; echo o > 3-work/now/o4.md; send z3; cloud z4
t "a file that was renamed does not come back in a fourth session" [ ! -e 3-work/now/d4.md ]; t "and the new name is there" [ -e 3-work/now/f4.md ]
pc bring; t "the old name is asked about" has "WAITS FOR A YES (delete) 3-work/now/d4.md"; pc show "$W"; t "show prints what would go" has "-post"; backup; pc approve "$W" "${WT:0:10}"; t "and goes after a yes" [ ! -e 3-work/now/d4.md ]; backup
cloud own; echo o2 > 3-work/now/plan.md; send own; pc bring; backup; cloud own2; echo n > 3-work/now/n5.md; send own2; echo v2 > "$PC/3-work/now/plan.md"; pc bring; t "what the owner put back by hand stays" is 3-work/now/plan.md v2; backup
cloud w1; echo "voice B" > 1-me/voice.md; send w1; pc bring; pc approve "$BR" "${TIP:0:10}"; cd "$RUN/cloud"; echo "new voice" > 1-me/voice.md; send w1; pc bring; pc show "$BR"; t "show of a change that was taken back is not an empty file" has "+new voice"; pc decline "$BR" "${TIP:0:10}"; pc bring; t "and a no to it holds" has "NOTHING WAITS"; t "with the text as it was" is 1-me/voice.md "voice B"; backup
# two branches merged, one was deleted, and the other waits
cloud q1; mv "$RUN/cloud" "$RUN/q1"; cloud q2; cd "$RUN/q1"; echo q1 > 3-work/now/q1.md; CLAUDE_CODE_REMOTE=true bash $D close q1 >/dev/null; A="$(git symbolic-ref --short HEAD)"; cd "$RUN/cloud"; echo "voice C" > 1-me/voice.md; send q2
merge --no-ff -m "Merge one"; B1="$BR"; BR="$A"; merge --no-ff -m "Merge two"; BR="$B1"; git --git-dir="$HUB" branch -q -D "$A"
pc bring; t "finished work from a deleted branch is not held by another question" is 3-work/now/q1.md q1; t "which is asked once" is_n "$(printf '%s\n' "$OUT" | grep -c 'WAITS FOR A YES')" 1; t "and nothing is promised for later" hasnt "LATER"; pc approve "$BR" "${TIP:0:10}"; pc bring; t "and then all is settled" has "NOTHING WAITS"; backup; t "with a backup" has "BACKED UP"
# a file that cannot be read
cloud lock; echo cloud > 3-work/now/plan.md; send lock; chmod 000 "$PC/3-work/now/plan.md"
if cat "$PC/3-work/now/plan.md" >/dev/null 2>&1; then echo "SKIP an unreadable file (this computer can still read it)"; else pc bring; t "an unreadable file is a failure, not a file without a name" has "FAILED 3-work/now/plan.md"; t "nothing strange was written" [ -z "$(find "$PC" -maxdepth 1 -name '*מדואט*')" ]; fi
chmod 644 "$PC/3-work/now/plan.md"; pc bring; t "and it arrives once it can be read" is 3-work/now/plan.md cloud; backup
cd "$PC"; if echo z > 'a\tb' 2>/dev/null && [ -e 'a\tb' ] && [ ! -d a ]; then rm -f 'a\tb'; cloud bs; echo z > '3-work/now/a\tb.md'; send bs; pc bring; t "a name with a backslash is skipped" has "SKIPPED"; pc bring; t "once" has "NOTHING WAITS"; else echo "SKIP a name with a backslash (this computer cannot keep one)"; fi

# many files in one session: the bash of a Mac used to stop after about 250
cloud many; mkdir -p 3-work/now/many; i=0; while [ $i -lt 280 ]; do i=$((i+1)); echo $i > 3-work/now/many/f$i.md; done; send many; pc bring
t "280 files from one session all arrive" is_n "$(ls "$PC/3-work/now/many" | wc -l | tr -d ' ')" 280; pc bring; t "and nothing waits after" has "NOTHING WAITS"; backup

# Romi, review of the public kit, 16.12.2026: keys by name and inside, the owner's own ignore list, heavy folders, switching off
PC="$HOME/Desktop/רביעית"; HUB="$RUN/hub6.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
mkdir -p "$PC/.claude/skills/backup" "$PC/notes" "$PC/config" "$PC/infra" "$PC/node_modules/pkg" "$PC/big" "$PC/scratch"; cp "$REPO/skills/backup/backup.sh" "$REPO/skills/backup/exclude-base" "$PC/.claude/skills/backup/"
cd "$PC"; git init -q; git remote add makers-backup "$HUB"; git config --local --add "credential.$(git config --get remote.makers-backup.url).helper" "x-helper"   # the address as git keeps it (Git Bash writes D:/...)
not() { ! "$@"; }; in6() { git --git-dir="$HUB" ls-tree -r --name-only main | LC_ALL=C grep -qxF -- "$1"; }
SG="S""G.abcdefghijklmnopqrstuv.abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQ"; SKT="sk""_test_4eC39HqLyjWDarjtT1zdp7dc"
printf 'export DATABASE_URL=postgres://app:hunter2@db.example.com/app\n' > .envrc; printf 'SENDGRID=%s\n' "$SG" > .dev.vars; echo '{"k":1}' > config/credentials.json; echo '{}' > infra/terraform.tfstate; echo '{}' > infra/terraform.tfstate.backup; echo 'a = 1' > infra/prod.tfvars
echo "the db: postgres://app:hunter2@db.example.com/app" > notes/db.md; echo "cache: redis://:pw123@cache:6379" > notes/redis.md; echo "mail key $SG" > notes/mail.txt; echo "stripe $SKT" > notes/stripe.md
printf 'https://github.com/someone/x\nssh://git@github.com/x.git\nhttp://localhost:3000/a@b\nmailto:a@b.c\n' > notes/links.md
printf 'private-*.md\n' > "$HOME/my global ignore"; git config --global core.excludesFile "$HOME/my global ignore"; echo diary > notes/private-diary.md
backup; t "public kit review: the backup runs" has "BACKED UP"
for f in .envrc .dev.vars config/credentials.json infra/terraform.tfstate infra/terraform.tfstate.backup infra/prod.tfvars; do t "a key file by its name stays out: $f" not in6 "$f"; done
for f in notes/db.md notes/redis.md notes/mail.txt notes/stripe.md; do t "a key inside stays out: $f" not in6 "$f"; done
t "the engine's own file goes up, not held as a password (round 2)" in6 .claude/skills/backup/backup.sh
eval "$(grep -E '^(B|PAT)=' "$REPO/skills/backup/backup.sh")"
for f in "$REPO/skills/backup/backup.sh" "$REPO/skills/backup/exclude-base" "$REPO/skills/duet/duet.sh"; do t "the content check flags nothing in the shipped ${f##*/skills/}" not env LC_ALL=C grep -aqE -- "$PAT" "$f"; done
t "addresses without a password go up" in6 notes/links.md
t "the owner's own global ignore list holds (core.excludesFile)" not in6 notes/private-diary.md
git config --global --unset core.excludesFile; unset XDG_CONFIG_HOME; mkdir -p "$HOME/.config/git"; printf 'scratch/\n!.env\n' > "$HOME/.config/git/ignore"; echo s > scratch/a.md; echo 'API=1' > .env; echo n > notes/next.md
backup; t "and without it, ~/.config/git/ignore holds" not in6 scratch/a.md; t "a ! line of the owner's does not bring a key file in" not in6 .env; t "the rest goes on" in6 notes/next.md
mkdir -p "$HOME/xdg/git"; printf 'later/\n' > "$HOME/xdg/git/ignore"; mkdir -p later; echo l > later/l.md; XDG_CONFIG_HOME="$HOME/xdg" backup; t "and so does \$XDG_CONFIG_HOME/git/ignore" not in6 later/l.md
rm -f "$HOME/.config/git/ignore" "$HOME/my global ignore"
dd if=/dev/zero of=big/clip.bin bs=1 count=0 seek=52428800 2>/dev/null; cp big/clip.bin node_modules/pkg/huge.bin
mkdir -p "$RUN/bin6"; printf '#!/bin/bash\n"%s" "$@" | tee -a "%s/found.log"\n' "$(command -v find)" "$RUN" > "$RUN/bin6/find"; chmod +x "$RUN/bin6/find"; : > "$RUN/found.log"
PATH="$RUN/bin6:$PATH" backup; t "a big file is held" has "BACKED UP"; t "and found" grep -aq "big/clip.bin" "$RUN/found.log"; t "a folder that never goes up is not walked" not grep -aq "node_modules" "$RUN/found.log"
OUT="$(bash .claude/skills/backup/backup.sh status 2>&1)"; t "and the owner hears why" has "big/clip.bin (bigger than 49 MB)"; rm -f big/clip.bin node_modules/pkg/huge.bin
# switching off, in a folder whose .git was there before: no gc, so a stash the owner dropped can still be found
git add notes/next.md; git commit -qm mine; echo more >> notes/next.md; git stash -q; DROP="$(git rev-parse stash)"; git stash drop -q
S6="$(git rev-parse refs/makers/backup)"; echo '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"bash x/.claude/skills/backup/backup.sh stop"}]}]}}' > .claude/settings.local.json
OUT="$(bash .claude/skills/backup/backup.sh off 2>&1)"; t "off refuses while the hooks are there" has "PROBLEM: remove the two hooks"; t "and changed nothing" [ "$(git remote)" = makers-backup ]
echo '{}' > .claude/settings.local.json; OUT="$(bash .claude/skills/backup/backup.sh off 2>&1)"; t "off: done" has "OFF:"; t "off: a .git that was there before stays" has "KEPT: the .git folder that was here before"
t "off: the address of the copy is gone" [ -z "$(git remote)" ]; t "off: and its login lines" [ -z "$(git config --local --get-regexp '^credential\.' 2>/dev/null)" ]
t "off: and the snapshots" [ -z "$(git for-each-ref refs/makers/backup refs/remotes/)" ]; t "off: no gc: the owner's dropped stash is still there" git cat-file -e "$DROP"; t "off: and the state" [ ! -e .git/makers-backup ]
t "off: the files are all here" is notes/next.md n; t "off: and the copy on GitHub is untouched" [ "$(git --git-dir="$HUB" rev-parse main)" = "$S6" ]

# the download block of the install file, as it is written, in every shell Claude Code may use
BLOCK="$(awk '/^\($/{f=1} f{print} /^\)$/{f=0}' "$REPO/duet/INSTALL-makers.md" | tr -d '\r')"
# the files come from the commit the install file is pinned to, as the real download does (the source may have moved on since)
GPIN="$(sed -n 's#.*makers-bonuses/\([0-9a-f]\{40\}\)/skills.*#\1#p' "$REPO/duet/INSTALL-makers.md" | head -1)"
for f in duet/SKILL.md duet/duet.sh backup/backup.sh backup/SKILL.md; do mkdir -p "$RUN/kit/${f%/*}"; git -C "$REPO" show "$GPIN:skills/$f" > "$RUN/kit/$f"; done
mkdir -p "$RUN/bin3"; printf '#!/bin/bash\nfor a; do case "$a" in https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/*/skills/*) exec cat "%s/kit/${a##*/skills/}" ;; esac; done\nexit 22\n' "$RUN" > "$RUN/bin3/curl"; chmod +x "$RUN/bin3/curl"
for s in bash zsh; do command -v "$s" >/dev/null 2>&1 || { echo "SKIP the install block in $s (not on this computer)"; continue; }; I="$RUN/install $s"; mkdir -p "$I"; cd "$I"; OUT="$(PATH="$RUN/bin3:$PATH" "$s" -c "$BLOCK" 2>&1)"; N="$(printf '%s\n' "$OUT" | grep -c '^OK ')"
  t "the install block works in $s" is_n "$N" 4; t "and leaves no half file ($s)" is_n "$(find .claude -type f | wc -l | tr -d ' ')" 4
done
echo "RESULT $pass passed, $fail failed on $(uname -s)"; [ "$fail" = 0 ]
