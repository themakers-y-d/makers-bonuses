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
PC="$HOME/Desktop/הפרויקט שלי"; P3="$PC"; HUB="$RUN/hub3.git"; ORIGIN="$RUN/origin3.git"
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
printf '%s|%s|%s\n' "${GH_CONFIG_DIR-none}" "${GH_TOKEN-unset}" "$*" >> "$HOME/.duet-backup/calls"
case "$*" in
  "auth login "*) echo "! First copy your one-time code: ABCD-1234"; [ -f "$HOME/.duet-backup/slow" ] && exec "$HOME/.duet-backup/gh/waiting" "$@" ;;
  "auth git-credential get") cat >/dev/null; echo "username=someone"; echo "password=cfg=$GH_CONFIG_DIR" ;;
  "api user --jq .login") echo someone ;;
  "repo view someone/duet-backup") [ -f "$HOME/.duet-backup/made" ] ;;
  "repo create duet-backup "*) touch "$HOME/.duet-backup/made" ;;
  *"--json visibility --jq .visibility") echo PRIVATE ;;
  *) exit 1 ;;
esac
GH
# our gh, waiting: ps sees its path and words; on Windows it is a program of its own, as the real gh.exe is (a copy of bash, which runs the file "auth" or "api" beside it)
cat > "$HOME/.duet-backup/gh/waiting" <<'W'
#!/bin/bash
cd "$HOME/.duet-backup/gh"; G="$PWD/bin/gh"
case "$(uname -s)" in MINGW*|MSYS*) exec "$G.exe" "$@" ;; *) exec -a "$G $*" /bin/sleep 20 ;; esac
W
case "$(uname -s)" in MINGW*|MSYS*) cp /usr/bin/bash.exe "$FAKE.exe"; for w in auth api; do echo '/bin/sleep 20 & wait' > "$HOME/.duet-backup/gh/$w"; done ;; esac
chmod +x "$FAKE" "$HOME/.duet-backup/gh/waiting"; OUT="$(bash -c "$(block "the GitHub tool's own login")" 2>&1)"; t "gh: the one way to call it is written" has "GH LOGIN FOLDER READY"
HUB="$RUN/hub5.git"; git init -q --bare "$HUB"
git config --global url."file://$HUB".insteadOf "https://github.com/someone/duet-backup.git"
PC="$HOME/Desktop/חדש"; mkdir -p "$PC"; cd "$PC"; git init -q; git config --local credential.helper keep-mine
export GH_TOKEN=a-token-of-something-else
OUT="$(bash -c "$(block 'connect the private copy')" 2>&1)"
t "connect: the copy is created" has "CREATED"; t "connect: and named" has "REPO someone/duet-backup"; t "connect: private" has "PRIVATE"; t "connect: and reached" has "ACCESS OK"
CH="$(git config --get-urlmatch credential.helper https://github.com/someone/duet-backup.git)"; OUT="$CH"; t "connect: the login is used for the copy" has "auth git-credential"
OUT="$(git config --get-urlmatch credential.helper https://github.com/someone/my-site.git)"; t "connect: and not for any other address" hasnt "auth git-credential"; t "connect: which keeps what it had" has "keep-mine"
OUT="$(bash -c "$(block 'connect the private copy')" 2>&1)"; t "connect: a second run finds it" has "EXISTS"; t "connect: and still reaches it" has "ACCESS OK"
t "connect: without doubling the login lines" is_n "$(git config --get-all credential.https://github.com/someone/duet-backup.git.helper | wc -l | tr -d ' ')" 2

# Romi, review of the public kit: the GitHub tool of the copy keeps its login apart from any gh the owner has
bash -c "$(block 'the login')" >/dev/null 2>&1; bash -c "$(block 'is the login there')" >/dev/null 2>&1
WANT="$HOME/.duet-backup/config"; command -v cygpath >/dev/null 2>&1 && WANT="$(cygpath -m "$WANT")"
OUT="$(cat "$HOME/.duet-backup/calls")"; t "gh: every call of the install gets its own config folder ($WANT)" [ -n "$OUT" ] && [ -z "$(printf '%s\n' "$OUT" | grep -vF "$WANT|")" ]
t "gh: and never a token from the owner's environment" hasnt "a-token-of-something-else"; t "gh: the login keeps out of the keychain" has "--insecure-storage"
OUT="$(printf 'url=https://github.com/someone/duet-backup.git\n\n' | GIT_TERMINAL_PROMPT=0 git credential fill 2>&1)"; t "gh: the login line of git hands it the same folder" has "password=cfg=$WANT"
OUT="$(cat "$HOME/.duet-backup/calls")"; t "gh: and no token from outside there either" has "$WANT|unset|auth git-credential get"; unset GH_TOKEN
REALGH="$(command -v gh 2>/dev/null)"
if [ -n "$REALGH" ]; then
  # a home of its own where gh.sh, written by the install block, calls the real gh, and git's login line is the one step 8 writes
  RH="$RUN/real home"; mkdir -p "$RH/.duet-backup/gh/bin"; printf '#!/bin/bash\nexec "%s" "$@"\n' "$REALGH" > "$RH/.duet-backup/gh/bin/gh"; chmod +x "$RH/.duet-backup/gh/bin/gh"
  HOME="$RH" bash -c "$(block "the GitHub tool's own login")" >/dev/null 2>&1
  CFG="$RH/.duet-backup/config"; mkdir -p "$CFG"; printf 'version: "1"\n' > "$CFG/config.yml"; printf 'github.com:\n    users:\n        someone:\n            oauth_token: gho_isolated\n    oauth_token: gho_isolated\n    git_protocol: https\n    user: someone\n' > "$CFG/hosts.yml"
  F="$CFG"; command -v cygpath >/dev/null 2>&1 && F="$(cygpath -m "$CFG")"
  mkdir -p "$RUN/realgh"; cd "$RUN/realgh"; git init -q; G="$RH/.duet-backup/gh.sh"; git config --local credential.https://github.com/someone/duet-backup.git.helper ""; git config --local --add credential.https://github.com/someone/duet-backup.git.helper "!\"$G\" auth git-credential"
  OUT="$(printf 'url=https://github.com/someone/duet-backup.git\n\n' | HOME="$RH" GH_TOKEN=a-token-of-something-else GIT_TERMINAL_PROMPT=0 git credential fill 2>&1)"; t "gh: the real gh, through gh.sh on git's login line, reads the folder in this form ($F)" has "password=gho_isolated"
else echo "SKIP the real gh (not on this computer)"; fi

# a project that is a site: what step 1 sees, the line for Vercel, and the backup still carries from-phone
PC="$HOME/Desktop/אתר"; HUB="$RUN/hub7.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
mkdir -p "$PC/.claude/skills/duet" "$PC/.claude/skills/duet-backup" "$PC/from-phone" "$PC/data"; cd "$PC"; git init -q
cp "$REPO/skills/duet-solo/duet.sh" "$REPO/skills/duet-solo/SKILL.md" .claude/skills/duet/; cp "$REPO/skills/backup-solo/backup.sh" "$REPO/skills/backup-solo/exclude-base" "$REPO/skills/backup-solo/SKILL.md" .claude/skills/duet-backup/
echo '<h1>hi</h1>' > index.html; echo '{}' > vercel.json; printf 'node_modules' > .vercelignore; echo "from the phone" > from-phone/note.md
echo db > customers.sqlite; echo db > data/app.db; echo db > data/x.sqlite3
for d in venv env target dist build Pods .gradle .turbo; do mkdir -p "$d/in"; echo x > "$d/in/f.txt"; done
OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "site: an index page is seen" has "SITE index.html"; t "site: and Vercel" has "SITE vercel.json"; t "site: and its list" has "VERCELIGNORE"
bash -c "$(block 'keep from-phone off the site')" >/dev/null 2>&1; OUT="$(bash -c "$(block 'keep from-phone off the site')" 2>&1)"; t "site: Vercel leaves out from-phone" has "SITE LEAVES OUT FROM-PHONE"
t "site: with one line, added once, after the last line of the owner" is .vercelignore "$(printf 'node_modules\nfrom-phone/')"
git remote add duet-backup "$HUB"; backup; t "site: the backup runs" has "BACKED UP"; t "site: and still carries from-phone" in_hub from-phone/note.md
for f in customers.sqlite data/app.db data/x.sqlite3; do t "a database file stays out: $f" not in_hub "$f"; done
for d in venv env target dist build Pods .gradle .turbo; do t "a rebuilt folder stays out: $d/" not in_hub "$d/in/f.txt"; done
CL="$HOME/Library/CloudStorage/GoogleDrive-someone/proj"; mkdir -p "$CL"; cd "$CL"; OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "a folder in the cloud is seen" has "IN A CLOUD FOLDER"

# the size check counts only what goes up: a podcast folder with a big video passes it
PC="$HOME/Desktop/פודקאסט"; mkdir -p "$PC/episodes" "$PC/cache"; cd "$PC"
for f in duet-solo/SKILL.md duet-solo/duet.sh backup-solo/SKILL.md backup-solo/backup.sh backup-solo/exclude-base; do mkdir -p "$RUN/kit/${f%/*}"; git -C "$REPO" show "HEAD:skills/$f" > "$RUN/kit/$f"; done
mkdir -p "$RUN/bin3"; printf '#!/bin/bash\nfor a; do case "$a" in https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/*/skills/*) exec cat "%s/kit/${a##*/skills/}" ;; esac; done\nexit 22\n' "$RUN" > "$RUN/bin3/curl"; chmod +x "$RUN/bin3/curl"
dd if=/dev/zero of=episodes/ep1.mp4 bs=1048576 count=60 2>/dev/null; dd if=/dev/zero of=episodes/raw.bin bs=1048576 count=55 2>/dev/null; dd if=/dev/zero of=cache/c.bin bs=1024 count=900 2>/dev/null
dd if=/dev/zero of=episodes/notes.txt bs=1024 count=300 2>/dev/null; printf 'cache/\n' > .gitignore
OUT="$(PATH="$RUN/bin3:$PATH" bash -c "$(block 'what will go up')" 2>&1)"; N="$(printf '%s\n' "$OUT" | sed -n 's/^UPLOAD KB //p')"
t "size: the folder is big on disk" [ "$(du -sk . | cut -f1)" -gt 100000 ]; t "size: but what goes up is small (a video, a file over 49 MB and an ignored folder do not count)" [ -n "$N" ] && [ "$N" -lt 1000 ]
t "size: and the notes do count" [ "$N" -ge 290 ]; t "size: measured from the pinned engine, checked by its fingerprint" hasnt "PROBLEM"; echo "!*.mp4" >> "$RUN/kit/backup-solo/exclude-base"; OUT="$(PATH="$RUN/bin3:$PATH" bash -c "$(block 'what will go up')" 2>&1)"; t "size: a list that fails its fingerprint is refused" has "PROBLEM duet-backup/exclude-base"; t "size: and nothing is measured with it" hasnt "UPLOAD KB"; git -C "$REPO" show "HEAD:skills/backup-solo/exclude-base" > "$RUN/kit/backup-solo/exclude-base"; t "size: before anything is in the folder, and nothing was put there" [ ! -e .git ] && [ ! -e .claude ]

# Romi round 2: the owner's own global list hides .claude/ (or *.sh): the two skills still reach the copy, and nothing else of .claude does
PC="$HOME/Desktop/גלובלי"; HUB="$RUN/hub9.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
mkdir -p "$PC/.claude/skills/duet" "$PC/.claude/skills/duet-backup" "$PC/.claude/skills/other" "$PC/.claude/agents" "$PC/from-phone"; cd "$PC"; git init -q
cp "$REPO/skills/duet-solo/duet.sh" "$REPO/skills/duet-solo/SKILL.md" .claude/skills/duet/; cp "$REPO/skills/backup-solo/backup.sh" "$REPO/skills/backup-solo/exclude-base" "$REPO/skills/backup-solo/SKILL.md" .claude/skills/duet-backup/
echo a > .claude/agents/a.md; echo o > .claude/skills/other/SKILL.md; echo mine > .claude/skills/duet/private-notes.md; echo '{}' > .claude/settings.local.json; echo p > from-phone/p.md; echo 'API=1' > .env
git remote add duet-backup "$HUB"; printf '.claude/\n!.env\nprivate-*.md\n' > "$HOME/owner ignore"; git config --global core.excludesFile "$HOME/owner ignore"; backup
t "global .claude/: the backup runs" has "BACKED UP"
for f in .claude/skills/duet/duet.sh .claude/skills/duet/SKILL.md .claude/skills/duet-backup/backup.sh .claude/skills/duet-backup/SKILL.md; do t "global .claude/: the skill still reaches the copy: $f" in_hub "$f"; done
t "global .claude/: the owner's other .claude files stay out" not in_hub .claude/agents/a.md; t "global .claude/: and other skills" not in_hub .claude/skills/other/SKILL.md; t "global .claude/: and the local settings" not in_hub .claude/settings.local.json; t "global .claude/: keys still out" not in_hub .env
OUT="$(bash -c "$(block 'what the cloud will see')" 2>&1)"; t "global .claude/: the install check agrees" has "SKILL IN BACKUP"; t "global .claude/: a file the owner hid by name inside our skill folder stays out" not in_hub .claude/skills/duet/private-notes.md
printf '*.sh\n*.md\n' > "$HOME/owner ignore"; backup; t "global *.sh: the engine still reaches the copy" in_hub .claude/skills/duet/duet.sh; t "global *.md: and the skill text" in_hub .claude/skills/duet-backup/SKILL.md; t "global *.md: the owner's own notes stay out" not in_hub from-phone/p.md; t "global *.md: also inside our skill folder" not in_hub .claude/skills/duet/private-notes.md
git config --global --unset core.excludesFile; rm -f "$HOME/owner ignore"; backup; t "no global list: the owner's .claude goes up as before" in_hub .claude/agents/a.md
# the shipped skill texts hold nothing the content check takes for a key
eval "$(grep -E '^(B|PAT)=' "$REPO/skills/backup-solo/backup.sh")"
for f in duet-solo/SKILL.md backup-solo/SKILL.md; do t "the content check flags nothing in the shipped $f" not env LC_ALL=C grep -aqE -- "$PAT" "$REPO/skills/$f"; done
# iCloud Desktop & Documents keep their usual address: the install still sees the cloud
for d in Desktop Documents; do mkdir -p "$HOME/Library/Mobile Documents/com~apple~CloudDocs/$d" "$HOME/$d/icloud project"; cd "$HOME/$d/icloud project"; OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "iCloud $d is seen as a cloud folder" has "IN A CLOUD FOLDER"; rmdir "$HOME/Library/Mobile Documents/com~apple~CloudDocs/$d"; done
cd "$HOME/Desktop/icloud project"; OUT="$(bash -c "$(block 'what is here')" 2>&1)"; t "and a Desktop not in iCloud is not" hasnt "IN A CLOUD FOLDER"

# switching off: a .git the install made is only set aside, never deleted, and only when nothing of the owner's is in it
for k in 1 2 3 4 5 6; do
  PC="$HOME/Desktop/off $k"; HUB="$RUN/hub-off$k.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
  mkdir -p "$PC/.claude/skills/duet" "$PC/.claude/skills/duet-backup" "$PC/from-phone"; cd "$PC"; echo mine > notes.md; echo phone > from-phone/a.md
  cp "$REPO/skills/duet-solo/duet.sh" .claude/skills/duet/; cp "$REPO/skills/backup-solo/backup.sh" "$REPO/skills/backup-solo/exclude-base" .claude/skills/duet-backup/
  OUT="$(bash -c "$(block "the folder's own git")" 2>&1)"; t "off $k: the install makes the folder's git, and says so" has "REPO READY"; t "off $k: and records it" [ -f .git/duet-backup/made-git ]
  git remote add duet-backup "$HUB"; git config remote.duet-backup.push refs/duet/backup:refs/heads/main; backup; t "off $k: backed up" has "BACKED UP"
  case "$k" in
    2) git add notes.md; git commit -qm "my own" ;;
    3) git add notes.md ;;
    4) git add notes.md; git commit -qm "my own"; C4="$(git rev-parse HEAD)"; echo garbage > .git/refs/heads/main ;;
    5) git add notes.md; git commit -qm "my own"; git update-ref -d refs/heads/main ;;
    6) mv "$HOME/.duet-backup/off" "$HOME/.duet-backup/off-kept"; : > "$HOME/.duet-backup/off" ;;
    1) for i in 0 1 2 3 4 5 6 7 8 9 10 11; do E="$HOME/.duet-backup/off/off 1-$(date -d "+$i sec" '+%Y%m%d-%H%M%S' 2>/dev/null || date -v+${i}S '+%Y%m%d-%H%M%S')"; mkdir -p "$E"; echo earlier > "$E/keep.txt"; done ;;
  esac
  OUT="$(bash .claude/skills/duet-backup/backup.sh off 2>&1)"; eval "OUT$k=\"\$OUT\""
  [ "$k" = 6 ] && { rm -f "$HOME/.duet-backup/off"; mv "$HOME/.duet-backup/off-kept" "$HOME/.duet-backup/off"; }
done
cd "$HOME/Desktop/off 1"; OUT="$OUT1"; t "off 1: a .git the install made is moved out of the project" has "SET ASIDE: the .git folder the install made was moved out of the project to $HOME/.duet-backup/off/off 1-"
A1="$(printf '%s\n' "$OUT" | sed -n 's#.* moved out of the project to \(.*\)\. The owner.*#\1#p')"; t "off 1: whole, where it says" [ -f "$A1/HEAD" ]
t "off 1: a folder of the same name from before is untouched" [ "$(cat "$HOME/.duet-backup/off/off 1-"*/keep.txt | grep -c earlier)" = 12 ]; t "off 1: and got a name of its own" [ ! -e "$A1/keep.txt" ]
t "off 6: a failed move leaves the earlier copies alone" [ "$(cat "$HOME/.duet-backup/off/off 1-"*/keep.txt | grep -c earlier)" = 12 ]; t "off 1: and nothing of it is left in the project" [ -z "$(ls -a | grep '^\.git')" ]
t "off 1: the files stay" is notes.md mine; t "off 1: and what came from the phone" is from-phone/a.md phone
cd "$HOME/Desktop/off 2"; OUT="$OUT2"; t "off 2: a .git with the owner's commit stays" has "KEPT: the .git folder the install made"; t "off 2: with the commit" [ "$(git log -1 --format=%s)" = "my own" ]; t "off 2: and without the copy" [ -z "$(git for-each-ref refs/duet/backup)" ]
cd "$HOME/Desktop/off 3"; OUT="$OUT3"; t "off 3: staged work keeps the .git" has "staged files"; t "off 3: and stays staged" [ "$(git ls-files)" = notes.md ]
cd "$HOME/Desktop/off 4"; OUT="$OUT4"; t "off 4: a damaged ref: nothing is done" has "PROBLEM: git reports something damaged"; t "off 4: .git is whole" git cat-file -e "$C4"; t "off 4: and still connected" [ "$(git remote)" = duet-backup ]
cd "$HOME/Desktop/off 6"; OUT="$OUT6"; t "off 6: when it cannot be moved out, it is kept" has "KEPT: the .git folder the install made could not be moved"; t "off 6: exactly where it is" [ -f .git/HEAD ]; t "off 6: and no half copy" [ -z "$(ls -d "$HOME/.duet-backup/off/off 6"* 2>/dev/null)" ]
# Windows: the home folder on another drive than the project (C: and D: on the runners), so the move crosses drives
CROSS=""; [ -n "${USERPROFILE:-}" ] && command -v cygpath >/dev/null 2>&1 && CROSS="$(cygpath -u "$USERPROFILE")/duet-cross-test-$$"
if [ -n "$CROSS" ] && [ "$(printf '%s' "$CROSS" | cut -d/ -f2)" != "$(printf '%s' "$RUN" | cut -d/ -f2)" ]; then
  PC="$HOME/Desktop/off cross"; HUB="$RUN/hub-cross.git"; git init -q --bare "$HUB"; git --git-dir="$HUB" symbolic-ref HEAD refs/heads/main
  mkdir -p "$PC/.claude/skills/duet-backup"; cd "$PC"; echo x > x.md; cp "$REPO/skills/backup-solo/backup.sh" "$REPO/skills/backup-solo/exclude-base" .claude/skills/duet-backup/
  bash -c "$(block "the folder's own git")" >/dev/null 2>&1; git remote add duet-backup "$HUB"; backup
  OUT="$(HOME="$CROSS" bash .claude/skills/duet-backup/backup.sh off 2>&1)"; t "off across drives: moved out" has "SET ASIDE"; t "off across drives: whole" [ -f "$(ls -d "$CROSS/.duet-backup/off/off cross-"* | head -1)/HEAD" ]; t "off across drives: and gone from the project" [ ! -e .git ]
  rm -rf "$CROSS"
else echo "SKIP the move across drives (one drive here)"; fi
cd "$HOME/Desktop/off 5"; OUT="$OUT5"; t "off 5: a history the owner made keeps the .git" has "log of HEAD"; t "off 5: and it is there" [ -d .git ]
cd "$P3"; H3="$(git rev-parse HEAD)"; D3="$(git commit-tree "HEAD^{tree}" -p HEAD -m "like a dropped stash")"; : > .claude/settings.local.json; OUT="$(bash .claude/skills/duet-backup/backup.sh off 2>&1)"; t "own project: keeps its .git" has "KEPT: the .git folder that was here before"
t "own project: its commits" [ "$(git rev-parse HEAD)" = "$H3" ]; t "own project: its branch" [ "$(git symbolic-ref --short HEAD)" = feature ]; t "own project: its staged work" [ "$(git diff --cached --name-only)" = "$S0" ]; t "own project: its origin" [ "$(git remote)" = origin ]; t "own project: and from-phone" [ -f "from-phone/2026-12-16 סיכום.md" ]; t "own project: no gc, the dropped stash can be found" git cat-file -e "$D3"

# the pin of the install file is a commit of this history with the skill files as they are now, so a fast-forward merge keeps it valid
PIN="$(sed -n 's#.*makers-bonuses/\([0-9a-f]\{40\}\)/skills.*#\1#p' "$INST" | head -1)"
if [ "$(git -C "$REPO" rev-parse --is-shallow-repository 2>/dev/null)" = true ]; then echo "SKIP the pin check (a shallow checkout)"; else
  t "pin: the pinned commit is in this history" git -C "$REPO" merge-base --is-ancestor "$PIN" HEAD; t "pin: and holds the skill files as they are now" git -C "$REPO" diff --quiet "$PIN" HEAD -- skills/duet-solo skills/backup-solo
  MP="$(sed -n 's#.*makers-bonuses/\([0-9a-f]\{40\}\)/duet-public/INSTALL-public\.md.*#\1#p' "$REPO/duet-public/INSTALL-MESSAGE.txt" | head -1)"
  t "pin: the message to paste points at a commit of this history" git -C "$REPO" merge-base --is-ancestor "$MP" HEAD; t "pin: with the install file as it is now" git -C "$REPO" diff --quiet "$MP" HEAD -- duet-public/INSTALL-public.md; fi

# what the owner types when a safety check stops a block: every bash block runs from a file as it is, and every "One line" is a real command
BL="$RUN/blocks"; mkdir -p "$BL"; tr -d '\r' < "$INST" | awk -v d="$BL" '/^```bash$/{n++; f=sprintf("%s/b%02d.sh", d, n); next} /^```$/{f=""} f{print > f}'
NB=0; for b in "$BL"/b*.sh; do NB=$((NB+1)); t "refused block ${b##*/} parses as the file the owner would run" bash -n "$b"; t "and holds a command, not only comments (${b##*/})" [ -n "$(grep -v '^[[:space:]]*#' "$b" | tr -d '[:space:]')" ]; done
t "every bash block of the install file was checked ($NB)" [ "$NB" -ge 15 ]
ONE="$(tr -d '\r' < "$INST" | sed -n 's/^One line, if a safety check stops it: `!\(.*\)`$/\1/p')"; t "step 6 has its one line" [ "$(printf '%s\n' "$ONE" | grep -c .)" -ge 1 ]
printf '%s\n' "$ONE" | while IFS= read -r l; do bash -n -c "$l" || echo "ONE LINE DOES NOT PARSE: $l"; done > "$RUN/one.err"; t "every one line parses" [ ! -s "$RUN/one.err" ]
: > "$HOME/.duet-backup/calls"; OUT="$(bash -c "$(printf '%s\n' "$ONE" | grep 'gh.sh login')" 2>&1)"; t "the step 6 line, typed by the owner, gives the code" has "ABCD-1234"
OUT="$(cat "$HOME/.duet-backup/calls")"; t "and starts the separate login" has "$WANT|unset|auth login --hostname github.com --git-protocol https --web --clipboard --insecure-storage"
# the login run twice (the code expired, or the owner was slow): the first one, still waiting, is stopped, so only one code is open
touch "$HOME/.duet-backup/slow"; bash "$HOME/.duet-backup/gh.sh" login >/dev/null 2>&1; P1="$(cat "$HOME/.duet-backup/login.out.pid")"; sleep 1   # the stand-in prints its code a moment before it looks like a waiting login
OUT="$(COLUMNS=40 LC_ALL=C bash "$HOME/.duet-backup/gh.sh" login 2>&1)"; P2="$(cat "$HOME/.duet-backup/login.out.pid")"; t "login twice: the second gives a code" has "ABCD-1234"
i=0; while kill -0 "$P1" 2>/dev/null && [ $i -lt 10 ]; do sleep 1; i=$((i+1)); done
t "login twice: the first login, still waiting, is stopped" not kill -0 "$P1"; t "login twice: and the second one waits" kill -0 "$P2"; kill "$P2" 2>/dev/null; rm -f "$HOME/.duet-backup/slow"
# Romi: a number in the pid file that now belongs to something else is never stopped, even when it names our gh
FG="$HOME/.duet-backup/gh/bin/gh"
tail -f "$FG" >/dev/null 2>&1 & R1=$!
"$HOME/.duet-backup/gh/waiting" api user --jq .login & R2=$!
"$HOME/.duet-backup/gh/waiting" auth git-credential get & R3=$!
sleep 1; for r in "$R1:tail -f of our gh" "$R2:another call of our gh" "$R3:git's login call of our gh"; do echo "${r%%:*}" > "$HOME/.duet-backup/login.out.pid"; bash "$HOME/.duet-backup/gh.sh" login >/dev/null 2>&1; sleep 1; t "login: not stopped: ${r#*:}" kill -0 "${r%%:*}"; done
for v in 1 0 -5 "12 34" abc; do echo "$v" > "$HOME/.duet-backup/login.out.pid"; OUT="$(bash "$HOME/.duet-backup/gh.sh" login 2>&1)"; t "login: a pid file holding '$v' is passed over, and the code still comes" has "ABCD-1234"; done
kill "$R1" "$R2" "$R3" 2>/dev/null

# the download block of the install file, as it is written, in every shell Claude Code may use
BLOCK="$(block 'the skills')"
for f in duet-solo/SKILL.md duet-solo/duet.sh backup-solo/SKILL.md backup-solo/backup.sh backup-solo/exclude-base; do mkdir -p "$RUN/kit/${f%/*}"; git -C "$REPO" show "HEAD:skills/$f" > "$RUN/kit/$f"; done
mkdir -p "$RUN/bin3"; printf '#!/bin/bash\nfor a; do case "$a" in https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/*/skills/*) exec cat "%s/kit/${a##*/skills/}" ;; esac; done\nexit 22\n' "$RUN" > "$RUN/bin3/curl"; chmod +x "$RUN/bin3/curl"
for s in bash zsh; do command -v "$s" >/dev/null 2>&1 || { echo "SKIP the install block in $s (not on this computer)"; continue; }; I="$RUN/install $s"; mkdir -p "$I"; cd "$I"; OUT="$(PATH="$RUN/bin3:$PATH" "$s" -c "$BLOCK" 2>&1)"; N="$(printf '%s\n' "$OUT" | grep -c '^OK ')"
  t "the install block works in $s" is_n "$N" 5; t "and leaves no half file ($s)" is_n "$(find .claude -type f | wc -l | tr -d ' ')" 5
  t "and names the skills as the install file says ($s)" both_there .claude/skills/duet/duet.sh .claude/skills/duet-backup/exclude-base; t "and makes the folder that enters alone ($s)" [ -d from-phone ]
done
echo "RESULT $pass passed, $fail failed on $(uname -s)"; [ "$fail" = 0 ]
