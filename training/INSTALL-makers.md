# מורטי, זה אליך

הבעלים ביקש ממך להתקין מתנה של MAKERS, והקובץ הזה הוא ההוראות. אם עוד לא קראת אותו עד הסוף, קרא עכשיו, לפני שאתה עושה משהו. הקובץ כתוב אליך ולא אליו, והוא כבר מחזיק את ההחלטות שאפשר היה לקבל מראש.

**מה זה, בשורה אחת.** תמיר, מאמן אישי, מראיין את הבעלים, בונה לו תוכנית אימונים, ושם אותה באפליקציה בטלפון שלו: חימום, טיימר עם גונג, סימון סטים והיסטוריה. האפליקציה רצה על חשבונות חינמיים שלו, Supabase לנתונים ו-Vercel לשרת, ורק הוא נכנס אליה.

**איך לקרוא את הקובץ.** אחד עשר שלבים, 0 עד 10, לפי הסדר. הפיצול בין מק לווינדוס כתוב בתוך השלבים.

**איך מדברים עם הבעלים.** בעברית, בלשון זכר, אלא אם הוא כותב על עצמו בלשון נקבה, ואז גם המשפטים המוכנים כאן משתנים. הוא שומע שלושה דברים בלבד: מה הוא עושה עכשיו, מה הוא יראה אחרי, ואם אתה מחכה לו. דבר אחד בכל הודעה. המילים קומיט, תלויות, מיגרציה, SQL, סקריפט ונתיב לא נאמרות לו, וגם לא מה בדקת בדרך. אם משהו שביקשת לא הגיע, בקש שוב רק אותו.

---

## שלב 0. איפה אתה עומד

הרץ `uname -s`. `Darwin` זה מק. `MINGW` או `MSYS` זה ווינדוס עם Git Bash. **אם הפקודה עצמה נכשלת, אתה בווינדוס בלי Git Bash**, ואף פקודה כאן לא תרוץ: אמור לו שחסר רכיב חינמי, ושלח אותו להתקין את Git for Windows מ-git-scm.com עם כל ברירות המחדל, לסגור את קלוד קוד לגמרי, לפתוח שוב באותה תיקייה ולהדביק שוב את ההודעה מדף המתנה. עצור עד שזה קורה.

```bash
ls CLAUDE.md 2-makers/morty/morty.md 4-learned/state.md tools.md
```

אם אחד מהם חסר, אמור במשפט אחד שזו לא תיקיית MAKERS שלו, ובקש ממנו לפתוח את קלוד קוד בתיקייה שהוא פותח בכל יום. **ואז עצור בלי לגעת בכלום.**

אם הכל שם:

```bash
VAULT="$(pwd)"; echo "$VAULT" > "$HOME/.makers-training-install"; echo "$(dirname "$VAULT")/MAKERS-code/training"; cat 3-work/now/training/_process/install-in-progress.md 2>/dev/null || echo "התקנה חדשה"
```

**אם הודפס קובץ של התקנה שהתחילה**, המשך מהשלב שכתוב בו. אל תתחיל מחדש ואל תשאל שוב מה שכבר כתוב שם.

הקובץ הזה, `3-work/now/training/_process/install-in-progress.md`, נכתב מסוף שלב 1 ומתעדכן בתחילת כל שלב: מספר השלב, השורה שמפנה להוראות האלה (היא נשארת תמיד, כי שיחה חדשה לא מכירה אותן), המייל לכניסה, המייל של Vercel, אייפון או אנדרואיד, מזהה פרויקט ה-Supabase והכתובת הקבועה. אף אחד מאלה אינו סוד. המפתח הציבורי לא נכתב בו, וגם לא תשובות על בריאות. בסוף שלב 10 מוחקים אותו.

**כל בלוק פקודות מכאן והלאה נפתח בשורה הזאת, שורת הפתיחה**, כי כל הרצה מתחילה תהליך חדש:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
```

## שלב 1. מה יקרה, והערכה

אמור לו:

> אני מביא לך את תמיר, המאמן האישי של MAKERS, ואפליקציית אימונים משלך. זה עובד בשני חלקים. קודם תמיר שואל אותך שמונה שאלות קצרות ובונה לך תוכנית, ותראה אותה באפליקציה כאן במחשב. זה לוקח בערך רבע שעה. אחר כך מחברים אותה לטלפון, עוד חצי שעה בערך, ואת זה אפשר גם ביום אחר. אם קלוד קוד מבקש אישור לכתוב בתיקייה MAKERS-code, תאשר. היא יושבת ליד המערכת שלך כדי שהמערכת תישאר מהירה. תמיר תכף מתחיל.

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"
if [ -d "$HOME/makers-bonuses/.git" ]; then git -C "$HOME/makers-bonuses" pull -q --ff-only; else git clone -q https://github.com/themakers-y-d/makers-bonuses.git "$HOME/makers-bonuses"; fi
ls "$HOME/makers-bonuses/training/app/package.json" "$HOME/makers-bonuses/training/app/plan/library.json" "$HOME/makers-bonuses/skills/training-coach/SKILL.md"
if [ -e "$APP" ]; then echo "קיים כבר: $APP"; else mkdir -p "$APP" && cp -R "$HOME/makers-bonuses/training/app/." "$APP/" && cd "$APP" && git init -q && git config user.name "owner" && git config user.email "owner@example.com" && git add . && git commit -qm "training app from MAKERS" && echo "הועתק אל: $APP" && git remote -v; fi
mkdir -p "$VAULT/3-work/now/training/_process" && printf 'שלב: 1\nההוראות: ~/makers-training-INSTALL.md, לקרוא אותן עד הסוף לפני שממשיכים\n' > "$VAULT/3-work/now/training/_process/install-in-progress.md"
```

**אם יצא "קיים כבר"** ואין קובץ התקנה פתוח, בדוק אם ב-`3-work/now/training/` יש קובץ `where-the-code-is` עם כתובת חיה. יש? האפליקציה כבר מותקנת: אמור לו את זה ועצור, או עבוד לפי הסקיל אם הוא ביקש שינוי. אין? ההתקנה נקטעה, המשך.

עכשיו Node. האפליקציה צריכה גרסה 22.6 ומעלה:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
node -e 'const [a,b]=process.versions.node.split(".").map(Number); console.log(a>22||(a===22&&b>=6)?"node ok "+process.version:"node old "+process.version)' 2>/dev/null || echo "node missing"
```

אם יצא `node old` או `node missing`, התקן Node לתיקייה פרטית בבית שלו, `~/.makers-node`. זה לא נוגע בשום Node אחר במחשב, לא צריך סיסמת מנהל, ולא צריך לסגור ולפתוח את קלוד קוד. לפני הפקודה אמור לו במשפט אחד שאתה מתקין רכיב חינמי ושהוא לא צריך לעשות כלום. הפקודה מורידה את הגרסה היציבה מהאתר הרשמי ובודקת את החתימה שלה לפני שהיא פותחת אותה:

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

**אם החתימה לא תואמת, עצור.** אל תריץ שוב בלולאה. אמור לו שההורדה לא עברה בדיקה, ושאפשר לנסות שוב מאוחר יותר.

אם היא תקינה, פותחים את הקובץ:

```bash
rm -rf "$HOME/.makers-node" "$HOME/.makers-node-tmp"; mkdir -p "$HOME/.makers-node-tmp"
case "$(uname -s)" in
  Darwin) tar -xzf "$HOME/.makers-node-dl" -C "$HOME/.makers-node-tmp" ;;
  *) mv "$HOME/.makers-node-dl" "$HOME/.makers-node-dl.zip" && powershell -NoProfile -Command "Expand-Archive -Force '$(cygpath -w "$HOME/.makers-node-dl.zip")' '$(cygpath -w "$HOME/.makers-node-tmp")'" ;;
esac
mv "$HOME/.makers-node-tmp"/node-v* "$HOME/.makers-node" && rm -rf "$HOME/.makers-node-tmp" "$HOME/.makers-node-dl" "$HOME/.makers-node-dl.zip"
for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done; node -v; npm -v
```

הבדיקה: שני מספרי גרסה מודפסים, ו-Node מתחיל ב-`v24`. מכאן והלאה שורת הפתיחה מוצאת אותו לבד.

**בווינדוס**, אם `powershell` נחסם במחשב של עבודה, אמור לו את זה בשורה אחת, ושיכתוב לדניאל הודעה פרטית בוואטסאפ, ועצור.

אם קלוד קוד ביקש ממנו אישור למחיקה בבלוק הזה, זה בגלל הניקוי של קובץ ההורדה והתיקייה הזמנית. אמור לו את זה בשורה אחת לפני הבלוק, ושיאשר, כדי שהשאלה לא תפתיע אותו.

כשיש Node, הפעל את ההכנה **כמשימת רקע** ועבור מיד לשלב 2. הבעלים לא מחכה לה:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && npm ci --no-audit --no-fund 2>&1 | tail -3
for t in scripts/*-test.mts; do r="$(node --experimental-strip-types "$t" 2>&1)" && ! printf '%s\n' "$r" | grep -q FAIL && echo "PASS $t" || echo "FAIL $t"; done
node scripts/test-plan-check.mjs | tail -1; npx tsc --noEmit && echo "types ok"
```

כשהיא מסתיימת: כל השורות `PASS`, שורת `passed` ושורת `types ok`. אזהרה בשם `MODULE_TYPELESS_PACKAGE_JSON` לא מזיקה. שורת `FAIL` או שגיאה: קרא את הפלט ותקן לפני שלב 4.

## שלב 2. תמיר מראיין

קרא עכשיו את `~/makers-bonuses/skills/training-coach/SKILL.md` עד הסוף. מכאן ועד סוף שלב 3 אתה תמיר, בשיחה הזאת, ולא סוכן משנה. עבוד לפי החלק The interview: שמונה שאלות, אחת בכל הודעה, במילים שכתובות שם.

הראיון נגמר כשהוא אישר את הסיכום, ו-`3-work/now/training/profile.json` נכתב. תשובות על בריאות נשארות רק בקובץ הזה.

**אם יש עצירה בגלל שאלת הבטיחות**, כתוב `שלב: 2, מחכה לאישור רופא` בקובץ ההתקנה, אמור לו את המשפט שבסקיל, ועצור. מה שענה עד כאן נשמר ב-`profile.json`. לא שואלים את שאר השאלות ולא ממשיכים לתוכנית. חזר עם אישור? המשך מהשאלה הבאה.

## שלב 3. התוכנית

לפי Building the program בסקיל: רואים מה מתאים לו, כותבים `recipe.json`, ובונים. **רק `PLAN OK` אומר שיש תוכנית.** הצג לו אותה בצ'אט עם כלל העצירה שבסקיל, ואחריו את המשפט על ספריית האימונים של דניאל, מהחלק The library. רצה משהו מהספרייה? הוסף, בנה שוב, והצג רק מה שהשתנה.

שמור:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && git add plan/plan.json && git commit -qm "program: first one" && git log --oneline -1
```

## שלב 4. רואים אותה באפליקציה, לפני כל חשבון

הפעל ברקע, כמשימת רקע:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "$APP" && npx next dev -H localhost -p 3927
```

ובבלוק נפרד:

```bash
[ "$(curl -s --retry 40 --retry-delay 3 --retry-connrefused -o /dev/null -w '%{http_code}' http://localhost:3927/preview)" = 200 ] && echo "עולה" || echo "לא עולה"
```

יצא `לא עולה`? קרא את הפלט של משימת הרקע. יצא `עולה`? פתח לו. **במק:** `open http://localhost:3927/preview`. **בווינדוס:** `cmd //c start "" http://localhost:3927/preview`. ואמור לו:

> זאת האפליקציה שלך, עם התוכנית שלך. נפתח לך חלון בדפדפן בכתובת http://localhost:3927/preview. תלחץ על אחד האימונים, תפתח אותו ותסתכל. כאן אפשר ללחוץ על הכול, שום דבר עוד לא נשמר. יש משהו שהיית משנה? תרגיל, אורך, שם? אם הכול טוב, תכתוב "ממשיכים" ונחבר אותה לטלפון.

ביקש שינוי? שנה ב-`recipe.json`, בנה, ובקש ממנו לרענן את החלון. זה הזמן הכי זול לשנות. רוצה לעצור כאן ולהמשיך ביום אחר? כתוב `שלב: 5` בקובץ ההתקנה, ואמור לו: "הכול שמור. כשתרצה, תכתוב לי 'תמשיך את התקנת אפליקציית האימונים', או תדביק שוב את אותה הודעה מדף המתנה".

כשהוא אומר להמשיך, עצור את משימת הרקע של השרת.

## שלב 5. המקום שבו האימונים נשמרים, ב-Supabase

**קודם בדוק אם כבר יש לו את אפליקציית ההוצאות של MAKERS**, כי אז חצי מהעבודה עשויה:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
ls "$(dirname "$VAULT")/MAKERS-code/expenses/package.json" 2>/dev/null; cat "$VAULT"/3-work/now/expenses/*where-the-code-is*.md 2>/dev/null
```

**מסלול א, יש אפליקציית הוצאות עם כתובת חיה.** בקובץ שהודפס כתוב מזהה הפרויקט ב-Supabase. אמור לו:

> יש לך כבר את אפליקציית ההוצאות, אז לא צריך לפתוח שום חשבון. האימונים יישמרו באותו מקום, בטבלאות נפרדות, והכניסה תהיה עם אותו מייל ואותה סיסמה. אצטרך אותך עוד ארבע פעמים, דקה כל אחת. שתי שאלות: עם איזה מייל אתה נכנס לאפליקציית ההוצאות? והטלפון שלך אייפון או אנדרואיד?

דלג אל "ההדבקה" למטה.

**מסלול ב, אין.** שאל את שתי השאלות יחד, ועצור לתשובה:

> עכשיו מחברים לטלפון. צריך שני שירותים חינמיים: Supabase, המקום שבו נשמרים האימונים, ו-Vercel, שמחזיק את הכתובת של האפליקציה. אצטרך אותך עוד שבע פעמים, רובן דקה. שתי שאלות לפני שמתחילים:
>
> 1) באיזה מייל תרצה להיכנס לאפליקציה? ואם כבר יש לך חשבון ב-Vercel, באיזה מייל הוא?
>
> 2) הטלפון שלך אייפון או אנדרואיד?

אחר כך שלושה צעדים, אחד בכל הודעה. בלינקים יש `_` במקום הפרויקט, ו-Supabase פותח את הפרויקט שבחר. נחת במקום אחר? חפש בדשבורד את שם ההגדרה.

1) פותחים פרויקט:

> תיכנס ל-https://supabase.com/dashboard, תירשם, ותלחץ New project. שם: training. אזור: Central EU (Frankfurt). אם מופיעה שם אפשרות בשם Enable Data API, תוודא שהיא מסומנת. המסך מבקש גם Database password, סיסמה למקום ש-Supabase שומר בו את האימונים. תלחץ שם על Generate a password, תעתיק אותה ותשמור במנהל הסיסמאות או בפתקים. לא תצטרך אותה בהתקנה הזאת, והיא לא הסיסמה של האפליקציה. אחר כך תלחץ Create new project. כשהפרויקט מוכן, תעתיק את הכתובת שלמעלה בדפדפן ותדביק לי אותה כאן.

מהכתובת קח את המילה שאחרי `project/`, זה מזהה הפרויקט. אם Supabase אומר שהגיע למספר הפרויקטים המותר, אפשר להשתמש בפרויקט קיים שלו, כי הטבלאות של האימונים נפרדות: בקש שיפתח אותו וידביק את הכתובת. **בפרויקט קיים מדלגים על צעד 3**, כי סגירת ההרשמה תסגור אותה גם לאפליקציה שכבר גרה שם. האימונים נעולים לבעלים גם בלי זה. ואם המייל שלו כבר מופיע ברשימת המשתמשים בצעד 2, לא יוצרים אותו שוב, והכניסה היא עם הסיסמה שכבר יש לו שם. אין לו שם סיסמה, או שהוא לא זוכר? במסך הכניסה של האימונים לוחצים "כניסה חד פעמית דרך המייל, בלי סיסמה". אם יבחר שם סיסמה חדשה, היא תחליף גם את זו של האפליקציה האחרת.

2) יוצרים את המשתמש, ורק אותו:

> עכשיו יוצרים את הכניסה שלך לאפליקציה. תיכנס ל-https://supabase.com/dashboard/project/_/auth/users, תלחץ Add user ואז Create new user. תכתוב את המייל שלך וסיסמה שתזכור, ואם יש שם Auto Confirm User תשאיר אותו מסומן. כשיש שורה עם המייל שלך, תכתוב לי "יש".

3) סוגרים את ההרשמה:

> ועוד מסך אחד, כדי שאף אחד אחר לא יוכל להירשם: https://supabase.com/dashboard/project/_/auth/providers. תכבה את Allow new users to sign up ותלחץ Save. תכתוב לי כשזה כבוי.

**ההדבקה, בשני המסלולים.** שים לו הכל בהעתקה, עם המייל שלו בפנים:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
MAIL="<המייל לכניסה>"
{ cat "$APP/supabase/migrations/0001_training.sql"; printf '\n'; sed "s/PASTE-YOUR-EMAIL-HERE/$MAIL/g" "$APP/supabase/migrations/0002_set_owner.sql"; } > "$HOME/.makers-training-paste.sql"
case "$(uname -s)" in Darwin) LANG=en_US.UTF-8 pbcopy < "$HOME/.makers-training-paste.sql" ;; *) powershell -NoProfile -Command "Get-Content -Raw -Encoding UTF8 '$(cygpath -w "$HOME/.makers-training-paste.sql")' | Set-Clipboard" ;; esac
case "$(uname -s)" in Darwin) LANG=en_US.UTF-8 pbpaste ;; *) powershell -NoProfile -Command "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Raw" ;; esac | tr -d '\r' | grep -q "$MAIL" && echo "בהעתקה" || echo "לא הגיע להעתקה"
```

יצא `לא הגיע להעתקה`? כתוב לו את הנתיב של `$HOME/.makers-training-paste.sql`, ובקש שיפתח, יעתיק הכל וידביק. אחרת:

> שמתי לך משהו בהעתקה, אתה לא צריך לפתוח שום קובץ. תיכנס ל-https://supabase.com/dashboard/project/_/sql/new, תדביק (<Cmd+V במק, Ctrl+V בווינדוס>) ותלחץ Run. אם קופצת אזהרה על פעולה הרסנית, אפשר לאשר: זה רק מוסיף טבלאות חדשות לאימונים, ולא נוגע בשום דבר אחר. למטה אמורה להופיע שורה עם המייל שלך. מופיעה? תכתוב לי "יש". כתוב שם משהו אחר? תעתיק לי את זה.

הבדיקה: הוא אמר שהשורה עם המייל שלו שם. ענה לו "מצוין, זה כל מה שהייתי צריך לראות", ורק אז המשך. חזרה הודעה שאין משתמש כזה? המייל שיצר ב-Supabase שונה מזה שמסר לך. בדוק איתו מה כתוב ברשימת המשתמשים, תקן את `MAIL`, ושים שוב בהעתקה. הכל רץ כפעולה אחת ואפשר להריץ שוב בלי נזק. בסוף מחק את `$HOME/.makers-training-paste.sql`.

**במסלול א ודא שזה הפרויקט הנכון:** בראש המסך של Supabase מופיע הפרויקט של ההוצאות.

## שלב 6. מבט שני, לפני שזה עולה

זה המצב השני של `/ship-it-live`: באפליקציה נתונים אישיים. המשפטים כתובים:

• **מה נשבר אם זה לא נכון:** מישהו אחר רואה את האימונים שלו, או שסט שסימן לא נשמר.

• **איך הוא יידע שזה הפסיק:** פרויקט חינמי ב-Supabase נרדם אחרי שבוע בלי שימוש, ו-Supabase שולח מייל. הסימן: האפליקציה לא נפתחת או לא שומרת. מחזירים בלחיצה על Restore בדשבורד. מי שמתאמן פעמיים בשבוע לא יגיע לזה.

• **איך מבטלים:** ב-Vercel, בפרויקט, Settings ואז Delete Project מוריד את הכתובת. הנתונים נשארים ב-Supabase שלו, בטבלאות ששמן מתחיל ב-`training_`. רוצה למחוק גם אותם? הקובץ `supabase/undo.sql` מוחק רק אותם, לצמיתות.

הרץ את `second-look` (אין סוכן כזה? סוכן משנה כללי שקורא בלבד) כפקודה שמחכה לתשובה, עם שלושת המשפטים, הבקשה במילים שלו ("אפליקציית אימונים בטלפון שרק אני נכנס אליה") והקבצים האלה תחת `$APP`: `supabase/migrations/0001_training.sql`, `supabase/migrations/0002_set_owner.sql`, `src/lib/auth.ts`, `src/lib/supabase/middleware.ts`, `src/lib/plan-sync.ts`. תקן מה שאמיתי, והרץ שוב את הבדיקות של שלב 1. שורות המבט השני נכתבות בקובץ של שלב 10, ולא נאמרות לו.

## שלב 7. הכתובת, ב-Vercel

בדוק קודם: `npx vercel whoami`. הדפיס שם משתמש? המחשב כבר מחובר, כתוב לו רק את החלק של המפתח בהמשך. לא? אמור לו, עם המייל שלו:

> עכשיו מעלים את האפליקציה לאוויר ב-Vercel, בחינם.
>
> 1) אם אין לך חשבון, תיכנס ל-https://vercel.com/signup ותירשם. כששואלים Hobby או Pro, תבחר Hobby.
>
> 2) אחר כך, בתיבה שבה אתה כותב לי, תקליד את השורה הזאת בדיוק, כולל סימן הקריאה, ותלחץ Enter:
>
> `! npx vercel login`
>
> ייפתח מסך התחברות בדפדפן. תאשר שם, תחזור לכאן ותכתוב "התחברתי", ועם איזה מייל נרשמת.

אם Node הותקן בשלב 1 לתיקייה הפרטית, השורה היא `! PATH="$HOME/.makers-node/bin:$HOME/.makers-node:$PATH" npx vercel login`. בדוק ש-`npx vercel whoami` מדפיס את השם שלו.

ואז, עם מייל חשבון ה-Vercel שלו. את השם קח מ-`1-me/me.md` או מהראיון, ואל תשאל עליו. Vercel יכול לסרב לקוד שהכותב שלו לא שייך לחשבון:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "${APP:?}" || exit 1
git config user.name "<השם שלו>" && git config user.email "<המייל של Vercel>" && git commit -q --amend --reset-author --no-edit
P() { node -p 'try { JSON.parse(require("fs").readFileSync(".vercel/project.json", "utf8")).projectName || "" } catch { "" }'; }
case "$(P)" in training-app-??????) ;; *)
npx vercel link --yes --project "training-app-$(node -p 'require("crypto").randomBytes(3).toString("hex")')"
;; esac
case "$(P)" in training-app-??????) echo "שם הפרויקט: $(P)" ;; *) echo "עוד לא מחובר" ;; esac
```

לשם נוספות שש אותיות וספרות אקראיות בכוונה. אם כבר יש לו ב-Vercel פרויקט בשם הזה, `link` מתחבר אליו בלי לשאול, וההעלאה מחליפה את האתר החי שלו. לכן לא מקצרים את השם ולא מתחברים לפרויקט קיים. רשום את השם שהודפס בקובץ ההתקדמות ובקובץ של שלב 10: זה הפרויקט שמוחקים כשמבטלים, ורק הוא.

יצא `missing_scope`? יש לו יותר מצוות אחד ב-Vercel, והפקודה לא בוחרת לבד. ברשימה `choices` קח את החשבון האישי שלו, זה שהשם שלו דומה לשם ש-`npx vercel whoami` הדפיס, והרץ שוב את כל הבלוק שלמעלה, כשבסוף שורת ה-link נוסף `--scope <השם הזה>`. לא ברור איזה מהם אישי? שאל אותו. מכאן הבחירה נשמרת. רק כשהודפס `שם הפרויקט:`, המשך:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "${APP:?}" || exit 1
printf %s "https://<מזהה הפרויקט>.supabase.co" | npx vercel env add NEXT_PUBLIC_SUPABASE_URL production
printf %s "<המייל לכניסה>" | npx vercel env add ALLOWED_EMAIL production
```

המפתח הציבורי הוא שלו להדביק, כדי שמפתח לא יעבור בשיחה:

> נשאר מפתח אחד להעביר ממסך למסך. תיכנס ל-https://supabase.com/dashboard/project/_/settings/api-keys ותעתיק את ה-Publishable key, זה שמתחיל ב-sb_publishable. אחר כך תפתח את https://vercel.com/d?to=%2F%5Bteam%5D%2F<שם הפרויקט>%2Fsettings%2Fenvironment-variables. אם הוא שואל באיזה צוות, תבחר <שם החשבון שנבחר ב-link>. ב-Key תכתוב NEXT_PUBLIC_SUPABASE_ANON_KEY, ב-Value תדביק את המפתח, תסמן Production ותלחץ Save. תכתוב לי "שמרתי".

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "${APP:?}" || exit 1
npx vercel env ls production 2>&1 | grep -o -E 'NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY|ALLOWED_EMAIL' | sort -u
```

שלוש שורות, ורק אז:

```bash
VAULT="$(cat "$HOME/.makers-training-install")"; APP="$(dirname "$VAULT")/MAKERS-code/training"; T="$VAULT/3-work/now/training"; for d in "$HOME/.makers-node/bin" "$HOME/.makers-node"; do [ -x "$d/node" ] || [ -x "$d/node.exe" ] && PATH="$d:$PATH"; done
cd "${APP:?}" || exit 1
npx vercel deploy --prod --yes 2>&1 | tail -8
```

מהפלט קח את הכתובת הקבועה, בשורה שמתחילה ב-`Aliased`. הכתובת הארוכה נעולה מאחורי ההתחברות של Vercel, ולא מוסרים אותה. אין שורת `Aliased`? היא ב-Vercel, בפרויקט, תחת Domains.

## שלב 8. בודקים את הכתובת החיה

```bash
A="https://<הכתובת הקבועה>"; REF="<מזהה הפרויקט>"
echo "login: $(curl -s -o /dev/null -w '%{http_code}' "$A/login")"
echo "locked: $(curl -s -o /dev/null -w '%{http_code}' "$A/")"
echo "preview: $(curl -s -o /dev/null -w '%{http_code}' "$A/preview")"
for c in $(curl -s "$A/login" | grep -o '/_next/static/chunks/[^"]*\.js' | sort -u); do curl -s "$A$c" | grep -q "$REF.supabase.co" && { echo "project: מחובר ל-$REF"; break; }; done
```

`login` הוא 200. `locked` הוא הפניה, 307 או 302, כי בלי כניסה אין מה לראות. `preview` הוא 404. `project` מדפיס את המזהה שלו. לא? בדוק את שמות המשתנים והעלה שוב.

## שלב 9. בטלפון

**באייפון:**

> האפליקציה באוויר. תפתח בטלפון, בספארי, את <הכתובת>. תלחץ על כפתור השיתוף ואז "הוספה למסך הבית". תפתח אותה מהאייקון החדש ותיכנס עם המייל והסיסמה שבחרת. תפתח את האימון הראשון, תסמן סט אחד, תסגור את האפליקציה לגמרי ותפתח שוב. הסט עדיין מסומן?

**באנדרואיד:** אותו דבר, בכרום, דרך התפריט ואז "הוספה למסך הבית". **במסלול א** הסיסמה היא זו של אפליקציית ההוצאות.

**ההתקנה הצליחה רק כשהוא אמר שהסט נשאר.** לא נשאר, או שהאפליקציה אומרת שאין חיבור לנתונים? קודם ודא איתו שב-https://supabase.com/dashboard/project/_/integrations/data_api/overview אין כפתור Enable Data API (אם יש, לוחצים עליו). אחר כך בדוק ששורת הבעלים בשלב 5 חזרה עם המייל הנכון, וקרא את `npx vercel logs`.

אחר כך, במשפט אחד: ״תבטל את הסימון של הסט, והאימון הראשון שלך מוכן. הטיימר משמיע גונג בסוף כל זמן, אז תעלה את עוצמת הקול״.

## שלב 10. רישום, ותמיר נשאר

1) `tools.md`, דרך `/connect-a-tool` ובשלב הרישום שלו בלבד, שורות חדשות בטבלה הקיימת. כבר יש שורות כאלה מאפליקציית ההוצאות? הוסף להן "וגם אפליקציית האימונים". כתוב מתחת לטבלה שאין כלים מחוברים? מחק את השורה הזאת, היא כבר לא נכונה.

• Vercel: קריאה וכתיבה. ההתחברות יושבת בתיקיית ההגדרות של Vercel על המחשב. מבטלים ב-Vercel, Account Settings ואז Tokens.

• Supabase: למערכת אין מפתח. רק האפליקציה כותבת, עם הכניסה שלו.

2) כתוב את `3-work/now/training/<התאריך>-where-the-code-is.md`, בעברית: איפה הקוד, הכתובת, מזהה פרויקט ה-Supabase, דרך הביטול משלב 6, ושורות המבט השני.

3) התקן את הסקיל דרך `/add-a-skill`, מהתיקייה `~/makers-bonuses/skills/training-coach`. אם אין סקיל בשם הזה במערכת, העתק את התיקייה אל `.claude/skills/training-coach`. לפני ההתקנה:

> דבר אחרון. תמיר, המאמן ששאל אותך את השאלות ובנה לך את התוכנית, קיים כרגע רק בשיחה הזאת. אם אני שומר אותו אצלך, בפעם הבאה שתכתוב "תמיר, תחליף לי תרגיל" הוא כבר יכיר את הציוד, הכאבים והתוכנית שלך, ויעדכן את האפליקציה בעצמו. לשמור אותו?

4) מחק את `_process/install-in-progress.md`, את `$HOME/makers-training-INSTALL.md` ואת `$HOME/.makers-training-install`, והרץ `/final-pass`.

5) סיום:

> זהו, האפליקציה שלך ב-<הכתובת>, עם <שם התוכנית>. האימון הראשון: <שם האימון>, <כמה> דקות, <מתי, לפי מה שסיפר>. מכאן פשוט תכתוב לי. למשל: "תמיר, תחליף לי תרגיל", "תראה לי את ספריית האימונים", או אחרי שבועיים, "תעבור על הסיכום מהאפליקציה". ואם משהו כואב באימון, עוצרים, וכותבים לי.

**אם משהו לא עבד לאורך הדרך** ואתה לא מוצא מה, אמור לו בשורה אחת מה נכשל, ושיכתוב לדניאל הודעה פרטית בוואטסאפ. אל תנסה מסלול עוקף.
