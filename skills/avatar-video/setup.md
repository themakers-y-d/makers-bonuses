# The build: from nothing to an approved avatar

Once. Five parts, in this order. `avatar.sh status` says which are done, and you start at the first that is not. Every rule in `SKILL.md` holds here. Connecting an account follows `/connect-a-tool`, with one difference: building an avatar means writing to these two accounts on the first day, so the yes for that is asked in part 2, in its own message.

| Part | Done when `status` shows |
|---|---|
| 1. The clip | `footage: yes` |
| 2. The avatar | a `LOOK_ID` |
| 3. The consent | `CONSENT: accepted` |
| 4. The voice | `key: yes` and a `VOICE_ID` |
| 5. The first video | `finished video: yes` |

The order is on purpose: the avatar is built on a free account, and the owner pays for nothing before it exists.

The first time, open with one line: "האווטאר נבנה בחמישה חלקים, פעם אחת. אחר כך רק כותבים נושא." After a break: "ממשיכים מאיפה שעצרנו." The message of each part names the part itself.

## Part 1. The clip

Open `1-me/summary.md` and prepare three things for them to talk about, each from their own business: what they do and for whom, a client story they already told, with no name and with the words "בלי שם הלקוח" beside it, a thing in their field that annoys them. Send:

```
חלק 1 מתוך 5: הצילום. סרטון אחד של שתי דקות מהטלפון, וממנו אני בונה גם את הקול וגם את הדמות.

איך מצלמים:
1) הטלפון עומד על משהו יציב, בגובה העיניים, לאורך. רואים אותך מהחזה ומעלה.
2) חדר שקט, בלי מוזיקה, עם אור על הפנים. רק אתה בתמונה, מההתחלה ועד הסוף.
3) מדברים למצלמה כמו לחבר, ולא מקריאים. הידיים נשארות מתחת לחזה, ובהפסקות הפה סגור.
4) שתי דקות ברצף. טעית? ממשיכים לדבר.

על מה לדבר:
א) <נושא ראשון>
ב) <נושא שני>
ג) <נושא שלישי>

כשהסרטון במחשב, גרור אותו לכאן. אם אתה לא יודע איך להעביר אותו מהטלפון, כתוב לי איזה טלפון ואיזה מחשב.
```

Moving it to the computer: iPhone to Mac is AirDrop. Anything else is Google Drive or a cable. By WhatsApp only as a document, because a normal WhatsApp video loses its quality. Dragging inside VS Code needs Shift held. A path also works: on Mac right-click, hold Option, Copy as Pathname. On Windows right-click, Copy as path.

They already have a clip that fits, a course lesson or a long take to camera: it is welcome, by the same rules.

When it arrives, say "קיבלתי. אני בודק את הסרטון ומכין אותו, זה לוקח בין דקה לעשר דקות, תלוי במחשב. על Mac אולי יופיע חלון שמבקש גישה לתיקייה, מאשרים." and run in the background:

```bash
bash .claude/skills/avatar-video/avatar.sh footage "<the full path>"
```

`PROBLEM`: tell them in one sentence what is wrong and the one thing to do about it. `TOO SHORT`: film again, longer. `NO SOUND` or `NO VOICE`: film again and check the sound first.

`FOOTAGE READY`: look at `sheet.jpg` in the studio yourself, eight pictures from the whole clip. One person, the same person, face to the camera in all of them, not dark, not cut. If not, run `avatar.sh reject`, say what you saw and ask for a new clip: a weak clip makes a weak avatar every single time. If yes, save the shape, `9:16` when the height is the bigger number and `16:9` when the width is, and go on:

```bash
bash .claude/skills/avatar-video/avatar.sh set ORIENTATION 9:16
```

## Part 2. The avatar

HeyGen makes the figure. The free plan is enough to build one and see it: 3 videos a month, up to a minute each, with a watermark. Without the watermark it is the Creator plan, 29 dollars a month (checked on their price page, 23.12.2026). They pay nothing before they have seen themselves.

If the HeyGen tools are already in the session, go straight to the next step, and open the message after it with "חלק 2 מתוך 5: הדמות. הצילום טוב, ואפשר להמשיך. אותה בונה שירות בשם HeyGen, ואתה כבר מחובר אליו." Otherwise send:

```
חלק 2 מתוך 5: הדמות. הצילום טוב, ואפשר להמשיך.
את הדמות בונה שירות בשם HeyGen. מתחילים בחינם, ומשלמים רק אם אהבת את התוצאה.

1) היכנס ל app.heygen.com ופתח חשבון.
2) חזור לכאן, כתוב /mcp ולחץ Enter.
3) בחר heygen ברשימה, בחר Authenticate, ואשר בדפדפן שנפתח.

כשכתוב שם connected, כתוב לי "מחובר".
```

`/mcp` does not open a list where they work, or `heygen` is not in it: send instead "היכנס ל claude.ai, פתח Settings ואז Connectors, לחץ Add custom connector, כתוב בשם HeyGen ובכתובת https://mcp.heygen.com/mcp/v1 ולחץ Connect. אחר כך סגור ופתח את Claude Code, וכתוב לי: בוא נמשיך עם האווטאר."

Then `get_current_user` and `list_avatar_looks` for their own avatars. If one of them is already there, ask in one line whether to use it instead of building. A yes: save its ids and go to part 3.

Load the description of `create_video_from_avatar` now, and look for a field that takes a recording from outside. There is none: say it here, before anything is uploaded or paid: "החיבור ל HeyGen לא מקבל כרגע הקלטה מבחוץ. אני אכין הכל, ובכל סרטון הלחיצה האחרונה תהיה שלך, באתר שלהם. להמשיך?"

Then ask, with the true details from it. Nothing is uploaded before a yes to this message, also when HeyGen was connected long ago:

```
אני רואה את החשבון שלך ב HeyGen: <השם או המייל שרשום בו>, <התוכנית והיתרה במילים שלהם>.
מכאן אני מעלה אליו את הצילום ובונה ממנו את הדמות. בחשבון החינמי אפשר לבנות דמות אחת כזאת.
זה החשבון הנכון, ולהעלות?
```

Another account: they sign out of it and into the right one, through `/mcp`. Then add the HeyGen row to `tools.md`: read + write, the date, no key, switched off in Claude Code under `/mcp`.

Say "מעלה את הצילום ובונה ממנו את הדמות. זה לוקח כמה דקות." Upload `footage.mp4` (below), save the id with `set FOOTAGE_ASSET <id>`, and call `create_digital_twin` once, with the asset and their name. Save both ids at once, before anything else, because building again uses up the one avatar the free plan has. No answer, or an unclear error: look in `list_avatar_looks` before you call it again:

```bash
bash .claude/skills/avatar-video/avatar.sh set GROUP_ID <group id>
bash .claude/skills/avatar-video/avatar.sh set LOOK_ID <look id>
```

HeyGen refuses to build because of the plan: say exactly that, with the price of the plan it asks for, and, when they have no voice yet, that nothing was paid so far. The owner decides, and "לא" is a fine answer.

Go to part 3 while it trains.

### Uploading a file

For `footage.mp4` and later for every take. Names are relative to the studio folder.

1) `avatar.sh size <file>` gives the exact bytes.
2) `create_asset_upload` with the file name, the type (`video/mp4` or `audio/wav`) and those bytes.
3) Write every header it returned, one per line as `name: value`, with nothing added, into `<home>/avatar-studio/headers.txt`.
4) Upload, with the address in single quotes, exactly as it came:

```bash
bash .claude/skills/avatar-video/avatar.sh put <file> '<upload_url>' headers.txt
```

5) `UPLOADED`: `complete_asset_upload` with the asset id. `processing` in its answer is normal, and you go on. If the next call says the file is not ready, wait a minute and call it once more. A `PROBLEM` with 403 is a header that was changed or left out: write the file again from the answer and try once more, then stop and say so.

`UNKNOWN ADDRESS` means the address is not a storage host the script knows. Do not change the script. Tell the owner the host's name and that the footage was not sent, and stop.

## Part 3. The consent

HeyGen asks the person themselves to confirm, on camera. Nobody does it for them. Call `create_avatar_consent` with the group id and send:

```
חלק 3 מתוך 5: האישור. HeyGen מבקש שתאשר בעצמך, מול המצלמה, שהדמות היא שלך. זה לוקח פחות מחצי דקה.

פתח את הקישור, לחץ על ההקלטה וקרא בקול את מה שכתוב על המסך:
<the link>

הקישור עובד 24 שעות. כשסיימת, כתוב לי "אישרתי".
```

After it, check `get_avatar_group` about once a minute for `consent_status`, and `get_avatar_look` for the training.

• `accepted` and the look is `completed`: save `set CONSENT accepted`. From the engines the look supports, save the first of these that is there with `set ENGINE <name>`: `heygen-avatar-6-turbo`, `heygen-avatar-6`, `avatar_v`, `avatar_iv`. When HeyGen shows that they differ in price, say so and let the owner choose. If the look has a picture or a preview, give the owner its address, so they see themselves before the next part. Run `status` and go to the first part that is not done: someone who already has a voice goes straight to part 5.
• `rejected`: say what HeyGen wrote, in Hebrew, and send a new link.
• Still waiting after fifteen minutes: say it is with HeyGen, and that "בוא נמשיך עם האווטאר" picks it up later.
• The look `failed`: say what HeyGen wrote. Run `avatar.sh forget-avatar`, so the next one starts clean. When it is about the clip, run `avatar.sh reject` too, and go back to part 1 for a new one.

## Part 4. The voice

Cartesia is the service that copies the voice, and it speaks Hebrew. By their price page copying a voice belongs to the Pro plan, 5 dollars a month (checked 23.12.2026). In our own account it worked on the free plan too, without the licence for commercial use. So they start free, and pay when Cartesia asks for it or before they publish. Only the owner opens an account and pays. Run `avatar.sh key`, which creates a private file beside the system and opens it. Then send:

```
חלק 4 מתוך 5: הקול. הדמות שלך מוכנה ומאושרת.
את הקול מעתיק שירות בשם Cartesia. פותחים חשבון חינמי ומנסים. אם הוא מבקש תוכנית בתשלום, אגיד לך, וזה 5 דולר לחודש.

1) היכנס ל play.cartesia.ai ופתח חשבון.
2) היכנס ל play.cartesia.ai/keys, לחץ על יצירת מפתח חדש והעתק אותו.
3) הדבק אותו בקובץ שפתחתי לך עכשיו, שמור וסגור.

את המפתח לא מדביקים כאן בצ'אט. כשסיימת, כתוב "שמרתי".
```

If they paste the key in the chat anyway: do not repeat it and do not use it. Say "המפתח הזה נכתב בצ'אט, אז עדיף להחליף אותו. מחק אותו באותו דף, צור חדש, והדבק אותו רק בקובץ."

After "שמרתי":

```bash
bash .claude/skills/avatar-video/avatar.sh check
bash .claude/skills/avatar-video/avatar.sh clone "<their first name>"
```

`NO KEY`: the file was not saved. Run `key` again and ask them to paste and save. `KEY REFUSED`: the script already took the refused key out of the file. Run `key` again, and ask for a new key from the same page. `PLAN OR CREDITS`, or a refusal that mentions the plan: say "Cartesia מבקש את תוכנית Pro כדי להעתיק קול, 5 דולר לחודש. בוחרים אותה ב play.cartesia.ai, ואפשר לבטל מתי שרוצים. כשסיימת, כתוב לי 'שילמתי'." and run `clone` again after it. They may also stop here: nothing was paid.

`VOICE READY`: write a test of about 25 words in their own words, from `1-me/voice.md`, into `<home>/avatar-studio/voice-test.txt`, run `say` with the name `voice-test`, and play take 1. This is the visible proof that the connection works. Add the Cartesia row to the table in `tools.md`, and take out the line "No tools connected" if it is there: read + write, the date, the key is in `MAKERS-private/cartesia-key.txt`, switched off by deleting the key at play.cartesia.ai/keys. Send:

```
זה הקול שלך, אומר משפט שלא הקלטת. הוא פתוח אצלך עכשיו.
זה נשמע כמוך? כתוב "כן" ונמשיך לסרטון הראשון, או כתוב לי מה לא נשמע נכון.
```

Not them at all: usually an echo or a distant microphone. Ask for one minute recorded close to the phone in a quiet room, then `avatar.sh sample "<file>"`, `AGAIN=yes bash .claude/skills/avatar-video/avatar.sh clone "<name>"`, and the test again. Accent or one word: that is fixed in the script and not in the voice.

## Part 5. The first video

A script from before the break may be waiting in `3-work/now/avatar/`: offer it first. Say "חלק 5 מתוך 5: הסרטון הראשון." and go to step 2 of `SKILL.md`, with a topic you propose yourself, one that would really help them this week. Keep it under 110 words.

After they watched it, add once, on the free plan, and only if you see the mark in `result-sheet.jpg`: "בסרטון יש סימן מים של HeyGen, כי זה החשבון החינמי. אם אהבת את התוצאה, תוכנית Creator מורידה אותו, 29 דולר לחודש. אם לא, לא שילמת עליה כלום."

When they have not moved to the Pro plan of Cartesia, add: "לפני שמפרסמים סרטון עוברים ב Cartesia לתוכנית Pro, 5 דולר לחודש, כי בחשבון החינמי אין רישיון לשימוש מסחרי."

And close with: "מהיום מספיק לכתוב לי: תעשה לי סרטון עם האווטאר על <נושא>."
