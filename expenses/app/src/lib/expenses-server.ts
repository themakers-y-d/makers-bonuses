import { createHash } from "crypto";
import { BOOKS_START } from "./start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ATM_RE, CASH_REST_PREFIX, planCash, remainderId, type CashEntry, type Withdrawal } from "./cash";
import {
  MATCHABLE,
  PHONE_PREFIX,
  STALE_DAYS,
  daysBetween,
  eligible,
  parsePay,
  planAutoLinks,
  pickerOptions,
  todayIL,
  type CardRow,
  type PhoneRow,
} from "./expenses";

// All reads/writes go through the user's RLS-bound client (fin_is_owner()).
// No service_role anywhere in this app.

const PHONE_COLS =
  "id, occurred_at, scope, category, vendor, description, amount_gross, content_fingerprint, duplicate_of, created_at, cpa_package_id";
const CARD_COLS = "id, source, occurred_at, vendor, amount_gross, scope, category, cpa_package_id, duplicate_of";

// The sources a card/Bit payment can show up from later. Bit lands on the card company
// ("העברה בBIT") or on the bank account.
export const CHARGE_SOURCES = ["card_scan", "bank_import"] as const;

const LIST_DAYS = 60;

export function shiftDate(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// A row the owner unlinked keeps ":nolink" at the end of its fingerprint so the
// auto-matcher never re-links the same wrong pair. He can still pick by hand.
export function isNoAuto(fp: string | null): boolean {
  return !!fp && fp.endsWith(":nolink");
}

type PhoneRowX = PhoneRow & { cpa_package_id: string | null };

// The list on screen: the last 60 days.
export async function loadPhoneRows(supabase: SupabaseClient): Promise<PhoneRowX[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select(PHONE_COLS)
    .eq("source", "manual")
    .eq("direction", "expense")
    .like("content_fingerprint", `${PHONE_PREFIX}%`)
    // The last 60 days, never before BOOKS_START.
    .gte("occurred_at", [shiftDate(todayIL(), -LIST_DAYS), BOOKS_START].sort()[1])
    .order("occurred_at", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(`load phone rows: ${error.message}`);
  return (data ?? []) as PhoneRowX[];
}

// Every card/Bit entry still waiting for its charge, with NO date limit, so an
// old unmatched entry can never drop off the screen while it double counts.
export async function loadPending(supabase: SupabaseClient): Promise<PhoneRowX[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select(PHONE_COLS)
    .eq("source", "manual")
    .eq("direction", "expense")
    .is("duplicate_of", null)
    .or(MATCHABLE.map((p) => `content_fingerprint.like.${PHONE_PREFIX}${p}:%`).join(","))
    .order("occurred_at", { ascending: true });
  if (error) throw new Error(`load pending: ${error.message}`);
  // Rows already in an accountant package stay in the list (needsYou shows
  // them as "frozen"); only the auto-matcher skips them.
  return ((data ?? []) as PhoneRowX[]).filter((r) => MATCHABLE.includes(parsePay(r.content_fingerprint)!));
}

// Charge rows nobody has claimed yet, in the window the pending rows need.
// "Claimed" = another PHONE entry already points at it. An emailed invoice the
// console linked to the same charge does not claim it: both are documents of
// one payment, and both may point at the charge row.
export async function loadFreeCards(
  supabase: SupabaseClient,
  pending: PhoneRow[],
): Promise<CardRow[]> {
  if (pending.length === 0) return [];
  const dates = pending.map((p) => p.occurred_at).sort();
  const from = shiftDate(dates[0], -10);
  const to = shiftDate(dates[dates.length - 1], 40);

  const { data: cards, error: cErr } = await supabase
    .from("transactions")
    .select(CARD_COLS)
    .in("source", CHARGE_SOURCES as unknown as string[])
    .eq("direction", "expense")
    .is("duplicate_of", null)
    .gte("occurred_at", from)
    .lte("occurred_at", to);
  if (cErr) throw new Error(`load charge rows: ${cErr.message}`);
  const list = (cards ?? []) as CardRow[];
  if (list.length === 0) return [];

  const taken = new Set<string>();
  const ids = list.map((c) => c.id);
  for (let i = 0; i < ids.length; i += 150) {
    const { data: claimed, error } = await supabase
      .from("transactions")
      .select("duplicate_of")
      .like("content_fingerprint", `${PHONE_PREFIX}%`)
      .in("duplicate_of", ids.slice(i, i + 150));
    if (error) throw new Error(`load claimed: ${error.message}`);
    for (const r of claimed ?? []) taken.add(r.duplicate_of as string);
  }
  return list.filter((c) => !taken.has(c.id));
}

// Link one phone row to one charge row. The charge row is the money truth and
// keeps counting; the phone row becomes its duplicate (dropped from every total
// by countsTowardTotals in the finance console).
//
// Order matters: the charge row is labelled FIRST, the link is written LAST, so
// a failure can never leave a half-link that reports an error to the owner.
//  • same scope: the owner's category is copied, plus a "מהטלפון" note.
//  • different scope: the charge row is NOT re-scoped and its review state is
//    not touched (the business-only fields check and the accountant flow
//    depend on them). It gets a note with the owner's call, visible in the back office's
//    console, and the app tells the owner.
//  • a charge row already in an accountant package is left untouched.
export async function linkRows(
  supabase: SupabaseClient,
  phone: PhoneRow,
  card: CardRow,
): Promise<void> {
  if (!card.cpa_package_id) {
    const { data: cur, error: rErr } = await supabase
      .from("transactions")
      .select("description")
      .eq("id", card.id)
      .single();
    if (rErr) throw new Error(`read charge row: ${rErr.message}`);
    const what = phone.vendor ? `מהטלפון: ${phone.vendor}` : "מהטלפון";
    const sameScope = phone.scope === card.scope;
    const note = sameScope
      ? what
      : `${what} (סומן ${phone.scope === "business" ? "עסקי" : "אישי"})`;
    const prev = (cur?.description as string | null) ?? "";
    const patch: Record<string, unknown> = {
      description: prev.includes(note) ? prev : prev ? `${prev} · ${note}` : note,
    };
    if (sameScope && phone.category) patch.category = phone.category;
    const { error: cErr } = await supabase.from("transactions").update(patch).eq("id", card.id);
    if (cErr) throw new Error(`label charge row: ${cErr.message}`);
  }

  const { data: linked, error: lErr } = await supabase
    .from("transactions")
    .update({ duplicate_of: card.id })
    .eq("id", phone.id)
    .is("duplicate_of", null)
    .select("id");
  if (lErr) throw new Error(`link: ${lErr.message}`);
  if (!linked || linked.length !== 1) throw new Error("link: phone row changed meanwhile");

  // A business card/Bit entry waited as needs_review; once linked it is a
  // duplicate and excluded anyway, so nothing else to flip.
}

// Runs on every page load. Links only the unambiguous pairs.
export async function runAutoMatch(supabase: SupabaseClient): Promise<number> {
  const pending = (await loadPending(supabase)).filter(
    (r) => !isNoAuto(r.content_fingerprint) && !r.cpa_package_id,
  );
  if (pending.length === 0) return 0;
  const free = await loadFreeCards(supabase, pending);
  const plan = planAutoLinks(pending, free);
  let done = 0;
  for (const { phoneId, cardId } of plan) {
    const phone = pending.find((p) => p.id === phoneId)!;
    const card = free.find((c) => c.id === cardId)!;
    try {
      await linkRows(supabase, phone, card);
      done++;
    } catch {
      // Nothing half-written (see linkRows order). It shows up under
      // "צריך החלטה שלך" on this same load, so it is never silent.
    }
  }
  return done;
}

// ── Cash vs ATM withdrawals (see lib/cash.ts for the model) ─────────────────
// Runs on every page load after the card matcher. Brings every withdrawal to
// the state planCash() asks for, and returns the pools for the wallet card.
// A failure is harmless: the remainder row is written before the bank row
// points at it, and a remainder row that is no longer needed is deleted in one
// statement (the FK frees the bank row in the same step). A half-done run at
// worst counts one withdrawal twice until the next load, and the wallet card
// says so.
export interface CashPool {
  withdrawalId: string;
  date: string;
  amount: number;
  reported: number;
  remainder: number;
}

export async function runCashMatch(supabase: SupabaseClient): Promise<{ pools: CashPool[]; failed: number }> {
  // Every ATM row from the bank import, whatever its scope or package.
  const { data: bank, error: bErr } = await supabase
    .from("transactions")
    .select("id, occurred_at, amount_gross, category, duplicate_of, vendor, description, scope, cpa_package_id")
    .eq("source", "bank_import")
    .eq("direction", "expense")
    .order("occurred_at", { ascending: true });
  if (bErr) throw new Error(`load withdrawals: ${bErr.message}`);
  // Every remainder row this app ever wrote.
  const { data: rests, error: rsErr } = await supabase
    .from("transactions")
    .select("id, amount_gross, cpa_package_id")
    .like("content_fingerprint", `${CASH_REST_PREFIX}%`);
  if (rsErr) throw new Error(`load remainder rows: ${rsErr.message}`);
  const restById = new Map((rests ?? []).map((r) => [r.id as string, r]));

  const rid = (wid: string) =>
    remainderId(createHash("sha256").update(`${CASH_REST_PREFIX}${wid}`).digest("hex"));
  const atm = (bank ?? []).filter((r) => ATM_RE.test(`${r.vendor ?? ""} ${r.description ?? ""}`));

  // Pools: a personal ATM row outside a sent package, that counts on its own or
  // points at its own remainder row. A row moved to business, packaged, or
  // linked by the console to something else is not a pool: it counts as it is,
  // and its remainder row (if any) is swept below. A pool whose remainder row
  // was itself sent to the accountant is frozen: never written, and it takes
  // exactly what it had already taken (first, before any other pool).
  type Pool = Withdrawal & { managed: boolean };
  let frozenStuck = 0;
  const pools: Pool[] = [];
  for (const r of atm) {
    const id = r.id as string;
    const restId = rid(id);
    if (r.scope !== "personal" || r.cpa_package_id) {
      // Left the pools while linked to a remainder row that was already sent:
      // that row can't be removed here, so the numbers may be off. Say so.
      if (r.duplicate_of === restId && restById.get(restId)?.cpa_package_id) frozenStuck++;
      continue;
    }
    if (r.duplicate_of !== null && r.duplicate_of !== restId) continue;
    const amount = Number(r.amount_gross);
    const rest = restById.get(restId);
    const frozen = !!rest?.cpa_package_id;
    pools.push({
      id,
      occurred_at: r.occurred_at as string,
      amount_gross: amount,
      category: (r.category as string | null) ?? null,
      duplicate_of: (r.duplicate_of as string | null) ?? null,
      cap: frozen ? Math.max(0, amount - Number(rest!.amount_gross)) : amount,
      frozen,
      managed: !frozen,
    });
  }

  const { data: cash, error: cErr } = await supabase
    .from("transactions")
    .select("id, occurred_at, amount_gross")
    .eq("source", "manual")
    .eq("direction", "expense")
    .like("content_fingerprint", `${PHONE_PREFIX}cash:%`)
    .is("duplicate_of", null);
  if (cErr) throw new Error(`load cash entries: ${cErr.message}`);
  const entries: CashEntry[] = (cash ?? []).map((r) => ({
    id: r.id as string,
    occurred_at: r.occurred_at as string,
    amount_gross: Number(r.amount_gross),
  }));

  let failed = frozenStuck;
  const keep = new Set<string>();
  const plans = planCash(pools, entries);
  for (const p of plans) {
    const w = p.withdrawal as Pool;
    const restId = rid(w.id);
    if (w.frozen) {
      keep.add(restId);
      // Frozen pools are filled first, so falling short means cash it had paid
      // for was deleted or lowered after it went to the accountant. Say so.
      if (p.reported !== w.cap) failed++;
      continue;
    }
    if (!p.split) continue; // its remainder row, if any, is swept below
    keep.add(restId);
    try {
      if (restById.has(restId)) {
        // Only the numbers follow the plan. Scope, category, vendor and review
        // state are left as they are, so a fix made in the console stays.
        const { error: uErr } = await supabase
          .from("transactions")
          .update({
            amount_gross: p.remainder,
            description: restText(w.amount_gross, w.occurred_at, p.reported),
          })
          .eq("id", restId)
          .is("cpa_package_id", null);
        if (uErr) throw uErr;
      } else {
        const { error: iErr } = await supabase.from("transactions").insert({
          id: restId,
          occurred_at: w.occurred_at,
          scope: "personal",
          direction: "expense",
          category: w.category,
          vendor: "מזומן שלא פורט",
          description: restText(w.amount_gross, w.occurred_at, p.reported),
          amount_gross: p.remainder,
          vat_amount: 0,
          source: "manual",
          // Nothing to review here: the bank row is the one the owner reviews.
          review_status: "confirmed",
          content_fingerprint: `${CASH_REST_PREFIX}${w.id}`,
        });
        // 23505: another load created it a moment ago; the next load updates it.
        if (iErr && iErr.code !== "23505") throw iErr;
      }
      if (w.duplicate_of !== restId) {
        const { error: lErr } = await supabase
          .from("transactions")
          .update({ duplicate_of: restId })
          .eq("id", w.id)
          .is("duplicate_of", null);
        if (lErr) throw lErr;
      }
    } catch {
      failed++;
    }
  }

  // Any remainder row nothing needs any more (no cash left on that withdrawal,
  // the withdrawal moved to business, was edited, deleted or linked elsewhere)
  // is deleted. One statement: the FK (ON DELETE SET NULL) frees the bank row
  // in the same step, so the withdrawal is never left uncounted.
  for (const r of rests ?? []) {
    const id = r.id as string;
    if (keep.has(id) || r.cpa_package_id) continue;
    const { error: dErr } = await supabase
      .from("transactions")
      .delete()
      .eq("id", id)
      .like("content_fingerprint", `${CASH_REST_PREFIX}%`)
      .is("cpa_package_id", null);
    if (dErr) failed++;
  }

  return {
    pools: plans
      .filter((p) => (p.withdrawal as Pool).managed)
      .map((p) => ({
        withdrawalId: p.withdrawal.id,
        date: p.withdrawal.occurred_at,
        amount: p.withdrawal.amount_gross,
        reported: p.reported,
        remainder: p.remainder,
      })),
    failed,
  };
}

function restText(amount: number, date: string, reported: number): string {
  return `מתוך משיכה של ${fmtShekels(amount)} ב-${date.slice(8, 10)}.${date.slice(5, 7)}, אחרי ${fmtShekels(reported)} שדווחו במזומן מהטלפון`;
}

function fmtShekels(agorot: number): string {
  const v = agorot / 100;
  return `₪${v.toLocaleString("he-IL", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export interface NeedsYou {
  phone: PhoneRow;
  options: CardRow[];
  reason: "ambiguous" | "stale" | "frozen";
}

// Everything pending that auto-match did not settle and that could be counting
// twice is shown to the owner. Two cases:
//  • ambiguous: at least one unclaimed charge with the same amount within ±10
//    days exists, but the pairing was not safe to make alone.
//  • stale: no such charge and the entry is old enough that it should have
//    arrived (installments, another card, a typo in the amount).
// A card/Bit entry younger than STALE_DAYS with no candidate simply waits.
//  • frozen: it was confirmed in the console and sent to the accountant before
//    it was matched. Only the console can fix it, so it is shown, not hidden.
export function needsYou(pending: (PhoneRow & { cpa_package_id?: string | null })[], free: CardRow[]): NeedsYou[] {
  const today = todayIL();
  const out: NeedsYou[] = [];
  for (const p of pending) {
    if (p.cpa_package_id) {
      out.push({ phone: p, options: [], reason: "frozen" });
      continue;
    }
    const exact = free.filter(
      (c) =>
        eligible(p, c) &&
        c.amount_gross === p.amount_gross &&
        Math.abs(daysBetween(p.occurred_at, c.occurred_at)) <= 10,
    );
    if (exact.length > 0) {
      out.push({ phone: p, options: pickerOptions(p, free), reason: "ambiguous" });
    } else if (daysBetween(p.occurred_at, today) >= STALE_DAYS) {
      out.push({ phone: p, options: pickerOptions(p, free), reason: "stale" });
    }
  }
  return out;
}
