"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { createCaptureKey, revokeCaptureKeys } from "../actions";
import { safe } from "@/lib/safe";

const STATUS: Record<string, string> = { pending: "מחכה לסיווג", accepted: "נרשם", dismissed: "לא נרשם" };

export function ApplePaySetup({
  origin,
  active,
  createdAt,
  lastUsed,
  recent,
}: {
  origin: string;
  active: boolean;
  createdAt: string | null;
  lastUsed: string | null;
  recent: { id: string; when: string; what: string; status: string }[];
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [pending, start] = useTransition();

  function create() {
    if (active && !sure) {
      setSure(true);
      return;
    }
    start(async () => {
      const res = await safe(() => createCaptureKey());
      setSure(false);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setUrl(`${origin}/api/capture/${res.key}`);
      toast.success("נוצר קישור חדש");
    });
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("הקישור הועתק");
    } catch {
      toast.error("לא הצלחתי להעתיק. לחיצה ארוכה על הקישור ובחירת העתק");
    }
  }

  // A ₪1 test through the exact same door the iPhone uses.
  function test() {
    if (!url) return;
    start(async () => {
      try {
        const r = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ amount: "₪1.00", merchant: "בדיקת חיבור" }),
        });
        const t = await r.text();
        if (r.ok) toast.success(`${t}. מופיע במסך הבית, אפשר ללחוץ שם "לא לרשום"`);
        else toast.error(t);
      } catch {
        toast.error("הבדיקה לא הגיעה לשרת");
      }
    });
  }

  function revoke() {
    start(async () => {
      const res = await safe(() => revokeCaptureKeys());
      if (res.ok) {
        setUrl(null);
        toast.success("Apple Pay נותק");
      } else toast.error(res.error);
    });
  }

  return (
    <div className="xp-page ap-page">
      <section className="ap-hero">
        <span className={`ap-status${active ? " on" : ""}`}>
          <i aria-hidden="true" />
          {active ? "מחובר" : "לא מחובר"}
        </span>
        <h1>כל תשלום ב-Apple Pay נרשם לבד</h1>
        <p>
          מקרבים את הטלפון לקופה, והסכום ובית העסק מגיעים לאפליקציה. נשאר לך רק ללחוץ אישי או עסקי. שום דבר לא נכנס
          לספרים בלי הלחיצה הזו.
        </p>
        {active && (
          <p className="num">
            הקישור נוצר {createdAt}
            {lastUsed ? ` · תשלום אחרון הגיע ${lastUsed}` : " · עוד לא הגיע תשלום"}
          </p>
        )}
      </section>

      <section className="xp-card">
        <h2 className="xp-h2">שלב 1: הקישור האישי שלך</h2>
        {url ? (
          <>
            <p className="ap-note">מופיע פעם אחת בלבד. מעתיקים אותו עכשיו, ומדביקים בשלב 2.</p>
            <div className="ap-url">{url}</div>
            <div className="ap-row">
              <button type="button" className="xp-act primary" onClick={copy}>
                העתק קישור
              </button>
              <button type="button" className="xp-act" onClick={test} disabled={pending}>
                שלח תשלום בדיקה של ₪1
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="ap-note">
              {active
                ? "יש קישור פעיל. קישור חדש מנתק את הקודם, ואז צריך להדביק אותו מחדש באוטומציה."
                : "הקישור הוא המפתח שמאפשר לאייפון שלך, ורק לו, להוסיף תשלומים לתיבה."}
            </p>
            <div className="ap-row">
              <button type="button" className={`xp-act${sure ? " danger sure" : " primary"}`} onClick={create} disabled={pending}>
                {sure ? "בטוח? הקישור הקודם יפסיק לעבוד" : active ? "צור קישור חדש" : "צור קישור"}
              </button>
            </div>
          </>
        )}
      </section>

      <section className="xp-card">
        <h2 className="xp-h2">שלב 2: אוטומציה באייפון, פעם אחת</h2>
        <ol className="ap-steps">
          <li>
            <span>
              פותחים את האפליקציה <b>קיצורים</b> (Shortcuts), לשונית <b>אוטומציה</b> למטה, ולוחצים <code>+</code>.
            </span>
          </li>
          <li>
            <span>
              בוחרים <b>ארנק</b> (Wallet / Transaction). מסמנים את כל הכרטיסים, משאירים &quot;כל סוחר&quot;, ובוחרים{" "}
              <b>הפעל מיד</b> (Run Immediately). לוחצים הבא.
            </span>
          </li>
          <li>
            <span>
              בוחרים <b>אוטומציה ריקה חדשה</b>, ואז מוסיפים פעולה ומחפשים <code>Get Contents of URL</code> (בעברית: קבלת
              תוכן של URL).
            </span>
          </li>
          <li>
            <span>במקום הכתובת מדביקים את הקישור משלב 1. לוחצים על החץ הקטן כדי לפתוח את האפשרויות.</span>
          </li>
          <li>
            <span>
              באפשרויות שנפתחו יש שורה <b>שיטה</b> (Method): לוחצים עליה ובוחרים מהרשימה <code>POST</code>. מתחתיה יש
              שורה <b>גוף הבקשה</b> (Request Body): לוחצים ובוחרים מהרשימה <code>JSON</code>. לא כותבים כאן כלום, רק בוחרים.
            </span>
          </li>
          <li>
            <span>
              לוחצים <b>הוספת שדה חדש</b> (Add new field) ובוחרים <b>טקסט</b> (Text). בשדה המפתח (Key) כותבים{" "}
              <code>amount</code>. בערך שלו בוחרים <b>קלט קיצור</b> (Shortcut Input), לוחצים עליו
              שוב ובוחרים <b>סכום</b> (Amount).
            </span>
          </li>
          <li>
            <span>
              עוד פעם הוספת שדה חדש וטקסט. במפתח כותבים <code>merchant</code>, ובערך בוחרים קלט קיצור ואז <b>סוחר</b> (Merchant). לוחצים סיום.
            </span>
          </li>
          <li>
            <span>
              מומלץ: מוסיפים אחריה פעולה <b>הצג התראה</b> (Show Notification) ובוחרים בה את <b>תוכן ה-URL</b>. כך אחרי כל
              תשלום תקפוץ התראה &quot;נרשם&quot;, ואם הקישור יפסיק לעבוד תראה את זה מיד.
            </span>
          </li>
        </ol>
        <p className="ap-note" style={{ marginTop: 12 }}>
          לא מוצאים סכום או סוחר? גם קלט קיצור לבד, בלי לבחור בתוכו, עובד. האפליקציה תמצא את הסכום בעצמה.
        </p>
      </section>

      <section className="xp-card">
        <h2 className="xp-h2">באנדרואיד: Google Wallet (ניסיון)</h2>
        <p className="ap-note">
          באנדרואיד אין אוטומציה של הארנק, אבל יש התראה אחרי כל תשלום. האפליקציה החינמית MacroDroid קוראת אותה ושולחת אותה
          לקישור משלב 1. עוד לא ניסינו את זה על טלפון אמיתי: התשלום הראשון שלך הוא הבדיקה.
        </p>
        <ol className="ap-steps">
          <li>
            <span>
              מתקינים מ-Google Play את <b>MacroDroid</b>, ופותחים אותה. היא חינמית עד חמש אוטומציות, ומספיקה אחת.
            </span>
          </li>
          <li>
            <span>
              לוחצים <b>הוסף מאקרו</b>. בטריגר בוחרים <b>התראה</b> (Notification), אחר כך <b>התראה התקבלה</b>, ובוחרים את
              האפליקציה <b>Google Wallet</b>. מאשרים ל-MacroDroid גישה להתראות כשהיא מבקשת.
            </span>
          </li>
          <li>
            <span>
              בפעולה בוחרים <b>בקשת HTTP</b> (HTTP Request). שיטה <code>POST</code>, ובכתובת מדביקים את הקישור משלב 1.
            </span>
          </li>
          <li>
            <span>
              בגוף הבקשה בוחרים <code>application/json</code> וכותבים: <code>{'{"merchant":"[not_title]","raw":"[notification]"}'}</code>.
              אם השמות האלה לא מוכרים לה, לוחצים על כפתור הטקסט החכם (Magic Text) ובוחרים את כותרת ההתראה ואת הטקסט שלה.
            </span>
          </li>
          <li>
            <span>שומרים, ומשלמים פעם אחת בטלפון. התשלום אמור להופיע במסך הבית, תחת &quot;שילמת, נשאר רק לסווג&quot;.</span>
          </li>
        </ol>
      </section>

      <section className="xp-card">
        <h2 className="xp-h2">מה כדאי לדעת</h2>
        <p className="ap-note">
          האוטומציה רצה כשמשלמים בקרבה עם הטלפון או השעון. תשלום באתר או באפליקציה לא תמיד מפעיל אותה, ותשלום בכרטיס
          הפיזי לא מפעיל אותה בכלל. אחרי שתסווג, ההוצאה מחכה לחיוב מחברת האשראי ומותאמת אליו לבד, כמו כל הוצאה באשראי, כך
          שהיא לא נספרת פעמיים.
        </p>
      </section>

      {recent.length > 0 && (
        <section className="xp-card">
          <h2 className="xp-h2">מה הגיע לאחרונה</h2>
          <div className="xp-options" style={{ marginTop: 10 }}>
            {recent.map((r) => (
              <div key={r.id} className="xp-option" style={{ cursor: "default" }}>
                <span>{r.what}</span>
                <span className="num">
                  {r.when} · {STATUS[r.status] ?? r.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="ap-row" style={{ justifyContent: "space-between" }}>
        <Link href="/" className="xp-act">
          חזרה להוצאות
        </Link>
        {active && (
          <button type="button" className="xp-act danger" onClick={revoke} disabled={pending}>
            ניתוק Apple Pay
          </button>
        )}
      </div>
    </div>
  );
}
