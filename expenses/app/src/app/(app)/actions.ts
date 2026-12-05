"use server";

import { createHash, randomBytes, randomUUID } from "crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireOwner } from "@/lib/auth";
import {
  MATCHABLE,
  PAYS,
  eligible,
  PHONE_PREFIX,
  isExpenseCategory,
  makeFingerprint,
  parsePay,
  shekelsToAgorot,
  todayIL,
  type CardRow,
  type Pay,
  type PhoneRow,
  type Scope,
} from "@/lib/expenses";
import { CHARGE_SOURCES, linkRows, shiftDate } from "@/lib/expenses-server";
import { isSortable, isTransfer, normalizeVendor } from "@/lib/sort";

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

type Result = { ok: true } | { ok: false; error: string };

// Was this date's month already sent to the accountant? (Only confirmed
// business rows present at send time get stamped; a business row confirmed
// later would silently miss the package.)
async function monthSent(date: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("cpa_packages")
    .select("id")
    .eq("period", date.slice(0, 7))
    .eq("status", "sent")
    .maybeSingle();
  return !!data;
}

export interface NewExpense {
  amount: string;
  vendor: string;
  scope: Scope;
  category: string | null;
  pay: Pay;
  date: string; // YYYY-MM-DD
  note: string;
  // Made on the phone when the sheet opens, so a save sent again after a lost
  // answer (weak signal, or the outbox sending it later) is the same row, never
  // a second one.
  clientId?: string;
}


// A phone row this app already wrote under that id (the first send got
// through, only its answer was lost).
async function alreadySaved(id: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from("transactions").select("id, source, content_fingerprint").eq("id", id).maybeSingle();
  return !!data && data.source === "manual" && String(data.content_fingerprint ?? "").startsWith(PHONE_PREFIX);
}

export async function addExpense(input: NewExpense): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  await requireOwner();
  const cid = input.clientId && UUID_RE.test(input.clientId) ? input.clientId.toLowerCase() : undefined;
  // Checked first: a resend of a saved row is "saved", even if the month was
  // sent to the accountant or the date left the 60 days since.
  if (cid && (await alreadySaved(cid))) {
    revalidatePath("/");
    return { ok: true, id: cid };
  }
  const amount = shekelsToAgorot(input.amount);
  if (amount === null) return { ok: false, error: "הסכום לא תקין" };
  const res = await insertExpense({ ...input, amount, id: cid });
  if (!res.ok) {
    // Two sends crossed: the other one wrote it.
    if (cid && (await alreadySaved(cid))) return { ok: true, id: cid };
    return res;
  }
  revalidatePath("/");
  return { ok: true, id: res.id };
}

// The one insert path into transactions (typed entry AND an accepted Apple Pay
// capture). Callers must have run requireOwner().
async function insertExpense(
  input: Omit<NewExpense, "amount"> & { amount: number; id?: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const amount = input.amount;
  if (!Number.isInteger(amount) || amount <= 0 || amount >= 100_000_000) return { ok: false, error: "הסכום לא תקין" };
  const vendor = input.vendor.trim().slice(0, 120);
  if (!vendor) return { ok: false, error: "חסר על מה ההוצאה" };
  if (input.scope !== "personal" && input.scope !== "business") return { ok: false, error: "חסר אישי או עסקי" };
  if (!PAYS.some((p) => p.key === input.pay)) return { ok: false, error: "חסר אמצעי תשלום" };
  const today = todayIL();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date > today) {
    return { ok: false, error: "התאריך לא תקין" };
  }
  if (input.date < shiftDate(today, -60)) return { ok: false, error: "אפשר לדווח עד 60 יום אחורה" };

  // A business expense must not land in a month already sent to the accountant.
  if (input.scope === "business" && (await monthSent(input.date))) {
    return { ok: false, error: "החודש הזה כבר נשלח לרו״ח. הוצאה עסקית אליו נכנסת דרך מערכת הכספים" };
  }

  // Category is required: an expense with none is invisible to the budgets and
  // to the back office's breakdown. It must exist for this scope.
  if (!input.category) return { ok: false, error: "חסר סיווג" };
  let category: string | null = null;
  let recognized: number | null = null;
  {
    const { data: cat } = await supabase
      .from("categories")
      .select("name_he, default_recognized_pct")
      .eq("scope", input.scope)
      .eq("name_he", input.category)
      .eq("is_active", true)
      .maybeSingle();
    if (!cat || !isExpenseCategory(cat.name_he)) return { ok: false, error: "הקטגוריה לא קיימת" };
    category = cat.name_he;
    recognized = input.scope === "business" ? (cat.default_recognized_pct ?? null) : null;
  }

  const id = input.id ?? randomUUID();
  const { error } = await supabase.from("transactions").insert({
    id,
    occurred_at: input.date,
    scope: input.scope,
    direction: "expense",
    category,
    vendor,
    description: input.note.trim().slice(0, 300) || null,
    amount_gross: amount,
    vat_amount: 0,
    recognized_pct: recognized,
    source: "manual",
    // A business card/Bit entry waits as needs_review until its charge row
    // arrives, so it is never stamped into an accountant package before
    // matching (the charge row is the one that goes to the accountant).
    review_status:
      input.scope === "business" && MATCHABLE.includes(input.pay) ? "needs_review" : "confirmed",
    content_fingerprint: makeFingerprint(input.pay, id),
  });
  if (error) return { ok: false, error: "השמירה נכשלה, נסה שוב" };
  return { ok: true, id };
}

// ── Apple Pay inbox ─────────────────────────────────────────────────────────
// A tap payment waits in expense_inbox until the owner says personal/business.
// Accepting turns it into a normal phone card entry (pay = card), so the
// existing matcher later pairs it with the card company row and nothing doubles.

function dateIL(ts: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(ts));
}

export async function acceptCaptured(
  inboxId: string,
  d: { scope: Scope; category: string | null; vendor?: string; note?: string },
): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const { data: item } = await supabase
    .from("expense_inbox")
    .select("id, captured_at, amount_gross, merchant, status, transaction_id, decided_at")
    .eq("id", inboxId)
    .maybeSingle();
  if (!item || item.transaction_id || item.status === "dismissed") return { ok: false, error: "כבר טופל" };

  // The expense row takes the inbox id as its own id, so this is idempotent:
  // a crash between the two writes is finished by the next tap, never doubled.
  const { data: existing } = await supabase.from("transactions").select("id").eq("id", inboxId).maybeSingle();
  if (existing) {
    await supabase
      .from("expense_inbox")
      .update({ status: "accepted", transaction_id: inboxId, decided_at: new Date().toISOString() })
      .eq("id", inboxId);
    revalidatePath("/");
    return { ok: true };
  }

  // Claim first, so a double tap can never create two expenses. A claim left
  // behind by a failed attempt (accepted, no expense, over a minute old) can be
  // taken again; it is shown in the inbox until then.
  const staleBefore = new Date(Date.now() - 60_000).toISOString();
  const { data: claimed } = await supabase
    .from("expense_inbox")
    .update({ status: "accepted", decided_at: new Date().toISOString() })
    .eq("id", inboxId)
    .is("transaction_id", null)
    .or(`status.eq.pending,and(status.eq.accepted,decided_at.lt.${staleBefore})`)
    .select("id");
  if (!claimed || claimed.length !== 1) return { ok: false, error: "כבר טופל" };

  const res = await insertExpense({
    id: inboxId,
    amount: item.amount_gross as number,
    vendor: (d.vendor?.trim() || (item.merchant as string | null) || "Apple Pay").slice(0, 120),
    scope: d.scope,
    category: d.category,
    pay: "card",
    date: dateIL(item.captured_at as string),
    note: d.note?.trim() || "Apple Pay",
  });
  if (!res.ok) {
    // Best effort; if this fails too, the stale-claim rule above re-opens it.
    await supabase.from("expense_inbox").update({ status: "pending", decided_at: null }).eq("id", inboxId);
    return res;
  }
  const { error: tErr } = await supabase.from("expense_inbox").update({ transaction_id: res.id }).eq("id", inboxId);
  if (tErr) {
    // The expense exists (id = inbox id); the next load/tap finishes the link.
  }
  revalidatePath("/");
  return { ok: true };
}

// the owner's own new category, from the sheet. Same shape as the console's
// addCategory (same shape as a back office would use): a categories row for every dropdown and a
// zeroed budget line, so the back office's budget table shows it too. An existing name is
// reused (or switched back on), never duplicated.
export async function addCategory(
  scope: Scope,
  name: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  await requireOwner();
  const s: Scope = scope === "business" ? "business" : "personal";
  const n = String(name ?? "").replace(/\s+/g, " ").trim();
  if (n.length < 2 || n.length > 40) return { ok: false, error: "שם בין 2 ל-40 תווים" };
  if (!isExpenseCategory(n)) return { ok: false, error: "סיווגי הכנסה נשארים במערכת הכספים" };
  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("categories")
    .select("name_he, is_active")
    .eq("scope", s)
    .eq("name_he", n)
    .maybeSingle();
  if (existing?.is_active) return { ok: true, name: n };
  if (existing) {
    // A name merged into another (fin_category_merges): use what it became, so typing
    // "מזון" never brings the duplicate back.
    const { data: merged } = await supabase
      .from("fin_category_merges")
      .select("into_name")
      .eq("scope", s)
      .eq("from_name", n)
      .is("undone_at", null)
      .order("merged_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (merged?.into_name) return { ok: true, name: merged.into_name as string };
    const { error } = await supabase.from("categories").update({ is_active: true }).eq("scope", s).eq("name_he", n);
    if (error) return { ok: false, error: "לא הצלחתי להוסיף" };
  } else {
    const { error } = await supabase
      .from("categories")
      .insert({ scope: s, name_he: n, is_active: true, sort_order: 900 });
    if (error) return { ok: false, error: "לא הצלחתי להוסיף" };
  }
  // A zeroed budget line so the back office's budget table shows it. Not fatal: the
  // category already works without it.
  const { error: bErr } = await supabase
    .from("budgets")
    .upsert(
      { scope: s, category: n, monthly_limit_agorot: 0, basis: "manual", is_active: true },
      { onConflict: "scope,category", ignoreDuplicates: true },
    );
  if (bErr) console.error("addCategory budget row:", bErr.message);
  revalidatePath("/");
  return { ok: true, name: n };
}

export async function dismissCaptured(inboxId: string): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const { data } = await supabase
    .from("expense_inbox")
    .update({ status: "dismissed", decided_at: new Date().toISOString() })
    .eq("id", inboxId)
    .is("transaction_id", null)
    .in("status", ["pending", "accepted"])
    .select("id");
  if (!data || data.length !== 1) return { ok: false, error: "כבר טופל" };
  revalidatePath("/");
  return { ok: true };
}

// ── Undo for an Apple Pay tap (the toast's "בטל") ───────────────────────────
// Dismiss: the tap goes back to waiting. Accept: the tap goes back to waiting
// first, then its expense (id = the tap's id) is deleted; if that delete
// fails, the tap is set back to accepted, so tap and expense always agree.
// Only if both writes fail is the owner told exactly what to do.
export async function undoDismissCaptured(inboxId: string): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const { data } = await supabase
    .from("expense_inbox")
    .update({ status: "pending", decided_at: null })
    .eq("id", inboxId)
    .eq("status", "dismissed")
    .is("transaction_id", null)
    .select("id");
  if (!data || data.length !== 1) return { ok: false, error: "אי אפשר לבטל" };
  revalidatePath("/");
  return { ok: true };
}

export async function undoAcceptCaptured(inboxId: string): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const phone = await ownPhoneRow(inboxId);
  if (phone?.cpa_package_id) return { ok: false, error: "ההוצאה כבר נשלחה לרו״ח, אי אפשר לבטל" };
  const { data: back } = await supabase
    .from("expense_inbox")
    .update({ status: "pending", transaction_id: null, decided_at: null })
    .eq("id", inboxId)
    .eq("status", "accepted")
    .select("id");
  if (!back || back.length !== 1) return { ok: false, error: "אי אפשר לבטל" };
  if (phone) {
    const { data: gone, error } = await supabase
      .from("transactions")
      .delete()
      .eq("id", phone.id)
      .is("cpa_package_id", null)
      .select("id");
    if (error || (gone ?? []).length !== 1) {
      // Put the tap back the way it was, so the expense and the tap agree.
      const { error: rbErr } = await supabase
        .from("expense_inbox")
        .update({ status: "accepted", transaction_id: phone.id, decided_at: new Date().toISOString() })
        .eq("id", inboxId);
      revalidatePath("/");
      return {
        ok: false,
        error: rbErr
          ? "הביטול נכשל באמצע: התשלום חזר לרשימה וגם ההוצאה עוד רשומה. מחק את ההוצאה מהרשימה ואז סווג את התשלום"
          : "הביטול נכשל, ההוצאה נשארה רשומה כמו קודם",
      };
    }
  }
  revalidatePath("/");
  return { ok: true };
}

// A new capture link. Revokes every older key (the old automation stops), stores
// only the sha256, and returns the plain key once.
export async function createCaptureKey(): Promise<{ ok: true; key: string } | { ok: false; error: string }> {
  await requireOwner();
  const supabase = await createClient();
  const key = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(key).digest("hex");
  const { error: rErr } = await supabase
    .from("expense_capture_keys")
    .update({ revoked_at: new Date().toISOString() })
    .is("revoked_at", null);
  if (rErr) return { ok: false, error: "לא הצלחתי לבטל את הקישור הקודם" };
  const { error } = await supabase.from("expense_capture_keys").insert({ key_hash: hash });
  if (error) return { ok: false, error: "יצירת הקישור נכשלה" };
  revalidatePath("/applepay");
  return { ok: true, key };
}

export async function revokeCaptureKeys(): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const { error } = await supabase
    .from("expense_capture_keys")
    .update({ revoked_at: new Date().toISOString() })
    .is("revoked_at", null);
  if (error) return { ok: false, error: "הניתוק נכשל" };
  revalidatePath("/applepay");
  return { ok: true };
}

// Every write below first proves the row is one this app created.
type OwnRow = PhoneRow & { cpa_package_id: string | null };
async function ownPhoneRow(id: string): Promise<OwnRow | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("transactions")
    .select(
      "id, occurred_at, scope, category, vendor, description, amount_gross, content_fingerprint, duplicate_of, created_at, cpa_package_id",
    )
    .eq("id", id)
    .eq("source", "manual")
    .like("content_fingerprint", `${PHONE_PREFIX}%`)
    .maybeSingle();
  return (data as OwnRow | null) ?? null;
}

export async function linkToCard(phoneId: string, cardId: string): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const phone = await ownPhoneRow(phoneId);
  if (!phone || phone.duplicate_of) return { ok: false, error: "ההוצאה כבר הותאמה" };
  if (phone.cpa_package_id) return { ok: false, error: "ההוצאה כבר נשלחה לרו״ח, מטפלים בה במערכת הכספים" };

  const { data: card } = await supabase
    .from("transactions")
    .select("id, source, occurred_at, vendor, amount_gross, scope, category, cpa_package_id, duplicate_of")
    .eq("id", cardId)
    .in("source", CHARGE_SOURCES as unknown as string[])
    .is("duplicate_of", null)
    .maybeSingle();
  if (!card || !eligible(phone, card as CardRow)) return { ok: false, error: "החיוב לא נמצא" };
  const { count } = await supabase
    .from("transactions")
    .select("id", { count: "exact", head: true })
    .like("content_fingerprint", `${PHONE_PREFIX}%`)
    .eq("duplicate_of", cardId);
  if ((count ?? 0) > 0) return { ok: false, error: "החיוב הזה כבר מותאם להוצאה אחרת" };

  try {
    await linkRows(supabase, phone, card as CardRow);
  } catch {
    return { ok: false, error: "ההתאמה נכשלה, נסה שוב" };
  }
  revalidatePath("/");
  return { ok: true };
}

// "It was not on the card": the entry stays a standalone expense and leaves
// matching for good.
export async function notOnCard(phoneId: string): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const phone = await ownPhoneRow(phoneId);
  if (!phone || phone.duplicate_of) return { ok: false, error: "לא נמצא" };
  if (phone.scope === "business" && (await monthSent(phone.occurred_at))) {
    return { ok: false, error: "החודש הזה כבר נשלח לרו״ח. ההוצאה העסקית הזו נכנסת דרך מערכת הכספים" };
  }
  const { error } = await supabase
    .from("transactions")
    .update({ content_fingerprint: makeFingerprint("other", phone.id), review_status: "confirmed" })
    .eq("id", phone.id);
  if (error) return { ok: false, error: "העדכון נכשל" };
  revalidatePath("/");
  return { ok: true };
}

// Undo a link. The entry counts on its own again and is never auto-linked to a
// card row again (the owner can still pick one by hand).
export async function unlink(phoneId: string): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const phone = await ownPhoneRow(phoneId);
  if (!phone || !phone.duplicate_of) return { ok: false, error: "לא נמצא" };
  const pay = parsePay(phone.content_fingerprint) ?? "card";
  const { error } = await supabase
    .from("transactions")
    .update({
      duplicate_of: null,
      content_fingerprint: `${makeFingerprint(pay, phone.id)}:nolink`,
      review_status: phone.scope === "business" && MATCHABLE.includes(pay) ? "needs_review" : "confirmed",
    })
    .eq("id", phone.id);
  if (error) return { ok: false, error: "הביטול נכשל" };
  revalidatePath("/");
  return { ok: true };
}

// ── Edit an expense reported from the phone ─────────────────────────────────
// Same rules as a new entry (category required and real for the side, no
// future date, a business row never lands in a month already sent). The way
// it was paid is not editable (it is part of how the row is matched).
// A row linked to a card/Bit charge: that charge is the one that counts, so its
// amount, date and side follow the charge and are not editable here; the name,
// note and category are, and a personal category goes onto the charge too, the
// same way the link copied it there in the first place.
export interface EditExpense {
  amount: string;
  vendor: string;
  scope: Scope;
  category: string | null;
  date: string;
  note: string;
}

export async function updateExpense(id: string, input: EditExpense): Promise<Result> {
  await requireOwner();
  const supabase = await createClient();
  const row = await ownPhoneRow(id);
  if (!row) return { ok: false, error: "לא נמצא" };
  if (row.cpa_package_id) return { ok: false, error: "ההוצאה כבר נשלחה לרו״ח, מטפלים בה במערכת הכספים" };

  const vendor = input.vendor.trim().slice(0, 120);
  if (!vendor) return { ok: false, error: "חסר על מה ההוצאה" };
  if (input.scope !== "personal" && input.scope !== "business") return { ok: false, error: "חסר אישי או עסקי" };
  if (!input.category) return { ok: false, error: "חסר סיווג" };
  const note = input.note.trim().slice(0, 300) || null;
  const pay = parsePay(row.content_fingerprint) ?? "other";

  if (row.duplicate_of) {
    const amount = shekelsToAgorot(input.amount);
    if (amount !== row.amount_gross || input.date !== row.occurred_at || input.scope !== row.scope) {
      return { ok: false, error: "ההוצאה מותאמת לחיוב בכרטיס, אז הסכום, התאריך והצד הם של החיוב. אם זה לא החיוב הנכון, לבטל את ההתאמה בשורה של ההוצאה" };
    }
    const { data: cat } = await supabase
      .from("categories")
      .select("name_he")
      .eq("scope", row.scope)
      .eq("name_he", input.category)
      .eq("is_active", true)
      .maybeSingle();
    if (!cat || !isExpenseCategory(cat.name_he)) return { ok: false, error: "הקטגוריה לא קיימת" };
    const { data: card } = await supabase
      .from("transactions")
      .select("id, scope, category, description, cpa_package_id")
      .eq("id", row.duplicate_of)
      .maybeSingle();
    const catChanged = cat.name_he !== row.category;
    // The counted row is the charge, so a category change must land there too;
    // when it cannot, say so instead of changing only the phone copy.
    if (catChanged && (row.scope === "business" || !card || card.scope !== "personal" || card.cpa_package_id)) {
      return {
        ok: false,
        error:
          row.scope === "business" || card?.scope === "business"
            ? "את הסיווג של הוצאה עסקית מותאמת מתקנים במערכת הכספים (שם נקבע גם האחוז המוכר)"
            : "החיוב בכרטיס כבר נשלח לרו״ח, אז את הסיווג שלו מתקנים במערכת הכספים",
      };
    }
    const { error } = await supabase
      .from("transactions")
      .update({ vendor, description: note, category: cat.name_he })
      .eq("id", id)
      .eq("duplicate_of", row.duplicate_of);
    if (error) return { ok: false, error: "השמירה נכשלה, נסה שוב" };
    // The charge: its category, and the "מהטלפון: <name>" note the link put on it.
    if (card && !card.cpa_package_id) {
      const cardPatch: Record<string, unknown> = {};
      if (catChanged) cardPatch.category = cat.name_he;
      const oldNote = row.vendor ? `מהטלפון: ${row.vendor}` : null;
      const desc = (card.description as string | null) ?? "";
      if (oldNote && vendor !== row.vendor && desc.includes(oldNote)) {
        cardPatch.description = desc.replace(oldNote, `מהטלפון: ${vendor}`);
      }
      if (Object.keys(cardPatch).length) {
        const { error: cErr } = await supabase
          .from("transactions")
          .update(cardPatch)
          .eq("id", card.id as string)
          .is("cpa_package_id", null);
        if (cErr) return { ok: false, error: "נשמר בטלפון, אבל החיוב בכרטיס לא עודכן. נסה שוב" };
      }
    }
    revalidatePath("/");
    return { ok: true };
  }

  const amount = shekelsToAgorot(input.amount);
  if (amount === null || amount <= 0 || amount >= 100_000_000) return { ok: false, error: "הסכום לא תקין" };
  const today = todayIL();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date > today) return { ok: false, error: "התאריך לא תקין" };
  // Same 60-day window as a new entry, unless the date is unchanged.
  if (input.date !== row.occurred_at && input.date < shiftDate(today, -60)) {
    return { ok: false, error: "אפשר לשנות תאריך עד 60 יום אחורה" };
  }
  // Neither out of nor into a month already sent to the accountant.
  if (row.scope === "business" && (await monthSent(row.occurred_at))) {
    return { ok: false, error: "החודש הזה כבר נשלח לרו״ח. את ההוצאה העסקית הזו מתקנים במערכת הכספים" };
  }
  if (input.scope === "business" && (await monthSent(input.date))) {
    return { ok: false, error: "החודש הזה כבר נשלח לרו״ח. הוצאה עסקית אליו נכנסת דרך מערכת הכספים" };
  }
  const { data: cat } = await supabase
    .from("categories")
    .select("name_he, default_recognized_pct")
    .eq("scope", input.scope)
    .eq("name_he", input.category)
    .eq("is_active", true)
    .maybeSingle();
  if (!cat || !isExpenseCategory(cat.name_he)) return { ok: false, error: "הקטגוריה לא קיימת" };

  // Review state changes only with the side: the same side keeps whatever the
  // console decided; a move to business waits for its charge like a new entry.
  const patch: Record<string, unknown> = {};
  if (input.scope !== row.scope) {
    patch.review_status = input.scope === "business" && MATCHABLE.includes(pay) ? "needs_review" : "confirmed";
  }
  // The recognized share is re-seeded only when the side or category changes,
  // so a share set by hand in the console survives a note or amount fix.
  if (input.scope !== row.scope || cat.name_he !== row.category) {
    patch.recognized_pct = input.scope === "business" ? (cat.default_recognized_pct ?? null) : null;
  }
  // Business-only fields go when the row turns personal (DB CHECK).
  if (input.scope === "personal") patch.allocation_number = null;
  const { data: done, error } = await supabase
    .from("transactions")
    .update({
      ...patch,
      occurred_at: input.date,
      scope: input.scope,
      category: cat.name_he,
      vendor,
      description: note,
      amount_gross: amount,
      vat_amount: 0,
    })
    .eq("id", id)
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .select("id");
  if (error) return { ok: false, error: "השמירה נכשלה, נסה שוב" };
  if (!done || done.length !== 1) return { ok: false, error: "ההוצאה השתנתה בינתיים, פתח שוב ונסה" };
  revalidatePath("/");
  return { ok: true };
}

// The app's undo for a delete waits before sending it (see removeRow in
// ExpenseApp), so nothing ever has to be rebuilt from a snapshot.
const SNAP_COLS =
  "id, occurred_at, scope, category, vendor, description, amount_gross, vat_amount, recognized_pct, review_status, content_fingerprint, duplicate_of, created_at";
export interface DeletedExpense {
  id: string;
  occurred_at: string;
  scope: Scope;
  category: string | null;
  vendor: string | null;
  description: string | null;
  amount_gross: number;
  vat_amount: number | null;
  recognized_pct: number | null;
  review_status: string;
  content_fingerprint: string;
  duplicate_of: string | null;
  created_at: string;
}

export async function deleteExpense(phoneId: string): Promise<{ ok: true; snap: DeletedExpense } | { ok: false; error: string }> {
  await requireOwner();
  const supabase = await createClient();
  const phone = await ownPhoneRow(phoneId);
  if (!phone) return { ok: false, error: "לא נמצא" };
  if (phone.cpa_package_id) return { ok: false, error: "ההוצאה כבר נשלחה לרו״ח, מטפלים בה במערכת הכספים" };
  const { data: snap } = await supabase.from("transactions").select(SNAP_COLS).eq("id", phone.id).maybeSingle();
  if (!snap) return { ok: false, error: "לא נמצא" };
  const { data: gone, error } = await supabase
    .from("transactions")
    .delete()
    .eq("id", phone.id)
    .is("cpa_package_id", null)
    .select("id");
  if (error || (gone ?? []).length !== 1) return { ok: false, error: "המחיקה נכשלה" };
  revalidatePath("/");
  return { ok: true, snap: snap as DeletedExpense };
}

// ── /sort: file uncategorized personal expenses ─────────────────────────────
// Sets the category on rows that still have none (any source: card import,
// Gmail, phone), personal only, never on a duplicate or a row in a sent
// package. For a merchant (not a transfer) the choice is also remembered in
// vendor_memory, the same table the console's /review teaches, so next month's
// import files that merchant by itself. A vendor the memory already knows as
// business is never flipped to personal from here.
// Undo: uncategorizeRows with the ids and the memory state returned here.

type MemPrev = { vendor: string; existed: boolean; category: string | null } | null;
type SortResult = { ok: true; n: number; mem: MemPrev } | { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The ids from the client, narrowed to rows /sort may touch (never a cash
// remainder row), with what they looked like before.
async function sortableRows(ids: string[]) {
  const clean = [...new Set(ids)].filter((x) => UUID_RE.test(x)).slice(0, 500);
  if (clean.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("transactions")
    .select("id, occurred_at, review_status, content_fingerprint")
    .in("id", clean);
  return (data ?? []).filter((r) => isSortable(r.content_fingerprint as string | null));
}

export async function categorizeRows(ids: string[], category: string, teachVendor: string | null): Promise<SortResult> {
  await requireOwner();
  const clean = (await sortableRows(ids)).map((r) => r.id as string);
  if (clean.length === 0) return { ok: false, error: "אין מה לסווג" };
  const supabase = await createClient();
  const { data: cat } = await supabase
    .from("categories")
    .select("name_he")
    .eq("scope", "personal")
    .eq("name_he", category)
    .eq("is_active", true)
    .maybeSingle();
  if (!cat || !isExpenseCategory(cat.name_he)) return { ok: false, error: "הסיווג לא קיים" };

  const { data: done, error } = await supabase
    .from("transactions")
    .update({ category: cat.name_he })
    .in("id", clean)
    .eq("scope", "personal")
    .eq("direction", "expense")
    .is("category", null)
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .select("id");
  if (error) return { ok: false, error: "השמירה נכשלה, נסה שוב" };

  const mem = (done?.length ?? 0) > 0 ? await teachPersonal(teachVendor, cat.name_he) : null;
  revalidatePath("/sort");
  revalidatePath("/");
  return { ok: true, n: done?.length ?? 0, mem };
}

// Remember a merchant as personal + category, the way the console's /review
// confirm does. Never a transfer, never over a vendor memory knows as business.
// Returns what the memory held before, for undo; null when nothing was written.
async function teachPersonal(vendor: string | null, category: string): Promise<MemPrev> {
  const key = normalizeVendor(vendor);
  if (!key || isTransfer(key)) return null;
  const supabase = await createClient();
  const { data: prev } = await supabase.from("vendor_memory").select("scope, category").eq("vendor", key).maybeSingle();
  if (prev && prev.scope !== "personal") return null;
  const { error } = await supabase.from("vendor_memory").upsert(
    { vendor: key, scope: "personal", category, recognized_pct: null, updated_at: new Date().toISOString() },
    { onConflict: "vendor" },
  );
  // Memory is a help, not the record: the rows are already filed.
  return error ? null : { vendor: key, existed: !!prev, category: (prev?.category as string | null) ?? null };
}

async function forgetPersonal(mem: MemPrev, category: string): Promise<void> {
  if (!mem) return;
  const supabase = await createClient();
  // Only undo the memory if it still holds what this tap wrote.
  if (mem.existed) {
    await supabase
      .from("vendor_memory")
      .update({ category: mem.category, updated_at: new Date().toISOString() })
      .eq("vendor", mem.vendor)
      .eq("scope", "personal")
      .eq("category", category);
  } else {
    await supabase.from("vendor_memory").delete().eq("vendor", mem.vendor).eq("scope", "personal").eq("category", category);
  }
}

export async function uncategorizeRows(ids: string[], category: string, mem: MemPrev): Promise<Result> {
  await requireOwner();
  const clean = [...new Set(ids)].filter((x) => UUID_RE.test(x));
  if (clean.length === 0 || clean.length > 500) return { ok: false, error: "אין מה לבטל" };
  const supabase = await createClient();
  const { error } = await supabase
    .from("transactions")
    .update({ category: null })
    .in("id", clean)
    .eq("scope", "personal")
    .eq("category", category)
    .is("cpa_package_id", null);
  if (error) return { ok: false, error: "הביטול נכשל, נסה שוב" };
  await forgetPersonal(mem, category);
  revalidatePath("/sort");
  revalidatePath("/");
  return { ok: true };
}

// "This one is business": hands the rows to the console's /review, where the
// category and the recognized share are set properly. Nothing is remembered.
// A month already sent to the accountant is refused (a late business row
// would silently miss the package). Returns the rows that were confirmed
// before, so undo puts each one back exactly as it was.
export async function moveToBusiness(
  ids: string[],
): Promise<{ ok: true; n: number; wasConfirmed: string[] } | { ok: false; error: string }> {
  await requireOwner();
  const rows = await sortableRows(ids);
  if (rows.length === 0) return { ok: false, error: "אין מה להעביר" };
  for (const m of new Set(rows.map((r) => (r.occurred_at as string).slice(0, 7)))) {
    if (await monthSent(`${m}-01`)) return { ok: false, error: "חלק מהחודשים כבר נשלחו לרו״ח. את זה מעבירים במערכת הכספים" };
  }
  const supabase = await createClient();
  const { data: done, error } = await supabase
    .from("transactions")
    .update({ scope: "business", review_status: "needs_review", recognized_pct: null })
    .in("id", rows.map((r) => r.id as string))
    .eq("scope", "personal")
    .eq("direction", "expense")
    .is("category", null)
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .select("id");
  if (error) return { ok: false, error: "ההעברה נכשלה, נסה שוב" };
  const moved = new Set((done ?? []).map((r) => r.id as string));
  const wasConfirmed = rows.filter((r) => moved.has(r.id as string) && r.review_status === "confirmed").map((r) => r.id as string);
  revalidatePath("/sort");
  revalidatePath("/");
  return { ok: true, n: moved.size, wasConfirmed };
}

export async function moveBackToPersonal(ids: string[], wasConfirmed: string[]): Promise<Result> {
  await requireOwner();
  const clean = (await sortableRows(ids)).map((r) => r.id as string);
  if (clean.length === 0) return { ok: false, error: "אין מה לבטל" };
  const supabase = await createClient();
  const back = { scope: "personal" };
  const base = () =>
    supabase.from("transactions").update(back).in("id", clean).eq("scope", "business").is("category", null).is("cpa_package_id", null);
  const { error } = await base();
  if (error) return { ok: false, error: "הביטול נכשל, נסה שוב" };
  const conf = wasConfirmed.filter((x) => clean.includes(x));
  if (conf.length) {
    const { error: cErr } = await supabase
      .from("transactions")
      .update({ review_status: "confirmed" })
      .in("id", conf)
      .eq("scope", "personal")
      .is("category", null)
      .is("cpa_package_id", null);
    if (cErr) return { ok: false, error: "הביטול נעשה בחלקו, נסה שוב" };
  }
  revalidatePath("/sort");
  revalidatePath("/");
  return { ok: true };
}

// ── Review on the phone: personal rows the import marked needs_review ───────
// The same move as the console's /review confirm for a personal row: set the
// category, review_status -> confirmed, recognized_pct stays null (personal),
// teach vendor memory. Business rows are not confirmed here (recognized share,
// allocation number and the accountant package live in the console).

type ReviewPrev = { category: string | null; mem: MemPrev };

// For undo: the category the row had before may since have been merged away
// (inactive). It is still a real personal name, so it is put back as it was.
async function isPersonalCategory(name: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("categories")
    .select("name_he")
    .eq("scope", "personal")
    .eq("name_he", name)
    .maybeSingle();
  return !!data && isExpenseCategory(name);
}

async function reviewRow(id: string) {
  if (!UUID_RE.test(id)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("transactions")
    .select("id, vendor, category, scope, direction, review_status, duplicate_of, cpa_package_id, content_fingerprint")
    .eq("id", id)
    .maybeSingle();
  if (!data || !isSortable(data.content_fingerprint as string | null)) return null;
  if (data.scope !== "personal" || data.direction !== "expense" || data.duplicate_of || data.cpa_package_id) return null;
  return data;
}

export async function confirmReview(
  id: string,
  category: string,
): Promise<{ ok: true; prev: ReviewPrev } | { ok: false; error: string }> {
  await requireOwner();
  const row = await reviewRow(id);
  if (!row || row.review_status !== "needs_review") return { ok: false, error: "כבר טופל" };
  const supabase = await createClient();
  const { data: cat } = await supabase
    .from("categories")
    .select("name_he")
    .eq("scope", "personal")
    .eq("name_he", category)
    .eq("is_active", true)
    .maybeSingle();
  if (!cat || !isExpenseCategory(cat.name_he)) return { ok: false, error: "הסיווג לא קיים" };
  const { data: done, error } = await supabase
    .from("transactions")
    .update({ category: cat.name_he, review_status: "confirmed", recognized_pct: null })
    .eq("id", id)
    .eq("scope", "personal")
    .eq("review_status", "needs_review")
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .select("id");
  if (error) return { ok: false, error: "האישור נכשל, נסה שוב" };
  if (!done || done.length !== 1) return { ok: false, error: "כבר טופל" };
  const mem = await teachPersonal(row.vendor as string | null, cat.name_he);
  revalidatePath("/");
  revalidatePath("/sort");
  return { ok: true, prev: { category: (row.category as string | null) ?? null, mem } };
}

export async function undoConfirmReview(id: string, category: string, prev: ReviewPrev): Promise<Result> {
  await requireOwner();
  const row = await reviewRow(id);
  if (!row) return { ok: false, error: "אין מה לבטל" };
  const supabase = await createClient();
  const prevCat = prev.category === null || (await isPersonalCategory(prev.category)) ? prev.category : null;
  const { data: back, error } = await supabase
    .from("transactions")
    .update({ category: prevCat, review_status: "needs_review" })
    .eq("id", id)
    .eq("scope", "personal")
    .eq("category", category)
    .eq("review_status", "confirmed")
    .is("cpa_package_id", null)
    .select("id");
  if (error) return { ok: false, error: "הביטול נכשל, נסה שוב" };
  if (!back || back.length !== 1) return { ok: false, error: "לא בוטל: השורה השתנתה בינתיים, אפשר לתקן במערכת הכספים" };
  // Keep the memory if another row of this merchant (same normalized key the
  // memory uses) still carries that category, or if the check itself failed.
  if (prev.mem) {
    const { data: same, error: sErr } = await supabase
      .from("transactions")
      .select("id, vendor")
      .eq("scope", "personal")
      .eq("category", category)
      .neq("id", id)
      .limit(5000);
    const key = normalizeVendor(row.vendor as string | null);
    const stillUsed = (same ?? []).some((t) => normalizeVendor(t.vendor as string | null) === key);
    if (!sErr && !stillUsed) await forgetPersonal(prev.mem, category);
  }
  revalidatePath("/");
  revalidatePath("/sort");
  return { ok: true };
}

// "This one is business" from the review list: it stays needs_review and goes
// to the console, without a personal category (the business list differs).
export async function reviewToBusiness(
  id: string,
): Promise<{ ok: true; prevCategory: string | null } | { ok: false; error: string }> {
  await requireOwner();
  const row = await reviewRow(id);
  if (!row || row.review_status !== "needs_review") return { ok: false, error: "כבר טופל" };
  const supabase = await createClient();
  const { data: dt } = await supabase.from("transactions").select("occurred_at").eq("id", id).maybeSingle();
  if (dt && (await monthSent(dt.occurred_at as string))) return { ok: false, error: "החודש הזה כבר נשלח לרו״ח. את זה מעבירים במערכת הכספים" };
  const { data: done, error } = await supabase
    .from("transactions")
    .update({ scope: "business", category: null, recognized_pct: null })
    .eq("id", id)
    .eq("scope", "personal")
    .eq("review_status", "needs_review")
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .select("id");
  if (error || !done || done.length !== 1) return { ok: false, error: "ההעברה נכשלה, נסה שוב" };
  revalidatePath("/");
  return { ok: true, prevCategory: (row.category as string | null) ?? null };
}

export async function undoReviewToBusiness(id: string, prevCategory: string | null): Promise<Result> {
  await requireOwner();
  if (!UUID_RE.test(id)) return { ok: false, error: "אין מה לבטל" };
  if (prevCategory !== null && !(await isPersonalCategory(prevCategory))) prevCategory = null;
  const supabase = await createClient();
  const { data: back, error } = await supabase
    .from("transactions")
    .update({ scope: "personal", category: prevCategory })
    .eq("id", id)
    .eq("scope", "business")
    .eq("review_status", "needs_review")
    .is("category", null)
    .is("duplicate_of", null)
    .is("cpa_package_id", null)
    .select("id");
  if (error) return { ok: false, error: "הביטול נכשל, נסה שוב" };
  if (!back || back.length !== 1) return { ok: false, error: "לא בוטל: השורה השתנתה בינתיים, אפשר לתקן במערכת הכספים" };
  revalidatePath("/");
  return { ok: true };
}
