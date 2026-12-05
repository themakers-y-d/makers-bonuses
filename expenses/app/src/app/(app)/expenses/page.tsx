import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isExpenseCategory, todayIL } from "@/lib/expenses";
import { BOOKS_START } from "@/lib/start";
import { filterFromParams, originOf, type ListRow } from "@/lib/list";
import { ExpensesList } from "./ExpensesList";

// ── /expenses — every expense, with search and filters ──────────────────────
// Owner gated, read only. Every expense that counts (never a linked duplicate)
// from BOOKS_START on, from every source, personal and business, the same set
// the charts sum. Search and filters run on the phone, so they answer at once;
// the address (?cat=&from=&to=) is how a chart or a budget line opens its rows.

export const dynamic = "force-dynamic";

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOwner();
  const supabase = await createClient();
  const [{ data, error }, { data: cats }] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, occurred_at, vendor, description, amount_gross, scope, category, source, content_fingerprint")
      .eq("direction", "expense")
      .is("duplicate_of", null)
      .gte("occurred_at", BOOKS_START)
      .order("occurred_at", { ascending: false })
      .limit(5000),
    supabase.from("categories").select("name_he, scope").eq("is_active", true).order("sort_order", { ascending: true }),
  ]);

  const rows: ListRow[] = (data ?? []).map((r) => ({
    id: r.id as string,
    occurred_at: r.occurred_at as string,
    vendor: (r.vendor as string | null) ?? null,
    description: (r.description as string | null) ?? null,
    amount_gross: Number(r.amount_gross),
    scope: r.scope as "personal" | "business",
    category: (r.category as string | null) ?? null,
    origin: originOf(r.source as string | null, r.content_fingerprint as string | null),
  }));
  // Every live category (a budget line with nothing spent yet links here too,
  // and must show an empty list, not everything), the ones in use first, then
  // any retired name still on an old row.
  const live = [...new Set((cats ?? []).map((c) => c.name_he as string).filter(isExpenseCategory))];
  const used = new Set(rows.map((r) => r.category).filter((c): c is string => !!c));
  const categories = [...live.filter((c) => used.has(c)), ...live.filter((c) => !used.has(c)), ...[...used].filter((c) => !live.includes(c))];

  const initial = filterFromParams(await searchParams, categories);
  return <ExpensesList rows={rows} categories={categories} initial={initial} today={todayIL()} failed={!!error} />;
}
