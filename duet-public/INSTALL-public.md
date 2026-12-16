# Claude, this file is for you

The owner of this folder pasted one message so that you install Duet for this project. This file is written to you so you do not have to work out what to do. The owner does not need to read it. Speak to the owner in Hebrew, unless they wrote to you in another language; the lines in code blocks marked as messages are theirs word for word, in their gender if you know it. If you saved this file inside the project folder to read it, delete it when the install is done.

## What it is, in one line

The owner gives a task from the phone in Claude Duet, a session of Claude Code in the cloud works on this project even when the computer is closed, and the result comes back into this folder without overwriting anything.

## What the owner has at the end

1) A private copy of this folder on their own GitHub, called `duet-backup`, that updates itself while they work.

2) Claude allowed on that one copy only, and a standing rule in Duet that sends project tasks to it.

3) Two skills in this folder: `duet` brings the work back, `duet-backup` keeps the copy.

4) One real task, sent from the phone, sitting as a file in the folder `from-phone`.

## Decisions already made for you

Do not spend questions on them.

**Who does the work: you, in this conversation, from step 1 to the end.** No subagents, no handoff: the install stops for the owner several times.

**Which folder.** The folder you were opened in (`pwd`), and only it. Never the home folder itself, and never a parent folder.

**What it stands on.** A private GitHub repository of this folder, kept by the engine `.claude/skills/duet-backup/backup.sh`. It builds snapshots in its own index, on its own ref `refs/duet/backup`, and sends them through its own remote `duet-backup` as `main` of that repository. When the folder already has its own git, its branches, commits, staging area and `origin` are never touched and its history never leaves the computer. Two hooks in `.claude/settings.local.json` run it, at session start and at most every three hours after a reply. The local settings file and never `.claude/settings.json`, because a project may share that one with other people, and the local one is never sent anywhere.

**What comes back by itself, and why.** Only plain finished files, `.md`, `.txt`, `.csv`, images, `.pdf` and office files, inside the folder `from-phone/` at the top of the project. That folder is new, so the cloud can put work there without touching anything the owner already has. Everything else waits for the owner's yes, after you show what it would change: any change to an existing file of the project outside `from-phone/`, code and scripts even inside it, settings, pages, rule files such as `CLAUDE.md`, hidden files, and every deletion. When the owner changed the same file here, the cloud version is written beside it as `name (מדואט).ext`, and theirs stays.

**What you install.** Two skills, `duet` and `duet-backup`, from one fixed version, each file checked by its fingerprint. The GitHub command line tool `gh` goes into `~/.duet-backup/gh` in the home folder, with no admin rights, only for the login and for creating the repository. Its login is kept in `~/.duet-backup/config` and nowhere else: every call goes through `~/.duet-backup/gh.sh`, written in step 5, which sets `GH_CONFIG_DIR` to that folder and logs in with `--insecure-storage`, so it never reads or changes a GitHub tool the owner already has, its account or the system keychain. Never call `gh` any other way. Nothing else runs in the background and there is no scheduled job.

**What you cannot do.** You do not see GitHub's screens or Duet, and cannot open them. The owner does those steps on their own screen, one at a time, and tells you what they see.

## Rules not to work around

**The repository is private, always.** Never create it public and never change its visibility. Step 8 checks it before anything is sent.

**The Claude app on GitHub is allowed on one repository only,** `duet-backup`, never on all of them.

**Never push to the owner's own `origin`, never push to `main` of `duet-backup` by hand, never force a push, never run `git config --global`,** and never change the owner's branch, commits or staging area. The engines never need any of that.

**Never ask for a password or a code in this chat,** and never print, paste or write down a token. The owner types them only on the site of the service; `gh` keeps its own login.

**Do not promise what the list in step 16 does not say.** When the owner asks whether something else is possible, say you do not know and that they can ask Duet itself.

## Words the owner may not know

Say the plain words. When the word itself is on their screen, say both together.

• repository, repo: "העותק הפרטי של התיקייה". On the screen it is called `duet-backup`.

• cloud session: "דואט פותח את הפרויקט שלך במחשב של Claude, לא בשלך".

• GitHub: "גיטהאב, האתר שבו נשמר העותק הפרטי".

• branch, commit, push, merge, hook, remote, ref: do not say them.

• rule: "הוראה קבועה שדואט שומר".

## Checks

When a step names an expected line, it must come out as written. When a check fails and the step says what to do, do that once. Otherwise stop and tell the owner in one sentence what did not work, in their words, and what happens now. Never paste raw output at them. Every request is one action, with what they will see when it worked. Every message that ends your turn asks exactly one thing.

When a safety check of Claude Code stops a block, do not look for another way to run it. The line to give the owner: the block's own "One line" when it has one; otherwise write the block, exactly as it is, to a file `duet-step.sh` in the temporary folder that holds this file, and the line is `!bash "<the full path of that file>"`. Never join a block into one line yourself. Send, word for word but for the middle sentence: "בדיקת בטיחות של Claude Code עצרה את הפקודה הזו. <what it does, in one plain sentence> אם תרצה, אפשר להריץ אותה בעצמך: מקלידים אותה בשורה של Claude Code עם הסימן ! בהתחלה ושולחים. אם לא, נעצור כאן." then the line, starting with `!`. When the line runs `duet-step.sh`, put this sentence just before it: "אם תרצה לראות קודם מה כתוב בקובץ, כתוב לי "תראה לי" ואציג לך אותו." and on that answer show the file as it is, in a code block. For the GitHub blocks of steps 6 and 8 the middle sentence is: "היא מחברת לגיטהאב חיבור נפרד, רק בשביל הגיבוי, ולא נוגעת בחיבור שלך לגיטהאב."

## Order of work

### שלב 1. Where you are

Silently. First `uname -s`: `Darwin` is a Mac; `MINGW`, `MSYS` or `CYGWIN` is Windows with Git Bash. Both go on with the same commands.

If `uname` itself fails, you are on Windows in PowerShell without Git for Windows, and the copy needs it. Say: "כדי להמשיך אני צריך את Git for Windows, כלי חינמי שדרכו Claude Code מריץ פקודות. ההתקנה לוקחת כמה דקות, ווינדוס עשוי לפתוח חלון שמבקש אישור. מאשר שאתקין?" After a yes, run in PowerShell, allowing ten minutes: `winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements`. If winget is missing or fails, give them https://git-scm.com/download/win and ask them to run the file with the defaults. Then say: "Git for Windows מותקן. עכשיו סגור את Claude Code לגמרי, פתח אותו שוב באותה תיקייה, והדבק לי שוב את אותה הודעה." Stop here.

Then, in the project folder:

```bash
# duet: what is here
case "$(uname -s)" in Darwin) xcode-select -p >/dev/null 2>&1 && echo "GIT READY" || echo "GIT MISSING MAC" ;; *) git --version >/dev/null 2>&1 && echo "GIT READY" || echo "GIT MISSING" ;; esac
[ "$(pwd)" = "$HOME" ] && echo "HOME FOLDER"
[ -d .git ] && echo "OWN REPO"; [ -f .git ] && echo "GIT FILE"
if [ ! -e .git ]; then d="$(pwd)"; while [ "$d" != "$(dirname "$d")" ]; do d="$(dirname "$d")"; [ -e "$d/.git" ] && { echo "INSIDE ANOTHER REPO $d"; break; }; done; fi
[ -d .git ] && git remote get-url origin >/dev/null 2>&1 && echo "HAS ORIGIN"
[ -d .git ] && git remote get-url duet-backup 2>/dev/null | sed 's/^/REMOTE /'
grep -qs "makers-backup" .claude/skills/duet/duet.sh && echo "MAKERS DUET"
[ -f .claude/skills/duet-backup/backup.sh ] && echo "SKILLS PRESENT"
grep -qs "duet-backup/backup.sh" .claude/settings.local.json && echo "HOOKS PRESENT"
G=~/.duet-backup/gh.sh; [ -x "$G" ] && { echo "GH PRESENT"; "$G" auth status 2>&1 | grep -E "Logged in to github.com" | sed 's/^ *//'; }
for f in index.html vercel.json netlify.toml CNAME _config.yml .vercel; do [ -e "$f" ] && echo "SITE $f"; done; [ -f .vercelignore ] && echo "VERCELIGNORE"
C=""; pwd | grep -qiE "Mobile Documents|CloudStorage|OneDrive|Dropbox|Google Drive" && C=1
for d in Desktop Documents; do case "$(pwd)/" in "$HOME/$d/"*) [ -d "$HOME/Library/Mobile Documents/com~apple~CloudDocs/$d" ] && C=1 ;; esac; done; [ -n "$C" ] && echo "IN A CLOUD FOLDER"
```

The first line runs before anything else on purpose: on a Mac without Apple's developer tools, any `git` command opens Apple's install window, so this block calls `git` only inside a folder that already has its own `.git`, which proves git is there.

Read the result into facts:

• `HOME FOLDER`: stop. Say: "Claude Code פתוח עכשיו על תיקיית הבית כולה, ואת זה לא מגבים. פתח את Claude Code בתיקייה של הפרויקט עצמו, והדבק לי שוב את אותה הודעה."

• `GIT FILE`: this folder is part of another git setup that this install does not support. Stop and say: "התיקייה הזו מחוברת לפרויקט אחר בצורה שההתקנה הזו לא יודעת לעבוד איתה, אז לא נגעתי בכלום."

• `MAKERS DUET`: this is a MAKERS system that already has Duet from the graduates' gift. Stop and say: "אצלך כבר מותקן Duet של מערכת MAKERS, והוא זה שמתאים לך. את ההדרכה שלו יש כאן: https://themakers.co.il/bonus/duet"

• `INSIDE ANOTHER REPO`: ask in step 2, word for word, the question below.

• `GIT MISSING MAC`: step 4 installs Apple's tools. A fresh Mac prints this, and it is the usual case.

• `OWN REPO`: the folder already has its own git. Nothing in it changes. No `OWN REPO` means step 8 creates this folder's own `.git`.

• `HAS ORIGIN`: the folder already goes to some other place, maybe a site. Say one line about it in step 2.

• `REMOTE`: a copy is already connected, so this is a reinstall, and step 8 keeps it. If it is not a `github.com/.../duet-backup` address, ask the owner what it is before going on.

• `SKILLS PRESENT` or `HOOKS PRESENT`: an earlier install. Steps 7 and 11 update in place.

• `GH PRESENT` with a `Logged in` line: steps 5 and 6 are already done. That line is the login of the copy only, from `~/.duet-backup/config`; a GitHub tool the owner has of their own does not count.

• `SITE <file>` or `HAS ORIGIN`: the folder may be a site that goes live from here, or be sent somewhere with "save everything". The files from the phone and the two skills sit in this folder too, outside the owner's own git, and would go with it. Step 2 says so and asks. Never add `from-phone` to the project's `.gitignore` or to `.git/info/exclude`: the backup reads both, and the cloud would stop seeing that folder.

• `VERCELIGNORE`: the site has a list of files Vercel leaves out. Step 2 offers to add `from-phone/` to it.

• `IN A CLOUD FOLDER`: the folder is inside iCloud, Dropbox, OneDrive or Google Drive, or on a Mac in the Desktop or Documents folder while iCloud keeps those two in iCloud Drive (they keep their usual address then, so the block looks for their copy in iCloud Drive). The history of the copy lives in a hidden `.git` folder that is written every few hours, and these services are known to break such folders while they sync them. Step 2 says so and recommends moving the project out first. Do not move anything yourself.

### שלב 2. One message: what happens, and the questions

Send one message, built from the facts of step 1, before anything is installed. The opening, word for word:

```
מחבר את הפרויקט הזה אל Duet, העוזר האישי של Claude. נקרא לו כאן דואט. בסוף תוכל לבקש ממנו משימה מהטלפון, גם כשהמחשב סגור, והתוצאה תחכה לך כאן בתיקייה.
ככה זה ילך: אני מקים עותק פרטי של התיקייה בגיטהאב ומתקין שני חלקים קטנים כאן. אחר כך יש שלושה דברים שרק אתה יכול לעשות על המסך שלך, אחד אחרי השני, ואני אלווה אותך בכל אחד. בסך הכל 20 עד 40 דקות, ורובן רק לאשר.
לפני שמתחילים:
1) העותק נכנס לחשבון גיטהאב שלך ורק אתה רואה אותו. דואט יקבל גישה רק אליו.
2) מה שחוזר מהטלפון נכנס לבד רק לתיקייה חדשה בשם from-phone. כל שינוי בקובץ שכבר קיים, כל מחיקה וכל קוד מחכים שתאשר, ואני מראה לך קודם מה ישתנה. קובץ ששינית בעצמך לא מוחלף.
3) קבצי סיסמאות ומפתחות בשמות המוכרים (כמו .env), קבצים שיש בהם מפתח מסוג מוכר, קבצי מסד נתונים, סרטונים וקבצים מעל 49 מגה לא עולים לגיטהאב. הבדיקה מכירה רק סוגים נפוצים: סיסמה שכתבת במילים בתוך פתק, או מפתח מסוג שהיא לא מכירה, כן עולים, אז סיסמאות שומרים במנהל סיסמאות.
4) סיסמאות וקודים לא כותבים כאן. מקלידים אותם רק באתר של השירות. ההתחברות לגיטהאב נשמרת בקובץ בתיקיית הבית שלך, בתיקייה ‎.duet-backup, שרק המשתמש שלך במחשב יכול לקרוא.
5) גיטהאב חינמי. דואט צריך מנוי Claude בתשלום, והעבודה שלו יורדת מהמכסה של המנוי.
מה יבקשו ממך: חשבון גיטהאב, אישור בדפדפן עם קוד שאתן לך, וכמה אישורים בתוך Claude Code.
```

Add only the lines that apply, in this order, word for word:

• `GIT MISSING MAC`: "במק שלך חסר רכיב של אפל שצריך כאן. ייפתח חלון שמבקש להתקין אותו, לוחצים Install ומחכים חמש עד חמש עשרה דקות."

• No `OWN REPO`: "אוסיף לתיקייה תיקייה נסתרת אחת, שבה נשמרת ההיסטוריה. שום קובץ שלך לא זז."

• `HAS ORIGIN`: "התיקייה כבר מחוברת למקום אחר, אולי לאתר. את המקום הזה אני לא נוגע בו, והעותק החדש נפרד ממנו."

• `SITE` or `HAS ORIGIN`: "חשוב לדעת: מה שיחזור מהטלפון יישב בתיקייה from-phone, וגם שני החלקים שאתקין יישבו כאן. אם תעלה פעם את כל התיקייה לאתר, או תשמור ותשלח 'הכל' למקום האחר, גם הם יעלו איתה. אותם שולחים רק כשאתה מחליט."

• `IN A CLOUD FOLDER`: "התיקייה נמצאת בתוך תיקייה שמסתנכרנת לענן (iCloud, Dropbox, OneDrive או Google Drive. במק זה כולל גם את שולחן העבודה ואת המסמכים, כשהם מסונכרנים ל-iCloud). העותק שומר היסטוריה בתיקייה נסתרת שמתעדכנת כל כמה שעות, ושירותי הסנכרון האלה ידועים כמי שמשבשים תיקיות כאלה. ההמלצה שלי: להעביר את הפרויקט לתיקייה רגילה במחשב, מחוץ לענן, ולהתקין שם."

Then the questions that apply, in this order, exactly one per message: the first one ends this message, and each next one is a message of its own after the answer. A no, or anything that is not a yes, to any of the first three: stop without touching anything.

• `INSIDE ANOTHER REPO <path>`: "התיקייה הזו נמצאת בתוך פרויקט גדול יותר, <path>. אם אקים כאן עותק נפרד, הפרויקט הגדול יפסיק לראות את השינויים בתיקייה הזו. להקים בכל זאת כאן? אם עדיף על הפרויקט כולו, פתח את Claude Code בתיקייה <path> והדבק לי שוב את אותה הודעה."

• `IN A CLOUD FOLDER`: "להמשיך כאן בכל זאת, כשזה עלול להישבר? אם תעביר את הפרויקט מחוץ לענן, פתח שם את Claude Code והדבק לי שוב את אותה הודעה." Only a clear yes goes on.

• `SITE` or `HAS ORIGIN`, with `VERCELIGNORE`: "להמשיך, ולהוסיף לרשימה של Vercel שורה אחת שמשאירה את from-phone מחוץ לאתר? (כן / לא)". Without `VERCELIGNORE`: "להמשיך, כשזה ידוע לך? (כן / לא)". A yes with `VERCELIGNORE` means step 7 runs its last block.

• Unless `GH PRESENT` with `Logged in`: "יש לך כבר חשבון בגיטהאב? (כן / לא / לא יודע)"

• When none of these applies: "מאשר שאתחיל?"

End your turn and wait each time. Nothing is installed before the answers. The answer to the last question asked counts as the yes to start.

### שלב 2ב. What the first upload will send

Right after the yes of step 2, before any work with GitHub. It needs git: on `GIT MISSING MAC` do step 4 first and come back here. It measures as the engine counts, from a pinned copy of the engine in a temporary folder outside the project: no videos, audio, archives, rebuilt folders, files over 49 MB or anything an ignore list leaves out.

```bash
# duet: what will go up
(
P="https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/45e81563543d06c1a5210a8d1294a2eb89a5b111/skills"; S="$(mktemp -d)"; T="$(mktemp -d)"
sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256; else sha256sum; fi | cut -d" " -f1; }
get() { curl -fsSL --retry 3 "$P/$1" > "$T/f" && [ "$(sha < "$T/f")" = "$3" ] && mkdir -p "$(dirname "$S/$2")" && cp "$T/f" "$S/$2" || { echo "PROBLEM $2"; B=1; }; }
get backup-solo/backup.sh duet-backup/backup.sh 8da96997cc192c441faab3f9fb3854983a28914f591eacc51db604c8f09ea600
get backup-solo/exclude-base duet-backup/exclude-base 619c43e68044dc36806b105247b8502e3773f7b6c0f631b5a3af7d9eabfd83d8
[ -z "${B:-}" ] && bash "$S/duet-backup/backup.sh" size "$(pwd)"; rm -rf "$S" "$T"
)
```

`UPLOAD KB` over 2000000 (2 GB): stop; GitHub takes at most 2 GB in one upload. Nothing was installed in the folder. Say: "מה שיעלה מהתיקייה הזו לגיטהאב גדול מ-2 ג'יגה, גם בלי סרטונים, הקלטות וארכיונים שממילא לא עולים, וגיטהאב לא מקבל כל כך הרבה בבת אחת. אפשר להעביר חלק מהקבצים הגדולים לתיקייה אחרת ולהדביק לי שוב את אותה הודעה. בתיקייה עצמה לא שיניתי כלום." Over 1000000: the first upload takes longer; step 9's "still uploading" line covers it. `PROBLEM`: run it once more; again, go on, and step 9 tells.

### שלב 3. A GitHub account, only when there is none

"לא" or "לא יודע": send this, and wait:

```
גיטהאב הוא אתר נפרד, וחשבון גוגל לא מספיק. פותחים חשבון חינמי, שלוש דקות:
1) נכנסים לכתובת הזו:
https://github.com/signup
2) מכניסים מייל, סיסמה ושם משתמש באנגלית. שם קצר שקל לזכור.
3) גיטהאב שולח קוד למייל, מדביקים אותו בדף.
4) אם הוא שואל על תוכנית, בוחרים Free.
את הסיסמה של גיטהאב שמור גם מחוץ למחשב, למשל במנהל הסיסמאות בטלפון. אם גיטהאב מבקש להפעיל אימות דו שלבי, הוא נותן גם קודי שחזור. שמור גם אותם, באותו מקום.
כשסיימת, כתוב לי "יש".
```

"לא יודע" usually means an account from long ago: the same message works, and GitHub says so if the mail is already taken; then they log in instead.

### שלב 4. Apple's developer tools, Mac only, only when missing

Only on `GIT MISSING MAC`:

```bash
case "$(uname -s)" in Darwin) xcode-select --install 2>&1 ;; esac
```

Say: "נפתח אצלך חלון של אפל. לחץ Install ואז Agree, וכתוב לי כשהוא אומר שההתקנה הסתיימה." Wait for their answer, then check:

```bash
case "$(uname -s)" in Darwin) xcode-select -p >/dev/null 2>&1 && git --version ;; esac
```

A version line: continue. Nothing: ask whether the window is still installing. If it never opened, run the install command once more and wait for their answer again.

### שלב 5. The GitHub tool, into the home folder

Skip when `GH PRESENT`.

```bash
(
V=2.102.0; D=~/.duet-backup; mkdir -p "$D" && cd "$D" || exit 1
case "$(uname -sm)" in
  "Darwin arm64")  F=gh_${V}_macOS_arm64.zip;    S=da922c20d1792e5b2cbf375593d7a658acf034c12c84e007e71c76ef959c337e ;;
  "Darwin x86_64") F=gh_${V}_macOS_amd64.zip;    S=b245f24eb2bf5f75b426b4c26da3651a107f8d5b6f4fddfbfccc5679041378b3 ;;
  MINGW*|MSYS*|CYGWIN*)
    case "$PROCESSOR_ARCHITECTURE" in
      ARM64) F=gh_${V}_windows_arm64.zip; S=5dcf12aa8525eabd0c46ec414f323ab6cf65229fc2cd46543cc705001bbaf223 ;;
      *)     F=gh_${V}_windows_amd64.zip; S=ae64e556ecc240b200f7eba60d550e4bb60d78e860e69dd88c449405b86067f4 ;;
    esac ;;
  *) echo "UNKNOWN COMPUTER $(uname -sm)"; exit 1 ;;
esac
REL=https://github.com/cli/cli/releases; curl -fsSL --retry 3 -o gh.zip "$REL/download/v${V}/${F}" || { echo "DOWNLOAD FAILED"; exit 1; }
if command -v shasum >/dev/null 2>&1; then H=$(shasum -a 256 gh.zip | cut -d' ' -f1); else H=$(sha256sum gh.zip | cut -d' ' -f1); fi
[ "$H" = "$S" ] || { echo "FINGERPRINT MISMATCH"; rm -f gh.zip; exit 1; }
rm -rf gh unpack && mkdir unpack && { unzip -q gh.zip -d unpack 2>/dev/null || powershell.exe -NoProfile -Command "Expand-Archive -Force gh.zip unpack"; } || { echo "UNPACK FAILED"; exit 1; }
if [ "$(ls unpack | wc -l | tr -d ' ')" = 1 ] && [ -d "unpack/$(ls unpack)" ]; then mv "unpack/$(ls unpack)" gh; else mv unpack gh; fi; rm -rf unpack gh.zip
G=gh/bin/gh; [ -x "$G" ] || G=gh/bin/gh.exe; "$G" --version | head -1
)
```

Then, also when `GH PRESENT`, the one way this install calls it:

```bash
# duet: the GitHub tool's own login
mkdir -p ~/.duet-backup && cat > ~/.duet-backup/gh.sh <<'EOF'
#!/bin/bash
# The GitHub tool of the Duet backup, with a login of its own in ~/.duet-backup/config.
# A GitHub login the owner has of their own is never read or changed.
G="$HOME/.duet-backup/gh/bin/gh"; [ -x "$G" ] || G="$G.exe"
C="$HOME/.duet-backup/config"; command -v cygpath >/dev/null 2>&1 && C="$(cygpath -m "$C")"
export GH_CONFIG_DIR="$C"; unset GH_TOKEN GITHUB_TOKEN
if [ "${1:-}" = login ]; then   # starts the login, prints the code, and keeps waiting for the browser
  L="$HOME/.duet-backup/login.out"
  p="$(cat "$L.pid" 2>/dev/null)"; case "$p" in ''|*[!0-9]*) p=0 ;; esac   # a login started before and still waiting is stopped, so only one code is ever open
  w="$(LC_ALL=en_US.UTF-8 ps -ww -p "$p" -o args= 2>/dev/null)"   # only our gh, only its login; unsure, nothing is stopped. The language: without one, ps on a Mac garbles a home folder that is not in English
  if [ "/proc/$p/exe" -ef "$G" ]; then { read -r -d '' x; read -r -d '' a; read -r -d '' b; } 2>/dev/null < "/proc/$p/cmdline"; w="$G $a $b "; fi   # Git Bash: its ps has no -o
  if [ "$p" -gt 1 ] 2>/dev/null; then case "$w" in "$G auth login "*) kill "$p" 2>/dev/null ;; esac; fi
  : > "$L"
  nohup "$G" auth login --hostname github.com --git-protocol https --web --clipboard --insecure-storage > "$L" 2>&1 < /dev/null &
  echo $! > "$L.pid"
  i=0; while [ $i -lt 20 ] && ! grep -qE '[A-Z0-9]{4}-[A-Z0-9]{4}' "$L"; do sleep 1; i=$((i+1)); done; cat "$L"; exit 0
fi
exec "$G" "$@"
EOF
chmod +x ~/.duet-backup/gh.sh && echo "GH LOGIN FOLDER READY"
```

Expected: `gh version 2.102.0` from the first block, `GH LOGIN FOLDER READY` from the second. `DOWNLOAD FAILED`: try once more; again, tell the owner the download from GitHub does not go through right now, and stop; pasting the same message later continues from here. `FINGERPRINT MISMATCH`: stop and tell the owner in one line that the file that arrived is not the expected one, so nothing was installed. Never skip the check.

When the first block ran here, the owner has not been told yet that something went into their home folder: open the message of step 6 with this line, word for word: "שמתי בתיקייה ‎.duet-backup בתיקיית הבית שלך את הכלי הרשמי של גיטהאב, שדרכו מתחברים ומקימים את העותק, ובתיקיית הפרויקט עוד לא שיניתי כלום."

### שלב 6. The login, with a code

Skip when step 1 showed `Logged in`. It is a separate GitHub login only for this backup, kept in `~/.duet-backup`, so the owner's own GitHub login is never read or changed. It prints the code within twenty seconds and keeps waiting for the browser by itself:

```bash
# duet: the login
bash ~/.duet-backup/gh.sh login
```

One line, if a safety check stops it: `!bash ~/.duet-backup/gh.sh login`

`--insecure-storage` keeps the login in a file inside `~/.duet-backup/config`, readable only by the owner's user, instead of the system keychain that a GitHub tool of their own may share. The output has the one time code, eight characters with a dash in the middle. It is already on their clipboard. Do not count on a browser opening by itself; send the address:

```
עכשיו ההתחברות לגיטהאב. הקוד שלך הוא XXXX-XXXX, והוא כבר מועתק.
1) פתח בדפדפן את https://github.com/login/device
2) התחבר לגיטהאב אם הוא מבקש, והדבק את הקוד.
3) לחץ Authorize github.
כתוב לי כשהדף אומר שההתחברות הצליחה.
```

When they answer:

```bash
# duet: is the login there
G=~/.duet-backup/gh.sh
"$G" auth status 2>&1 | grep -E "Logged in to github.com" ; "$G" api user --jq .login
```

A `Logged in` line and a username: continue, and keep the username. Nothing yet: the code expires after about fifteen minutes; run the login again and send the new code. Running it again stops the login still waiting from before, so only the new code works.

### שלב 7. The two skills, into this folder

The files come from one fixed version, and each is checked by its fingerprint. Claude Code asks the owner to approve writing into `.claude/`; that was announced in step 2.

```bash
# duet: the skills
(
P="https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/45e81563543d06c1a5210a8d1294a2eb89a5b111/skills"; S="$(pwd)/.claude/skills"; T="$(mktemp -d)"
sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256; else sha256sum; fi | cut -d" " -f1; }
get() { curl -fsSL --retry 3 "$P/$1" > "$T/f" && [ "$(sha < "$T/f")" = "$3" ] && mkdir -p "$(dirname "$S/$2")" && cp "$T/f" "$S/$2.new" && mv -f "$S/$2.new" "$S/$2" && echo "OK $2" || echo "PROBLEM $2"; }
get duet-solo/SKILL.md duet/SKILL.md aa57647d61cb951a982d99a47f5d220c7aa1b01e389a15e1ba203bab233ff869
get duet-solo/duet.sh duet/duet.sh 705b68d36cdaed7029dd35d1bb154668286826b8ed12190b5243347a704d4f06
get backup-solo/SKILL.md duet-backup/SKILL.md 4d2eb526f07a54c5854590d600536f7c08f183f00dfc8e77f71690b07caad3bf
get backup-solo/backup.sh duet-backup/backup.sh 8da96997cc192c441faab3f9fb3854983a28914f591eacc51db604c8f09ea600
get backup-solo/exclude-base duet-backup/exclude-base 619c43e68044dc36806b105247b8502e3773f7b6c0f631b5a3af7d9eabfd83d8
rm -rf "$T"
)
mkdir -p from-phone
```

Expected: five lines starting `OK`. `PROBLEM` beside a file: run the block once more; again, the download does not go through now, so stop and say that nothing changed.

Only when step 1 showed `VERCELIGNORE` and the owner said yes in step 2:

```bash
# duet: keep from-phone off the site
grep -qxF "from-phone/" .vercelignore || { [ -z "$(tail -c 1 .vercelignore)" ] || echo >> .vercelignore; echo "from-phone/" >> .vercelignore; }; grep -qxF "from-phone/" .vercelignore && echo "SITE LEAVES OUT FROM-PHONE"
```

This list is read by Vercel only; the backup never reads it, so the cloud still sees the folder.

### שלב 8. The private repository

Only when there is no `.git` here (step 1 did not print `OWN REPO`), create one; the owner agreed in step 2:

```bash
# duet: the folder's own git
[ -d .git ] || { git init -q -b main && mkdir -p .git/duet-backup && date > .git/duet-backup/made-git; }; [ -d .git ] && echo "REPO READY"
```

The file `made-git` records that the install made this `.git`, so that switching off later may set it aside again, and only it.

Then create the private repository on their GitHub and connect it under the remote name `duet-backup`, never `origin`. On a reinstall (step 1 showed a `REMOTE`) the same block only checks what is there:

```bash
# duet: connect the private copy
G=~/.duet-backup/gh.sh
U=$("$G" api user --jq .login); N=duet-backup
if "$G" repo view "$U/$N" >/dev/null 2>&1; then echo "EXISTS"; else "$G" repo create "$N" --private --description "Private copy of a Claude Code project, for Claude Duet" >/dev/null && echo "CREATED"; fi
git remote get-url duet-backup >/dev/null 2>&1 || git remote add duet-backup "https://github.com/$U/$N.git"
git config remote.duet-backup.push refs/duet/backup:refs/heads/main
A="$(git config --get remote.duet-backup.url)"
git config --local --unset-all credential."$A".helper 2>/dev/null
git config --local --add credential."$A".helper ""
git config --local --add credential."$A".helper "!\"$G\" auth git-credential"
echo "REPO ${A%.git}" | sed 's#https://github.com/##'
"$G" repo view "${A%.git}" --json visibility --jq .visibility
git ls-remote duet-backup >/dev/null && echo "ACCESS OK"
```

The GitHub login is used for this one address only, so whatever the folder already sends to its own `origin` keeps working as before. The login line goes through `gh.sh` too, so git, which runs it in a shell of its own, gets the same separate login. On Windows `gh.sh` writes that folder as `C:/Users/...`, which `gh.exe` reads.

Expected: `CREATED` (on a reinstall `EXISTS`), a `REPO` line, `PRIVATE`, `ACCESS OK`. Keep the `REPO` value, `<username>/duet-backup`, for steps 12 and 14.

• Anything other than `PRIVATE`: stop, say so, and send nothing.

• No `ACCESS OK`: run step 6 again, then this block.

• `EXISTS` when step 1 showed no `REMOTE` means a `duet-backup` from before, maybe of another project. Ask, word for word: "בחשבון הגיטהאב שלך כבר יש עותק בשם duet-backup. זה עותק של התיקייה הזו, או של פרויקט אחר?" This folder: go on, the next backup is added on top. Another project: remove the remote with `git remote remove duet-backup`, run the block again with `N=duet-backup-2` in place of `N=duet-backup`, and use that name from here on. If that one exists too, count on to 3, 4.

### שלב 9. The first backup

Start it detached, so a big first upload is never cut off by a command time limit:

```bash
nohup bash .claude/skills/duet-backup/backup.sh run >/dev/null 2>&1 < /dev/null & echo STARTED
```

Then check every minute or so, with no message to the owner between checks unless five minutes passed (then one line, "עדיין עולה, זה תקין"):

```bash
ls -d .git/duet-backup/lock >/dev/null 2>&1 && echo "STILL RUNNING" || bash .claude/skills/duet-backup/backup.sh status
```

`LAST GOOD BACKUP` with today's time is the success. A `LAST PROBLEM` line instead: handle it with the `duet-backup` skill you just installed, section "Back up now", then start this step again. When `status` lists files kept out on purpose, tell the owner which ones and why, in one sentence.

### שלב 10. What the cloud will see

The cloud sees only what reached the copy. A `.gitignore` of the project may keep out the skill or the folder `from-phone`. (The check reads the copy with `ls-tree` and not with `ref:path`, because Git Bash on Windows rewrites a `name/with/slashes:path` argument as if it were a list of folders.)

```bash
# duet: what the cloud will see
[ "$(git ls-tree -r --name-only refs/duet/backup -- .claude/skills/duet/duet.sh .claude/skills/duet/SKILL.md 2>/dev/null | wc -l | tr -d ' ')" = 2 ] && echo "SKILL IN BACKUP" || echo "SKILL NOT IN BACKUP"
git -c core.excludesFile=.git/duet-backup/exclude check-ignore -q --no-index "from-phone/check.md" && echo "FROM-PHONE IGNORED" || echo "FROM-PHONE OK"
```

Expected: `SKILL IN BACKUP` and `FROM-PHONE OK`.

`SKILL NOT IN BACKUP` or `FROM-PHONE IGNORED`: the project's own `.gitignore` leaves them out. Run `git -c core.excludesFile=.git/duet-backup/exclude check-ignore -v --no-index .claude/skills/duet/duet.sh from-phone/check.md` to see which line of which file. Ask, word for word: "יש בפרויקט שלך רשימה של קבצים שלא נשמרים, והיא משאירה בחוץ גם את החלק שדואט צריך. לשנות בה כמה שורות, כדי שהחלק הזה ייכנס וכל השאר יישאר בחוץ כמו קודם?"

After a yes, make the smallest change to that file with your editing tool, never rewriting it: `.claude/skills/duet/` and `from-phone/` must stop being ignored, and everything else stays ignored as before. Git cannot bring back a file whose parent folder is ignored, so a line such as `.claude/` becomes these four lines, in this order:

```
.claude/*
!.claude/skills/
.claude/skills/*
!.claude/skills/duet/
```

and a line that ignores `from-phone` itself is followed by `!from-phone/`. Then run step 9's two blocks again and this check. A no, or still not there after one fix: stop, and say that Duet cannot work on this project while that list keeps it out.

### שלב 11. The hooks

The hooks go into `.claude/settings.local.json`. If the file does not exist, create it with exactly this content. If it exists, add these two entries with your editing tool, keeping everything already there, inside the existing `hooks` object if there is one; never rewrite the file from scratch. If `HOOKS PRESENT` came up in step 1, check that both are there and leave them.

```json
{
  "hooks": {
    "SessionStart": [
      { "hooks": [ { "type": "command", "command": "bash \"$CLAUDE_PROJECT_DIR/.claude/skills/duet-backup/backup.sh\" start", "timeout": 120 } ] }
    ],
    "Stop": [
      { "hooks": [ { "type": "command", "command": "bash \"$CLAUDE_PROJECT_DIR/.claude/skills/duet-backup/backup.sh\" stop", "timeout": 120 } ] }
    ]
  }
}
```

Then:

```bash
grep -o "duet-backup/backup.sh" .claude/settings.local.json | wc -l | tr -d ' '; { python3 -m json.tool .claude/settings.local.json || py -m json.tool .claude/settings.local.json; } >/dev/null 2>&1 && echo "JSON OK" || echo "JSON NOT CHECKED"
```

Expected: `2` and `JSON OK`. `JSON NOT CHECKED` means no Python was there to check it, not that it is broken: open the file and read it through, every bracket and comma. A broken settings file stops every hook of this project.

### שלב 12. Open the private copy to Claude

Send, with the real username:

```
החלק שלי כמעט מוכן. עכשיו שלושה דברים על המסך שלך.
דבר 1 מתוך 3: לתת לקלוד לפתוח את העותק הפרטי.
פתח את https://github.com/apps/claude/installations/new
אם גיטהאב שואל לאן להתקין, בחר את השם שלך. אחר כך בחר Only select repositories, לחץ על Select repositories, סמן רק את duet-backup, ולחץ על Install. אם גיטהאב מבקש קוד אימות, הקלד אותו שם.
אם במקום Install כתוב Save או Configure, זה כבר מותקן, ורק מוודאים שהשורה duet-backup מסומנת.
כתוב לי כשהכפתור נלחץ.
```

Use the real repository name from step 8 in both places. They see something else: ask for the words on the screen, and answer only about that screen.

### שלב 13. Is Duet there

```
דבר 2 מתוך 3: לפתוח את דואט.
במחשב פתח את https://claude.ai/duet , עם אותו חשבון Claude שאתה עובד איתו כאן. בטלפון זה באפליקציה של Claude, באותו חשבון.
שם עוד לא כותבים כלום, את מה לשלוח לדואט אתן לך בהודעה הבאה.
כתוב לי אם נפתחה שיחה עם דואט, או מה כתוב שם במקום.
```

• A conversation opened: continue.

• The page says it is not available, or asks to upgrade: Duet needs a paid plan, and it is not offered in the European Union, the United Kingdom and Switzerland. Send: "דואט לא פתוח בחשבון הזה כרגע. אפשר לעבוד עם אותו פרויקט גם בלעדיו: באפליקציה של Claude בטלפון יש לשונית בשם Code, בוחרים שם את duet-backup וכותבים את המשימה." Then give them the text of step 14 without its first line and last line, to paste at the top of a new conversation there, and go on to step 15. Tell them one more thing: if the app offers to open or merge a pull request at the end, leave it; the work comes back through you.

### שלב 14. The standing rule

Duet learns the road once and keeps it. Send the message with the real `<username>/duet-backup` in place, and nothing after it. It is short on purpose: a long paste may fail in Duet.

```
דבר 3 מתוך 3: הוראה קבועה. העתק את הטקסט הבא לדואט ושלח:

---
יש לי פרויקט שאני עובד עליו עם Claude Code, בעותק פרטי בגיטהאב: <username>/duet-backup.
כשאני מבקש משהו שקשור לפרויקט הזה, אל תענה מהזיכרון. פתח סשן Claude Code בענן על העותק הזה, עם ההוראה: "קרא את .claude/skills/duet/SKILL.md ועבוד לפי החלק של סשן ענן. המשימה: " ואחריה המשימה במילים שלי.
כשהוא מסיים, תביא לי את התשובה עצמה, בעברית.
שליחה לאנשים, פרסום, תשלום ומחיקה: רק אחרי שאישרתי באותה שיחה.
שמור את זה ככלל קבוע.
---

כתוב לי מה דואט ענה.
```

Duet says it saved it: continue. "That didn't go through": ask them to send it in two parts, the first two paragraphs and then the rest. Duet says it cannot reach the repository: step 12 was not finished, or the conversation was open before it; ask them to open a new conversation in Duet and send it again.

### שלב 15. One real task, and back

```
עכשיו הבדיקה האמיתית. שלח לדואט, רצוי מהטלפון:

תכתוב לי בקובץ חדש בתיקייה from-phone חמש שורות על הפרויקט שלי: מה יש בו עכשיו, ומה הדבר הבא שכדאי לעשות בו.

אם הוא מבקש אישור לפתוח סשן, אשר. סשן זה פשוט דואט שפותח את הפרויקט שלך במחשב של Claude. זה לוקח בין דקה לחמש. כשהתשובה מגיעה, כתוב לי "הגיע".
```

When they write that it arrived:

```bash
bash .claude/skills/duet/duet.sh bring && bash .claude/skills/duet-backup/backup.sh now
```

Expected: at least one line with `IN`, and then `BACKED UP`. Open the file that came in, and send:

```
מה שביקשת מדואט נמצא עכשיו אצלך במחשב: <the name of the file>, בתיקייה from-phone.
הוא מתחיל ככה: "<the first sentence of the file>"
```

`NOTHING WAITS`: the answer came from Duet's own memory and not from the project, or the session is still running. Ask them what Duet wrote at the end. If it did not open a session, ask them to write to Duet: "תפתח סשן Claude Code על duet-backup, לפי הכלל ששמרת" and then the same task. Try twice at most; after that say honestly that the road back was not proven today, and what is missing. A `WAITS FOR A YES` line: handle it as the `duet` skill says, then go on.

### שלב 16. What is possible, the check, and next time

Run the self check:

```bash
# duet: self check
n=0
[ -f .claude/skills/duet/duet.sh ] && [ -f .claude/skills/duet/SKILL.md ] && n=$((n+1))
[ -f .claude/skills/duet-backup/backup.sh ] && [ -f .claude/skills/duet-backup/SKILL.md ] && [ -f .claude/skills/duet-backup/exclude-base ] && n=$((n+1))
[ -n "$(git ls-tree -r --name-only refs/duet/backup -- .claude/skills/duet/duet.sh 2>/dev/null)" ] && n=$((n+1))
bash .claude/skills/duet-backup/backup.sh status 2>/dev/null | grep -q "^LAST GOOD BACKUP: [0-9]" && n=$((n+1))
[ "$(grep -o "duet-backup/backup.sh" .claude/settings.local.json 2>/dev/null | wc -l | tr -d ' ')" = 2 ] && n=$((n+1))
bash .claude/skills/duet/duet.sh list >/dev/null 2>&1 && n=$((n+1))
echo "SELF CHECK $n OF 6"
```

Expected: `SELF CHECK 6 OF 6`. Anything less: say in one sentence which part is missing, by the list in "What the owner has at the end", and fix that step before the message below.

Then send this as it is:

```
זה עובד. בדיקה עצמית: 6 מתוך 6. מה יש לך מעכשיו:

גם כשהמחשב סגור: לבקש מדואט משימה על הפרויקט. לכתוב, לסכם, לתכנן, להכין טקסט, לבדוק משהו בקבצים. אפשר גם לבקש סיכום קבוע, למשל בכל בוקר.

רק על המחשב עצמו: סרטונים, קבצים גדולים, אתרים שאתה מחובר אליהם בדפדפן שלך, וכלים שחיברת רק כאן.

לא אפשרי: דואט לא מעביר כסף, ולא מתקשר או שולח הודעות SMS לאנשים אחרים. הוא גם לא רואה מה שעשית במחשב ועוד לא נשמר בעותק. העותק מתעדכן לבד, לכל היותר פעם בשלוש שעות כשאתה עובד, ואפשר להגיד לי "תגבה עכשיו" לפני שיוצאים.

משפט אחד לזכור: כשאתה חוזר למחשב, כתוב לי "תביא מה שנעשה בדואט". קבצים חדשים בתיקייה from-phone נכנסים לבד. כל שינוי אחר אני מראה לך קודם.

כדי שזה יעבוד בכל שיחה, סגור ופתח את Claude Code באותה תיקייה פעם אחת. בטרמינל כותבים /exit ואז claude, ובחלון של התוכנה סוגרים ופותחים אותו מחדש.

ואם פעם תרצה לנתק הכל: כתוב לי "תנתק את דואט". אני מוריד את מה שהתקנתי כאן. מה שרק אתה עושה בגיטהאב: לבטל את ההתחברות בכתובת github.com/settings/applications, ולמחוק את העותק duet-backup אם אתה כבר לא צריך אותו. אסביר לך איך באותו רגע.
```

### Switching it off, when the owner asks

This file is gone by then; the `duet-backup` skill, section "Switch it off", holds the order and does it: the hooks first, then `backup.sh off`, which removes the GitHub address of the copy and its login lines and drops the snapshots, never runs a gc, and never deletes `.git`: only when `made-git` shows the install made it and nothing of the owner's is in it, it moves it out of the project into `~/.duet-backup/off/` (copy, compare, then remove) for the owner to delete later; then the two skill folders, then `~/.duet-backup` with its login only when no other project uses it. Revoking the GitHub CLI login at github.com/settings/applications, deleting the repository on GitHub, the Claude app and the rule in Duet are the owner's, and the skill tells them where.

If you saved this file inside the project folder to read it, delete it now.
