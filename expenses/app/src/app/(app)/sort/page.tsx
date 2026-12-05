import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isExpenseCategory } from "@/lib/expenses";
import { buildSuggestions, groupForSort, isSortable, type LooseRow } from "@/lib/sort";
import { BOOKS_START } from "@/lib/start";
import { SortApp } from "./SortApp";

// ── /sort — file the personal expenses that have no category ────────────────
// Owner gated. Reads every personal expense since BOOKS_START with no category that counts
// (not a duplicate) and is not frozen in a sent package, groups it by merchant
// and suggests what the owner already used for that merchant.

export const dynamic = "force-dynamic";

export default async function SortPage() {
  await requireOwner();
  const supabase = await createClient();

  const [{ data: loose }, { data: memory }, { data: history }, { data: cats }] = await Promise.all([
    supabase
      .from("transactions")
      .select("id, occurred_at, vendor, description, amount_gross, content_fingerprint")
      .eq("scope", "personal")
      .eq("direction", "expense")
      .is("category", null)
      .is("duplicate_of", null)
      .is("cpa_package_id", null)
      .gte("occurred_at", BOOKS_START)
      .order("occurred_at", { ascending: false })
      .limit(2000),
    supabase.from("vendor_memory").select("vendor, scope, category").eq("scope", "personal"),
    supabase
      .from("transactions")
      .select("vendor, category")
      .eq("scope", "personal")
      .eq("direction", "expense")
      .not("category", "is", null)
      .order("occurred_at", { ascending: false })
      .limit(3000),
    supabase
      .from("categories")
      .select("name_he")
      .eq("scope", "personal")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
  ]);

  const names = (cats ?? []).map((c) => c.name_he as string).filter(isExpenseCategory);
  const active = new Set(names);
  // Most used first, so the chips the owner needs are the first ones.
  const uses = new Map<string, number>();
  for (const h of history ?? []) if (h.category) uses.set(h.category as string, (uses.get(h.category as string) ?? 0) + 1);
  const categories = [...names].sort((a, b) => (uses.get(b) ?? 0) - (uses.get(a) ?? 0));

  const sugg = buildSuggestions(
    (memory ?? []) as { vendor: string; scope: string; category: string | null }[],
    (history ?? []) as { vendor: string | null; category: string | null }[],
  );
  // A suggestion must still be a live category (merged names were retired).
  for (const [k, v] of sugg) if (!active.has(v)) sugg.delete(k);

  const rows: LooseRow[] = (loose ?? []).filter((r) => isSortable(r.content_fingerprint as string | null)).map((r) => ({
    id: r.id as string,
    occurred_at: r.occurred_at as string,
    vendor: (r.vendor as string | null) ?? null,
    description: (r.description as string | null) ?? null,
    amount_gross: Number(r.amount_gross),
  }));

  return <SortApp groups={groupForSort(rows, sugg)} categories={categories} />;
}
