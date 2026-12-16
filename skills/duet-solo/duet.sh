#!/bin/bash
# Duet engine, for any Claude Code project folder: the road between the owner's computer and the sessions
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

# What enters without a question: finished work, in from-phone, of plain file types.
# Everything else in the project waits: code, settings, rules, pages and any other folder.
lower() { printf '%s' "$1" | tr 'A-Z' 'a-z'; }
is_content() {
  case "$1" in from-phone/*) ;; *) return 1 ;; esac
  # hidden names, names Claude Code reads as rules, and Windows short names (CLAUDE~1)
  local r=1; shopt -s nocasematch   # no program per file: the bash of a Mac is slow to start one
  case "/$1" in */.*|*/claude*|*/agents*|*~[0-9]*) ;; *)
    case "${1##*/}" in *.md|*.txt|*.csv|*.png|*.jpg|*.jpeg|*.webp|*.gif|*.pdf|*.docx|*.xlsx|*.pptx) r=0 ;; esac ;; esac
  shopt -u nocasematch; return $r
}
# Names that mean one thing in git and another on a Mac or on Windows, or that
# could pass for a line of this script's own output.
KELVIN="$(printf '\342\204\252')"; LONGS="$(printf '\305\277')"   # a Mac reads these as K and S
odd_name() {
  case "$1" in *[[:cntrl:]]*|*\\*|*:*|/*|*"$KELVIN"*|*"$LONGS"*) return 0 ;; esac
  case "/$1/" in */../*|*/./*|*//*|*" /"*|*./*) return 0 ;; esac
  return 1
}

# ---------------------------------------------------------------- the cloud
if [ "$CMD" = "open" ] || [ "$CMD" = "close" ]; then
  [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || stop "open and close are for a cloud session; on the owner's computer use list or bring"
  me() { git -c user.name="Duet cloud" -c user.email="cloud@duet.local" -c core.quotepath=off "$@"; }
fi

# Work from an earlier cloud session that the computer has not taken yet: only
# what would enter by itself. A change that still waits for the owner's yes is
# never put in front of a new session.
carry() { # <tip>
  local tip="$1" base meta p cur n=0
  base="$(git merge-base "$tip" origin/main)" || return 1
  while IFS= read -r -d '' meta && IFS= read -r -d '' p; do
    set -- $meta
    [ "$5" = D ] && continue
    case "$2" in 100*) ;; *) continue ;; esac
    odd_name "$p" && continue; is_content "$p" || continue
    cur="$(git rev-parse -q --verify "HEAD:$p" || echo 0000000000000000000000000000000000000000)"
    [ "$cur" = "$3" ] || continue                    # the latest backup already has something newer
    mkdir -p "$(dirname "$p")" && git cat-file blob "$4" > "$p" && git add -- "$p" && n=$((n+1))
  done < <(g diff --raw -z --no-renames --no-abbrev "$base" "$tip")
  [ "$n" -gt 0 ] && me commit -q -m "carried from an earlier session" -m "carried $tip"
}

if [ "$CMD" = "open" ]; then
  TOPIC="$(printf '%s' "${2:-work}" | tr 'A-Z ' 'a-z-' | tr -cd 'a-z0-9-' | cut -c1-30)"; TOPIC="${TOPIC:-work}"
  [ -z "$(git status --porcelain)" ] || stop "there are unsaved changes in this session; close them first"
  DEEP=""; [ "$(git rev-parse --is-shallow-repository)" = "true" ] && DEEP="--unshallow"
  git fetch -q --no-tags $DEEP origin "+refs/heads/main:refs/remotes/origin/main" "+refs/heads/duet/*:refs/remotes/origin/duet/*" || stop "GitHub does not answer"
  BR="duet/$(TZ=Asia/Jerusalem date +%Y-%m-%d-%H%M%S)-$TOPIC"
  git checkout -q --no-track -b "$BR" origin/main || stop "could not open a branch"
  # Newest first: the latest text wins. A session that a newer one already
  # carried is inside the newer one, as it was or as it was changed there.
  SEEN=" "
  for r in $(git for-each-ref --sort=-refname --format='%(refname)' refs/remotes/origin/duet/); do
    t="$(git rev-parse "$r")"
    IN="$(git log --format=%b "origin/main..$t" | sed -n 's/^carried \([0-9a-f]\{40\}\)$/\1/p' | tr '\n' ' ')"
    case "$SEEN" in *" $t "*) SEEN="$SEEN$IN"; continue ;; esac
    SEEN="$SEEN$IN"
    grep -q "^$t" "$BROUGHT" 2>/dev/null && continue
    carry "$t" && echo "CARRIED ${r#refs/remotes/origin/}"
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
R="duet-backup"
git remote get-url "$R" >/dev/null 2>&1 || stop "the backup is not connected here (remote $R missing)"
ST=".git/duet"; mkdir -p "$ST" || stop "cannot write to .git"
DONE="$ST/done"; touch "$DONE"
TAB="$(printf '\t')"; ZERO=0000000000000000000000000000000000000000

LOCK="$ST/lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  O="$(cat "$LOCK/pid" 2>/dev/null)"
  if [ -n "$O" ] && kill -0 "$O" 2>/dev/null && [ -z "$(find "$LOCK" -maxdepth 0 -mmin +60 2>/dev/null)" ]; then stop "another bring is running right now, try again in a minute"; fi
  rm -rf "$LOCK"; mkdir "$LOCK" || stop "cannot write to .git"
fi
echo $$ > "$LOCK/pid"; trap 'rm -rf "$LOCK"' EXIT

git fetch -q --no-tags --prune "$R" "+refs/heads/main:refs/remotes/$R/main" "+refs/heads/duet/*:refs/remotes/$R/duet/*" "+refs/heads/claude/*:refs/remotes/$R/claude/*" 2>"$ST/err" \
  || stop "GitHub does not answer: $(tr '\n' ' ' < "$ST/err" | cut -c1-200)"

# The last snapshot this computer sent. Everything is measured from it and not
# from main on GitHub, which somebody may have moved.
SNAP="$(git rev-parse -q --verify "refs/duet/backup^{commit}" || git rev-parse -q --verify "refs/remotes/$R/main^{commit}")" || stop "there is no backup to compare with yet"
MAIN="$(git rev-parse "refs/remotes/$R/main")"
if ! git merge-base --is-ancestor "$MAIN" "$SNAP"; then
  # Somebody merged cloud work into main, or wrote there. It is kept under its own
  # name and brought like any branch. The backup could not be sent on top of it,
  # so a joint is added: the files are this computer's, the history holds both.
  if ! git merge-base "$MAIN" "$SNAP" >/dev/null; then echo "NOTE: main on GitHub has another history, not this computer's backup."
  elif [ -n "$(git log --format=%H --author=backup@duet.local "$SNAP..$MAIN")" ]; then echo "NOTE: another computer is backing up to the same place. One backup comes from one computer."
  else
    for ref in $(git for-each-ref --format='%(refname)' "refs/remotes/$R/merged/"); do git merge-base --is-ancestor "$ref" "$MAIN" && git update-ref -d "$ref"; done
    git update-ref "refs/remotes/$R/merged/${MAIN:0:10}" "$MAIN"
    case "$CMD" in bring|approve|decline)
      J="$(git -c user.name="Duet" -c user.email="duet@duet.local" commit-tree "$SNAP^{tree}" -p "$SNAP" -p "$MAIN" -m "joined with work merged on GitHub")" \
        && git update-ref refs/duet/backup "$J" "$SNAP" 2>/dev/null && SNAP="$J" && echo "NOTE: work was merged on GitHub. It is read here, and the backup goes on." ;;
    esac
  fi
fi

# The last snapshot of this computer that a branch started from. Only this
# computer's own line counts, so a branch that was merged on GitHub keeps its start.
# No "< <(...)" on this side: the bash of a Mac (3.2) runs out of them after a few hundred files.
base_of() { git rev-list "$1" > "$ST/rl1"; git rev-list --first-parent "$SNAP" > "$ST/rl2"; awk 'NR==FNR{a[$0];next} $0 in a{print;exit}' "$ST/rl1" "$ST/rl2"; }

# done: "<snapshot> <old blob> <new blob> <branch> <path>". A change was decided on
# here when that snapshot was the latest. A branch that started from that snapshot
# or before it may carry the same change again, and it is skipped. One that started
# later made the change on purpose, and it counts as new. Two more cases are not done:
# the branch that was marked went on to another version, and this computer holds an
# earlier step of the same branch, so the work went on, or back, after that step.
marks() { P="$1" awk '{i=length($1 $2 $3 $4)+5} substr($0,i)==ENVIRON["P"] {print $1,$2,$3,$4}' "$DONE"; }
is_done() { # <base> <old> <new> <path> <tip>
  local at o n b own=1 any=1 L
  L="$(marks "$4")"; [ -n "$L" ] || return 1
  while read -r at o n b; do
    git merge-base --is-ancestor "$1" "$at" 2>/dev/null || continue
    if [ "$b" = "$B" ]; then own=2; [ "$o $n" = "$2 $3" ] && own=0; elif [ "$o $n" = "$2 $3" ]; then any=0; fi
  done <<< "$L"
  case "$own" in 0) return 0 ;; 2) return 1 ;; esac
  [ "$any" = 0 ] || return 1
  at="$(local_blob "$4")"; [ "$at" != "$3" ] && own_step "$1" "$5" "$4" "$at" && return 1
  return 0
}
mark() { printf '%s %s %s %s %s\n' "$SNAP" "$1" "$2" "$B" "$3" >> "$DONE"; }

# A folder on the way that is a link could lead outside the system.
through_link() { local d="$1"; while [ "$d" != "${d%/*}" ]; do d="${d%/*}"; [ -L "$d" ] && return 0; done; [ -L "$1" ]; }
local_blob() { if [ -f "$1" ]; then git hash-object --path="$1" -- "$1" 2>/dev/null || echo unreadable; elif [ -e "$1" ]; then echo folder; else echo none; fi; }
# The version on this computer was written by an earlier step of this same branch.
own_step() { g log --format= --raw --no-abbrev --no-renames -m "$1..$2" -- ":(literal)$3" | awk -v b="$4" '$4==b{f=1} END{exit !f}'; }
beside() { # a free name next to the file
  local d="$1" e="" n; case "${d##*/}" in *.*) e=".${d##*.}"; d="${d%.*}" ;; esac
  n="$d (מדואט)$e"; local i=2; while [ -e "$n" ]; do n="$d (מדואט $i)$e"; i=$((i+1)); done; printf '%s' "$n"
}
# Writes only if the file is still what it was when it was read; 2 = it changed.
write_file() { # <blob> <path in the branch> <target> <expected local blob>
  local d t; d="$(dirname "$3")"; mkdir -p "$d" || return 1
  t="$d/.duet-$$.tmp"
  # The owner's own line endings, except for scripts: those break on Windows with them.
  case "$2" in *.sh) git cat-file blob "$1" ;; *) git cat-file --filters --path="$2" "$1" ;; esac > "$t" 2>/dev/null || { rm -f "$t"; return 1; }
  [ "$(local_blob "$3")" = "$4" ] || { rm -f "$t"; return 2; }
  mv -f "$t" "$3" || { rm -f "$t"; return 1; }
}

# One line for every change in a branch that is not settled yet:
#   <kind> TAB <old blob> TAB <new blob> TAB <blob here> TAB <path>
# kind: new | update | same | conflict | wait-new | wait-update | wait-conflict | wait-delete | odd | locked
raw_changes() { # <base> <tip>: what git sees, and what the branch wrote and then took back, when this computer holds it
  g diff --raw -z --no-renames --no-abbrev "$1" "$2"
  local p ob nb lb
  { g diff --name-only -z --no-renames "$1" "$2" | tr '\0' '\n'; echo; } > "$ST/net"
  # only paths that the branch touched and that came out as they were at its start
  g log --format= --name-only -z --no-renames -m "$1..$2" | tr '\0' '\n' | LC_ALL=C sort -u \
    | LC_ALL=C grep -vxFf "$ST/net" | while IFS= read -r p; do
    [ -n "$p" ] && ! odd_name "$p" && ! through_link "$p" || continue
    ob="$(git rev-parse -q --verify "$1:$p" || echo $ZERO)"; nb="$(git rev-parse -q --verify "$2:$p" || echo $ZERO)"
    [ "$ob" = "$nb" ] || continue
    lb="$(local_blob "$p")"; case "$lb" in none|folder|unreadable|"$nb") continue ;; esac
    own_step "$1" "$2" "$p" "$lb" || continue
    if [ "$nb" = "$ZERO" ]; then printf ':100644 000000 %s %s D\0%s\0' "$ZERO" "$ZERO" "$p"; else printf ':100644 100644 %s %s M\0%s\0' "$ob" "$nb" "$p"; fi
  done
}
changes() {
  local tip="$1" base meta st p nb ob lb k
  base="$(base_of "$tip")"; [ -n "$base" ] || { echo "UNRELATED"; return; }
  raw_changes "$base" "$tip" > "$ST/raw"
  while IFS= read -r -d '' meta && IFS= read -r -d '' p; do
    set -- $meta; ob="$3"; nb="$4"; st="$5"; lb=none
    if odd_name "$p" || [ "$2" = "120000" ] || [ "$2" = "160000" ] || through_link "$p"; then
      p="$(printf '%s' "$p" | tr '[:cntrl:]' '?')"; k=odd; is_done "$base" "$ob" "$nb" "$p" "$tip" && continue
    else
      is_done "$base" "$ob" "$nb" "$p" "$tip" && continue
      lb="$(local_blob "$p")"
      if [ "$lb" = unreadable ]; then k=locked
      elif [ "$st" = "D" ]; then [ "$lb" = none ] && continue; k=wait-delete
      elif [ "$lb" = "$nb" ]; then k=same
      else
        if [ "$lb" = none ] && [ "$st" != A ]; then k=conflict       # the owner removed it here
        elif [ "$lb" = none ]; then k=new
        elif [ "$lb" = "$ob" ]; then k=update
        elif [ "$lb" != folder ] && own_step "$base" "$tip" "$p" "$lb"; then k=update
        else k=conflict; fi
        is_content "$p" || k="wait-$k"
      fi
    fi
    printf '%s\t%s\t%s\t%s\t%s\n' "$k" "$ob" "$nb" "$lb" "$p"
  done < "$ST/raw"
}
branches() { git for-each-ref --sort=refname --format='%(refname)' "refs/remotes/$R/duet/" "refs/remotes/$R/claude/"; git for-each-ref --format='%(refname)' "refs/remotes/$R/merged/"; }
settled() { grep -q "^$1" "$BROUGHT" 2>/dev/null; }
settle() { settled "$1" || printf '%s\n' "$1" >> "$BROUGHT"; git update-ref -d "refs/remotes/$R/merged/${1:0:10}"; }
# A branch that still waits and is also inside what was merged is asked about once.
asked_already() { # <merged tip>
  local o; for o in $(git for-each-ref --format='%(objectname)' "refs/remotes/$R/duet/" "refs/remotes/$R/claude/"); do settled "$o" || { git merge-base --is-ancestor "$o" "$1" && return 0; }; done; return 1
}
note_of() { git log -1 --format='%ad | %s' --date=format:'%d.%m.%Y %H:%M' "$1"; }

put_beside() { local n; n="$(beside "$3")"; if write_file "$2" "$3" "$n" none; then mark "$1" "$2" "$3"; echo "BESIDE $n (the owner's own $3 was left as it is)"; else echo "FAILED $3"; fi; }
take() { # <kind> <old> <new> <here> <path>: bring one change in; prints what happened
  case "$1" in
    same) mark "$2" "$3" "$5" ;;
    new|update) write_file "$3" "$5" "$5" "$4"
      case $? in 0) mark "$2" "$3" "$5"; echo "IN $5" ;; 2) put_beside "$2" "$3" "$5" ;; *) echo "FAILED $5" ;; esac ;;
    conflict) put_beside "$2" "$3" "$5" ;;
    locked) echo "FAILED $5 (it could not be read; is it open in another program?)" ;;
    odd) mark "$2" "$3" "$5"; echo "SKIPPED $5 (a link, or a name this computer cannot keep)" ;;
  esac
}
# A delete that is half of a rename by letter case only: on a Mac and on Windows
# both names are the same file.
same_file_stays() { # <tip> <path>
  g ls-tree -r -z --name-only "$1" > "$ST/tree"
  local q; while IFS= read -r -d '' q; do [ "$q" != "$2" ] && [ "$q" -ef "$2" ] && [ "$(lower "$q")" = "$(lower "$2")" ] && return 0; done < "$ST/tree"; return 1
}

find_branch() { # <branch> <sha>: the owner's yes is for what was shown, nothing newer
  B="$1"
  TIP="$(git rev-parse -q --verify "refs/remotes/$R/$1^{commit}")" || stop "there is no branch $1"
  [ "${#2}" -ge 7 ] || stop "give the code of the version that was shown"
  case "$TIP" in "$2"*) ;; *) stop "this branch changed since it was shown; run bring and show it again" ;; esac
}

case "$CMD" in
  list|bring)
    N=0; WAIT=0; : > "$ST/asked"
    for ref in $(branches); do
      tip="$(git rev-parse -q --verify "$ref")" || continue
      HOLD=""; B="${ref#refs/remotes/$R/}"
      settled "$tip" && continue
      changes "$tip" > "$ST/changes"
      case "$B" in merged/*) if asked_already "$tip"; then
        HOLD=1; M="$(grep '^wait-' "$ST/changes" | cut -f3,5 | grep -vxFf "$ST/asked" | grep -c .)"
        [ "$M" = 0 ] || echo "LATER: $M more change(s) from what was merged on GitHub will be asked about after the ones above are settled"
        grep -v '^wait-' "$ST/changes" > "$ST/ready"; mv -f "$ST/ready" "$ST/changes"; fi ;; esac
      [ -s "$ST/changes" ] || { [ "$CMD" = bring ] && [ -z "$HOLD" ] && settle "$tip"; continue; }
      if [ "$(cat "$ST/changes")" = "UNRELATED" ]; then echo "BRANCH $B does not come from this backup, left alone"; continue; fi
      N=$((N+1)); echo "BRANCH $B ${tip:0:10} | $(note_of "$tip")"
      w=0
      while IFS="$TAB" read -r k ob nb lb p; do
        case "$k" in
          wait-*) w=$((w+1)); WAIT=$((WAIT+1)); printf '%s\t%s\n' "$nb" "$p" >> "$ST/asked"; echo "  WAITS FOR A YES (${k#wait-}) $p" ;;
          *) if [ "$CMD" = bring ]; then take "$k" "$ob" "$nb" "$lb" "$p" | sed 's/^/  /'; else [ "$k" = same ] || echo "  READY ($k) $p"; fi ;;
        esac
      done < "$ST/changes"
      [ "$CMD" = bring ] && [ -z "$HOLD" ] && [ "$w" = 0 ] && [ -z "$(changes "$tip")" ] && settle "$tip"
    done
    if [ "$N" = 0 ]; then echo "NOTHING WAITS: everything from the cloud is already here"
    elif [ "$CMD" = bring ]; then echo "DONE: $N branch(es) read, $WAIT change(s) wait for the owner's yes"; fi
    ;;
  show)
    TIP="$(git rev-parse -q --verify "refs/remotes/$R/${2:-}^{commit}")" || stop "there is no branch ${2:-}"
    B="$2"; [ -n "$(base_of "$TIP")" ] || stop "the branch does not come from this backup"
    EMPTY="$(git hash-object -w -t blob --stdin < /dev/null)"
    echo "BRANCH $2 ${TIP:0:10}"
    changes "$TIP" | while IFS="$TAB" read -r k ob nb lb p; do
      case "$k" in wait-*) echo "----- ${k#wait-} $p"
        # against what is on this computer now, because that is what a yes would change
        [ "$nb" = "$ZERO" ] && nb="$EMPTY"
        case "$lb" in none) lb="$EMPTY" ;; folder|unreadable) lb="$ob"; [ "$lb" = "$ZERO" ] && lb="$EMPTY" ;; *) git hash-object -w --path="$p" -- "$p" >/dev/null 2>&1 ;; esac
        T="$(g diff --no-color --no-ext-diff "$lb" "$nb" | sed -n '/^@@/,$p;/^Binary/p')"
        if [ -n "$T" ]; then printf '%s\n' "$T"; else echo "(an empty file)"; fi ;; esac
    done
    ;;
  approve|decline)
    find_branch "${2:-}" "${3:-}"
    changes "$TIP" > "$ST/changes"
    while IFS="$TAB" read -r k ob nb lb p; do
      case "$k" in
        wait-delete)
          if [ "$CMD" = decline ]; then mark "$ob" "$nb" "$p"; echo "KEPT $p"
          elif same_file_stays "$TIP" "$p"; then mark "$ob" "$nb" "$p"; echo "KEPT $p (only the letter case of its name changed)"
          # Only a file that the last snapshot still holds exactly as it is here.
          elif [ "$(local_blob "$p")" = "$(git rev-parse -q --verify "$SNAP:$p")" ]; then rm -f -- "$p"; mark "$ob" "$nb" "$p"; echo "REMOVED $p (it stays in the backup's history)"
          else mark "$ob" "$nb" "$p"; echo "KEPT $p (this version of it is not in the backup)"; fi ;;
        wait-*) if [ "$CMD" = decline ]; then mark "$ob" "$nb" "$p"; echo "DECLINED $p"; else take "${k#wait-}" "$ob" "$nb" "$lb" "$p"; fi ;;
        *) take "$k" "$ob" "$nb" "$lb" "$p" ;;
      esac
    done < "$ST/changes"
    if [ -z "$(changes "$TIP")" ]; then settle "$TIP"; echo "DONE: $2 is settled"; else echo "PROBLEM: part of $2 could not be written, run it again"; exit 1; fi
    ;;
  *) stop "unknown command $CMD" ;;
esac
