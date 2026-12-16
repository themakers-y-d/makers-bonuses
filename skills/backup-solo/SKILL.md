---
name: duet-backup
description: Checks, runs and restores the private GitHub copy of this project folder, the copy that Claude Duet opens in the cloud and that updates itself while the owner works. Use whenever the owner says things like "מתי היה הגיבוי האחרון", "הגיבוי עובד?", "תגבה עכשיו", "גבה", "תחזיר את הקובץ מהגיבוי", "מה היה בקובץ ביום שלישי", "תכבה את הגיבוי", "is my backup working", "back up now", "restore from backup", and whenever a session-start line begins with DUET BACKUP. Always use this instead of running git commands by hand on the private copy. Bringing work back from Duet stays with the duet skill.
---

# The private copy of this project

The engine is `backup.sh`, beside this file. It builds a snapshot of the project folder in its own index, keeps it on the ref `refs/duet/backup`, and sends it through the git remote named `duet-backup` (never `origin`) to the private repository on the owner's GitHub, as its `main`. When the folder has its own git, its branches, commits, staging area and `origin` are never touched, and its history never leaves the computer.

It runs on its own from two hooks in `.claude/settings.local.json`, detached so it never holds the session: at every session start, and after a reply, at most once every three hours. Speak to the owner in their language, in one or two sentences, and never paste raw output at them.

## Is it working

```bash
bash .claude/skills/duet-backup/backup.sh status
```

Say when the last good backup was, in days or hours, and what is kept out on purpose. When there was a problem, say it in their words and offer to fix it now.

## Back up now

```bash
bash .claude/skills/duet-backup/backup.sh now
```

`BACKED UP` is the only success. `PROBLEM` names the cause; the usual ones:

• `no internet connection`: say so, nothing is lost, the next session retries.

• `GitHub refused the upload` with `Authentication` or `403` in it: the login expired. Run `~/.duet-backup/gh/bin/gh auth login --web --clipboard --git-protocol https` in the background (on Windows the file is `gh.exe`), give the owner the code from its output and https://github.com/login/device, wait for `Logged in`, and back up again.

• `GitHub refused the upload` with `rejected` or `fetch first`: GitHub has something this computer does not. Run `bash .claude/skills/duet/duet.sh bring` first, handle what it says with the `duet` skill, and back up again: work from Duet was probably merged on GitHub. When `bring` prints a `NOTE` about another computer, say that one copy can only come from one computer, and ask which computer is the main one. Never force.

## Files kept out on purpose

`status` lists them. A file with something that looks like a token or key inside is kept out so the secret never reaches GitHub. The fix is to move the secret out, into `.env`, which is never backed up; the next backup sees the file is clean and brings it back in by itself. A password written in plain words in a note is not recognised and does go up, so passwords belong in a password manager. A separate git project inside the folder is stored as a pointer only. A file over 49 MB stays out. Videos, audio and zip files are never backed up, by the list in `exclude-base`, and neither is anything the folder's own `.gitignore` leaves out.

## Bring back a file from the backup

First back up now, so what exists today is saved before anything is replaced. Then find the versions:

```bash
git log --format='%h %ad' --date=format:'%d.%m.%Y %H:%M' refs/duet/backup -- "<path>"
```

Show the owner the dates, and after they pick one, write that version beside the current file, never over it:

```bash
git show <hash>:"<path>" > "<path without its ending>.restored.<ending>"
```

Say which file you wrote, and let them decide whether it replaces the current one. A file deleted on the computer is restored the same way, from the last snapshot that still has it.

## A new computer

The files come back from GitHub into a new, empty folder: `git clone https://github.com/<username>/duet-backup.git "<folder name>"`, after logging in to GitHub as in "Back up now". The hooks in `.claude/settings.local.json` are not in the copy on purpose; paste the Duet install message again in the new folder to set them up.

## Switch it off

Remove the two hooks that run `duet-backup/backup.sh` from `.claude/settings.local.json`. The copy stays on GitHub until the owner deletes the repository there, under Settings of `duet-backup`. Duet stops working on this project once the copy stops updating.
