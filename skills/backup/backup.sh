#!/bin/bash
# MAKERS backup engine. Takes a snapshot of the system folder and sends it to
# the owner's private GitHub repository.
#
#   backup.sh now      back up now, in the foreground, and print one result line
#   backup.sh start    SessionStart hook: report problems from the last runs, then
#                      start a backup in the background if the last try is 3+ hours old
#   backup.sh stop     Stop hook: same 3-hour throttle, background, never prints
#   backup.sh status   print the state, for the agent to read to the owner
#   backup.sh size [folder]  print what the first upload would send, in KB, before setup
#   backup.sh off      disconnect for good, after the owner's yes and after the two
#                      hooks were removed: the remote, its login lines and the snapshots;
#                      a .git the install made is set aside (renamed, never deleted)
#                      only when nothing of the owner's is in it
#
# How it stays out of the owner's way: the snapshot is built in its own index
# file, kept on its own ref (refs/makers/backup) and sent to its own remote
# (makers-backup), never to "origin". The owner's branch, staging area and the
# restore points the Archivist commits are never touched, and the local history
# is never pushed. GitHub only receives snapshots built here from the current
# files, after the size and secret checks below, and the secret check fails
# closed: if anything that looks like a key is still in the snapshot, nothing
# is sent.
#
# The hooks never block a session: they report from the saved state and run
# the backup itself detached. Problems are recorded in .git/makers-backup/ and
# reported at the next session start once they are real (48 hours without a
# good backup).

set -u
MODE="${1:-now}"
EVERY=10800                 # 3 hours between automatic tries
STALE=172800                # 48 hours without a good backup = tell the owner
REF="refs/makers/backup"
REMOTE="makers-backup"
DUETST=".git/makers-duet"   # where the duet engine keeps its state
EMPTY_TREE="4b825dc642cb6eb9a060e54bf8d69288fbee4904"

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
# "size <folder>" measures a folder from a copy of the engine kept elsewhere, before anything is installed.
[ "$MODE" = "size" ] && [ -n "${2:-}" ] && ROOT="$(cd "$2" && pwd)"
cd "$ROOT" 2>/dev/null || exit 0

# The owner's own global ignore list, the one their git reads when nothing else is
# set: core.excludesFile, else $XDG_CONFIG_HOME/git/ignore, else ~/.config/git/ignore.
# Setting core.excludesFile below replaces it, so its lines are copied in first:
# what the owner's git hides stays hidden from GitHub too. The fixed list comes
# after it, so a "!" line of the owner's cannot bring a key file back in.
GLOBAL_IGNORE="$(git config --path --get core.excludesFile 2>/dev/null)"
[ -n "$GLOBAL_IGNORE" ] || GLOBAL_IGNORE="${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore"
# When the owner's own list hides the two skill folders (a line such as .claude/),
# the cloud would never get them. Lines after the owner's bring back exactly the
# files the kit ships in those two folders, and hide again the rest of each folder
# the owner hid, so nothing else of the owner's comes back, not even a file they
# put into one of these folders. The fixed list still comes after them.
SKA=".claude/skills/duet"; SKB=".claude/skills/$(basename "$HERE")"
SHIPA="SKILL.md duet.sh"; SHIPB="SKILL.md backup.sh exclude-base"
reinclude() {
  [ -f "$GLOBAL_IGNORE" ] || return 0
  hid() { [ -e "$1" ] && git -c core.excludesFile="$GLOBAL_IGNORE" check-ignore -q --no-index -- "$1" 2>/dev/null; }
  local l1=0 l2=0 d ship f dirhid filehid
  hid .claude && l1=1
  { [ "$l1" = 1 ] || hid .claude/skills; } && l2=1
  [ "$l1" = 1 ] && printf '!/.claude/\n/.claude/*\n'
  [ "$l2" = 1 ] && printf '!/.claude/skills/\n/.claude/skills/*\n'
  for d in "$SKA" "$SKB"; do
    ship="$SHIPA"; [ "$d" = "$SKB" ] && ship="$SHIPB"
    dirhid=0; { [ "$l2" = 1 ] || hid "$d"; } && dirhid=1
    filehid=0; for f in $ship; do hid "$d/$f" && filehid=1; done
    [ "$dirhid" = 1 ] && printf '!/%s/\n/%s/*\n' "$d" "$d"
    if [ "$dirhid" = 1 ] || [ "$filehid" = 1 ]; then for f in $ship; do printf '!/%s/%s\n' "$d" "$f"; done; fi
  done
  return 0
}
lists() { [ -f "$GLOBAL_IGNORE" ] && { cat "$GLOBAL_IGNORE"; echo; reinclude; }; cat "$HERE/exclude-base" 2>/dev/null; }

# What the backup would send, in KB, before anything is set up: the same lists
# (the owner's, the fixed one, the folder's own .gitignore files), without files
# over 49 MB and separate git projects. Read in a git folder of its own, so it
# also works where this folder has no .git yet, and changes nothing.
if [ "$MODE" = "size" ]; then
  T="$(mktemp -d 2>/dev/null)" || { echo "PROBLEM: no temporary folder"; exit 1; }
  export GIT_DIR="$T/git" GIT_WORK_TREE="$ROOT"; git init -q 2>/dev/null
  lists > "$T/exclude"
  git -c core.excludesFile="$T/exclude" -c core.quotepath=off ls-files -o --exclude-standard -z 2>/dev/null \
    | tr '\0' '\n' | LC_ALL=C grep -v '/$' | tr '\n' '\0' | xargs -0 du -k /dev/null 2>/dev/null \
    | awk '$1 <= 50176 { s += $1 } END { printf "UPLOAD KB %d\n", s }'
  rm -rf "$T"; exit 0
fi

loud() { [ "$MODE" = "now" ] || [ "$MODE" = "status" ] || [ "$MODE" = "run" ]; }
bye() { loud && exit "${1:-0}"; exit 0; }

# A cloud session (Claude on the web, the phone, Duet) opens a copy of the backup
# itself. There is nothing to back up there, and nothing to warn about.
if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] && ! git remote get-url makers-backup >/dev/null 2>&1; then
  loud && echo "CLOUD SESSION: the backup runs on the owner's computer, not here."
  bye 0
fi

# Not installed here: nothing to do, and the hooks stay silent.
if [ ! -d .git ] || ! git rev-parse --git-dir >/dev/null 2>&1; then
  loud && echo "NOT INSTALLED: this folder has no backup yet."
  bye 1
fi
ST=".git/makers-backup"
mkdir -p "$ST" 2>/dev/null || bye 1
touch "$ST/held-paths" "$ST/held-reasons" 2>/dev/null

NOW=$(date +%s)
age_of() { local t; t=$(cut -d' ' -f1 "$1" 2>/dev/null); [ -n "$t" ] && echo $(( NOW - t )) || echo 999999999; }
days() { echo $(( $1 / 86400 )); }

report_start() {
  # Only what the owner needs to hear, once, in words the agent turns into Hebrew.
  local ok_age; ok_age=$(age_of "$ST/ok")
  if [ -f "$ST/ok" ] && [ "$ok_age" -gt "$STALE" ]; then
    echo "MAKERS BACKUP: the last good backup was $(days "$ok_age") days ago. Last problem: $(cat "$ST/error" 2>/dev/null || echo unknown). Tell the owner in one Hebrew sentence and offer to fix it now with the backup skill."
  elif [ ! -f "$ST/ok" ] && [ "$(age_of "$ST/first-try")" -gt "$STALE" ]; then
    echo "MAKERS BACKUP: the backup is set up but has never succeeded. Last problem: $(cat "$ST/error" 2>/dev/null || echo unknown). Tell the owner in one Hebrew sentence and offer to fix it now with the backup skill."
  fi
  if [ -s "$ST/held" ] && [ "$(cat "$ST/held")" != "$(cat "$ST/held.told" 2>/dev/null)" ]; then
    echo "MAKERS BACKUP: these files are kept out of the backup on purpose: $(tr '\n' ';' < "$ST/held"). Tell the owner in one Hebrew sentence which files and why. The backup skill explains each reason and how to bring a file back in."
    cp "$ST/held" "$ST/held.told" 2>/dev/null
  fi
}

if [ "$MODE" = "off" ]; then
  # The hooks go first, or the next session start would set the folder up again.
  if grep -qs "skills/$(basename "$HERE")/backup.sh" .claude/settings.local.json .claude/settings.json; then
    echo "PROBLEM: remove the two hooks that run $(basename "$HERE")/backup.sh from .claude/settings.local.json first, then run off again."
    exit 1
  fi
  OWNER=$(cat "$ST/lock/pid" 2>/dev/null)
  if [ -n "$OWNER" ] && kill -0 "$OWNER" 2>/dev/null; then echo "BUSY: a backup is running right now. Try again in a few minutes."; exit 1; fi
  MADE=no; [ -f "$ST/made-git" ] && MADE=yes
  # A .git the install made goes aside only when it is provably only ours. Read the
  # files themselves, not what git makes of them: a damaged ref is still a file.
  OURS="^(${REF%/*}/|refs/remotes/$REMOTE/)"
  if [ "$MADE" = yes ]; then
    WARN="$( { git for-each-ref >/dev/null; git rev-parse -q --verify HEAD >/dev/null; git stash list >/dev/null; } 2>&1 )"
    if [ -n "$WARN" ]; then
      echo "PROBLEM: git reports something damaged in this folder ($(printf '%s' "$WARN" | head -1 | cut -c1-160)), so nothing was changed. Ask someone who knows git to look before switching off."
      exit 1
    fi
  fi
  OWN=""
  [ -d .git/refs ] && OWN="$OWN$(cd .git && find refs -type f 2>/dev/null | LC_ALL=C grep -vE "$OURS" | head -3 | tr '\n' ' ')"
  [ -f .git/packed-refs ] && OWN="$OWN$(LC_ALL=C grep -E '^[0-9a-f]{40,} ' .git/packed-refs | cut -d' ' -f2 | LC_ALL=C grep -vE "$OURS" | head -3 | tr '\n' ' ')"
  [ -d .git/logs ] && OWN="$OWN$(cd .git && find logs -type f 2>/dev/null | sed 's#^logs/##' | LC_ALL=C grep -vE "$OURS" | head -3 | sed 's#^#log of #' | tr '\n' ' ')"
  LC_ALL=C grep -qE '^ref: ' .git/HEAD 2>/dev/null || OWN="${OWN}a HEAD of its own "
  [ -n "$(GIT_INDEX_FILE=.git/index git ls-files 2>/dev/null | head -1)" ] && OWN="${OWN}staged files "
  [ -n "$(git remote | LC_ALL=C grep -vxF "$REMOTE")" ] && OWN="${OWN}another remote "
  U="$(git config --get "remote.$REMOTE.url" 2>/dev/null)"
  [ -n "$U" ] && { git config --local --unset-all "credential.$U.helper" 2>/dev/null; git config --local --remove-section "credential.$U" 2>/dev/null; }
  git remote remove "$REMOTE" 2>/dev/null
  for r in $(git for-each-ref --format='%(refname)' "${REF%/*}/" "refs/remotes/$REMOTE/"); do git update-ref -d "$r"; done
  rm -rf "$ST" "$DUETST"
  echo "OFF: the copy is no longer sent from this computer, and its snapshots are no longer kept here."
  # No gc here: it could destroy what the owner can still recover, and races other git
  # commands. Git frees the space by itself over time.
  if [ "$MADE" = yes ] && [ -z "$OWN" ]; then
    # Out of the project, so a later git add, a site deploy or a reinstall never picks it
    # up. Copy, compare, and only then remove: a move across drives (Windows) must not
    # leave half of it in either place.
    # A name of its own, made by this run (mkdir without -p), so nothing it did not make is ever touched.
    A0="$HOME/.makers-backup/off/$(basename "$ROOT")-$(date '+%Y%m%d-%H%M%S')"; A="$A0"; n=1
    while [ -e "$A" ]; do n=$((n+1)); A="$A0-$n"; done
    MADEA=no; mkdir -p "$(dirname "$A")" 2>/dev/null && mkdir "$A" 2>/dev/null && MADEA=yes
    if [ "$MADEA" = yes ] && cp -Rp .git/. "$A/" 2>/dev/null && diff -r .git "$A" >/dev/null 2>&1; then
      if rm -rf .git 2>/dev/null && [ ! -e .git ]; then
        echo "SET ASIDE: the .git folder the install made was moved out of the project to $A. The owner can delete that folder once they are sure they do not need it."
      else
        echo "PROBLEM: the .git folder the install made was copied to $A but could not be fully removed from the project (a file may be open in another program). Close other programs and remove .git by hand; the copy is complete."
      fi
    else
      [ "$MADEA" = yes ] && rm -rf "$A" 2>/dev/null
      echo "KEPT: the .git folder the install made could not be moved out to $A, so it stays exactly where it is. Nothing of it is sent anywhere any more."
    fi
  elif [ "$MADE" = yes ]; then
    echo "KEPT: the .git folder the install made, because something of the owner's is in it now ($OWN)."
  else
    echo "KEPT: the .git folder that was here before; only the copy's part was taken out. Its space comes back by itself over time."
  fi
  echo "LEFT FOR THE OWNER: the repository on GitHub, and the login in the home folder (see the skill)."
  exit 0
fi

if [ "$MODE" = "status" ]; then
  if [ -f "$ST/ok" ]; then
    read -r _t iso sha < "$ST/ok"
    echo "LAST GOOD BACKUP: $iso ($(days "$(age_of "$ST/ok")") days ago), snapshot $sha"
  else
    echo "LAST GOOD BACKUP: none yet"
  fi
  [ -f "$ST/error" ] && echo "LAST PROBLEM: $(cat "$ST/error")"
  [ -s "$ST/held" ] && { echo "KEPT OUT ON PURPOSE:"; cat "$ST/held"; }
  echo "REMOTE: $(git remote get-url "$REMOTE" 2>/dev/null || echo none)"
  exit 0
fi

# The hooks: report from the saved state, then run the backup detached, at
# most every 3 hours, so a slow upload never holds the session.
if [ "$MODE" = "start" ] || [ "$MODE" = "stop" ]; then
  [ "$MODE" = "start" ] && report_start
  if [ "$(age_of "$ST/try")" -ge "$EVERY" ]; then
    nohup bash "$HERE/backup.sh" run >/dev/null 2>&1 < /dev/null &
  fi
  exit 0
fi

# From here: "now" (foreground, prints) or "run" (detached, from a hook).
LOCK="$ST/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  # A lock is stale only when its run is gone, or after 6 hours whatever it says:
  # a slow first upload can take well over an hour and must not be cut in half.
  OWNER=$(cat "$LOCK/pid" 2>/dev/null)
  if { [ -n "$OWNER" ] && ! kill -0 "$OWNER" 2>/dev/null; } || [ -n "$(find "$LOCK" -maxdepth 0 -mmin +360 2>/dev/null)" ]; then
    rm -rf "$LOCK"; mkdir "$LOCK" 2>/dev/null || bye 0
  else
    [ "$MODE" = "now" ] && echo "BUSY: another backup is running right now. Try again in a few minutes."
    bye 0
  fi
fi
echo $$ > "$LOCK/pid"
trap 'rm -rf "$LOCK"' EXIT

echo "$NOW" > "$ST/try"
[ -f "$ST/first-try" ] || echo "$NOW" > "$ST/first-try"

fail() {
  printf '%s %s\n' "$(date '+%Y-%m-%d %H:%M')" "$1" > "$ST/error"
  [ "$MODE" = "now" ] && echo "PROBLEM: $1"
  bye 1
}

git remote get-url "$REMOTE" >/dev/null 2>&1 || fail "no GitHub address is connected (remote $REMOTE missing)"

IDX="$ST/index"
EXC="$ST/exclude"
# One line of the exclude list for one exact path: glob characters and a
# trailing space are escaped, so the pattern matches that file and nothing else.
pat() { printf '/%s\n' "$(printf '%s' "$1" | sed -e 's/[][*?\\!#]/\\&/g' -e 's/ $/\\ /')"; }
# held-reasons: one line per held file, "<code> <path>", code is one word.
why_of() { case "$1" in secret) echo "looks like it has a password or token inside" ;; big) echo "bigger than 49 MB" ;; nested) echo "a separate git project, its files are not in the backup" ;; *) echo "$1" ;; esac; }
write_exclude() {
  cut -d' ' -f2- "$ST/held-reasons" > "$ST/held-paths" 2>/dev/null
  { lists; while IFS= read -r p; do [ -n "$p" ] && pat "$p"; done < "$ST/held-paths"; } > "$EXC"
}           # relative on purpose: the same on Mac and in Git Bash
G() { GIT_INDEX_FILE="$IDX" git -c core.excludesFile="$EXC" -c core.quotepath=off -c core.longpaths=true "$@"; }

# A run killed halfway (timeout, sleep, shutdown) can leave the index locked.
rm -f "$IDX.lock"
# A new version of the fixed list, or a new line in the owner's own list, may
# exclude files the kept index already holds; start the index over when they changed.
LISTSUM=$(lists | git hash-object --stdin 2>/dev/null)
[ "$LISTSUM" = "$(cat "$ST/exclude-base.sum" 2>/dev/null)" ] || { rm -f "$IDX"; echo "$LISTSUM" > "$ST/exclude-base.sum"; }

# What never goes to GitHub: the fixed list beside this script, plus files this
# script held back before. Kept in .git so the owner's own git is unaffected.
write_exclude

# Fail closed if the list is not being applied, whatever the reason.
G check-ignore -q --no-index .env 2>/dev/null || fail "the list of files that never go to GitHub is not being applied, so nothing was sent"

hold() {  # hold <code> <path>: keep a file out of every future snapshot
  local code="$1" p="$2"
  G rm -q --cached --ignore-unmatch -- "$p" >/dev/null 2>&1
  grep -qxF -- "$p" "$ST/held-paths" 2>/dev/null && return 0
  pat "$p" >> "$EXC"
  printf '%s\n' "$p" >> "$ST/held-paths"
  printf '%s %s\n' "$code" "$p" >> "$ST/held-reasons"
}
rebuild_held_list() {
  : > "$ST/held"
  while IFS= read -r line; do
    [ -n "$line" ] && printf '%s (%s)\n' "${line#* }" "$(why_of "${line%% *}")" >> "$ST/held"
  done < "$ST/held-reasons" 2>/dev/null
}

# Passwords and tokens. Each alternative must start a word, so a long note
# name with "sk-" inside it is not mistaken for a key. An address with a
# password in it counts as one: a scheme, two slashes, a user (maybe empty),
# a colon, the password, then the at sign before the host.
B='(^|[^A-Za-z0-9_-])'
PAT="${B}(sk-ant-[A-Za-z0-9_-]{20,}|sk-(proj-)?[A-Za-z0-9_-]{32,}|sk_[a-f0-9]{40,}|gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,}|xox[abpr]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|GOCSPX-[A-Za-z0-9_-]{20,}|EAA[A-Za-z0-9]{80,}|hf_[A-Za-z0-9]{30,}|(ntn|secret)_[A-Za-z0-9]{40,}|sbp_[A-Za-z0-9]{30,}|[sr]k_(live|test)_[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{20,}|[A-Za-z][A-Za-z0-9+.-]*://[^/[:space:]:@]*:[^/[:space:]@]+@|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.|[0-9]{8,10}:[A-Za-z0-9_-]{35})|-----BEGIN [A-Z ]*PRIVATE KEY-----"

# A file held for a secret comes back by itself once the secret is gone from it.
if [ -s "$ST/held-reasons" ]; then
  : > "$ST/held-reasons.new"
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    code="${line%% *}"; p="${line#* }"
    if [ "$code" = "secret" ] && [ -f "$p" ] && ! LC_ALL=C grep -aqE -- "$PAT" "$p" 2>/dev/null; then
      continue
    fi
    printf '%s\n' "$line" >> "$ST/held-reasons.new"
  done < "$ST/held-reasons"
  mv "$ST/held-reasons.new" "$ST/held-reasons"
  write_exclude
fi

# Big files first: GitHub refuses anything over 100 MB and warns over 50.
# Folders the fixed list leaves out whole (node_modules/ and the like) are not
# walked at all: on a code project they hold most of the files.
PRUNE=(-name .git)
while IFS= read -r d; do [ -n "$d" ] && PRUNE+=(-o -name "${d%/}"); done <<EOF
$(tr -d '\r' < "$HERE/exclude-base" 2>/dev/null | LC_ALL=C grep -E '^[A-Za-z0-9._-]+/$')
EOF
while IFS= read -r -d '' f; do
  f="${f#./}"; G check-ignore -q --no-index -- "$f" 2>/dev/null || hold big "$f"
done < <(find . \( "${PRUNE[@]}" \) -prune -o -type f -size +49M -print0 2>/dev/null)

# The index is kept between runs, so only changed files are read again.
# --ignore-errors: one locked or unreadable file must not stop the whole backup.
G add -A --ignore-errors . >/dev/null 2>"$ST/add.err"
TREE=$(G write-tree 2>/dev/null) || fail "could not read the folder ($(head -c 200 "$ST/add.err"))"

PARENT=$(git rev-parse -q --verify "$REF^{commit}" 2>/dev/null || git rev-parse -q --verify "refs/remotes/$REMOTE/main^{commit}" 2>/dev/null || true)
PTREE=${PARENT:+$(git rev-parse "$PARENT^{tree}")}
BASE=${PTREE:-$EMPTY_TREE}

secrets_in() { git -c core.quotepath=off diff -z --text --name-only --diff-filter=ACMR -G"$PAT" "$BASE" "$1" 2>/dev/null; }
FOUND=0
while IFS= read -r -d '' f; do
  [ -n "$f" ] && { hold secret "$f"; FOUND=1; }
done < <(secrets_in "$TREE")
if [ "$FOUND" = 1 ]; then
  TREE=$(G write-tree 2>/dev/null) || fail "could not read the folder after holding back a file"
  [ -z "$(secrets_in "$TREE" | tr -d '\0')" ] || fail "a file that looks like it has a password inside could not be kept out, so nothing was sent"
fi

# Separate git projects inside the folder are stored as a pointer only.
while IFS= read -r -d '' line; do
  p="${line#*$'\t'}"; grep -qxF -- "$p" "$ST/held-paths" 2>/dev/null || hold nested "$p"
done < <(git ls-tree -r -z "$TREE" 2>/dev/null | tr '\0' '\n' | awk '$1=="160000"' | tr '\n' '\0')
rebuild_held_list

if [ -n "$PARENT" ] && [ "$TREE" = "$PTREE" ]; then
  : # nothing changed since the last snapshot; still confirm GitHub has it below
else
  MSG="גיבוי $(date '+%d.%m.%Y %H:%M')"
  C=$(git -c user.name="MAKERS backup" -c user.email="backup@makers.local" commit-tree "$TREE" ${PARENT:+-p "$PARENT"} -m "$MSG" 2>"$ST/commit.err") \
    || fail "could not create the snapshot ($(head -c 200 "$ST/commit.err"))"
  git update-ref "$REF" "$C" || fail "could not record the snapshot"
fi
SNAP=$(git rev-parse -q --verify "$REF" 2>/dev/null || echo "$PARENT")
[ -n "$SNAP" ] || fail "no snapshot to send"

# A short check first, so an offline laptop gives up within a minute. Slow
# networks take several seconds to answer, so the wait is generous.
{ curl -sI -m 20 https://github.com >/dev/null 2>&1 || { sleep 5; curl -sI -m 30 https://github.com >/dev/null 2>&1; }; } || fail "no internet connection to github.com"

export GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never
git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 push -q --no-verify "$REMOTE" "$REF:refs/heads/main" 2>"$ST/push.err" \
  || fail "GitHub refused the upload ($(tr '\n' ' ' < "$ST/push.err" | head -c 300))"

# Proof, not inference: read back what GitHub holds now.
ONGH=$(git ls-remote "$REMOTE" refs/heads/main 2>/dev/null | cut -f1)
[ "$ONGH" = "$SNAP" ] || fail "uploaded, but GitHub shows a different snapshot ($ONGH)"

printf '%s %s %s\n' "$(date +%s)" "$(date '+%Y-%m-%dT%H:%M')" "${SNAP:0:7}" > "$ST/ok"
rm -f "$ST/error"
[ "$MODE" = "now" ] && echo "BACKED UP: snapshot ${SNAP:0:7} is on GitHub, $(date '+%d.%m.%Y %H:%M')"
exit 0
