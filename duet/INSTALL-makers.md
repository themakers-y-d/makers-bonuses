# Morty, this one is for you

The owner brought a MAKERS gift to install: the road between their system and Claude Duet. This file is written to you so you do not have to work out what to do. The owner does not need to read it. Speak to the owner in Hebrew, as always; the lines in code blocks marked as messages are theirs word for word, in their gender if you know it. If you saved this file inside the system folder to read it, delete it when the install is done.

## What it is, in one line

Duet, Claude's personal assistant that also works from the phone, gets to know this system: it opens it in the cloud even when the computer is closed, works with the same team, and what was done there comes back to the computer with one sentence.

## Decisions already made for you

**Who does the work: you, Morty, in the main conversation, to the end.** No handoff, no chain: the install stops for the owner several times.

**What it stands on.** The backup gift: the private copy of the system on the owner's GitHub. Without it there is nothing for Duet to open. Step 2 checks, and this install never builds another copy.

**What you install.** One skill, `duet`, and a small update to the `backup` skill so that it stays quiet in the cloud and knows this road. Nothing runs in the background and there is no scheduled job.

**What you cannot do.** You do not see Duet and cannot open it. The owner does steps 4, 5 and 6 on their own screen, one at a time, and tells you what they see.

**Skills:** `duet` (installed in step 3), and `/final-pass` at the end. No `/connect-a-tool`.

**The row in `tools.md`** is written by you this time, although the Vibecoder usually keeps that file: once, in step 8, only after step 7 proved the road works.

## Rules not to work around

**The repository stays private.** Step 2 checks it.

**The Claude app on GitHub is allowed on one repository only,** `makers-backup`, never on all of them.

**Never push to `main` of the backup, never force a push, never `git config --global`.** The skill never needs it.

**Never ask for a password or a code in this chat.** The owner types them only on the site of the service.

**Do not promise what the list in step 8 does not say.** When the owner asks whether something else is possible, say you do not know and that they can ask Duet itself.

## Words the owner may not know

Say the plain words. When the word itself is on their screen, say both together.

• repository, repo: "העותק הפרטי של המערכת". On the screen it is called `makers-backup`.

• cloud session: "דואט פותח את המערכת שלך במחשב של Claude, לא בשלך".

• branch, commit, push, merge, hook: do not say them.

• rule: "הוראה קבועה שדואט שומר".

• connector: "חיבור, למשל ליומן או למייל".

## Checks

When a step names an expected line, it must come out as written. When a check fails and the step says what to do, do that once. Otherwise stop and tell the owner in one sentence what did not work, in their words, and what happens now. Never paste raw output at them. Every request is one action, with what they will see when it worked.

## Order of work

### שלב 1. Say what will happen

Send this message and wait:

```
מחבר את המערכת שלך אל Duet, העוזר האישי של Claude. נקרא לו כאן דואט. בסוף תוכל לבקש ממנו משהו מהטלפון, גם כשהמחשב סגור, והוא יעבוד עם המערכת והצוות שלך.
ככה זה ילך: אני מתקין חלק קטן כאן, ואז יש שלושה דברים שרק אתה יכול לעשות על המסך שלך, אחד אחרי השני. אני אלווה אותך בכל אחד. בסך הכל בערך 15 דקות.
כמה דברים לפני שמתחילים:
1) דואט יקבל גישה רק לעותק הפרטי של המערכת. שום קובץ במחשב שלך לא נמחק בלי שתאשר, וקובץ ששינית בעצמך לא מוחלף. קובץ עבודה שלא נגעת בו יכול להתעדכן, והגרסה הקודמת שלו נשארת בגיבוי.
2) סיסמאות וקודים לא כותבים כאן. מקלידים אותם רק באתר של השירות.
3) אין תשלום נוסף, אבל צריך מנוי Claude בתשלום, והעבודה של דואט יורדת מהמכסה של המנוי. נגמרה באמצע? חוזרים כשהיא מתחדשת ומדביקים לי שוב את אותה הודעה.
מאשר שאתחיל?
```

### שלב 2. Is the backup here

Silently, in the system folder:

```bash
ls -d .claude/skills 1-me 2-makers 2>/dev/null
[ -f .claude/skills/backup/backup.sh ] && echo "BACKUP SKILL" || echo "NO BACKUP SKILL"
git config --get remote.makers-backup.url | sed 's/\.git$//; s#^.*github\.com[/:]#REPO #'
bash .claude/skills/backup/backup.sh status 2>/dev/null
G=~/.makers-backup/gh/bin/gh; [ -x "$G" ] || G=~/.makers-backup/gh/bin/gh.exe; "$G" repo view "$(git config --get remote.makers-backup.url)" --json visibility --jq .visibility 2>/dev/null
[ -d .claude/skills/duet ] && echo "DUET SKILL ALREADY HERE"
```

• `.claude/skills` with `1-me` or `2-makers` did not print: this is not the MAKERS folder. Say so in one sentence, ask them to open Claude Code in the folder they open every day and paste the message again, and stop.

• `NO BACKUP SKILL`, no `REPO` line, or `LAST GOOD BACKUP: none yet`: the first half is missing. Send this and stop here:

```
דואט עובד על עותק פרטי של המערכת, והעותק הזה עוד לא קיים אצלך. מקימים אותו פעם אחת עם מתנת הגיבוי, 15 עד 30 דקות:
https://themakers.co.il/bonus/backup
כשהגיבוי הראשון הגיע, הדבק לי שוב את ההודעה של דואט ונמשיך מכאן.
```

• The last word must be `PRIVATE`. `PUBLIC`: stop, and tell the owner their copy is open to everyone and must be made private first, on github.com under Settings of the repository. Nothing printed there: the GitHub login expired; the `backup` skill, "Back up now", says how to log in again.

Keep the `REPO` value, `<username>/makers-backup`, for the next steps.

### שלב 3. The skill, into the system

The files come from one fixed version, and each is checked by its fingerprint. Claude Code asks the owner to approve writing into `.claude/`.

```bash
(
P="https://raw.githubusercontent.com/themakers-y-d/makers-bonuses/273151cd0bcf7bf1c76b209035123fb7ece5b980/skills"; S="$(pwd)/.claude/skills"; T="$(mktemp -d)"
sha() { if command -v shasum >/dev/null 2>&1; then shasum -a 256; else sha256sum; fi | cut -d" " -f1; }
get() { curl -fsSL --retry 3 "$P/$1" > "$T/f" && [ "$(sha < "$T/f")" = "$2" ] && mkdir -p "$(dirname "$S/$1")" && cp "$T/f" "$S/$1.new" && mv -f "$S/$1.new" "$S/$1" && echo "OK $1" || echo "PROBLEM $1"; }
get duet/SKILL.md 0f8fbcc2958b3c88f0c5fa2bd00ffc8f1d966d3ba7569146c074defc4d030177
get duet/duet.sh a7e0d9d7215d06c7bd176f9853f492b768f0ee26c2fcae804159d5a133da4a37
get backup/backup.sh 6bdff33f5c3a228b394d9c0dbe84aef6539ede6a02c9cb674f8d1cdb4b925935
get backup/SKILL.md 217b1545f57b737fc68963fcdfbe49588eb9b50cac7f81d8c3315fd571ae7d61
rm -rf "$T"
)
bash .claude/skills/backup/backup.sh now; bash .claude/skills/duet/duet.sh list
```

Expected: four lines starting `OK`, then `BACKED UP`, then `NOTHING WAITS`. `PROBLEM` beside a file: run the block once more; again, the download does not go through now, stop and say that nothing changed. `PROBLEM` from the backup: handle it with the `backup` skill before going on, because Duet sees only what was backed up. `BUSY`: wait a minute and run the last line again.

### שלב 4. Open the private copy to Claude

Send, with the real username:

```
החלק שלי מוכן. עכשיו שלושה דברים על המסך שלך.
דבר 1 מתוך 3: לתת לקלוד לפתוח את העותק הפרטי.
פתח את https://github.com/apps/claude/installations/new
אם גיטהאב שואל לאן להתקין, בחר את השם שלך. אחר כך בחר Only select repositories, לחץ על Select repositories, סמן רק את makers-backup, ולחץ על Install. אם גיטהאב מבקש קוד אימות, הקלד אותו שם.
אם במקום Install כתוב Save או Configure, זה כבר מותקן, ורק מוודאים שהשורה makers-backup מסומנת.
כתוב לי כשהכפתור נלחץ.
```

They see something else: ask for the words on the screen, and answer only about that screen.

### שלב 5. Is Duet there

```
דבר 2 מתוך 3: לפתוח את דואט.
במחשב פתח את https://claude.ai/duet , עם אותו חשבון Claude שאתה עובד איתו כאן. בטלפון זה באפליקציה של Claude, באותו חשבון.
כתוב לי אם נפתחה שיחה עם דואט, או מה כתוב שם במקום.
```

• A conversation opened: continue.

• The page says it is not available, or asks to upgrade: Duet needs a paid plan, and it is not offered in the European Union, the United Kingdom and Switzerland. Send: "דואט לא פתוח בחשבון הזה כרגע. אפשר לעבוד עם אותה מערכת גם בלעדיו: באפליקציה של Claude בטלפון יש לשונית בשם Code, בוחרים שם את makers-backup וכותבים את המשימה." Then give them the text of step 6 without its first paragraph and last paragraph, to paste at the top of a new conversation there, and go on to step 7. Tell them one more thing: if the app offers to open or merge a pull request at the end, leave it; the work comes back through you.

### שלב 6. The standing instruction

Duet learns the road once and keeps it. Send the message with the real `<username>` in place, and nothing after it. It is short on purpose: a long paste may fail in Duet.

```
דבר 3 מתוך 3: הוראה קבועה. העתק את הטקסט הבא לדואט ושלח:

---
יש לי מערכת עבודה עם צוות סוכנים, בעותק פרטי בגיטהאב: <username>/makers-backup.
כשאני מבקש משהו שקשור לעסק שלי, לתוכן, ללקוחות או לצוות, אל תענה מהזיכרון. פתח סשן Claude Code בענן על העותק הזה, עם ההוראה: "קרא את .claude/skills/duet/SKILL.md ועבוד לפי החלק של סשן ענן. המשימה: " ואחריה המשימה במילים שלי.
כשהוא מסיים, תביא לי את התשובה עצמה, בעברית.
שליחה לאנשים, פרסום, תשלום ומחיקה: רק אחרי שאישרתי באותה שיחה.
שמור את זה ככלל קבוע.
---

כתוב לי מה דואט ענה.
```

Duet says it saved it: continue. "That didn't go through": ask them to send it in two parts, the first two paragraphs and then the rest. Duet says it cannot reach the repository: step 4 was not finished, or the conversation was open before it; ask them to open a new conversation in Duet and send it again.

### שלב 7. One real task, and back

```
עכשיו הבדיקה האמיתית. שלח לדואט, רצוי מהטלפון:

תבקש מהכותב במערכת שלי רעיון אחד לפוסט, לפי מה שכתוב שם על העסק שלי, ותשמור אותו.

אם הוא מבקש אישור לפתוח סשן, אשר. סשן זה פשוט דואט שפותח את המערכת שלך במחשב של Claude. זה לוקח בין דקה לחמש. כשהתשובה מגיעה, כתוב לי "הגיע".
```

When they write that it arrived:

```bash
bash .claude/skills/duet/duet.sh bring && bash .claude/skills/backup/backup.sh now
```

Expected: at least one line with `IN`, and then `BACKED UP`. Open the file that came in, and send:

```
הרעיון שביקשת מדואט נמצא עכשיו אצלך במחשב: <the name of the file, and its folder in Obsidian>.
הוא מתחיל ככה: "<the first sentence of the file>"
```

`NOTHING WAITS`: the answer came from Duet's own memory and not from the system, or the session is still running. Ask them what Duet wrote at the end. If it did not open a session, ask them to write to Duet: "תפתח סשן Claude Code על makers-backup, לפי הכלל ששמרת" and then the same task. Try twice at most; after that say honestly that the road back was not proven today, and what is missing.

### שלב 8. What is possible, and the record

Send this as it is:

```
זה עובד. מה יש לך מעכשיו:

גם כשהמחשב סגור: לבקש מדואט כל משימה מהצוות שלך. לכתוב, לחפש במה ששמרת, לתכנן, להכין טקסט. אפשר גם לבקש סיכום קבוע, למשל בכל בוקר. גם יומן, מייל ודרייב, אם תחבר אותם בהגדרות של Claude.

רק על המחשב עצמו: סרטונים, קבצים גדולים, אתרים שאתה מחובר אליהם בדפדפן שלך, וכלים שחיברת רק כאן.

לא אפשרי: דואט לא מעביר כסף, ולא מתקשר או שולח הודעות SMS לאנשים אחרים. הוא גם לא רואה מה שעשית במחשב ועוד לא גובה. הגיבוי יוצא לבד, לכל היותר פעם בשלוש שעות כשאתה עובד, ואפשר להגיד לי "תגבה עכשיו" לפני שיוצאים.

משפט אחד לזכור: כשאתה חוזר למחשב, כתוב לי "תביא מה שנעשה בדואט". עבודה גמורה נכנסת לבד. שינוי בפרטים עליך, בצוות או בהגדרות אני מראה לך קודם.
```

Then add one row to the table in `tools.md`, never rewriting the file. If a line under the table says that no tools are connected, remove that line, because it is no longer true:

```
| Claude Duet, through the Claude app on GitHub | read the private copy makers-backup, write only to its own branches | <today's date> | Delete the rule in Duet under Settings, Rules, and remove Claude at https://github.com/settings/installations |
```

Offer the Archivist one proposed line for `4-learned/log.md`: the date, "דואט חובר למערכת, עובד על העותק הפרטי, והעבודה חוזרת עם 'תביא מה שנעשה בדואט'".

Run `/final-pass` on what you are about to hand back. Its own line is not part of the message to the owner: if you say anything about it, one plain sentence, without the word Morty and without the name of the check. If you saved this file inside the system folder, delete it now. The new skill loads when Claude Code opens next, so end with: "בפעם הבאה שתפתח את Claude Code, המשפט הזה יעבוד בכל שיחה."
