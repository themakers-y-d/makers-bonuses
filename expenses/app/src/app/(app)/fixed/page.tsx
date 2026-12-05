import { BackHome } from "@/components/BackHome";
import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatShekels, todayIL } from "@/lib/expenses";
import Link from "next/link";
import { addMonths, findFixed, nextCharge, type ChargeRow } from "@/lib/recurring";

// ── /fixed — the charges that come back every month ─────────────────────────
// Read only. Looks at the last 6 complete months of expenses that count (never
// a linked duplicate), personal and business, and lists the steady monthly
// ones: what each costs, which went up, and when installments end.

export const dynamic = "force-dynamic";

const MONTHS = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const dm = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
function plusDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export default async function FixedPage() {
  await requireOwner();
  const supabase = await createClient();
  const today = todayIL();
  const from = `${addMonths(today.slice(0, 7), -6)}-01`;
  const { data, error } = await supabase
    .from("transactions")
    .select("occurred_at, vendor, description, scope, category, amount_gross")
    .eq("direction", "expense")
    .is("duplicate_of", null)
    .gte("occurred_at", from)
    .order("occurred_at", { ascending: true })
    .limit(10000);

  const rows: ChargeRow[] = (data ?? []).map((r) => ({
    occurred_at: r.occurred_at as string,
    vendor: (r.vendor as string | null) ?? null,
    description: (r.description as string | null) ?? null,
    scope: r.scope as "personal" | "business",
    category: (r.category as string | null) ?? null,
    amount_gross: Number(r.amount_gross),
  }));
  const fixed = findFixed(today, rows);
  const sum = (s: "personal" | "business") => fixed.filter((f) => f.scope === s).reduce((t, f) => t + f.monthly, 0);
  const jumped = fixed.filter((f) => f.jumpFrom !== null);
  // What is coming in the next 7 days (and what should have come and did not).
  const next = new Map(fixed.map((f) => [f.key, nextCharge(f, today)]));
  const week = plusDays(today, 7);
  const soon = fixed
    .filter((f) => !f.endsAfter || next.get(f.key)!.date.slice(0, 7) <= f.endsAfter)
    .filter((f) => next.get(f.key)!.date <= week)
    .sort((a, b) => next.get(a.key)!.date.localeCompare(next.get(b.key)!.date));
  const soonSum = soon.reduce((t, f) => t + f.latest * f.perMonth, 0);

  return (
    <div className="xp-page">
      <BackHome />
      <section className="xp-card st-head">
        <h1 className="xp-h2">חיובים קבועים</h1>
        {error ? (
          <p>לא הצלחתי לטעון את החיובים. נסה לפתוח שוב בעוד רגע.</p>
        ) : fixed.length === 0 ? (
          <p>לא מצאתי חיובים שחוזרים כל חודש בחצי השנה האחרונה.</p>
        ) : (
          <p className="num">
            {`${fixed.length} חיובים חוזרים, ${formatShekels(sum("personal") + sum("business"))} בחודש: ${formatShekels(sum("personal"))} אישי ו-${formatShekels(sum("business"))} עסקי. נספר כחיוב קבוע מה שחויב לפחות 3 חודשים מתוך 6, בסכום כמעט קבוע. חשבון שמגיע כל חודשיים (ארנונה, מים, חשמל) נספר בחצי מהסכום לחודש.`}
          </p>
        )}
      </section>

      {soon.length > 0 && (
        <section className="xp-card st-head" aria-labelledby="fx-soon">
          <h2 className="xp-h2" id="fx-soon">
            בשבוע הקרוב
          </h2>
          <p className="num">{`${soon.length === 1 ? "חיוב אחד" : `${soon.length} חיובים`}, בערך ${formatShekels(soonSum)}.`}</p>
          <ul className="fx-soon">
            {soon.map((f) => {
              const n = next.get(f.key)!;
              return (
                <li key={f.key} className="num">
                  <span>{f.vendor}</span>
                  <span>
                    {n.late ? `היה אמור לרדת ב-${dm(n.date)}` : n.date === today ? "היום" : dm(n.date)} · {formatShekels(f.latest * f.perMonth)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {jumped.length > 0 && (
        <section className="xp-card st-head">
          <h2 className="xp-h2">עלו במחיר</h2>
          {jumped.map((f) => (
            <p key={f.key} className="num">
              {`${f.vendor}: מ-${formatShekels(f.jumpFrom!)} ל-${formatShekels(f.latest)} ב${monthName(f.jumpMonth!)}.`}
            </p>
          ))}
        </section>
      )}

      {fixed.length > 0 && (
        <section className="xp-daycard" aria-label="החיובים">
          {fixed.map((f) => (
            <div key={f.key} className="xp-row">
              <Link
                href={`/expenses?${new URLSearchParams({ q: f.vendor })}`}
                className="xp-rowmain"
                aria-label={`${f.vendor}, ${formatShekels(f.monthly)} בחודש. לראות את החיובים`}
              >
                <span className={`xp-avatar ${f.scope === "business" ? "b" : "p"}`} aria-hidden="true">
                  {f.vendor.charAt(0)}
                </span>
                <span className="xp-rowtext">
                  <span className="xp-vendor">{f.vendor}</span>
                  <span className="xp-meta num">
                    {f.category ?? "בלי סיווג"}
                    <span className="xp-pill">{f.scope === "business" ? "עסקי" : "אישי"}</span>
                    {f.endsAfter && <span className="xp-pill wait">{`תשלום אחרון ב${monthName(f.endsAfter)}`}</span>}
                    {f.jumpFrom !== null && <span className="xp-pill">עלה במחיר</span>}
                    {f.perMonth > 1 && <span className="xp-pill">{`${f.perMonth} חיובים של ${formatShekels(f.latest)}`}</span>}
                    {f.every === 2 && <span className="xp-pill">{`כל חודשיים, ${formatShekels(f.latest)} כל פעם`}</span>}
                    <span className={`xp-pill${next.get(f.key)!.late ? " wait" : ""}`}>
                      {next.get(f.key)!.late ? `עוד לא ירד (בערך ${dm(next.get(f.key)!.date)})` : `הבא בערך ${dm(next.get(f.key)!.date)}`}
                    </span>
                  </span>
                </span>
                <span className="xp-amt num">{formatShekels(f.monthly)}</span>
              </Link>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
