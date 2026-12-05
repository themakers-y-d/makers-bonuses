import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { isExpenseCategory, todayIL, type Category, type InboxItem, type Scope } from "@/lib/expenses";
import {
  loadFreeCards,
  loadPending,
  loadPhoneRows,
  needsYou,
  runAutoMatch,
  runCashMatch,
  shiftDate,
} from "@/lib/expenses-server";
import { isSortable, normalizeVendor } from "@/lib/sort";
import { monthPicture } from "@/lib/month";
import { BOOKS_START } from "@/lib/start";
import type { ReviewItem } from "./ExpenseApp";
import { ExpenseApp } from "./ExpenseApp";

// ── / — report an expense from the phone ─────────────────────────────────────
// Owner gated. Writes into the owner's own Supabase,
// table `transactions`, only rows this app created (fingerprint phone:*).
// Every load first links unambiguous phone entries to the card charge that
// arrived for them, so nothing is counted twice.

export const dynamic = "force-dynamic";

// Start a query now and await it later. A failure still throws where it is
// awaited; the empty catch only stops Node calling it unhandled meanwhile.
function started<T>(p: PromiseLike<T>): Promise<T> {
  const q = Promise.resolve(p);
  q.catch(() => {});
  return q;
}

export default async function HomePage() {
  await requireOwner();
  const supabase = await createClient();

  // Matching first (it changes the rows read below), one after the other as
  // before: a bank row can be a candidate for both, so they never race.
  // Matching must never block reporting; a cash failure is said on screen.
  const linkedNow = await runAutoMatch(supabase).catch(() => 0);
  const cashFailed = await runCashMatch(supabase)
    .then(({ failed }) => failed > 0)
    .catch(() => true);

  // Every read that does not depend on another starts now, together; each is
  // awaited where it is used. (The database is next door in fra1, but ~15
  // round trips one after another still add up.)
  const qRows = started(loadPhoneRows(supabase));
  const qCats = started(supabase
      .from("categories")
      .select("scope, name_he, default_recognized_pct")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }));
  const qPending = started(loadPending(supabase));
  const qInbox = started(supabase
      .from("expense_inbox")
      .select("id, captured_at, amount_gross, merchant, card_name, raw")
      // pending, plus an accepted tap whose expense was never written (a failed
      // save must not make a payment vanish).
      .is("transaction_id", null)
      .in("status", ["pending", "accepted"])
      .order("captured_at", { ascending: false })
      .limit(30));
  const qKeys = started(supabase.from("expense_capture_keys").select("id", { count: "exact", head: true }).is("revoked_at", null));
  const qUse = started(supabase
    .from("transactions")
    .select("scope, category, vendor")
    .eq("direction", "expense")
    .not("category", "is", null)
    .order("occurred_at", { ascending: false }).limit(1000));
  const qVmAll = started(supabase.from("vendor_memory").select("vendor, scope, category"));
  const qLoose = started(supabase
    .from("transactions")
    .select("amount_gross, content_fingerprint")
    .eq("scope", "personal")
    .eq("direction", "expense")
    .is("category", null)
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .gte("occurred_at", BOOKS_START).limit(2000));
  // The month against the saved personal budget, from every source that counts.
  const monthStart = `${todayIL().slice(0, 7)}-01`;
  const [yy, mm] = monthStart.split("-").map(Number);
  const nextMonthStart = mm === 12 ? `${yy + 1}-01-01` : `${yy}-${String(mm + 1).padStart(2, "0")}-01`;
  // The same read also feeds the hero's last 14 days (personal, every
  // source), so it starts at the earlier of the month's 1st and 13 days ago,
  // never before the app's start.
  const daysFrom = [[monthStart, shiftDate(todayIL(), -13)].sort()[0], BOOKS_START].sort()[1];
  const qMonthAll = started(Promise.all([
    supabase
      .from("transactions")
      .select("occurred_at, category, amount_gross")
      .eq("scope", "personal")
      .eq("direction", "expense")
      .is("duplicate_of", null)
      .gte("occurred_at", daysFrom)
      .lt("occurred_at", nextMonthStart)
      .limit(5000),
    supabase
      .from("budgets")
      .select("category, monthly_limit_agorot, saved_limit_agorot")
      .eq("scope", "personal")
      .eq("is_active", true),
    // Personal rows the import marked for a look, to settle on the phone.
    supabase
      .from("transactions")
      .select("id, occurred_at, vendor, category, amount_gross, content_fingerprint")
      .eq("scope", "personal")
      .eq("direction", "expense")
      .eq("review_status", "needs_review")
      .is("duplicate_of", null)
      .is("cpa_package_id", null)
      .gte("occurred_at", BOOKS_START)
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .eq("scope", "business")
      .eq("review_status", "needs_review")
      // No BOOKS_START here: a business row left unconfirmed never reaches the
      // CPA package, so November's still count until the finance back office settles them.
      .is("duplicate_of", null),
  ]));

  const [rows, { data: catRows }] = await Promise.all([qRows, qCats]);

  // The card rows the linked entries point at, to show which charge each one is.
  const linkedIds = rows.map((r) => r.duplicate_of).filter((x): x is string => !!x);
  const { data: cardVendors } = linkedIds.length
    ? await supabase.from("transactions").select("id, vendor, occurred_at").in("id", linkedIds)
    : { data: [] as { id: string; vendor: string | null; occurred_at: string }[] };

  const pending = await qPending;
  const free = await loadFreeCards(supabase, pending);
  const decisions = needsYou(pending, free);

  // Apple Pay taps waiting for personal/business, with a guess from history:
  // what the owner called this merchant before, else what the back office learned from cards.
  const [{ data: inboxRows }, { count: keyCount }] = await Promise.all([qInbox, qKeys]);
  const merchants = [...new Set((inboxRows ?? []).map((r) => (r.merchant as string | null)?.trim()).filter(Boolean))] as string[];
  const { data: vm } = merchants.length
    ? await supabase.from("vendor_memory").select("vendor, scope, category").in("vendor", merchants)
    : { data: [] as { vendor: string; scope: "personal" | "business"; category: string | null }[] };
  const suggestFor = (m: string | null): InboxItem["suggest"] => {
    const key = (m ?? "").trim().toLowerCase();
    if (!key) return null;
    const mine = rows.find((r) => (r.vendor ?? "").trim().toLowerCase() === key);
    if (mine) return { scope: mine.scope, category: mine.category };
    const learned = (vm ?? []).find((v) => (v.vendor ?? "").trim().toLowerCase() === key);
    return learned ? { scope: learned.scope as Scope, category: learned.category } : null;
  };
  // A suggestion must still be a live category (merged names are retired).
  const liveCats = new Set(((catRows ?? []) as Category[]).map((c) => `${c.scope}|${c.name_he}`));
  const liveSuggest = (m: string | null): InboxItem["suggest"] => {
    const sg = suggestFor(m);
    if (!sg) return null;
    return sg.category && !liveCats.has(`${sg.scope}|${sg.category}`) ? { scope: sg.scope, category: null } : sg;
  };
  const inbox: InboxItem[] = (inboxRows ?? []).map((r) => ({
    id: r.id as string,
    captured_at: r.captured_at as string,
    amount_gross: r.amount_gross as number,
    merchant: (r.merchant as string | null) ?? null,
    card_name: (r.card_name as string | null) ?? null,
    raw: (r.raw as string | null) ?? null,
    suggest: liveSuggest(r.merchant as string | null),
  }));

  // Most used first (last 1,000 expenses from every source), so the sheet can
  // show a short list and keep the rest behind "עוד". Ties keep the back office's order.
  const { data: useRows } = await qUse;
  const uses = new Map<string, number>();
  for (const u of useRows ?? []) {
    const k = `${u.scope}|${u.category}`;
    uses.set(k, (uses.get(k) ?? 0) + 1);
  }
  const categories = ((catRows ?? []) as Category[])
    .filter((c) => isExpenseCategory(c.name_he))
    .map((c) => ({ ...c, uses: uses.get(`${c.scope}|${c.name_he}`) ?? 0 }))
    .sort((a, b) => b.uses - a.uses);
  // What each merchant was filed as before (vendor memory wins), so typing a
  // known merchant in the sheet picks its category by itself.
  const { data: vmAll } = await qVmAll;
  const known: Record<string, { scope: Scope; category: string }> = {};
  const live = new Set(categories.map((c) => `${c.scope}|${c.name_he}`));
  for (const u of useRows ?? []) {
    const k = normalizeVendor(u.vendor as string | null);
    if (k && !known[k] && u.category && live.has(`${u.scope}|${u.category}`))
      known[k] = { scope: u.scope as Scope, category: u.category as string };
  }
  for (const v of vmAll ?? []) {
    const k = normalizeVendor(v.vendor as string);
    if (k && v.category && live.has(`${v.scope}|${v.category}`))
      known[k] = { scope: v.scope as Scope, category: v.category as string };
  }

  // Personal expenses still without a category since BOOKS_START: the entry to /sort.
  const { data: looseRows } = await qLoose;
  const sortable = (looseRows ?? []).filter((r) => isSortable(r.content_fingerprint as string | null));
  const loose = {
    count: sortable.length,
    total: sortable.reduce((s, r) => s + Number(r.amount_gross), 0),
  };

  const [
    { data: monthRowsAll, error: mErr },
    { data: budgetRows, error: bgErr },
    { data: reviewRows, error: rvErr },
    { count: bizReview, error: bzErr },
  ] = await qMonthAll;
  // A failed read hides nothing silently: the card says it could not load.
  const loadFailed = !!(mErr || bgErr || rvErr || bzErr);
  const inMonth = (monthRowsAll ?? []).filter((r) => (r.occurred_at as string) >= monthStart);
  // Personal spending per day, every source, for the hero's day bars.
  const personalDays: Record<string, number> = {};
  if (!mErr) for (const r of monthRowsAll ?? []) personalDays[r.occurred_at as string] = (personalDays[r.occurred_at as string] ?? 0) + Number(r.amount_gross);
  const month = mErr || bgErr ? null : monthPicture(
    todayIL(),
    inMonth.map((r) => ({ category: (r.category as string | null) ?? null, amount_gross: Number(r.amount_gross) })),
    (budgetRows ?? []).map((b) => ({
      category: b.category as string,
      monthly_limit_agorot: Number(b.monthly_limit_agorot),
      saved_limit_agorot: b.saved_limit_agorot === null ? null : Number(b.saved_limit_agorot),
    })),
  );
  const review: ReviewItem[] = (reviewRows ?? [])
    .filter((r) => isSortable(r.content_fingerprint as string | null))
    .map((r) => ({
      id: r.id as string,
      occurred_at: r.occurred_at as string,
      vendor: (r.vendor as string | null) ?? null,
      category: (r.category as string | null) ?? null,
      amount_gross: Number(r.amount_gross),
    }));

  const cardById = Object.fromEntries(
    (cardVendors ?? []).map((c) => [c.id as string, { vendor: c.vendor as string | null, date: c.occurred_at as string }]),
  );

  return (
    <ExpenseApp
      today={todayIL()}
      rows={rows}
      categories={categories}
      decisions={decisions}
      cardById={cardById}
      linkedNow={linkedNow}
      inbox={inbox}
      applePayOn={(keyCount ?? 0) > 0}
      cashFailed={cashFailed}
      known={known}
      loose={loose}
      month={month}
      personalDays={mErr ? null : personalDays}
      personalSpent={mErr ? null : inMonth.reduce((t, r) => t + Number(r.amount_gross), 0)}
      review={review}
      bizReview={bizReview ?? 0}
      loadFailed={loadFailed}
    />
  );
}
