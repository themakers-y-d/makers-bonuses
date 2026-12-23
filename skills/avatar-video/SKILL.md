---
name: avatar-video
description: Builds the owner's own talking avatar once, from one phone clip, and then turns any idea into a finished video in which they speak on camera without filming. The Writer writes the script in the owner's voice, produces two spoken takes in their cloned voice, and makes the video after they pick one. Use this whenever the owner says things like "תעשה לי סרטון עם האווטאר", "סרטון אווטאר על", "תבנה לי אווטאר", "בוא נמשיך עם האווטאר", "תשכפל את הקול שלי", "הכפיל שלי", "סרטון בלי שאצטלם", "avatar video", "make a video with my avatar", or clicks /avatar-video. Also for taking it off: "תסיר את האווטאר". Always use this instead of writing a script freehand or sending the owner to the HeyGen site, because it knows what is already built, checks every file before it is used, and spends credits only after a yes. The Writer runs it in the main conversation. Not for editing a video they filmed (/video-editor), not for animation over a video (/reel-style), and never for the face or voice of someone else.
---

# Avatar video

Owner: the Writer.

It runs in the main conversation. Never hand it to a worker in its own window: it stops for the owner's decisions, and only the main conversation can hold that.

Two parts. **The build**, once: `setup.md` in this folder takes the owner from nothing to an avatar that is approved and ready. **A video**, every time after: the steps below. `avatar.sh` in this folder does the work on the computer, and the HeyGen connector does the work at HeyGen.

## How you speak to the owner

**Hebrew only,** also the short lines while commands run. Talk about their video and their voice, never about the tool. Lines in code blocks marked as messages are sent word for word as plain chat text, never inside a code block, with the angle brackets filled.

**One form of address.** The messages are in the masculine. When the owner writes about themself in the feminine, or `1-me/summary.md` shows they are a woman, every line to them is in the feminine from then on, these messages included: כתבי, בחרי, צלמי, גררי, פתחי, לחצי, אשרי. Never mix, never both (את/ה).

**No bold, and no dash between two parts of a sentence.** A comma, a colon or a new sentence. Each message waits for one reply.

**The system's own closing lines** (the files opened, the check of `/final-pass`) go after a message, as a separate short line, and never inside it.

**When `1-me/` is still a template,** with brackets where the answers go, use only what is really written there and what the owner said in this chat. If that is not enough for a script, ask one question. Never fill a bracket yourself.

## Two rules that do not bend

**Only the owner's own face and voice.** Asked to build an avatar or a voice of anyone else, a client, a partner, a famous person, also with "הם הסכימו", say: "אני בונה כאן רק אווטאר של מי שמפעיל את המערכת. מי שרוצה אווטאר משלו צריך לבנות אותו בעצמו, מהחשבון שלו." and stop.

**Credits are money.** Every video spends the balance in the owner's HeyGen account. Make one only after they picked a take in answer to the message that says so, and never while an earlier one is still being made. A video that failed is not made again without a new yes.

## How every command runs

From the system folder (the one holding `1-me/`), in bash:

```bash
bash .claude/skills/avatar-video/avatar.sh status
```

Every command ends with one result line in capitals. `PROBLEM` means it did not work, and the words after it say why. `NOTE` is worth knowing and does not stop you. Paths go in double quotes, written in full. `footage` can take several minutes: run it in the background and tell the owner before it starts.

On Windows, if `echo $BASH_VERSION` prints an empty line, say: "כדי לעבוד אני צריך את Git for Windows. הדבק למורטי שוב את הודעת ההתקנה מדף המתנה, והוא ישלים אותו." and stop.

**HeyGen tools** are named by their ending: `create_video_from_avatar` is `mcp__heygen__create_video_from_avatar`, or the same ending under another connector name. Load a tool's description before its first use and follow the parameters it really has.

## Step 1. Where things stand

Say "זו עבודה של הכותב שלך, והוא ממשיך איתך מכאן." once, when Morty was the one speaking. Open `2-makers/writer/writer.md` and work as that agent. Then run `status`.

• `tools: no`: the install is not complete. Say "חסר כלי אחד במחשב, אני משלים אותו." and run `avatar.sh setup`.
• `CONSENT` is not `accepted`, or `VOICE_ID` is empty: the build is not finished. Open `setup.md` and continue at the first part that is missing. Nothing already built is built again.
• `VIDEO_ID` is not empty: a video was already ordered and maybe paid for. Do not order another. Go to "While it is being made" in step 4.
• Both are there and `finished video: no`: open part 5 of `setup.md`.
• Both are there and `finished video: yes`: continue here. Check that the HeyGen tools exist in this session. They do not: send the connection message from part 2 of `setup.md`, and come back.

## Step 2. What the video says

The owner gave a topic, a text or a finished script: use it, and ask nothing that `1-me/` or `4-learned/` already answers. No topic: offer three, each in one line, each from something real in `1-me/`, `4-learned/` or `3-work/`, and ask which one.

Open `1-me/voice.md` and `1-me/audience.md`. Write a script for speaking, not for reading:

• 90 to 150 words. In our test 66 Hebrew words came out at 20 seconds, so this is about 27 to 45. HeyGen's free plan stops at one minute, and `say` prints the real length.
• One idea. The first sentence is the thing itself, with no greeting and no "בסרטון הזה".
• Sentences they have really said, as they say them. Short ones, and one breath in each.
• No comma before a short ending: the voice stops there and it sounds like a machine. No "וזהו" or "זה הכל" at the end. The last sentence is a full sentence.
• Numbers in words. No brackets, no slashes, no emoji, no headings.
• A name or a foreign word is written the way it sounds in Hebrew, with vowel points when it can be read two ways.
• Never a fact, a client, a number or a story they did not give. A gap is one question, not a guess.

Save it as `3-work/now/avatar/<YYYY-MM-DD>-<short-english-name>.md` with the script alone under a `## התסריט` heading, and the script by itself, with nothing else, in `<home>/avatar-studio/<short-english-name>.txt`. Send:

```
זה מה שהאווטאר יגיד:

<התסריט>

כתוב לי מה לשנות, או "מאשר" ואפיק ממנו שתי הקלטות בקול שלך.
```

## Step 3. The voice

After the yes. "תוריד את המשפט הזה, ואחרי זה מאשר" is a yes to exactly that change. Any sentence you wrote anew is shown again first.

```bash
bash .claude/skills/avatar-video/avatar.sh say "$HOME/avatar-studio/<name>.txt" <name>
```

`TAKES READY 2`: `avatar.sh play takes/<name>-1.wav` and, after a few seconds, `takes/<name>-2.wav`. `TAKES READY 1`: run the same line once more. If again only one came out, offer that one and ask for "כן" instead of a number. Call `get_current_user` and read the remaining balance. Send:

```
פתחתי לך שתי הקלטות של התסריט, <name>-1 ו <name>-2. הן נשמעות קצת אחרת אחת מהשנייה.
כתוב 1 או 2, ואני מכין מהבחירה שלך את הסרטון. ההכנה משתמשת ביתרה שלך ב HeyGen, ונשארו בה <מה שנשאר>.
אם מילה נשמעת לא נכון, כתוב לי איזו.
```

<מה שנשאר>: on the free plan how many videos are left this month, on a paid plan how many credits. On the first video of a paid plan add: "כמה סרטון אחד משתמש נדע רק אחרי הראשון, ואז אגיד לך." From the second video on, what the last one used, from its record: "הסרטון הקודם השתמש ב <כמה>."

A word that came out wrong: change only how it is written in the `.txt` file, vowel points first, then a spelling closer to the sound, and run `say` again with `-b` added to the name. The script in the record stays in normal spelling. Too fast or too slow: put `SPEED=0.95` or `SPEED=1.05` before `bash`.

## Step 4. The video

Only after they picked. Write the picked take and the title of the video into the record at once: after a break that is how you know which take belongs to it. Then the chosen take goes up to HeyGen, the way "Uploading a file" in `setup.md` says, with `audio/wav`.

Look in `list_videos` that no video with this title is there already, and call `create_video_from_avatar`, once, with:

• `avatar_id`: `LOOK_ID` from `status`.
• the uploaded take as the audio (`audio_asset_id`, or the `audio_url` that `complete_asset_upload` returned). No script and no voice: they do not go together with audio.
• `engine`: `{"type": "<ENGINE from status>", "motion_expressiveness": "less"}`. The second field only for the `heygen-avatar-6` engines.
• `aspect_ratio`: `ORIENTATION` from `status`.
• `resolution`: `1080p`, or `720p` on the free plan.
• `title`: `<YYYY-MM-DD>-<name>-v1`. Every changed script and every new try gets the next number, `-v2`, `-v3`, in the title and in the file name, so an old video is never taken for the new one.

The moment it answers, before anything else:

```bash
bash .claude/skills/avatar-video/avatar.sh set VIDEO_ID <the video id>
```

No answer, or an error that does not say the video was refused: look for the title in `list_videos` before you think of another try. If it is there, it was made: save its id and go on.

**When that tool has no audio field at all,** do not let HeyGen speak the script in another voice, and do not look for a way around it. Say so and hand over the last click: run `avatar.sh play takes/<name>-<n>.wav` so the file is at hand, and send "החיבור ל HeyGen לא מקבל כרגע הקלטה מבחוץ, אז את הצעד האחרון עושים באתר. היכנס ל app.heygen.com, בחר את האווטאר שלך, פתח סרטון חדש, עבור ללשונית Audio, העלה את הקובץ takes/<name>-<n>.wav מהתיקייה avatar-studio ולחץ Generate. כשהסרטון מוכן כתוב לי, ואני מוריד ובודק אותו." Then find it with `list_videos` and continue at the check.

### While it is being made

Say "הסרטון בהכנה אצל HeyGen. זה לוקח בדרך כלל כמה דקות, ואני בודק כל דקה." Check `get_video` about once a minute. Still not ready after twenty minutes: say so, and that "בוא נמשיך עם האווטאר" picks it up later. `failed`: tell them what HeyGen said, in Hebrew, clear it with `avatar.sh set VIDEO_ID ""`, and ask before another try.

Ready:

```bash
bash .claude/skills/avatar-video/avatar.sh fetch '<video_url>' <the title> takes/<name>-<n>.wav
```

Look at `result-sheet.jpg` in the studio yourself: one face, no stretched mouth or teeth, no extra or melted fingers, nothing cut off. A hand blurred by movement is normal. What you see wrong, you say. Then `avatar.sh play videos/<the title>.mp4`.

## Step 5. Handing over

Add to the record: the video's path, the balance before and after. Run `/final-pass`. Send:

```
הסרטון מוכן ופתוח אצלך. הוא שמור בתיקייה avatar-studio, בתוך videos, בשם <שם הקובץ>.
בדקתי: <האורך>, יש קול, והפנים נראות תקין בתמונות שדגמתי. את התנועה של השפתיים תבדוק אתה, בצפייה אחת עד הסוף.
כשמעלים, מסמנים באפליקציה שהסרטון נוצר ב AI, ומוסיפים לכיתוב: "הסרטון הזה נוצר ב AI: אווטאר וקול משוכפל שלי, בידיעתי ובאישורי."
מה לשנות?
```

If you saw a fault in the sheet, the second line says that and not that it looks fine.

A change in the words goes back to step 3, and a new video spends the balance again: say so before it. What they corrected about how they speak goes into the record under `## מה למדנו`, and you offer Morty to keep it in `4-learned/`.

Nothing is published from here. They upload it themselves.

## Taking it off

"תסיר את האווטאר", or anything that means it. Say what goes and ask once:

```
אני מסיר את האווטאר: את הקול שלך מ Cartesia, את המפתח ואת הסקיל. התסריטים ב 3-work נשארים.
גם את התיקייה avatar-studio, עם הצילום, ההקלטות ו <כמה> סרטונים מוכנים?
כתוב "הכל", או "תשאיר את הסרטונים".
```

After the answer, in this order:

1) `avatar.sh remove-voice`. It deletes the voice at Cartesia and then the key file. `PROBLEM no internet`: stop here, delete nothing else, and say that you will finish when there is a connection. Any other `PROBLEM`: the voice is still at Cartesia. Delete the key file yourself, only `cartesia-key.txt` and not the folder it is in, and add to the closing message, in line 2, "ומוחקים שם את הקול, כי אותו לא הצלחתי למחוק".
2) The HeyGen connection serves every folder on this computer, and it may be older than this gift. Ask "להסיר גם את החיבור ל HeyGen, או שאתה משתמש בו לעוד דברים?" and only after a yes run `claude mcp remove heygen -s user`. No `claude` command: take `heygen` out of `.mcp.json` in the system folder. A connector from claude.ai is removed by the owner, in Settings, Connectors.
3) The two rows in `tools.md`.
4) The studio: "הכל" is the whole `avatar-studio` folder in the home folder. "תשאיר את הסרטונים" is everything in it except `videos`. Look at what is in it before you delete.
5) Last, the folder `.claude/skills/avatar-video`.

Then send:

```
הסרתי. שני דברים רק אתה יכול לעשות, באתרים עצמם:
1) ב app.heygen.com מוחקים את הדמות ואת הצילום, ומבטלים את התוכנית אם שילמת.
2) ב play.cartesia.ai מבטלים את התוכנית אם שילמת, ומוחקים את המפתח.
```
