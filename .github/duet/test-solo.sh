#!/bin/bash
# The public Duet kit, for a Claude Code project of anyone, on Mac, Windows (Git Bash) and Linux.
# First every graduate test runs again, word for word, on the solo engines with the solo names.
# Then what only a project of anyone has: its own git, its own origin, its own ignore list,
# and the blocks of the install file as they are written.
#   bash .github/duet/test-solo.sh <repo root> <empty run folder>
set -u
REPO="$(cd "$1" && pwd)"; RUN="$(mkdir -p "$2" && cd "$2" && pwd)"
( cd "$REPO" && bash .github/duet/make-solo.sh --check ) || { echo "FAIL the solo engines are not made from the graduates' ones"; echo "RESULT 0 passed, 1 failed"; exit 1; }
ALL="$RUN/all-tests.sh"
awk '/^# the download block of the install file/{exit} {print}' "$REPO/.github/duet/test.sh" | tr -d '\r' | LC_ALL=C sed \
  -e 's#refs/makers/backup#refs/duet/backup#g' \
  -e 's#makers-backup#duet-backup#g' \
  -e 's#3-work#from-phone#g' \
  -e 's#\$REPO/skills/duet/duet\.sh#$REPO/skills/duet-solo/duet.sh#g' \
  -e 's#\$REPO/skills/backup/#$REPO/skills/backup-solo/#g' \
  -e 's#\.claude/skills/backup#.claude/skills/duet-backup#g' > "$ALL"
if LC_ALL=C grep -nE 'makers-backup|refs/makers|3-work|\$REPO/skills/(duet|backup)/' "$ALL"; then echo "FAIL the graduate tests were not fully moved to the solo names"; echo "RESULT 0 passed, 1 failed"; exit 1; fi
sed -n '/^#### the solo tests$/,$p' "${BASH_SOURCE[0]}" | tr -d '\r' >> "$ALL"
exec bash "$ALL" "$REPO" "$RUN/run"

#### the solo tests
not() { ! "$@"; }
both_there() { [ -f "$1" ] && [ -f "$2" ]; }
has_both() { has "$1" && has "$2"; }   # Git for Windows keeps a folder as D:/..., the test sees /d/...
INST="$REPO/duet-public/INSTALL-public.md"
block() { awk -v m="# duet: $1" '$0==m{f=1} f&&/^```$/{exit} f{print}' "$INST" | tr -d '\r'; }
in_hub() { git --git-dir="$HUB" ls-tree -r --name-only main | LC_ALL=C grep -qxF -- "$1"; }

# A project that already has its own git: commits, a branch, staged and unstaged work, an origin, an ignore list.
PC="$HOME/Desktop/הפרויקט שלי"; HUB="$RUN/hub3.git"; ORIGIN="$RUN/origin3.git"
git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main; git init -q --bare "$ORIGIN"
mkdir -p "$PC/src" "$PC/notes"; cd "$PC"; git init -q
printf 'node_modules/\n*.log\n' > .gitignore; echo "print(1)" > src/app.py; echo plan > notes/plan.md; echo "# project" > CLAUDE.md
git add -A; git commit -qm one; git remote add origin "$ORIGIN"; git push -q origin HEAD:refs/heads/main; git checkout -q -b feature
echo "print(2)" > src/app.py; git add src/app.py; echo draft >> notes/plan.md
echo "a log" > debug.log; mkdir -p node_modules/x; echo m > node_modules/x/i.js; printf 'API=1\n' > .env; mkdir -p .claude; echo '{"permissions":{}}' > .claude/settings.local.json
mkdir -p .claude/skills/duet .claude/skills/duet-backup
cp "$REPO/skills/duet-solo/duet.sh" "$REPO/skills/duet-solo/SKILL.md" .claude/skills/duet/
cp "$REPO/skills/backup-solo/backup.sh" "$REPO/skills/backup-solo/exclude-base" "$REPO/skills/backup-solo/SKILL.md" .claude/skills/duet-backup/
git remote add duet-backup "$HUB"; git config remote.duet-backup.push refs/duet/backup:refs/heads/main
H0="$(git rev-parse HEAD)"; S0="$(git diff --cached --name-only)"; O0="$(git --git-dir="$ORIGIN" for-each-ref)"
backup; t "solo: the first copy of a project with its own git" has "BACKED UP"
t "solo: the duet skill is in the copy, for the cloud" in_hub .claude/skills/duet/duet.sh
t "solo: the project's own ignore list holds" not in_hub debug.log
t "solo: and its rebuilt folders stay out" not in_hub node_modules/x/i.js
t "solo: keys stay out" not in_hub .env
t "solo: and the local settings" not in_hub .claude/settings.local.json
t "solo: work not committed yet is in the copy as it is" [ "$(git --git-dir="$HUB" show main:notes/plan.md | tr -d '\r')" = "$(printf 'plan\ndraft')" ]
t "solo: the owner's own history did not reach the copy" not git --git-dir="$HUB" cat-file -e "$H0"

cloud task; mkdir -p from-phone; echo "five lines" > "from-phone/2026-12-16 סיכום.md"; echo "print(3)" > from-phone/tool.py; echo "plan from phone" > notes/plan.md; echo idea > notes/new.md; echo hi > from-phone/.hidden.md; send task
pc bring
t "solo: a plain file in from-phone enters alone" is "from-phone/2026-12-16 סיכום.md" "five lines"
for p in "(new) from-phone/tool.py" "(new) from-phone/.hidden.md" "(new) notes/new.md" "(update) notes/plan.md"; do t "solo: waits: $p" has "WAITS FOR A YES $p"; done
t "solo: nothing outside from-phone was written" [ ! -e notes/new.md ]
t "solo: an existing file is as it was" is notes/plan.md "$(printf 'plan\ndraft')"
t "solo: the owner's commits are as they were" [ "$(git rev-parse HEAD)" = "$H0" ]
t "solo: the branch too" [ "$(git symbolic-ref --short HEAD)" = feature ]
t "solo: and the staged work" [ "$(git diff --cached --name-only)" = "$S0" ]
t "solo: the project's own origin got nothing" [ "$(git --git-dir="$ORIGIN" for-each-ref)" = "$O0" ]
pc approve "$BR" "${TIP:0:10}"; t "solo: after a yes the change lands" is notes/plan.md "plan from phone"
t "solo: and code lands only then" is from-phone/tool.py "print(3)"
backup; t "solo: and the copy goes on" has "BACKED UP"
t "solo: still nothing went to the origin" [ "$(git --git-dir="$ORIGIN" for-each-ref)" = "$O0" ]

# the blocks of the install file, as they are written
printf '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"bash \\"$CLAUDE_PROJECT_DIR/.claude/skills/duet-backup/backup.sh\\" start"}]}],"Stop":[{"hooks":[{"type":"command","command":"bash \\"$CLAUDE_PROJECT_DIR/.claude/skills/duet-backup/backup.sh\\" stop"}]}]}}\n' > .claude/settings.local.json
OUT="$(bash -c "$(block 'what the cloud will see')" 2>&1)"; t "install: the cloud will see the skill" has "SKILL IN BACKUP"; t "install: and from-phone" has "FROM-PHONE OK"
OUT="$(bash -c "$(block 'self check')" 2>&1)"; t "install: the self check counts six" has "SELF CHECK 6 OF 6"
OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "install: an own repo is seen" has "OWN REPO"; t "install: with its origin" has "HAS ORIGIN"; t "install: and the copy" has_both "REMOTE " "hub3.git"; t "install: and the skills" has "SKILLS PRESENT"; t "install: and the hooks" has "HOOKS PRESENT"
mkdir -p "$PC/sub"; cd "$PC/sub"; OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "install: a folder inside another project is seen" has "INSIDE ANOTHER REPO $PC"; t "install: and is not taken for its own" hasnt "OWN REPO"
cd "$HOME"; OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "install: the home folder is refused" has "HOME FOLDER"
mkdir -p "$RUN/grad/.claude/skills/duet"; cp "$REPO/skills/duet/duet.sh" "$RUN/grad/.claude/skills/duet/"; cd "$RUN/grad"; OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "install: a MAKERS system is sent to its own gift" has "MAKERS DUET"

# a project whose ignore list keeps out what the cloud needs, and the fix the install file gives
PC="$HOME/Desktop/סגור"; HUB="$RUN/hub4.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
mkdir -p "$PC/.claude/skills/duet" "$PC/.claude/skills/duet-backup" "$PC/.claude/agents"; cd "$PC"; git init -q
printf '.claude/\nfrom-phone\n' > .gitignore; echo a > .claude/agents/a.md; echo t > notes.md
cp "$REPO/skills/duet-solo/duet.sh" "$REPO/skills/duet-solo/SKILL.md" .claude/skills/duet/; cp "$REPO/skills/backup-solo/backup.sh" "$REPO/skills/backup-solo/exclude-base" .claude/skills/duet-backup/
git remote add duet-backup "$HUB"; backup
OUT="$(bash -c "$(block 'what the cloud will see')" 2>&1)"; t "install: an ignore list that hides the skill is caught" has "SKILL NOT IN BACKUP"; t "install: and one that hides from-phone" has "FROM-PHONE IGNORED"
printf '.claude/*\n!.claude/skills/\n.claude/skills/*\n!.claude/skills/duet/\nfrom-phone\n!from-phone/\n' > .gitignore; backup
OUT="$(bash -c "$(block 'what the cloud will see')" 2>&1)"; t "install: the four lines bring the skill back" has "SKILL IN BACKUP"; t "install: and from-phone" has "FROM-PHONE OK"
t "install: and the rest stays out" not in_hub .claude/agents/a.md

# connecting the private copy, with a stand in for the GitHub tool
mkdir -p "$HOME/.duet-backup/gh/bin"; FAKE="$HOME/.duet-backup/gh/bin/gh"
cat > "$FAKE" <<'GH'
#!/bin/bash
case "$*" in
  "api user --jq .login") echo someone ;;
  "repo view someone/duet-backup") [ -f "$HOME/.duet-backup/made" ] ;;
  "repo create duet-backup "*) touch "$HOME/.duet-backup/made" ;;
  *"--json visibility --jq .visibility") echo PRIVATE ;;
  *) exit 1 ;;
esac
GH
chmod +x "$FAKE"; HUB="$RUN/hub5.git"; git init -q --bare "$HUB"
git config --global url."file://$HUB".insteadOf "https://github.com/someone/duet-backup.git"
PC="$HOME/Desktop/חדש"; mkdir -p "$PC"; cd "$PC"; git init -q; git config --local credential.helper keep-mine
OUT="$(bash -c "$(block 'connect the private copy')" 2>&1)"
t "connect: the copy is created" has "CREATED"; t "connect: and named" has "REPO someone/duet-backup"; t "connect: private" has "PRIVATE"; t "connect: and reached" has "ACCESS OK"
CH="$(git config --get-urlmatch credential.helper https://github.com/someone/duet-backup.git)"; OUT="$CH"; t "connect: the login is used for the copy" has "auth git-credential"
OUT="$(git config --get-urlmatch credential.helper https://github.com/someone/my-site.git)"; t "connect: and not for any other address" hasnt "auth git-credential"; t "connect: which keeps what it had" has "keep-mine"
OUT="$(bash -c "$(block 'connect the private copy')" 2>&1)"; t "connect: a second run finds it" has "EXISTS"; t "connect: and still reaches it" has "ACCESS OK"
t "connect: without doubling the login lines" is_n "$(git config --get-all credential.https://github.com/someone/duet-backup.git.helper | wc -l | tr -d ' ')" 2

# the download block of the install file, as it is written, in every shell Claude Code may use
BLOCK="$(block 'the skills')"
for f in duet-solo/SKILL.md duet-solo/duet.sh backup-solo/SKILL.md backup-solo/backup.sh backup-solo/exclude-base; do mkdir -p "$RUN/kit/${f%/*}"; git -C "$REPO" show "HEAD:skills/$f" > "$RUN/kit/$f"; done
mkdir -p "$RUN/bin3"; printf '#!/bin/bash\nfor a; do case "$a" in https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/*/skills/*) exec cat "%s/kit/${a##*/skills/}" ;; esac; done\nexit 22\n' "$RUN" > "$RUN/bin3/curl"; chmod +x "$RUN/bin3/curl"
for s in bash zsh; do command -v "$s" >/dev/null 2>&1 || { echo "SKIP the install block in $s (not on this computer)"; continue; }; I="$RUN/install $s"; mkdir -p "$I"; cd "$I"; OUT="$(PATH="$RUN/bin3:$PATH" "$s" -c "$BLOCK" 2>&1)"; N="$(printf '%s\n' "$OUT" | grep -c '^OK ')"
  t "the install block works in $s" is_n "$N" 5; t "and leaves no half file ($s)" is_n "$(find .claude -type f | wc -l | tr -d ' ')" 5
  t "and names the skills as the install file says ($s)" both_there .claude/skills/duet/duet.sh .claude/skills/duet-backup/exclude-base; t "and makes the folder that enters alone ($s)" [ -d from-phone ]
done
echo "RESULT $pass passed, $fail failed on $(uname -s)"; [ "$fail" = 0 ]
