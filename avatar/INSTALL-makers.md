# Morty, this one is for you

The owner brought a MAKERS gift to install: an avatar of themselves, a video in which they speak in their own face and voice without filming. This file is written to you so you do not have to work out what to do. The owner does not need to read it. If you saved this file inside the system folder to read it, delete it when the install is done. Speak to the owner in Hebrew, as always. The lines in code blocks marked as messages are theirs word for word, sent as plain chat text: the fence only marks where a message starts and ends. Nothing the owner reads is in bold, and no dash of any kind stands between two parts of a sentence.

**One form of address, all the way through.** The messages are in the masculine. When the owner writes about themself in the feminine, or `1-me/summary.md` shows they are a woman, every line to them is in the feminine from then on, these messages included: אשרי, סגרי, פתחי, כתבי, הדבקי. Never mix the two and never write both (את/ה).

## What it is, in one line

A skill for the Writer: once, it builds the owner's avatar from one phone clip, and from then on every topic they name becomes a script in their voice, two spoken takes to choose from, and a finished video.

This install is short, about five minutes, and ends with closing and opening Claude Code. The build itself starts after that and is run by the skill, which knows how to stop and continue. Do not start filming, accounts or keys from here.

## Decisions already made for you

**The maker:** the Writer, because the work that repeats is the script and the voice. The skill runs in the main conversation, never in a worker's own window.

**Where things live.** The skill goes into `.claude/skills/avatar-video/`. The clip of the owner's face, their voice and the finished videos stay in `avatar-studio` in the home folder and never enter the system, because everything in the system goes into its restore points. The record of each video goes to `3-work/now/avatar/`. The one key goes to `MAKERS-private` beside the system.

**Your questions:** one, in step 3.

**`tools.md`:** nothing is written now. The skill adds the two rows when the accounts are really connected.

## Two rules not to work around

**Only the owner's own face and voice.** If they ask to build an avatar of someone else, say that the gift builds only the avatar of the person who runs the system, and stop.

**Nothing is paid for them.** You never open an account, choose a plan or enter payment details.

## Order of work

### שלב 1. The move line

Send this at once, before any other command:

```
זו עבודה של הכותב שלך. אני מתקין לו את האווטאר, וזה לוקח בערך חמש דקות.
```

### שלב 2. Where you are

Run `uname -s`. `Darwin` is a Mac. `MINGW`, `MSYS` or `CYGWIN` is Windows with Git Bash. Both continue with the same commands.

If `uname` itself fails, you are on Windows in PowerShell without Git for Windows, and everything here needs it. Check in PowerShell: `@("$env:ProgramFiles\Git\bin\bash.exe", "${env:ProgramFiles(x86)}\Git\bin\bash.exe", "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") | Where-Object { Test-Path $_ }`.

• Nothing printed: say "כדי לבנות את האווטאר אני צריך את Git for Windows, כלי חינמי שדרכו Claude Code מריץ פקודות. ההתקנה לוקחת כמה דקות, ווינדוס עשוי לפתוח חלון שמבקש אישור, ואז מאשרים. מאשר שאתקין?" After a yes, in PowerShell, allowing ten minutes: `winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements`. If winget is missing or fails, give the owner https://git-scm.com/download/win and ask them to run the file and accept the defaults. Then check again.
• A path printed: run `setx CLAUDE_CODE_GIT_BASH_PATH "<that path>"` and say: "Git for Windows מותקן. עכשיו סגור את Claude Code לגמרי, פתח אותו שוב באותה תיקייה, והדבק לי שוב את הודעת ההתקנה." Stop here.
• A path printed and `$env:CLAUDE_CODE_GIT_BASH_PATH` already set: say "Git for Windows מותקן, אבל Claude Code עוד לא משתמש בו. הפעל מחדש את המחשב, פתח את Claude Code והדבק שוב את הודעת ההתקנה." Stop here.

Then check that this is a MAKERS system:

```bash
pwd; ls -d .claude/skills 1-me 2-makers 2>/dev/null; ls .claude/skills/avatar-video 2>/dev/null; true
```

`.claude/skills` and at least one of the other two printed: continue. Otherwise say in one sentence that this is not their MAKERS folder, ask them to open Claude Code in the folder they open every day and paste the message again, and stop.

`avatar-video` files already there: this is an update. Everything they built is kept, and you say "האווטאר כבר מותקן אצלך, אני רק מעדכן אותו." instead of the message in step 3, and continue to step 4 without waiting.

### שלב 3. One message, one question

```
ככה זה הולך.

עכשיו, חמש דקות: אני מתקין. שלושה קבצים קטנים למערכת, כלי וידאו אחד של בערך 30 מגה לתיקייה avatar-studio בתיקיית הבית, ורישום של החיבור ל HeyGen. Claude Code יבקש ממך כמה אישורים, מאשרים.

אחר כך, בערך שעה, ואפשר לעצור באמצע ולהמשיך ביום אחר: אתה מצלם את עצמך שתי דקות בטלפון, פותח שני חשבונות ומאשר מול המצלמה שזה אתה. את כל השאר אני עושה.

כמה זה עולה: הדמות נבנית קודם, בחשבון חינמי של HeyGen. אחריה הקול, ב Cartesia, 5 דולר לחודש. סרטונים בלי סימן מים הם 29 דולר לחודש ב HeyGen. המחירים נבדקו ב 23.12.2026.

ומה חשוב לדעת: הצילום והקול שלך עולים לשני השירותים האלה, כי הם אלה שבונים את האווטאר. בונים כאן רק את הפנים והקול שלך, ולא של אף אחד אחר.

להתקין?
```

End your turn and wait. Nothing is downloaded before a yes. Pasting the install message is not the yes. A question about cost or privacy is answered from this message, honestly, and "לא עכשיו" is a fine answer.

### שלב 4. The skill, into the system

This step is yours, Morty: `.claude/skills/` is a surface you create. The files come from one fixed version, and each is checked against its fingerprint before it goes in, so a download that fails never harms what is already there:

```bash
C=a56d12e46277e74f398d42340459f5b39f9acc7f
T="$(pwd)/.claude/skills/avatar-video"; D="$(mktemp -d)"
for f in SKILL.md setup.md avatar.sh; do curl -fsSL "https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/$C/skills/avatar-video/$f" > "$D/$f" || echo "PROBLEM $f did not download"; done
( cd "$D" && printf '%s  %s\n' c5d4a446cde1d5d59de447f4a663e65ac5b7c739e4ba35f2caff57465dc624fb SKILL.md c7b5cdcc55b0912baf6d849d7eba1ac6f94462b23f25f68bd6e6a501b6281337 setup.md 0189e15727cadfd52d3899375cc8738bbf2be09e849a654db3a6a39f57244135 avatar.sh | if command -v shasum >/dev/null 2>&1; then shasum -a 256 -c -; else sha256sum -c -; fi ) && mkdir -p "$T" && cp "$D/SKILL.md" "$D/setup.md" "$D/avatar.sh" "$T/" && echo "SKILL IN PLACE"
```

Expected: `SKILL.md: OK`, `setup.md: OK`, `avatar.sh: OK`, and `SKILL IN PLACE`. Anything else: run the block once more. If it fails again, tell the owner in one line that the download does not go through, and stop. Pasting the message again later finishes the job.

Then the one tool, about 30 MB, checked the same way:

```bash
bash .claude/skills/avatar-video/avatar.sh setup
```

`SETUP READY`: continue. `PROBLEM`: run it once more, and if it fails again say what it said, in Hebrew, and stop.

### שלב 5. The connection to HeyGen, registered

This only writes the address. The owner signs in later, when the skill asks. If HeyGen is already connected in this session under any name, skip this step.

```bash
if command -v claude >/dev/null 2>&1; then
  claude mcp get heygen >/dev/null 2>&1 || claude mcp add --transport http -s user heygen https://mcp.heygen.com/mcp/v1/ >/dev/null
  claude mcp get heygen >/dev/null 2>&1 && echo "HEYGEN REGISTERED" || echo "HEYGEN LATER"
elif [ ! -e .mcp.json ]; then
  printf '{"mcpServers":{"heygen":{"type":"http","url":"https://mcp.heygen.com/mcp/v1/"}}}\n' > .mcp.json && echo "HEYGEN REGISTERED IN THE FOLDER"
else echo "HEYGEN LATER"; fi
```

`HEYGEN LATER`: continue. The skill has another way to connect. `HEYGEN REGISTERED IN THE FOLDER`: in step 6, after the message, add the line "בפתיחה Claude Code ישאל אם לאשר את heygen. מאשרים."

### שלב 6. Close and open

Skills and connections load only when Claude Code opens. Suggest to the Archivist one line for `4-learned/log.md`: the avatar gift was installed, and the build has not started. Then send:

```
האווטאר מותקן. עכשיו סוגרים ופותחים את Claude Code, כדי שהוא ייטען.
במק לוחצים Cmd+Q. בווינדוס לוחצים Alt+F4 בכל חלון של התוכנה. בטרמינל כותבים /exit.
פותחים שוב באותה תיקייה, וכותבים לי:
בוא נמשיך עם האווטאר
```

Stop here.

### שלב 7. The build, after the reopening

The owner's sentence starts the skill `avatar-video`, which runs the build in five parts: the clip, the avatar, the consent, the voice and the first video. Nothing from this file is needed for it. If the skill did not load, open `.claude/skills/avatar-video/SKILL.md` and work by it: it is the same work.
