<div dir="rtl" style="direction:rtl;text-align:right;unicode-bidi:plaintext">

# Claude, זה אליך

הבעלים ביקש ממך להתקין לו אפליקציית אימונים אישית לטלפון, והקובץ הזה הוא ההוראות. אם עוד לא קראת אותו עד הסוף, קרא עכשיו, לפני שאתה עושה משהו. הקובץ כתוב אליך ולא אליו, והוא כבר מחזיק את ההחלטות שאפשר היה לקבל מראש.

**מה זה, בשורה אחת.** תמיר, מאמן אישי, מראיין את הבעלים, בונה לו תוכנית אימונים, ושם אותה באפליקציה בטלפון שלו: חימום, טיימר עם גונג, סימון סטים והיסטוריה. האפליקציה רצה על חשבונות חינמיים שלו, Supabase לנתונים ו-Vercel לשרת, ורק הוא נכנס אליה.

**איך לקרוא את הקובץ.** עשרה שלבים, 0 עד 9, לפי הסדר. הפיצול בין מק לווינדוס כתוב בתוך השלבים, ובפקודות עצמן הוא נעשה עם `uname -s`.

## איך מדברים עם הבעלים

הוא הגיע מאינסטגרם, הוא לא מתכנת, והוא לא יודע מה אתה עושה מאחורי הקלעים. ארבעה כללים:

1) בעברית, בלשון זכר, אלא אם הוא כותב על עצמו בלשון נקבה, ואז גם המשפטים המוכנים כאן משתנים.

2) הוא שומע שלושה דברים בלבד: מה הוא עושה עכשיו, מה הוא יראה אחרי, ואם אתה מחכה לו. דבר אחד בכל הודעה. מה שבדקת בדרך לא נאמר. אם משהו שביקשת לא הגיע, בקש שוב רק אותו.

3) המילים האלה לא נאמרות לו: טרמינל, סקריפט, npx, npm, Node, תלויות, קומיט, גיט, גיטהאב, ריפו, SQL, מיגרציה, טבלה, מזהה, API, טוקן, פריסה, deploy, משתנה סביבה, localhost, פורט, ונתיב או שם של קובץ פנימי. במקומן: "אני מתקין רכיב חינמי שהאפליקציה צריכה", "להעלות לאוויר", "הדף על המחשב שלך". משפט שהקובץ הזה נותן לך בציטוט נאמר כמו שהוא, גם אם יש בו מילה מהרשימה.

4) Obsidian, MAKERS ומורטי לא קשורים להתקנה הזאת. אל תזכיר אותם, חוץ ממשפט הסיום המוכן.

**כשבדיקה נכשלת לא ממשיכים,** לא מריצים שוב בלולאה ולא ממציאים מסלול עוקף. קרא את הפלט פעם אחת. התיקון כתוב בשלב? עשה אותו. לא? אמור לו בתבנית הזאת: "עצרתי. [מה לא עבד, במילים פשוטות]. לא המשכתי, כדי לא לבנות על משהו שבור. [מה הוא עושה עכשיו, או שאתה בודק ומעדכן]". ערך שחסר לך לא ממציאים, שואלים עליו שאלה אחת.

---

## שלב 0. איפה אתה עומד

הרץ:

```bash
uname -s; git --version 2>&1 | head -1
```

`Darwin` זה מק. `MINGW` או `MSYS` זה ווינדוס עם Git Bash. בשניהם כל בלוק כאן רץ כמו שהוא.

**אם הפקודה עצמה נכשלת, אתה בווינדוס בלי Git Bash**, ואף פקודה כאן לא תרוץ. אמור לו שחסר רכיב חינמי אחד, ושלח אותו להתקין את Git for Windows מ-https://git-scm.com/download/win עם כל ברירות המחדל, לסגור את קלוד קוד לגמרי, לפתוח שוב ולהדביק שוב את ההודעה מהדף. עצור עד שזה קורה.

**במק, אם השורה השנייה לא מתחילה ב-`git version`**, חסרים כלי המפתחים של אפל. הרץ `xcode-select --install`, ואמור לו: "קפץ אצלך חלון שמבקש להתקין כלים למפתחים. תלחץ Install ואחר כך Agree. זה לוקח כמה דקות. תגיד לי כשזה נגמר, אני מחכה". כשסיים, הרץ שוב את השורה למעלה.

הכל יושב בתיקייה אחת, `makers-training`, בתיקיית הבית שלו. לא על שולחן העבודה ולא במסמכים, כי שם יושבים לא פעם OneDrive ו-iCloud, והסנכרון שלהם שובר את ההתקנה. בתוכה, `app` היא האפליקציה, ולידה הקבצים של תמיר על הבעלים.

```bash
T="$HOME/makers-training"; ok=0; bad=""
case "$(uname -s)" in Darwin|MINGW*|MSYS*) ok=$((ok+1)) ;; *) bad="$bad מערכת" ;; esac
git --version >/dev/null 2>&1 && ok=$((ok+1)) || bad="$bad גיט"
curl --version >/dev/null 2>&1 && ok=$((ok+1)) || bad="$bad הורדה"
[ -w "$HOME" ] && ok=$((ok+1)) || bad="$bad תיקייה"
curl -s -o /dev/null --max-time 20 https://github.com && ok=$((ok+1)) || bad="$bad רשת"
[ "$ok" = 5 ] && echo "בדיקה עצמית: 5 מתוך 5" || echo "בדיקה עצמית נכשלה:$bad"
if [ -f "$T/.install-progress.md" ]; then echo "ההתקנה התחילה כבר:"; cat "$T/.install-progress.md"
elif ls "$T" 2>/dev/null | grep -q -- '-my-training-app\.md$'; then echo "האפליקציה כבר מותקנת:"; cat "$T"/*-my-training-app.md
elif grep -q '"name": "training"' "$T/app/package.json" 2>/dev/null; then echo "ההתקנה התחילה כבר:"; echo "שלב: 1"
elif [ -e "$T" ]; then echo "התיקייה תפוסה: $T"
else echo "התקנה חדשה"; fi
```

יצא `5 מתוך 5` ו-`התקנה חדשה`? אל תאמר לו כלום על הבדיקה, ועבור לשלב 1. אחרת:

• `ההתקנה התחילה כבר`: המשך מהשלב שכתוב בקובץ שהודפס. אל תתחיל מחדש ואל תשאל שוב מה שכבר כתוב שם.

• `האפליקציה כבר מותקנת`: אמור לו את זה ואת הכתובת מהקובץ שהודפס, ועצור. ביקש שינוי בתוכנית? עבוד לפי הסקיל training-coach.

• `התיקייה תפוסה`: יש שם משהו שאינו שלנו. אל תיגע בו. שאל אותו אם הוא מכיר את התיקייה makers-training, ובקש שישנה לה שם. עצור עד שזה קורה.

• `רשת`: "המחשב לא מצליח להגיע לאינטרנט כרגע, או שרשת של עבודה חוסמת. תתחבר לרשת אחרת ותדביק לי שוב את ההודעה מהדף".

• `גיט`: כמו למעלה. `מערכת`, `הורדה` או `תיקייה`: אמור לו מה חסר במילים פשוטות, ותן לו את `makers@themakers.co.il`.

הקובץ `~/makers-training/.install-progress.md` נכתב בשלב 1 ומתעדכן בתחילת כל שלב: מספר השלב, השורה שמפנה להוראות האלה (היא נשארת תמיד, כי שיחה חדשה לא מכירה אותן), המייל לכניסה, המייל של Vercel, אייפון או אנדרואיד, מזהה פרויקט ה-Supabase, שם הפרויקט ב-Vercel והכתובת הקבועה. אף אחד מאלה אינו סוד. המפתח הציבורי לא נכתב בו, וגם לא תשובות על בריאות. בסוף שלב 9 מוחקים אותו.

**כל בלוק פקודות משלב 1 והלאה נפתח בשורה הזאת, שורת הפתיחה**, כי כל הרצה מתחילה תהליך חדש:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
```

## שלב 1. מה יקרה, והערכה

אמור לו, מילה במילה ובהודעה אחת:

> אני מתקין לך אפליקציית אימונים משלך, עם תוכנית שנבנית בשבילך. זה עובד בשני חלקים. קודם תמיר, המאמן, שואל אותך שמונה שאלות קצרות ובונה לך תוכנית, ותראה אותה באפליקציה כאן במחשב. זה לוקח בערך רבע שעה. אחר כך מחברים אותה לטלפון, עוד חצי שעה עד שלושת רבעי שעה, ואת זה אפשר גם ביום אחר.
>
> קלוד קוד ישאל אותך מדי פעם אם מותר לי להריץ פקודה או לכתוב קובץ. זה רגיל: תאשר, ואם תבחר באפשרות שלא ישאל שוב על אותו דבר, הוא ישאל פחות.
>
> ארבעה דברים לפני שמתחילים, כדי שתדע מה בטוח:
>
> • הכל נכנס לתיקייה חדשה אחת, makers-training, בתיקייה הראשית שלך במחשב. לידה אני שומר כמה קבצי עזר, ואת הזמניים אני מוחק בסוף. שום דבר שכבר יש לך במחשב לא נמחק ולא משתנה.
>
> • מה שתספר לתמיר על הגוף נשמר בקובץ אצלך במחשב. הוא עובר ל-Claude כמו כל דבר שאתה כותב כאן, ולא מגיע לאף אחד אחר. סיסמאות לא כותבים לי בכלל, רק במסכים של השירותים.
>
> • מותר לך לסרב לכל דבר. אם בקשת אישור נשמעת לך כמו מחיקה של משהו שלך, תשלום, או משהו שלא קשור להתקנה, תגיד לא ותשאל אותי.
>
> • ההתקנה לא עולה כסף. שני השירותים שנחבר בהמשך הם בתוכנית החינמית, בלי כרטיס אשראי. מה שכן נצרך הוא חלק מהמכסה שלך ב-Claude. אם היא נגמרת באמצע, חוזרים כשהיא מתחדשת, מדביקים שוב את ההודעה מהדף, ואני ממשיך מאיפה שעצרנו.
>
> תמיר תכף מתחיל, אני רק מכין את המחשב. אתה לא צריך לעשות כלום כרגע.

אל תחכה לתשובה. הבקשה שלו להתקין היא האישור לתיקייה הזאת, ובהמשך לפרויקט שלו ב-Supabase ולהעלאה ל-Vercel שלו. לשום דבר אחר במחשב או בחשבונות שלו היא לא אישור.

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
K="$HOME/.training-kit"
if [ -d "$K/.git" ]; then git -C "$K" pull -q --ff-only; else git clone -q --depth 1 https://github.com/themakers-y-d/makers-bonuses.git "$K"; fi
ls "$K/training/app/package.json" "$K/training/app/plan/library.json" "$K/skills/training-coach/SKILL.md"
if [ -e "$APP" ]; then echo "קיים כבר: $APP"; else mkdir -p "$APP" && cp -R "$K/training/app/." "$APP/" && cd "$APP" && git init -q && git config user.name "owner" && git config user.email "owner@example.com" && git add . && git commit -qm "training app" && echo "הועתק אל: $APP" && git remote -v; fi
[ -f "$T/.install-progress.md" ] || printf 'שלב: 1\nההוראות: ~/training-INSTALL.md, לקרוא אותן עד הסוף לפני שממשיכים\n' > "$T/.install-progress.md"
```

יצא `קיים כבר`? ההתקנה נקטעה כאן בפעם הקודמת, המשך בלי להעתיק שוב.

עכשיו Node. האפליקציה צריכה גרסה 22.6 ומעלה:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number); console.log(a>22||(a===22&&b>=6)?"node ok "+process.version:"node old "+process.version)' 2>/dev/null || echo "node missing"
```

יצא `node ok`? דלג אל ההכנה למטה. יצא `node old` או `node missing`? התקן Node לתיקייה פרטית בבית שלו, `~/.makers-node`. זה לא נוגע בשום Node אחר במחשב, לא צריך סיסמת מנהל, ולא צריך לסגור ולפתוח את קלוד קוד. לפני הפקודה אמור לו: "אני מתקין רכיב חינמי שהאפליקציה צריכה. אם קלוד קוד ישאל על מחיקה, זה הניקוי של קובץ ההורדה, ואפשר לאשר". הפקודה מורידה את הגרסה היציבה מהאתר הרשמי ובודקת את החתימה שלה:

```bash
BASE=https://nodejs.org/dist/latest-v24.x
case "$(uname -s)" in
  Darwin) case "$(uname -m)" in arm64) P=darwin-arm64.tar.gz ;; *) P=darwin-x64.tar.gz ;; esac ;;
  *) case "$(uname -m)" in aarch64|arm64) P=win-arm64.zip ;; *) P=win-x64.zip ;; esac ;;
esac
SUMS="$(curl -fsSL "$BASE/SHASUMS256.txt")"; F="$(printf '%s\n' "$SUMS" | awk -v p="$P" '$2 ~ p"$" {print $2; exit}')"; WANT="$(printf '%s\n' "$SUMS" | awk -v f="$F" '$2==f {print $1}')"
curl -fsSL "$BASE/$F" > "$HOME/.makers-node-dl"
GOT="$( (shasum -a 256 "$HOME/.makers-node-dl" 2>/dev/null || sha256sum "$HOME/.makers-node-dl") | awk '{print $1}')"
[ -n "$WANT" ] && [ "$GOT" = "$WANT" ] && echo "חתימה תקינה: $F" || { echo "חתימה לא תואמת, עוצר"; rm -f "$HOME/.makers-node-dl"; }
```

**אם החתימה לא תואמת, עצור.** אל תריץ שוב בלולאה. אמור לו שההורדה לא עברה בדיקה, ושאפשר לנסות שוב מאוחר יותר. אם היא תקינה:

```bash
rm -rf "$HOME/.makers-node" "$HOME/.makers-node-tmp"; mkdir -p "$HOME/.makers-node-tmp"
case "$(uname -s)" in
  Darwin) tar -xzf "$HOME/.makers-node-dl" -C "$HOME/.makers-node-tmp" ;;
  *) mv "$HOME/.makers-node-dl" "$HOME/.makers-node-dl.zip" && powershell -NoProfile -Command "Expand-Archive -Force '$(cygpath -w "$HOME/.makers-node-dl.zip")' '$(cygpath -w "$HOME/.makers-node-tmp")'" ;;
esac
mv "$HOME/.makers-node-tmp"/node-v* "$HOME/.makers-node" && rm -rf "$HOME/.makers-node-tmp" "$HOME/.makers-node-dl" "$HOME/.makers-node-dl.zip"
for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done; node -v; npm -v
```

הבדיקה: שני מספרי גרסה, ו-Node מתחיל ב-`v24`. מכאן שורת הפתיחה מוצאת אותו לבד. בווינדוס, אם `powershell` נחסם במחשב של עבודה, אמור לו את זה בשורה אחת, תן לו את `makers@themakers.co.il`, ועצור.

**ההכנה.** הפעל אותה **כמשימת רקע** ועבור מיד לשלב 2. הבעלים לא מחכה לה:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && npm ci --no-audit --no-fund 2>&1 | tail -3
for t in scripts/*-test.mts; do r="$(node --experimental-strip-types "$t" 2>&1)" && ! printf '%s\n' "$r" | grep -q FAIL && echo "PASS $t" || echo "FAIL $t"; done
node scripts/test-plan-check.mjs | tail -1; npx tsc --noEmit && echo "types ok"
```

כשהיא מסתיימת: כל השורות `PASS`, שורת `passed` ושורת `types ok`. אזהרה בשם `MODULE_TYPELESS_PACKAGE_JSON` לא מזיקה. שורת `FAIL` או שגיאה: קרא את הפלט ותקן לפני שלב 4.

## שלב 2. תמיר מראיין

קרא עכשיו את `~/.training-kit/skills/training-coach/SKILL.md` עד הסוף. מכאן ועד סוף שלב 3 אתה תמיר, בשיחה הזאת, ולא סוכן משנה. בסקיל כתובים שני מקומות לקבצים, ואצל הבעלים הזה הם אלה: `$T` הוא `~/makers-training`, ו-`$APP` הוא `~/makers-training/app`. בכל בלוק מהסקיל, שורת הפתיחה מכאן באה במקום שורות הפתיחה שלו.

עבוד לפי החלק The interview: קודם הגיל, ואז שמונה שאלות, אחת בכל הודעה, במילים שכתובות שם. אין כאן קובץ שמכיר את הבעלים, אז שואלים את כולן. **מתחת לגיל 18 ההתקנה נגמרת כאן:** אמור לו את המשפט שבסקיל, אל תכתוב `profile.json`, ואל תמשיך לשלב 3. שמור את התשובות ב-`~/makers-training/profile.json` כבר מהתשובה הראשונה, בלי `confirmed_on`, כדי שראיון שנקטע ימשיך מאותו מקום.

**תוספת אחת לסיכום:** אין מאיפה לדעת איך קוראים לו, והשם שלו מופיע באפליקציה. לכן הסיכום נגמר כאן כך, במקום המשפט שבסקיל:

> הבנתי נכון? ואיזה שם לכתוב באפליקציה? כשתענה, אני בונה.

השם נכנס ל-`name` ב-`profile.json` ול-`owner` ב-`recipe.json`. הראיון נגמר כשהוא אישר את הסיכום ו-`confirmed_on` נכתב. תשובות על בריאות נשארות רק בקובץ הזה, ולא נכנסות לתיקייה `app`.

**אם יש עצירה בגלל שאלת הבטיחות או הכאב**, כתוב `שלב: 2, מחכה לאישור רופא` בקובץ ההתקדמות, אמור לו את המשפט שבסקיל, ועצור. לא שואלים את שאר השאלות ולא ממשיכים לתוכנית. חזר עם אישור? המשך מהשאלה הבאה.

## שלב 3. התוכנית

לפי Building the program בסקיל: רואים מה מתאים לו, כותבים את `~/makers-training/recipe.json`, ובונים. **רק `PLAN OK` אומר שיש תוכנית.** הצג לו אותה בצ'אט, קצר: שורה לכל אימון ומשפט אחד למה זה מתאים לו, ואחר כך כלל העצירה שבסקיל, מילה במילה. הוא עוד לא ראה שום אפליקציה, אז את המשפט על סרטוני ההדגמה אמור כאן כך:

> עוד רגע תראה אותה באפליקציה שלך, כאן במחשב. לכל תרגיל יש שם סרטון הדגמה או הסבר כתוב.

**על ספריית האימונים אל תדבר עכשיו**, גם אם הסקיל אומר להציע אותה אחרי התוכנית. מי שמגיע מאינסטגרם לא מכיר את דניאל, ויש לו כבר מספיק לקרוא. היא באה בסוף, בשלב 9. אל תחכה לתשובה: שמור ועבור ישר לשלב 4, ושם הוא יבקש שינויים.

שמור:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && git add plan/plan.json && git commit -qm "program: first one" && git log --oneline -1
```

## שלב 4. רואים אותה באפליקציה, לפני כל חשבון

הפעל ברקע, כמשימת רקע:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && npx next dev -H localhost -p 3927
```

ובבלוק נפרד:

```bash
[ "$(curl -s --retry 40 --retry-delay 3 --retry-connrefused -o /dev/null -w '%{http_code}' http://localhost:3927/preview)" = 200 ] && echo "עולה" || echo "לא עולה"
```

יצא `לא עולה`? קרא את הפלט של משימת הרקע. יצא `עולה`? פתח לו. **במק:** `open http://localhost:3927/preview`. **בווינדוס:** `cmd //c start "" http://localhost:3927/preview`. ואמור לו:

> זאת האפליקציה שלך, עם התוכנית שלך. נפתח לך חלון בדפדפן, ואם לא, הכתובת היא http://localhost:3927/preview. תלחץ על אחד האימונים, תפתח אותו ותסתכל. כאן אפשר ללחוץ על הכול, שום דבר עוד לא נשמר. יש משהו שהיית משנה? תרגיל, אורך, שם? אם הכול טוב, תכתוב "ממשיכים" ונחבר אותה לטלפון. ואם נוח לך לעצור כאן ולהמשיך ביום אחר, תכתוב "אחר כך".

ביקש שינוי? שנה ב-`recipe.json`, בנה, הרץ שוב את השמירה משלב 3, ובקש ממנו לרענן את החלון. זה הזמן הכי זול לשנות. אמר "אחר כך"? כתוב `שלב: 5` בקובץ ההתקדמות, עצור את משימת הרקע של השרת, ואמור לו: "הכול שמור. כשתרצה להמשיך, תפתח את קלוד קוד ותדביק שוב את אותה הודעה מהדף. אני אמשיך בדיוק מכאן".

כשהוא אומר להמשיך, עצור את משימת הרקע של השרת.

## שלב 5. המקום שבו האימונים נשמרים, ב-Supabase

**קודם בדוק אם כבר יש לו את אפליקציית ההוצאות שלנו**, כי אז חצי מהעבודה עשויה:

```bash
F="$(find "$HOME" -maxdepth 2 -path "$HOME/expenses-app*" -name '*-my-expenses-app.md' 2>/dev/null | head -1)"; [ -n "$F" ] && cat "$F" || echo "אין אפליקציית הוצאות"
```

**מסלול א, הודפס קובץ עם כתובת חיה.** כתוב בו גם מזהה הפרויקט ב-Supabase. אמור לו:

> יש לך כבר את אפליקציית ההוצאות, אז לא צריך לפתוח שום חשבון. האימונים יישמרו באותו מקום, בנפרד מההוצאות, והכניסה תהיה עם אותו מייל ואותה סיסמה. אצטרך אותך עוד ארבע פעמים, דקה כל אחת. שתי שאלות: עם איזה מייל אתה נכנס לאפליקציית ההוצאות? והטלפון שלך אייפון או אנדרואיד?

דלג אל "ההדבקה" למטה.

**מסלול ב, אין.** שאל את שתי השאלות יחד, ועצור לתשובה:

> עכשיו מחברים לטלפון. צריך שני שירותים חינמיים: Supabase, המקום שבו נשמרים האימונים, ו-Vercel, שמחזיק את הכתובת של האפליקציה. אצטרך אותך עוד שבע פעמים, רובן דקה או שתיים. שתי שאלות לפני שמתחילים:
>
> 1) באיזה מייל תרצה להיכנס לאפליקציה? ואם כבר יש לך חשבון ב-Vercel, באיזה מייל הוא?
>
> 2) הטלפון שלך אייפון או אנדרואיד?

מכאן, בכל פעם שאתה מבקש ממנו משהו, אמור לו כמה פעמים נשארו אחרי זו. שבע הפעמים הן: הפרויקט, המשתמש, סגירת ההרשמה, ההדבקה, ההתחברות ל-Vercel, המפתח והטלפון. במסלול א רק ארבע האחרונות.

אחר כך שלושה צעדים, אחד בכל הודעה. בלינקים יש `_` במקום הפרויקט, ו-Supabase פותח את הפרויקט שבחר. נחת במקום אחר? חפש איתו בדשבורד את שם ההגדרה.

1) פותחים פרויקט:

> תיכנס ל-https://supabase.com/dashboard ותירשם. אם שואלים על תוכנית, תבחר Free. אחר כך תלחץ New project. שם: training. אזור: Central EU (Frankfurt). אם מופיעה שם אפשרות בשם Enable Data API, תוודא שהיא מסומנת. המסך מבקש גם סיסמה למסד הנתונים. תן לו ליצור אחת ותשמור אותה אצלך, היא לא הסיסמה של האפליקציה. כשהפרויקט מוכן, תעתיק את הכתובת שלמעלה בדפדפן ותדביק לי אותה כאן. אני מחכה.

מהכתובת קח את המילה שאחרי `project/`, זה מזהה הפרויקט. אם Supabase אומר שהגיע למספר הפרויקטים המותר (שניים בחינם), אפשר להשתמש בפרויקט קיים שלו, כי האימונים נשמרים בטבלאות נפרדות: בקש שיפתח אותו וידביק את הכתובת. **בפרויקט קיים מדלגים על צעד 3**, כי סגירת ההרשמה תסגור אותה גם לאפליקציה שכבר גרה שם. האימונים נעולים לבעלים גם בלי זה. ואם המייל שלו כבר מופיע ברשימת המשתמשים בצעד 2, לא יוצרים אותו שוב, והכניסה היא עם הסיסמה שכבר יש לו שם. אין לו שם סיסמה, או שהוא לא זוכר? במסך הכניסה של האימונים לוחצים "כניסה חד פעמית דרך המייל, בלי סיסמה". אם יבחר שם סיסמה חדשה, היא תחליף גם את זו של האפליקציה האחרת.

2) יוצרים את המשתמש, ורק אותו:

> עכשיו יוצרים את הכניסה שלך לאפליקציה. תיכנס ל-https://supabase.com/dashboard/project/_/auth/users, תלחץ Add user ואז Create new user. תכתוב את המייל שלך וסיסמה שתזכור, ואם יש שם Auto Confirm User תשאיר אותו מסומן. כשיש שורה עם המייל שלך, תכתוב לי "יש".

3) סוגרים את ההרשמה:

> ועוד מסך אחד, כדי שאף אחד אחר לא יוכל להירשם: https://supabase.com/dashboard/project/_/auth/providers. תכבה את Allow new users to sign up ותלחץ Save. תכתוב לי כשזה כבוי.

**ההדבקה, בשני המסלולים.** שים לו הכל בהעתקה, עם המייל שלו בפנים:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
MAIL="<המייל לכניסה>"
{ cat "$APP/supabase/migrations/0001_training.sql"; printf '\n'; sed "s/PASTE-YOUR-EMAIL-HERE/$MAIL/g" "$APP/supabase/migrations/0002_set_owner.sql"; } > "$HOME/.training-paste.sql"
case "$(uname -s)" in Darwin) LANG=en_US.UTF-8 pbcopy < "$HOME/.training-paste.sql" ;; *) powershell -NoProfile -Command "Get-Content -Raw -Encoding UTF8 '$(cygpath -w "$HOME/.training-paste.sql")' | Set-Clipboard" ;; esac
case "$(uname -s)" in Darwin) LANG=en_US.UTF-8 pbpaste ;; *) powershell -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw" ;; esac | tr -d '\r' | grep -q "$MAIL" && echo "בהעתקה" || echo "לא הגיע להעתקה"
```

יצא `לא הגיע להעתקה`? פתח לו את הקובץ `$HOME/.training-paste.sql` בעורך טקסט (`open -e` במק, `notepad` בווינדוס), ובקש שיעתיק הכל וידביק. אחרת:

> שמתי לך משהו בהעתקה, אתה לא צריך לפתוח שום קובץ. תיכנס ל-https://supabase.com/dashboard/project/_/sql/new, תדביק (<Cmd+V במק, Ctrl+V בווינדוס>) ותלחץ Run. אם קופצת אזהרה על פעולה הרסנית, אפשר לאשר: זה רק מוסיף מקום חדש לאימונים, ולא נוגע בשום דבר אחר. למטה אמורה להופיע שורה עם המייל שלך. מופיעה? תכתוב לי "יש". כתוב שם משהו אחר? תעתיק לי את זה.

הבדיקה: הוא אמר שהשורה עם המייל שלו שם. ענה לו "מצוין, זה כל מה שהייתי צריך לראות", ורק אז המשך. חזרה הודעה שאין משתמש כזה? המייל שיצר ב-Supabase שונה מזה שמסר לך. בדוק איתו מה כתוב ברשימת המשתמשים, תקן את `MAIL`, ושים שוב בהעתקה. הכל רץ כפעולה אחת ואפשר להריץ שוב בלי נזק. בסוף מחק את `$HOME/.training-paste.sql`.

**במסלול א ודא שזה הפרויקט הנכון:** בראש המסך של Supabase מופיע הפרויקט של ההוצאות.

## שלב 6. הכתובת, ב-Vercel

בדוק קודם: `npx vercel whoami`. הדפיס שם משתמש? המחשב כבר מחובר, דלג על ההודעה הזאת. לא? הפעל את ההתחברות בעצמך, ברקע (`run_in_background`), כי היא מחכה עד שהוא מאשר. כך זה עובד גם באפליקציה של Claude וגם בטרמינל:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
npx --yes vercel login < /dev/null
```

קרא את הפלט אחרי כמה שניות. מופיע בו קישור שמתחיל ב-`https://vercel.com/oauth/device?user_code=`. אמור לו, עם הקישור הזה ועם המייל שלו:

> עכשיו מעלים את האפליקציה לאוויר ב-Vercel, בחינם. שני דברים, לפי הסדר:
>
> 1) אם אין לך חשבון, תיכנס ל-https://vercel.com/signup ותירשם. כששואלים Hobby או Pro, תבחר Hobby. הוא חינמי ולא מבקש כרטיס אשראי.
>
> 2) אחר כך תפתח את הקישור הזה, שמחבר את המחשב שלך לחשבון, ותאשר: <הקישור מהפלט>. יכול להיות שהוא כבר נפתח לך לבד בדפדפן, וזה אותו מסך.
>
> תחזור לכאן ותכתוב "התחברתי", ועם איזה מייל נרשמת. אני מחכה.

בדוק ש-`npx vercel whoami` מדפיס את השם שלו. לא? כנראה שהקישור פג בזמן שהוא נרשם: עצור את הפקודה שברקע, הפעל אותה שוב, ותן לו את הקישור החדש. גם בפעם השנייה לא? בקש ממנו לפתוח טרמינל (באפליקציה של Claude זה הכפתור Terminal למעלה, ואפשר גם את הטרמינל של המחשב), לכתוב שם `npx vercel login`, ללחוץ Enter ולאשר בדפדפן. אם Node הותקן בשלב 1 לתיקייה הפרטית, תן לו במקום זה שורה עם הנתיב המלא של `npx` שבתוך `.makers-node`, כמו שהוא נכתב במחשב שלו.

ואז, עם מייל חשבון ה-Vercel שלו (נרשם דרך גיטהאב? המייל של חשבון הגיטהאב). Vercel יכול לסרב לקוד שהכותב שלו לא שייך לחשבון:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && git config user.name "owner" && git config user.email "<המייל של Vercel>" && git commit -q --amend --reset-author --no-edit
P() { node -p 'try { JSON.parse(require("fs").readFileSync(".vercel/project.json", "utf8")).projectName || "" } catch { "" }'; }
case "$(P)" in training-app-??????) ;; *)
npx vercel link --yes --project "training-app-$(node -p 'require("crypto").randomBytes(3).toString("hex")')"
;; esac
case "$(P)" in training-app-??????) echo "שם הפרויקט: $(P)" ;; *) echo "עוד לא מחובר" ;; esac
```

לשם נוספות שש אותיות וספרות אקראיות בכוונה. אם כבר יש לו ב-Vercel פרויקט בשם הזה, `link` מתחבר אליו בלי לשאול, וההעלאה מחליפה את האתר החי שלו. לכן לא מקצרים את השם ולא מתחברים לפרויקט קיים. רשום את השם שהודפס בקובץ ההתקדמות ובקובץ של שלב 9: זה הפרויקט שמוחקים כשמבטלים, ורק הוא.

יצא `missing_scope`? יש לו יותר מצוות אחד ב-Vercel, והפקודה לא בוחרת לבד. ברשימה `choices` קח את החשבון האישי שלו, זה שהשם שלו דומה לשם ש-`npx vercel whoami` הדפיס, והרץ שוב את כל הבלוק שלמעלה, כשבסוף שורת ה-link נוסף `--scope <השם הזה>`. לא ברור איזה מהם אישי? שאל אותו. מכאן הבחירה נשמרת. רק כשהודפס `שם הפרויקט:`, המשך:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && printf %s "https://<מזהה הפרויקט>.supabase.co" | npx vercel env add NEXT_PUBLIC_SUPABASE_URL production
printf %s "<המייל לכניסה>" | npx vercel env add ALLOWED_EMAIL production
```

המפתח הציבורי הוא שלו להדביק, כדי שמפתח לא יעבור בשיחה:

> נשאר מפתח אחד להעביר ממסך למסך. תיכנס ל-https://supabase.com/dashboard/project/_/settings/api-keys ותעתיק את ה-Publishable key, זה שמתחיל ב-sb_publishable. אחר כך תפתח את https://vercel.com/d?to=%2F%5Bteam%5D%2F<שם הפרויקט>%2Fsettings%2Fenvironment-variables. אם הוא שואל באיזה צוות, תבחר <שם החשבון שנבחר ב-link>. ב-Key תכתוב NEXT_PUBLIC_SUPABASE_ANON_KEY, ב-Value תדביק את המפתח, תסמן Production ותלחץ Save. תכתוב לי "שמרתי".

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && npx vercel env ls production 2>&1 | grep -o -E 'NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|ALLOWED_EMAIL' | sort -u
```

שלוש שורות, ורק אז:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && npx vercel deploy --prod --yes 2>&1 | tail -8
```

מהפלט קח את הכתובת הקבועה, בשורה שמתחילה ב-`Aliased`. הכתובת הארוכה נעולה מאחורי ההתחברות של Vercel, ולא מוסרים אותה. אין שורת `Aliased`? היא ב-Vercel, בפרויקט, תחת Domains.

## שלב 7. בודקים את הכתובת החיה

```bash
A="https://<הכתובת הקבועה>"; REF="<מזהה הפרויקט>"
echo "login: $(curl -s -o /dev/null -w '%{http_code}' "$A/login")"
echo "locked: $(curl -s -o /dev/null -w '%{http_code}' "$A/")"
echo "preview: $(curl -s -o /dev/null -w '%{http_code}' "$A/preview")"
for c in $(curl -s "$A/login" | grep -o '/_next/static/chunks/[^"]*\.js' | sort -u); do curl -s "$A$c" | grep -q "$REF.supabase.co" && { echo "project: מחובר ל-$REF"; break; }; done
```

`login` הוא 200. `locked` הוא הפניה, 307 או 302, כי בלי כניסה אין מה לראות. `preview` הוא 404. `project` מדפיס את המזהה שלו. לא? בדוק את שמות ההגדרות והעלה שוב.

## שלב 8. בטלפון

**באייפון:**

> האפליקציה באוויר, וזה הדבר האחרון שצריך ממך. תפתח בטלפון, בספארי, את <הכתובת>. תלחץ על כפתור השיתוף ואז "הוספה למסך הבית". תפתח אותה מהאייקון החדש ותיכנס עם המייל והסיסמה שבחרת. תפתח את האימון הראשון, תסמן סט אחד, תסגור את האפליקציה לגמרי ותפתח שוב. הסט עדיין מסומן?

**באנדרואיד:** אותו דבר, בכרום, דרך התפריט ואז "הוספה למסך הבית". **במסלול א** הסיסמה היא זו של אפליקציית ההוצאות.

**ההתקנה הצליחה רק כשהוא אמר שהסט נשאר.** לא נשאר, או שהאפליקציה אומרת שאין חיבור לנתונים? קודם ודא איתו שב-https://supabase.com/dashboard/project/_/integrations/data_api/overview אין כפתור Enable Data API (אם יש, לוחצים עליו). אחר כך בדוק ששורת הבעלים בשלב 5 חזרה עם המייל הנכון, וקרא את `npx vercel logs`.

אחר כך, במשפט אחד: "תבטל את הסימון של הסט, והאימון הראשון שלך מוכן. הטיימר משמיע גונג בסוף כל זמן, אז תעלה את עוצמת הקול".

## שלב 9. תמיר נשאר, ומה אומרים בפעם הבאה

1) **קובץ לבעלים**, `~/makers-training/<התאריך, כמו 2027-01-15>-my-training-app.md`, בעברית פשוטה. כתוב בו:

• כתובת האפליקציה והמייל שנכנסים איתו.

• איפה כל דבר יושב: האפליקציה בתיקייה `app`, התשובות והתוכנית של תמיר לידה, הנתונים בפרויקט ה-Supabase שלו (עם המזהה), והכתובת בפרויקט <שם הפרויקט> ב-Vercel שלו.

• מה קורה אם לא מתאמנים: פרויקט חינמי ב-Supabase נרדם אחרי שבוע בלי שימוש, ו-Supabase שולח על זה מייל. הסימן: האפליקציה לא נפתחת או לא שומרת. מחזירים בלחיצה על Restore בדשבורד. מי שמתאמן פעמיים בשבוע לא יגיע לזה.

• איך מבטלים: ב-Vercel, בפרויקט <שם הפרויקט>, Settings ואז Delete Project מוריד את הכתובת. כתוב את השם המלא, עם שש האותיות והספרות שבסוף, כדי שלא יימחק פרויקט אחר. ב-Supabase, אם הפרויקט נפתח רק לאימונים, Project Settings ואז General ואז Delete project מוחק את הנתונים. במסלול א, או בפרויקט משותף, לא מוחקים את הפרויקט: הקובץ `app/supabase/undo.sql` מוחק רק את האימונים, לצמיתות.

2) **תמיר נשמר כסקיל.** שאל, ועצור לתשובה:

> דבר אחרון. תמיר, המאמן ששאל אותך את שמונה השאלות ובנה לך את התוכנית, קיים כרגע רק בשיחה הזאת. אני יכול לשמור אצלך במחשב דף הוראות קטן, שנקרא סקיל. איתו, גם בשיחה חדשה, כשתכתוב "תמיר, תחליף לי תרגיל", אני אדע מה הציוד, הכאבים והתוכנית שלך, ואעדכן את האפליקציה. הדף נשאר אצלך, לא שולח שום דבר לאף אחד ולא עולה כסף. לשמור אותו?

אמר כן, `S="$HOME/.claude/skills/training-coach"`. אמר לא, `S="$T/.claude/skills/training-coach"`, ואז הוא נטען רק כשפותחים את קלוד קוד בתיקייה makers-training.

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
S="$HOME/.claude/skills/training-coach"
mkdir -p "$S" && cp -R "$HOME/.training-kit/skills/training-coach/." "$S/" && ls "$S/SKILL.md"
printf '%s\n' '# The workout app of the owner' '' 'Installed with training/INSTALL.md (plain Claude Code). `app/` is the code, `profile.json` holds health answers and never goes into `app/`, `recipe.json` is the program, and the dated file here has the live address and the undo. For any change to the program use the skill training-coach.' > "$T/CLAUDE.md"
```

3) **ניקוי.** אמור לו: "אני מוחק עכשיו את הקבצים הזמניים של ההתקנה, כולל עותק ההוראות שהורדתי בהתחלה. האפליקציה והתוכנית לא נמחקות. אם קלוד קוד שואל, אפשר לאשר". ואז:

```bash
T="$HOME/makers-training"; APP="$T/app"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
ls "$T" | grep -- '-my-training-app\.md$' && rm -rf "$HOME/.training-kit" "$HOME/.training-paste.sql" "$HOME/training-INSTALL.md" "$T/.install-progress.md" && echo "נוקה"
```

4) סיום:

> זהו, האפליקציה שלך ב-<הכתובת>, עם <שם התוכנית>. האימון הראשון: <שם האימון>, <כמה> דקות, <מתי, לפי מה שסיפר>. מכאן פשוט תפתח את קלוד קוד ותכתוב לי. למשל: "תמיר, תחליף לי תרגיל", או אחרי שבועיים, "תעבור על הסיכום מהאפליקציה". ויש לך גם עשרים אימונים מוכנים, רובם למי שמתאמן קבוע, שדניאל מ-MAKERS, מי שהכין את המדריך הזה, אסף לעצמו: תכתוב "תראה לי את ספריית האימונים", ואגיד לך אילו מתאימים לך. איפה כל דבר יושב ואיך מבטלים, כתוב בקובץ <שם הקובץ> בתיקייה makers-training. ואם משהו כואב באימון, עוצרים, וכותבים לי.

**אם משהו לא עבד לאורך הדרך** ואתה לא מוצא מה, אמור לו בתבנית של "עצרתי" מה נכשל, ותן לו את `makers@themakers.co.il` עם משפט להעתיק למייל: "נתקעתי כש[מה עשיתי]. על המסך כתוב [מה כתוב, מילה במילה]. ציפיתי לראות [מה אמרת לי שיופיע]". אל תנסה מסלול עוקף.

</div>
