"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { BackHome } from "@/components/BackHome";
import { formatShekels } from "@/lib/expenses";
import { byCategory, months, NO_CAT, weeks, type Period, type StatRow } from "@/lib/stats";

// ── /stats — three charts, one tap away from each other ─────────────────────
// Months and weeks are bars; tapping one shows its categories below. Personal
// is lavender and business green, as everywhere in the app.

export type StatsRow = StatRow & { scope: "personal" | "business" };

const SHORT = ["ינו׳", "פבר׳", "מרץ", "אפר׳", "מאי", "יוני", "יולי", "אוג׳", "ספט׳", "אוק׳", "נוב׳", "דצמ׳"];
const LONG = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const SHOW = 8; // the latest 8 bars of each chart (about 38px each on a phone)

const dm = (s: string) => `${Number(s.slice(8, 10))}.${Number(s.slice(5, 7))}`;
const whole = (a: number) => `₪${Math.round(a / 100).toLocaleString("he-IL")}`;
function longLabel(p: Period): string {
  if (p.key.startsWith("m:")) return `${LONG[Number(p.key.slice(7, 9)) - 1]} ${p.key.slice(2, 6)}`;
  return `השבוע של ${dm(p.from)} עד ${dm(p.to)}`;
}

function Bars({ list, sel, onPick, label, scope }: { list: Period[]; sel: string; onPick: (k: string) => void; label: (p: Period) => string; scope: "p" | "b" }) {
  const shown = list.slice(-SHOW);
  const max = Math.max(1, ...shown.map((p) => p.total));
  return (
    <div className={`sx-bars ${scope}`} style={{ gridTemplateColumns: `repeat(${shown.length}, minmax(0, 56px))` }}>
      {shown.map((p) => (
        <button
          key={p.key}
          type="button"
          className={`sx-bar${p.key === sel ? " on" : ""}`}
          aria-pressed={p.key === sel}
          aria-label={`${longLabel(p)}, ${formatShekels(p.total)}`}
          onClick={() => onPick(p.key)}
        >
          <b className="num">{p.total > 0 ? whole(p.total) : ""}</b>
          <span className="sx-col">
            <span style={{ height: `${p.total > 0 ? Math.max(4, (p.total / max) * 100) : 0}%` }} />
          </span>
          <em className="num">{label(p)}</em>
        </button>
      ))}
    </div>
  );
}

export function StatsApp({ rows, today, start, failed }: { rows: StatsRow[]; today: string; start: string; failed: boolean }) {
  const [scope, setScope] = useState<"personal" | "business">("personal");
  const [sel, setSel] = useState(`m:${today.slice(0, 7)}`);

  const mine = useMemo(() => rows.filter((r) => r.scope === scope), [rows, scope]);
  const ms = useMemo(() => months(mine, start, today), [mine, start, today]);
  const ws = useMemo(() => weeks(mine, start, today), [mine, start, today]);
  const period = [...ms, ...ws].find((p) => p.key === sel) ?? ms[ms.length - 1];
  const cats = useMemo(() => (period ? byCategory(mine, period.from, period.to) : []), [mine, period]);
  const maxCat = Math.max(1, ...cats.map((c) => c.total));
  const s = scope === "personal" ? "p" : "b";
  // A tap on a bar shows its categories, and brings that card into view.
  function pick(k: string) {
    setSel(k);
    setTimeout(() => document.getElementById("sx-cats")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "nearest" }), 60);
  }

  return (
    <div className="xp-page">
      <BackHome />
      <section className="xp-card st-head">
        <h1 className="xp-h2">הגרפים שלך</h1>
        <p className="num">
          {`כל ההוצאות מ-${dm(start)}, מכל המקורות. לחיצה על שבוע מראה לאן הלך הכסף.`}
        </p>
        <div className="xp-seg" role="radiogroup" aria-label="אישי או עסקי">
          <button type="button" role="radio" aria-checked={scope === "personal"} className={scope === "personal" ? "on p" : ""} onClick={() => setScope("personal")}>
            אישי
          </button>
          <button type="button" role="radio" aria-checked={scope === "business"} className={scope === "business" ? "on b" : ""} onClick={() => setScope("business")}>
            עסקי
          </button>
        </div>
      </section>

      {failed && (
        <section className="xp-wallet" aria-label="שגיאה">
          <p>לא הצלחתי לטעון את ההוצאות. נסה לפתוח שוב בעוד רגע.</p>
        </section>
      )}

      {ms.length >= 2 ? (
        <section className="xp-card sx-card" aria-label="לפי חודשים">
          <h2 className="xp-h2">לפי חודשים</h2>
          <Bars list={ms} sel={period?.key ?? ""} onPick={pick} label={(p) => SHORT[Number(p.key.slice(7, 9)) - 1]} scope={s} />
        </section>
      ) : (
        <button type="button" className={`xp-card sx-monthone${period?.key === ms[0]?.key ? " on" : ""}`} onClick={() => ms[0] && pick(ms[0].key)}>
          <span>{ms[0] ? longLabel(ms[0]) : ""}</span>
          <b className="num">{ms[0] ? formatShekels(ms[0].total) : ""}</b>
          <small>גרף החודשים יופיע מהחודש הבא, כשיהיה למה להשוות.</small>
        </button>
      )}

      <section className="xp-card sx-card" aria-label="לפי שבועות">
        <h2 className="xp-h2">לפי שבועות</h2>
        <Bars list={ws} sel={period?.key ?? ""} onPick={pick} label={(p) => dm(p.from)} scope={s} />
        <p className="xp-note">שבוע מתחיל ביום ראשון.</p>
      </section>

      {period && (
        <section className="xp-card xp-month sx-cats" id="sx-cats" aria-label="לפי סיווג">
          <h2 className="xp-h2">לפי סיווג</h2>
          <div className="xp-month-top">
            <span>{longLabel(period)}</span>
            <b className="num">{formatShekels(period.total)}</b>
          </div>
          {cats.length === 0 ? (
            <p className="xp-note">אין הוצאות בתקופה הזו.</p>
          ) : (
            <div className="xp-cats">
              {cats.map((c, i) => (
                <Link
                  key={c.category}
                  href={`/expenses?${new URLSearchParams({ scope, cat: c.category, from: period.from, to: period.to })}`}
                  className={`xp-catrow sx-link sx-${s}${c.category === NO_CAT ? " sx-none" : ""}`}
                  style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}
                  aria-label={`${c.category}, ${formatShekels(c.total)}, ${c.count === 1 ? "הוצאה אחת" : `${c.count} הוצאות`}. לפתוח את הרשימה`}
                >
                  <div className="xp-catline">
                    <span>{c.category}</span>
                    <span className="num">
                      <b>{formatShekels(c.total)}</b>
                      {` · ${Math.round((c.total / Math.max(1, period.total)) * 100)}%`}
                    </span>
                  </div>
                  <div className="xp-cattrack">
                    <span style={{ width: `${Math.max(3, (c.total / maxCat) * 100)}%` }} />
                  </div>
                </Link>
              ))}
            </div>
          )}
          {cats.some((c) => c.category === NO_CAT) && scope === "personal" && (
            <Link href="/sort" className="xp-link">
              יש כאן הוצאות בלי סיווג. למיון
            </Link>
          )}
        </section>
      )}
    </div>
  );
}
