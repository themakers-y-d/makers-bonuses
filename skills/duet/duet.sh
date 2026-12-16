#!/bin/bash
# MAKERS duet engine: the road between the owner's computer and the sessions
# that Claude Duet (or the phone) opens in the cloud on their private backup.
#
# In a cloud session:
#   duet.sh open <topic>            a new branch from the latest backup, with cloud
#                                   work that has not reached the computer yet
#   duet.sh close "<what was done>" save the work and send the branch
#
# On the owner's computer:
#   duet.sh list                    what came from the cloud; changes nothing
#   duet.sh bring                   bring finished work in; ask about the rest
#   duet.sh show <branch>           the full text of the changes that wait
#   duet.sh approve <branch> <sha>  bring in what waited, after the owner's yes
#   duet.sh decline <branch> <sha>  never ask about these changes again
#
# What it never does: push to main, force a push, delete or replace a file the
# owner changed, run anything that came from the cloud, or touch the owner's
# branch, staging area and history. A file the owner changed stays as it is and
# the cloud version is written beside it.

set -u
export GIT_TERMINAL_PROMPT=0 GCM_INTERACTIVE=never
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
cd "$ROOT" || exit 1
CMD="${1:-list}"
BROUGHT=".claude/skills/duet/brought"   # branch tips that are done; travels with the backup

stop() { echo "PROBLEM: $1"; exit 1; }
[ -d .git ] || stop "this folder has no backup yet"
g() { git -c core.quotepath=off -c core.longpaths=true "$@"; }

# ---------------------------------------------------------------- the cloud
if [ "$CMD" = "open" ] || [ "$CMD" = "close" ]; then
  [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || [ "${DUET_FORCE_CLOUD:-}" = 1 ] || stop "open and close are for a cloud session; on the owner's computer use list or bring"
  me() { git -c user.name="MAKERS cloud" -c user.email="cloud@makers.local" -c core.quotepath=off "$@"; }
fi

if [ "$CMD" = "open" ]; then
  TOPIC="$(printf '%s' "${2:-work}" | tr 'A-Z ' 'a-z-' | tr -cd 'a-z0-9-' | cut -c1-30)"; TOPIC="${TOPIC:-work}"
  [ -z "$(git status --porcelain)" ] || stop "there are unsaved changes in this session; close them first"
  DEEP=""; [ "$(git rev-parse --is-shallow-repository)" = "true" ] && DEEP="--unshallow"
  git fetch -q --no-tags $DEEP origin "+refs/heads/main:refs/remotes/origin/main" "+refs/heads/duet/*:refs/remotes/origin/duet/*" || stop "GitHub does not answer"
  BR="duet/$(TZ=Asia/Jerusalem date +%Y-%m-%d-%H%M%S)-$TOPIC"
  git checkout -q --no-track -b "$BR" origin/main || stop "could not open a branch"
  # Work from earlier cloud sessions that the computer has not taken yet.
  for r in $(git for-each-ref --sort=refname --format='%(refname)' refs/remotes/origin/duet/); do
    t="$(git rev-parse "$r")"
    grep -q "^$t" "$BROUGHT" 2>/dev/null && continue
    git merge-base --is-ancestor "$t" HEAD && continue
    if me merge -q --no-edit -X ours "$t" >/dev/null 2>&1; then echo "CARRIED ${r#refs/remotes/origin/}"
    else git merge --abort 2>/dev/null; echo "LEFT OUT ${r#refs/remotes/origin/} (it does not fit the latest backup; it still reaches the computer on its own)"; fi
  done
  echo "OPEN $BR"; exit 0
fi

if [ "$CMD" = "close" ]; then
  BR="$(git symbolic-ref -q --short HEAD)"
  case "$BR" in duet/*) ;; *) stop "this session is not on a duet branch; run open first" ;; esac
  git add -A || stop "could not save the files"
  git diff --cached --quiet || me commit -q -m "${2:-cloud work}" || stop "could not save the files"
  [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ] || { echo "NOTHING NEW: no file changed"; exit 0; }
  ERR="$(git push -q origin "HEAD:refs/heads/$BR" 2>&1)" || stop "GitHub refused the upload: $(printf '%s' "$ERR" | tr '\n' ' ' | cut -c1-300)"
  T="$(git rev-parse HEAD)"
  [ "$(git ls-remote origin "refs/heads/$BR" | cut -f1)" = "$T" ] || stop "sent, but GitHub shows something else"
  echo "SENT $BR ${T:0:7}"; g diff --name-only origin/main HEAD; exit 0
fi

# ------------------------------------------------------------- the computer
R="makers-backup"
git remote get-url "$R" >/dev/null 2>&1 || stop "the backup gift is not connected here (remote $R missing)"
ST=".git/makers-duet"; mkdir -p "$ST" || stop "cannot write to .git"
DONE="$ST/done"; touch "$DONE"          # "<blob> <path>": cloud versions already decided on
TAB="$(printf '\t')"

LOCK="$ST/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  O="$(cat "$LOCK/pid" 2>/dev/null)"
  if [ -n "$O" ] && kill -0 "$O" 2>/dev/null; then stop "another bring is running right now, try again in a minute"; fi
  rm -rf "$LOCK"; mkdir "$LOCK" || stop "cannot write to .git"
fi
echo $$ > "$LOCK/pid"; trap 'rm -rf "$LOCK"' EXIT

git fetch -q --no-tags --prune "$R" "+refs/heads/main:refs/remotes/$R/main" "+refs/heads/duet/*:refs/remotes/$R/duet/*" "+refs/heads/claude/*:refs/remotes/$R/claude/*" 2>"$ST/err" \
  || stop "GitHub does not answer: $(tr '\n' ' ' < "$ST/err" | cut -c1-200)"

is_done() { grep -qxF -- "$1 $2" "$DONE"; }
mark() { is_done "$1" "$2" || printf '%s %s\n' "$1" "$2" >> "$DONE"; }

# What enters without a question: finished work of plain content types. Who the
# owner is, the team, the memory, settings and code wait for a yes.
lower() { printf '%s' "$1" | tr 'A-Z' 'a-z'; }
is_content() {
  case "/$1" in */.*) return 1 ;; esac
  case "$(lower "$1")" in 1-me/*|2-makers/*|4-learned/*) return 1 ;; */*) ;; *) return 1 ;; esac
  case "$(lower "${1##*/}")" in
    claude.md|agents.md) return 1 ;;
    *.md|*.txt|*.csv|*.html|*.png|*.jpg|*.jpeg|*.webp|*.gif|*.pdf|*.docx|*.xlsx|*.pptx) return 0 ;;
  esac
  return 1
}
# Names that mean one thing in git and another on a Mac or on Windows, or that
# could pass for a line of this script's own output.
odd_name() {
  case "$1" in *[[:cntrl:]]*|*\\*|*:*|/*) return 0 ;; esac
  case "/$1/" in */../*|*/./*|*//*|*" /"*|*./*) return 0 ;; esac
  return 1
}
# A folder on the way that is a link could lead outside the system.
through_link() { local d="$1"; while [ "$d" != "${d%/*}" ]; do d="${d%/*}"; [ -L "$d" ] && return 0; done; [ -L "$1" ]; }
local_blob() { if [ -f "$1" ]; then git hash-object --path="$1" -- "$1" 2>/dev/null; else echo none; fi; }
write_file() { # <blob> <path in the branch> <target>
  local d t; d="$(dirname "$3")"; mkdir -p "$d" || return 1
  t="$d/.duet-$$.tmp"
  # The owner's own line endings, except for scripts: those break on Windows with them.
  case "$2" in *.sh) git cat-file blob "$1" ;; *) git cat-file --filters --path="$2" "$1" ;; esac > "$t" 2>/dev/null && mv -f "$t" "$3" || { rm -f "$t"; return 1; }
}
beside() { # a free name next to the file
  local d="$1" e="" n; case "${d##*/}" in *.*) e=".${d##*.}"; d="${d%.*}" ;; esac
  n="$d (מדואט)$e"; local i=2; while [ -e "$n" ]; do n="$d (מדואט $i)$e"; i=$((i+1)); done; printf '%s' "$n"
}

# One line for every change in a branch that is not settled yet:
#   <kind> TAB <new blob> TAB <path>
# kind: new | update | same | conflict | wait-new | wait-update | wait-conflict | wait-delete | odd
changes() {
  local tip="$1" base meta st p nb ob lb k
  base="$(git merge-base "$tip" "refs/remotes/$R/main")" || { echo "UNRELATED"; return; }
  while IFS= read -r -d '' meta && IFS= read -r -d '' p; do
    set -- $meta; nb="$4"; ob="$3"; st="$5"
    [ "$st" = D ] && nb="D$ob"
    if odd_name "$p"; then
      p="$(printf '%s' "$p" | tr '[:cntrl:]' '?')"; is_done "$nb" "$p" || printf 'odd\t%s\t%s\n' "$nb" "$p"; continue
    fi
    is_done "$nb" "$p" && continue
    lb="$(local_blob "$p")"
    if [ "$2" = "120000" ] || [ "$2" = "160000" ] || through_link "$p"; then k=odd
    elif [ "$st" = "D" ]; then [ "$lb" = none ] && continue; k=wait-delete
    elif [ "$lb" = "$nb" ]; then k=same
    else
      if [ "$lb" = none ] && [ "$st" != A ]; then k=conflict       # the owner removed it here
      elif [ "$lb" = none ]; then k=new
      elif [ "$lb" = "$ob" ] || is_done "$lb" "$p"; then k=update
      else k=conflict; fi
      is_content "$p" || k="wait-$k"
    fi
    printf '%s\t%s\t%s\n' "$k" "$nb" "$p"
  done < <(g diff --raw -z --no-renames --no-abbrev "$base" "$tip")
}
branches() { git for-each-ref --sort=refname --format='%(refname)' "refs/remotes/$R/duet/" "refs/remotes/$R/claude/"; }
settled() { grep -q "^$1" "$BROUGHT" 2>/dev/null; }
settle() { settled "$1" || printf '%s\n' "$1" >> "$BROUGHT"; }
note_of() { git log -1 --format='%ad | %s' --date=format:'%d.%m.%Y %H:%M' "$1"; }

take() { # <kind> <blob> <path>: bring one change in; prints what happened
  local n
  case "$1" in
    same) mark "$2" "$3" ;;
    new|update) if write_file "$2" "$3" "$3"; then mark "$2" "$3"; echo "IN $3"; else echo "FAILED $3"; fi ;;
    conflict) n="$(beside "$3")"; if write_file "$2" "$3" "$n"; then mark "$2" "$3"; echo "BESIDE $n (the owner's own $3 was left as it is)"; else echo "FAILED $3"; fi ;;
    odd) mark "$2" "$3"; echo "SKIPPED $3 (a link, or a name this computer cannot keep)" ;;
  esac
}

find_branch() { # <branch> <sha>: the owner's yes is for what was shown, nothing newer
  TIP="$(git rev-parse -q --verify "refs/remotes/$R/$1^{commit}")" || stop "there is no branch $1"
  [ "${#2}" -ge 7 ] || stop "give the code of the version that was shown"
  case "$TIP" in "$2"*) ;; *) stop "this branch changed since it was shown; run bring and show it again" ;; esac
}

case "$CMD" in
  list|bring)
    N=0; WAIT=0
    for ref in $(branches); do
      tip="$(git rev-parse "$ref")"; b="${ref#refs/remotes/$R/}"
      settled "$tip" && continue
      changes "$tip" > "$ST/changes"
      if [ "$(cat "$ST/changes")" = "UNRELATED" ]; then echo "BRANCH $b does not come from this backup, left alone"; continue; fi
      N=$((N+1)); echo "BRANCH $b ${tip:0:10} | $(note_of "$tip")"
      w=0
      while IFS="$TAB" read -r k blob p; do
        case "$k" in
          wait-*) w=$((w+1)); WAIT=$((WAIT+1)); echo "  WAITS FOR A YES (${k#wait-}) $p" ;;
          *) if [ "$CMD" = bring ]; then take "$k" "$blob" "$p" | sed 's/^/  /'; else [ "$k" = same ] || echo "  READY ($k) $p"; fi ;;
        esac
      done < "$ST/changes"
      [ "$CMD" = bring ] && [ "$w" = 0 ] && [ -z "$(changes "$tip")" ] && settle "$tip"
    done
    if [ "$N" = 0 ]; then echo "NOTHING WAITS: everything from the cloud is already here"
    elif [ "$CMD" = bring ]; then echo "DONE: $N branch(es) read, $WAIT change(s) wait for the owner's yes"; fi
    ;;
  show)
    TIP="$(git rev-parse -q --verify "refs/remotes/$R/${2:-}^{commit}")" || stop "there is no branch ${2:-}"
    BASE="$(git merge-base "$TIP" "refs/remotes/$R/main")" || stop "the branch does not come from this backup"
    echo "BRANCH $2 ${TIP:0:10}"
    changes "$TIP" | while IFS="$TAB" read -r k blob p; do
      case "$k" in wait-*) echo "----- ${k#wait-} $p"; g diff --no-renames "$BASE" "$TIP" -- "$p" | sed -n '/^@@/,$p;/^Binary/p' ;; esac
    done
    ;;
  approve|decline)
    find_branch "${2:-}" "${3:-}"
    changes "$TIP" > "$ST/changes"
    while IFS="$TAB" read -r k blob p; do
      case "$k" in
        wait-delete)
          if [ "$CMD" = decline ]; then mark "$blob" "$p"; echo "KEPT $p"
          else
            # Only a file that the backup still holds exactly as it is here.
            if [ "$(local_blob "$p")" = "$(git rev-parse -q --verify "refs/remotes/$R/main:$p")" ]; then rm -f -- "$p"; mark "$blob" "$p"; echo "REMOVED $p (it stays in the backup's history)"
            else mark "$blob" "$p"; echo "KEPT $p (it changed here since)"; fi
          fi ;;
        wait-*) if [ "$CMD" = decline ]; then mark "$blob" "$p"; echo "DECLINED $p"; else take "${k#wait-}" "$blob" "$p"; fi ;;
        *) take "$k" "$blob" "$p" ;;
      esac
    done < "$ST/changes"
    if [ -z "$(changes "$TIP")" ]; then settle "$TIP"; echo "DONE: $2 is settled"; else echo "PROBLEM: part of $2 could not be written, run it again"; exit 1; fi
    ;;
  *) stop "unknown command $CMD" ;;
esac
