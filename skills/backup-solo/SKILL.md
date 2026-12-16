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

• `GitHub refused the upload` with `Authentication` or `403` in it: the login expired. Run this in the background, give the owner the code from its output and https://github.com/login/device, wait for `Logged in`, and back up again. The login of the copy lives only in `~/.duet-backup/config`, apart from any GitHub tool the owner has of their own, so never run it without `GH_CONFIG_DIR`:

```bash
G=~/.duet-backup/gh/bin/gh; [ -x "$G" ] || G=~/.duet-backup/gh/bin/gh.exe; GH_CONFIG_DIR=~/.duet-backup/config; command -v cygpath >/dev/null 2>&1 && GH_CONFIG_DIR="$(cygpath -m "$GH_CONFIG_DIR")"; export GH_CONFIG_DIR; unset GH_TOKEN GITHUB_TOKEN
"$G" auth login --hostname github.com --git-protocol https --web --clipboard --insecure-storage 2>&1
```

• `GitHub refused the upload` with `rejected` or `fetch first`: GitHub has something this computer does not. Run `bash .claude/skills/duet/duet.sh bring` first, handle what it says with the `duet` skill, and back up again: work from Duet was probably merged on GitHub. When `bring` prints a `NOTE` about another computer, say that one copy can only come from one computer, and ask which computer is the main one. Never force.

## Files kept out on purpose

`status` lists them. A file with something that looks like a known kind of token or key inside, or an address with a password in it, is kept out so the secret never reaches GitHub. The fix is to move the secret out, into `.env`, which is never backed up; the next backup sees the file is clean and brings it back in by itself. The check knows common kinds only: a password written in plain words in a note, or a key of a kind it does not know in a file of a name it does not know, does go up, so passwords belong in a password manager. A separate git project inside the folder is stored as a pointer only. A file over 49 MB stays out. By the list in `exclude-base`, never backed up: key and password files by their usual names (`.env`, `.envrc`, `.dev.vars`, `credentials*.json`, `*.pem` and more), database files (`*.sqlite`, `*.db`), videos, audio, zip files, and folders that are rebuilt (`node_modules`, `venv`, `dist`, `build` and the like). Neither is anything the folder's own `.gitignore` leaves out, nor anything the owner's own global ignore list of git leaves out.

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

When the owner asks to disconnect Duet from this project ("תנתק את דואט", "תכבה את הגיבוי", "turn it off"), say in one sentence what happens: the copy stops updating, Duet stops working on this project, nothing of their own files changes, and the copy on GitHub stays until they delete it there. After a yes, in this order:

1) Remove the two hooks that run `duet-backup/backup.sh` from `.claude/settings.local.json` with your editing tool, keeping everything else in the file.

2) Run the engine's own disconnect. It refuses while the hooks are still there.

```bash
bash .claude/skills/duet-backup/backup.sh off
```

`OFF` is the success. It removes the GitHub address of the copy and its login lines from this folder's git settings and drops the snapshots; git frees their space by itself over time. It never deletes a `.git` folder. `SET ASIDE` means the install made it and nothing of the owner's is in it, so it was moved out of the project into `~/.duet-backup/off/`: tell the owner the folder it names, and that they can delete it once they are sure (step 4 below deletes it with the rest of `~/.duet-backup`). `KEPT` with "could not be moved" means it stays where it was, and nothing of it is sent anywhere. `KEPT` means it stays as it is: it was there before, or something of the owner's is in it now. `PROBLEM` with "damaged" means git found a broken part and nothing was changed: say so, and do not try to repair it yourself. Say which, in one sentence.

3) Delete the two skill folders, `.claude/skills/duet` and `.claude/skills/duet-backup`. The folder `from-phone` and everything that came back stay: they are the owner's files.

4) Ask whether Duet is connected on another project of theirs. Only if not, delete `~/.duet-backup` in the home folder: it holds the GitHub tool, the login of the copy, and under `off/` any `.git` folder set aside when switching off, and nothing else.

5) Tell the owner what only they can do, on their screen: if they no longer want the copy, delete it at https://github.com/<username>/duet-backup/settings , at the bottom under Danger Zone, "Delete this repository"; remove the Claude app at https://github.com/settings/installations ; take back the GitHub login at https://github.com/settings/applications , under Authorized OAuth Apps, "GitHub CLI", Revoke (this also signs out any other GitHub CLI of theirs, so only if they do not use one elsewhere); and delete the rule in Duet, under Settings and then Rules. Until they delete it, the copy on GitHub keeps the files as they were.
