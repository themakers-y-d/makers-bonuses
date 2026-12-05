"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { BackHome } from "@/components/BackHome";
import { formatShekels } from "@/lib/expenses";
import { applyFilter, byDay, EMPTY, NO_CAT, ORIGIN_LABEL, type ListFilter, type ListRow, type Origin } from "@/lib/list";

// ── /expenses — search and filter every expense ─────────────────────────────
// Everything runs on the phone over rows already loaded, so typing and every
// filter answer at once. The filter lives in the address, so Back and a link
// from a chart come back to the same view.

const PAGE = 80; // rows drawn before "show more"
const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const DAYS = ["יום א׳", "יום ב׳", "יום ג׳", "יום ד׳", "יום ה׳", "יום ו׳", "שבת"];

function dayTitle(iso: string, today: string): string {
  if (iso === today) return "היום";
  const d = new Date(`${iso}T00:00:00Z`);
  const t = new Date(`${today}T00:00:00Z`);
  if ((t.getTime() - d.getTime()) / 86400000 === 1) return "אתמול";
  return `${DAYS[d.getUTCDay()]} · ${d.getUTCDate()}.${d.getUTCMonth() + 1}`;
}
function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function presets(today: string): { key: string; label: string; from: string; to: string }[] {
  const ym = today.slice(0, 7);
  const first = `${ym}-01`;
  const prevLast = addDays(first, -1);
  const prevFirst = `${prevLast.slice(0, 7)}-01`;
  const sunday = addDays(today, -new Date(`${today}T00:00:00Z`).getUTCDay());
  return [
    { key: "week", label: "השבוע", from: sunday, to: today },
    { key: "month", label: MONTHS[Number(ym.slice(5)) - 1], from: first, to: today },
    { key: "prev", label: MONTHS[Number(prevFirst.slice(5, 7)) - 1], from: prevFirst, to: prevLast },
  ];
}
const dm = (s: string) => `${Number(s.slice(8, 10))}.${Number(s.slice(5, 7))}`;

function toQuery(f: ListFilter): string {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.scope !== "all") p.set("scope", f.scope);
  if (f.cat) p.set("cat", f.cat);
  if (f.origin) p.set("origin", f.origin);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function ExpensesList({
  rows,
  categories,
  initial,
  today,
  failed,
}: {
  rows: ListRow[];
  categories: string[];
  initial: ListFilter;
  today: string;
  failed: boolean;
}) {
  const [f, setF] = useState<ListFilter>(initial);
  const [more, setMore] = useState(!!(initial.cat || initial.origin || initial.from || initial.to));
  const [limit, setLimit] = useState(PAGE);
  const q = useDeferredValue(f.q); // typing stays smooth on a long list
  const shown = useMemo(() => applyFilter(rows, { ...f, q }), [rows, f, q]);
  const days = useMemo(() => byDay(shown.slice(0, limit)), [shown, limit]);
  const total = shown.reduce((t, r) => t + r.amount_gross, 0);
  const pre = presets(today);
  const activePreset = pre.find((p) => p.from === f.from && p.to === f.to)?.key ?? null;
  const dirty = JSON.stringify(f) !== JSON.stringify(EMPTY);
  const origins = useMemo(() => (Object.keys(ORIGIN_LABEL) as Origin[]).filter((o) => rows.some((r) => r.origin === o)), [rows]);

  // The filter in the address (no server round trip), so Back returns to it.
  useEffect(() => {
    const next = `${window.location.pathname}${toQuery(f)}`;
    if (next !== `${window.location.pathname}${window.location.search}`) window.history.replaceState(window.history.state, "", next);
  }, [f]);

  const set = (patch: Partial<ListFilter>) => {
    setF((x) => ({ ...x, ...patch }));
    setLimit(PAGE);
  };

  return (
    <div className="xp-page">
      <BackHome />
      <section className="xp-card ls-head">
        <h1 className="xp-h2">כל ההוצאות</h1>
        <div className="ls-search">
          <Search size={20} aria-hidden="true" />
          <label htmlFor="ls-q" className="sr-only">
            חיפוש לפי מקום, מילה או סכום
          </label>
          <input
            id="ls-q"
            className="xp-input"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            placeholder="חיפוש: מקום, מילה או סכום"
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
          />
          {f.q && (
            <button type="button" className="ls-clear" aria-label="ניקוי החיפוש" onClick={() => set({ q: "" })}>
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="xp-chips" role="group" aria-label="אישי או עסקי">
          {(
            [
              ["all", "הכל"],
              ["personal", "אישי"],
              ["business", "עסקי"],
            ] as const
          ).map(([k, label]) => (
            <button key={k} type="button" className={`xp-chip${f.scope === k ? " on" : ""}`} aria-pressed={f.scope === k} onClick={() => set({ scope: k })}>
              {label}
            </button>
          ))}
          <button type="button" className="xp-chip ghost" aria-expanded={more} aria-controls="ls-more" onClick={() => setMore((m) => !m)}>
            {more ? "פחות סינון" : "עוד סינון"}
          </button>
        </div>

        {more && (
          <div id="ls-more" className="ls-more">
            <div className="xp-chips" role="group" aria-label="תקופה">
              {pre.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={`xp-chip${activePreset === p.key ? " on" : ""}`}
                  aria-pressed={activePreset === p.key}
                  onClick={() => (activePreset === p.key ? set({ from: null, to: null }) : set({ from: p.from, to: p.to }))}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="ls-dates">
              <label>
                מתאריך
                <input className="xp-input" type="date" value={f.from ?? ""} max={today} onChange={(e) => set({ from: e.target.value || null })} />
              </label>
              <label>
                עד תאריך
                <input className="xp-input" type="date" value={f.to ?? ""} max={today} onChange={(e) => set({ to: e.target.value || null })} />
              </label>
            </div>
            <label className="ls-field">
              סיווג
              <select className="xp-input" value={f.cat ?? ""} onChange={(e) => set({ cat: e.target.value || null })}>
                <option value="">כל הסיווגים</option>
                <option value={NO_CAT}>{NO_CAT}</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            {origins.length > 1 && (
              <label className="ls-field">
                מאיפה הגיעה
                <select className="xp-input" value={f.origin ?? ""} onChange={(e) => set({ origin: (e.target.value || null) as Origin | null })}>
                  <option value="">מכל המקורות</option>
                  {origins.map((o) => (
                    <option key={o} value={o}>
                      {ORIGIN_LABEL[o]}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}

        <p className="ls-sum num" role="status" aria-live="polite">
          {shown.length === 0 ? "אין הוצאות שמתאימות" : `${shown.length === 1 ? "הוצאה אחת" : `${shown.length} הוצאות`} · ${formatShekels(total)}`}
          {f.from || f.to ? ` · ${f.from ? dm(f.from) : "מההתחלה"} עד ${f.to ? dm(f.to) : "היום"}` : ""}
        </p>
        {dirty && (
          <button type="button" className="xp-link ls-reset" onClick={() => set(EMPTY)}>
            לנקות את כל הסינון
          </button>
        )}
      </section>

      {failed && <p className="xp-wallet" role="alert">חלק מההוצאות לא נטענו. כדאי לרענן.</p>}

      {days.map((g) => (
        <section key={g.date} className="xp-day" aria-label={dayTitle(g.date, today)}>
          <div className="xp-dayhead">
            <span>{dayTitle(g.date, today)}</span>
            <span className="num">{formatShekels(g.total)}</span>
          </div>
          <ul className="xp-card ls-list">
            {g.rows.map((r) => (
              <li key={r.id} className="ls-row">
                <span className={`xp-avatar ${r.scope === "business" ? "b" : "p"}`} aria-hidden="true">
                  {(r.vendor ?? "?").trim().charAt(0) || "?"}
                </span>
                <span className="xp-rowtext">
                  <span className="xp-vendor">{r.vendor?.trim() || "בלי שם"}</span>
                  <span className="xp-meta">
                    <span>{r.scope === "business" ? "עסקי" : "אישי"}</span>
                    <span aria-hidden="true">·</span>
                    <span>{r.category ?? NO_CAT}</span>
                    <span className="xp-pill">{ORIGIN_LABEL[r.origin]}</span>
                  </span>
                </span>
                <span className="xp-amt num">{formatShekels(r.amount_gross)}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {shown.length > limit && (
        <button type="button" className="xp-act ls-moreBtn" onClick={() => setLimit((l) => l + PAGE)}>
          להציג עוד {Math.min(PAGE, shown.length - limit)}
        </button>
      )}
      {shown.length === 0 && dirty && (
        <section className="xp-card ls-empty">
          <p>לא מצאתי הוצאות עם הסינון הזה.</p>
          <button type="button" className="xp-act" onClick={() => set(EMPTY)}>
            לנקות את הסינון
          </button>
        </section>
      )}
      <p className="xp-note ls-foot">הוצאה שדיווחת מהטלפון נערכת ונמחקת במסך הבית. כל השאר נערך במערכת הכספים.</p>
    </div>
  );
}
