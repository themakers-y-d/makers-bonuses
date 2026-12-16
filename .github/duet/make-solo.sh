#!/bin/bash
# The engines for a project folder of anyone (the public Duet kit) are the
# graduates' engines with other names. One logic, two sets of names: they are
# made from skills/duet and skills/backup by this script and never edited by hand.
#   bash .github/duet/make-solo.sh           write the solo files
#   bash .github/duet/make-solo.sh --check   fail when a solo file is not what would be made now
#
# What changes, and nothing else:
#   remote makers-backup      -> duet-backup        ref refs/makers/backup -> refs/duet/backup
#   .git/makers-duet          -> .git/duet          @makers.local          -> @duet.local
#   MAKERS in names and lines -> Duet               3-work (enters alone)  -> from-phone
set -eu
cd "$(dirname "$0")/../.."
names() {
  LC_ALL=C sed \
    -e 's#refs/makers/backup#refs/duet/backup#g' \
    -e 's#makers-backup#duet-backup#g' \
    -e 's#\.git/makers-duet#.git/duet#g' \
    -e 's#@makers\.local#@duet.local#g' \
    -e 's#MAKERS BACKUP:#DUET BACKUP:#g' \
    -e 's#"MAKERS cloud"#"Duet cloud"#g' \
    -e 's#"MAKERS duet"#"Duet"#g' \
    -e 's#"MAKERS backup"#"Duet backup"#g' \
    "$@"
}
duet() {
  names \
    -e 's#^\# MAKERS duet engine: #\# Duet engine, for any Claude Code project folder: #' \
    -e 's#^\# What enters without a question: finished work, in 3-work, of plain file types\.#\# What enters without a question: finished work, in from-phone, of plain file types.#' \
    -e 's#^\# Who the owner is, the team, the memory, settings, rules, pages and code wait\.#\# Everything else in the project waits: code, settings, rules, pages and any other folder.#' \
    -e 's#case "\$1" in 3-work/\*) ;; \*) return 1 ;; esac#case "$1" in from-phone/*) ;; *) return 1 ;; esac#' \
    -e 's#the backup gift is not connected here#the backup is not connected here#' \
    skills/duet/duet.sh
}
backup() {
  names \
    -e 's#^\# MAKERS backup engine\. Takes a snapshot of the system folder and sends it to#\# Backup engine for a Claude Code project folder. Takes a snapshot of the folder and sends it to#' \
    -e 's#restore points the Archivist commits are never touched#commits the owner makes are never touched#' \
    skills/backup/backup.sh
}
exclude() {
  names -e 's#^\# What the MAKERS backup never sends to GitHub\.#\# What the Duet backup never sends to GitHub.#' skills/backup/exclude-base
  cat <<'LIST'
# A project folder of any kind: more keys, databases, and folders that are rebuilt
*.key
.npmrc
.netrc
*.sqlite
*.sqlite3
*.db
.vercel/
.netlify/
.next/
.nuxt/
.cache/
.terraform/
venv/
env/
target/
dist/
build/
Pods/
.gradle/
.turbo/
LIST
}
FAIL=0
make() { # <file> <function>
  if [ "${CHECK:-}" = 1 ]; then
    if "$2" | cmp -s - "$1"; then echo "SAME $1"; else echo "DIFFERENT $1 (run .github/duet/make-solo.sh)"; FAIL=1; fi
  else "$2" > "$1"; echo "MADE $1"; fi
}
[ "${1:-}" = "--check" ] && CHECK=1
make skills/duet-solo/duet.sh duet
make skills/backup-solo/backup.sh backup
make skills/backup-solo/exclude-base exclude
# Every change above must have happened, and nothing of MAKERS may be left in what a stranger runs.
grep -q 'case "$1" in from-phone/\*) ;;' skills/duet-solo/duet.sh || { echo "NOT MADE: the folder that enters alone"; FAIL=1; }
grep -q '^REMOTE="duet-backup"$' skills/backup-solo/backup.sh || { echo "NOT MADE: the remote of the backup"; FAIL=1; }
for f in skills/duet-solo/duet.sh skills/backup-solo/backup.sh skills/backup-solo/exclude-base skills/duet-solo/SKILL.md skills/backup-solo/SKILL.md; do
  if LC_ALL=C grep -n -i -E 'makers|3-work|morty|archivist|gift' "$f"; then echo "LEFT OVER in $f"; FAIL=1; fi
done
# The two solo SKILL.md files are written by hand, for a stranger, so they are not
# made from the graduates' ones. What they tell Claude to run must still exist:
# every engine command is one the engine knows, every file is one the install
# writes, and every ref or state folder is the solo one.
for f in skills/duet-solo/SKILL.md skills/backup-solo/SKILL.md; do
  for c in $(LC_ALL=C grep -o -E '(duet|backup)\.sh [a-z]+' "$f" | sort -u | tr ' ' ':'); do
    e=skills/duet-solo/duet.sh; case "$c" in backup*) e=skills/backup-solo/backup.sh ;; esac; w="${c#*:}"
    LC_ALL=C grep -q -E "(\"\\\$(CMD|MODE)\" = \"$w\"|^  ([a-z]+\|)*$w(\|[a-z]+)*\))" "$e" || { echo "UNKNOWN COMMAND in $f: ${c%%:*} $w"; FAIL=1; }
  done
  for p in $(LC_ALL=C grep -o -E '\.claude/skills/[A-Za-z0-9_./-]*[A-Za-z0-9_]' "$f" | sort -u); do
    case "$p" in .claude/skills/duet|.claude/skills/duet-backup|.claude/skills/duet/SKILL.md|.claude/skills/duet/duet.sh|.claude/skills/duet-backup/SKILL.md|.claude/skills/duet-backup/backup.sh|.claude/skills/duet-backup/exclude-base) ;;
      *) echo "UNKNOWN FILE in $f: $p"; FAIL=1 ;; esac
  done
  for r in $(LC_ALL=C grep -o -E 'refs/[a-z/]*[a-z]|\.git/[a-z-]*[a-z]' "$f" | sort -u); do
    case "$r" in refs/duet/backup|.git/duet|.git/duet-backup) ;; *) echo "UNKNOWN REF OR FOLDER in $f: $r"; FAIL=1 ;; esac
  done
done
exit $FAIL
