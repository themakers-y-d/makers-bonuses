import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { todayIL } from "@/lib/expenses";
import { BOOKS_START } from "@/lib/start";
import { StatsApp, type StatsRow } from "./StatsApp";

// ── /stats — charts: by month, by week, by category ─────────────────────────
// Owner gated, read only. Every expense that counts (never a linked duplicate)
// from BOOKS_START on, from every source (card import, bank, Gmail, phone),
// personal and business; the page switches between the two.

export const dynamic = "force-dynamic";

export default async function StatsPage() {
  await requireOwner();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transactions")
    .select("occurred_at, scope, category, amount_gross")
    .eq("direction", "expense")
    .is("duplicate_of", null)
    .gte("occurred_at", BOOKS_START)
    .order("occurred_at", { ascending: true })
    .limit(20000);

  const rows: StatsRow[] = (data ?? []).map((r) => ({
    occurred_at: r.occurred_at as string,
    scope: r.scope as "personal" | "business",
    category: (r.category as string | null) ?? null,
    amount_gross: Number(r.amount_gross),
  }));
  return <StatsApp rows={rows} today={todayIL()} start={BOOKS_START} failed={!!error} />;
}
