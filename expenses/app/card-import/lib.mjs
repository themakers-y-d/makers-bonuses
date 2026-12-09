// card-import/lib.mjs — the pure part: scraper lines in, transaction rows out.
// No database and no network of its own: loadBoiRates only uses the fetcher
// it is handed, applyFxCorrections only the database client it is handed, and
// fxStatePaths only names files (import.mjs / connect.mjs read and write them),
// so test.mjs runs it all on made-up lines, a fake bank rate and a fake database.
//
// The rules are the ones that run every morning in the system this kit came
// from (an Isracard importer plus the back office that turned its lines into
// rows). Each rule below says why it exists; most of them are a bug that
// happened once.
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// The same function as normalizeVendor in src/lib/sort.ts. vendor_memory is
// keyed by it, so it has to stay byte-identical.
// A reference code the card company glues to some merchants, different every
// month ("SPOTIFY P11A22B33C", then "SPOTIFY P44D55E66F"): a Latin word of 6 or
// more characters with letters and at least two digits, never the first word.
// Dropped, so the merchant is one place for memory, sorting and fixed charges.
// The first word is the merchant itself ("1PASSWORD COM" stays whole, so two
// shops never collapse into "com"). Hebrew words never match.
const REF_CODE = /^(?=(?:[a-z]*\d){2})(?=[a-z0-9]*[a-z])[a-z0-9]{6,}$/;
export function normalizeVendor(v) {
  const plain = plainVendor(v);
  return plain.split(" ").filter((w, i) => i === 0 || !REF_CODE.test(w)).join(" ");
}
// The fingerprint keeps the code: changing it would mint a second row for
// every charge already in the database.
function plainVendor(v) {
  return String(v ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

// The scraper parses a statement day as local midnight and returns it with
// toISOString(), so "21.11" comes back as "2026-11-20T22:00:00.000Z".
// Cutting that string at 10 characters books the charge a day early.
// The date is read in Israel time instead, whatever zone the Mac is in.
const IL_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit", day: "2-digit",
});
export function israelDate(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return IL_DAY.format(d); // en-CA formats as YYYY-MM-DD
}

// Shekels (a number or a string like "1,234.50") to integer agorot.
// An amount that does not parse is an error, never a zero.
export function toAgorot(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(String(value).replace(/[₪,\s]/g, ""));
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

export function last4(accountNumber) {
  return String(accountNumber ?? "").replace(/\D/g, "").slice(-4) || "????";
}

// Stable over what a posted line really is: which card, which day, how much,
// from whom. Memo and installment text are left out on purpose: the card
// company rewords them between fetches, which would mint a second row.
// Two identical charges on the same day get |2, |3: the first keeps the plain
// key, so a re-fetch of a day with one charge finds the same row.
export function fingerprint(cardLabel, occurredAt, agorot, vendor, index = 1) {
  const key = [plainVendor(cardLabel), occurredAt, String(agorot), plainVendor(vendor)].join("|");
  return "card:" + createHash("sha256").update(index > 1 ? `${key}|${index}` : key).digest("hex");
}

// ── Foreign billing: the card's number is not always shekels ────────────────
// The scraper returns chargedAmount IN chargedCurrency. Isracard (and Amex, the
// same code) bills many foreign purchases in the foreign currency itself, so a
// line can be chargedAmount -100, chargedCurrency "USD": that is $100, not ₪100.
// Booking it as ₪100 puts the charge at about a third of what it cost. Such a
// line is turned into shekels at the Bank of Israel representative rate
// (שער יציג) of the purchase day, the rate Green Invoice uses. A day with no
// publication (weekend, holiday) takes the last rate before it, but only once a
// later publication proves the day had none: a line whose rate may still come
// (bought today) waits for tomorrow's run, so it is never booked at two rates.
// A wait has a ceiling: more than 3 publication days (Mon–Fri) with still no
// rate on or after the day means the bank's series is stale or broken, and the
// line counts as a failure, not a wait.
// No rate, no booking: the line is skipped, counted and listed. Never the
// foreign number as shekels, never a default rate.
export const BOI_BASE = "https://edge.boi.org.il/FusionEdgeServer/sdmx/v2/data/dataflow/BOI.STATISTICS/EXR/1.0";
const MAX_RATE_GAP_DAYS = 7; // a holiday plus a weekend; wider means the series is broken
export const MAX_WAIT_BUSINESS_DAYS = 3;
// 'ש"ח' is the scraper library's own shekel word.
const CURRENCY_SIGNS = { "₪": "ILS", NIS: "ILS", ILS: "ILS", 'ש"ח': "ILS", "$": "USD", "€": "EUR", "£": "GBP" };

// '' / null → null, ₪ / NIS → ILS, $ € £ → their code, a 3-letter code as is, anything else 'INVALID'.
export function normalizeCurrency(v) {
  const s = String(v ?? "").trim();
  if (s === "") return null;
  const up = s.toUpperCase();
  if (CURRENCY_SIGNS[up]) return CURRENCY_SIGNS[up];
  if (CURRENCY_SIGNS[s]) return CURRENCY_SIGNS[s];
  return /^[A-Z]{3}$/.test(up) ? up : "INVALID";
}
function shiftDay(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// Mon–Fri days after `from` up to and including `to` (the bank publishes Mon–Fri).
export function businessDaysAfter(from, to) {
  let n = 0;
  for (let d = shiftDay(from, 1); d <= to; d = shiftDay(d, 1)) {
    const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) n += 1;
  }
  return n;
}

// The bank's CSV to [{ date, rate, num, scale }], sorted. rate = shekels per ONE
// unit: a series with UNIT_MULT 2 (yen, quoted per 100) is divided by 100.
// num/scale keep the rate exact. A CSV without the columns throws.
export function parseBoiCsv(csv) {
  const lines = String(csv ?? "").trim().split(/\r?\n/).filter((l) => l.trim() !== "");
  if (!lines.length) throw new Error("empty answer from the Bank of Israel");
  const head = lines[0].split(",").map((h) => h.trim());
  const iDate = head.indexOf("TIME_PERIOD");
  const iVal = head.indexOf("OBS_VALUE");
  const iMult = head.indexOf("UNIT_MULT");
  if (iDate < 0 || iVal < 0) throw new Error("the Bank of Israel answer has no TIME_PERIOD / OBS_VALUE column");
  const out = [];
  for (const line of lines.slice(1)) {
    const c = line.split(",");
    const date = String(c[iDate] ?? "").trim();
    const m = /^(\d+)(?:\.(\d+))?$/.exec(String(c[iVal] ?? "").trim());
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !m) continue;
    const num = BigInt(m[1] + (m[2] ?? ""));
    if (num <= 0n) continue;
    const multRaw = iMult >= 0 ? String(c[iMult] ?? "").trim() || "0" : "0";
    if (!/^\d+$/.test(multRaw)) throw new Error(`unreadable UNIT_MULT "${multRaw}"`);
    const scale = (m[2] ?? "").length + Number(multRaw);
    out.push({ date, rate: Number(num) / 10 ** scale, num, scale });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// The rate in force on a day. { ok: true, rate } or { ok: false, reason }:
// 'not_yet_published' (normal, the next run books it), 'no_rate', 'gap_too_wide'.
export function rateOn(series, date) {
  let hit = null;
  let later = false;
  for (const r of series ?? []) {
    if (r.date <= date) hit = r;
    else { later = true; break; }
  }
  if (hit && hit.date === date) return { ok: true, rate: hit };
  if (!later) return { ok: false, reason: "not_yet_published" };
  if (!hit) return { ok: false, reason: "no_rate" };
  const gap = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${hit.date}T00:00:00Z`)) / 86400000);
  if (gap > MAX_RATE_GAP_DAYS) return { ok: false, reason: "gap_too_wide" };
  return { ok: true, rate: hit };
}

// Signed foreign cents × rate → signed shekel agorot, exact, half away from zero.
export function convertAgorot(foreignAgorot, rate) {
  const sign = foreignAgorot < 0 ? -1 : 1;
  const prod = BigInt(Math.abs(foreignAgorot)) * rate.num;
  const div = 10n ** BigInt(rate.scale);
  const q = prod / div;
  return sign * Number(prod % div * 2n >= div ? q + 1n : q);
}

// Which foreign billing currencies the charges need, and for which days.
// Only lines deriveRows would book (posted, negative, dated).
// { withPurchase: true } adds the PURCHASE currencies, for the plausibility check (checkPlausible).
export function rateNeeds(accounts, { withPurchase = false } = {}) {
  const needs = new Map();
  const want = (cur, date) => {
    if (!cur || cur === "ILS" || cur === "INVALID") return;
    const n = needs.get(cur);
    if (!n) needs.set(cur, { from: date, to: date });
    else { if (date < n.from) n.from = date; if (date > n.to) n.to = date; }
  };
  for (const a of accounts ?? []) {
    for (const t of a.txns ?? []) {
      if (String(t.status ?? "completed").toLowerCase() !== "completed") continue;
      const signed = toAgorot(t.chargedAmount);
      if (signed === null || signed >= 0) continue;
      const date = israelDate(t.date) ?? israelDate(t.processedDate);
      if (!date) continue;
      want(normalizeCurrency(t.chargedCurrency), date);
      if (withPurchase) want(normalizeCurrency(t.originalCurrency), date); // installments too: checked against their share
    }
  }
  return needs;
}

// One request per currency for the whole window. Map currency → { series } or
// { error }. Never throws and never invents a rate. fetcher = fetch, or a fake in test.mjs.
export async function loadBoiRates(needs, fetcher, { timeoutMs = 20000 } = {}) {
  const out = new Map();
  for (const [cur, { from, to }] of needs) {
    const url = `${BOI_BASE}/RER_${cur}_ILS?startperiod=${shiftDay(from, -10)}&endperiod=${shiftDay(to, 10)}&format=csv`;
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) { out.set(cur, { error: `HTTP ${res.status}` }); continue; }
      const series = parseBoiCsv(await res.text());
      out.set(cur, series.length ? { series } : { error: "no rates in the answer" });
    } catch (e) {
      out.set(cur, { error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

// The amount to book for one charge, in signed shekel agorot.
// { ok: true, agorot, fx } (fx null on a shekel line) or { ok: false, reason, detail }.
// today: 'YYYY-MM-DD' in Israel (israelDate(new Date()) by default; tests pass a day).
export function bookedAgorot(t, signed, date, rates, today = israelDate(new Date())) {
  const cur = normalizeCurrency(t.chargedCurrency);
  if (cur === null || cur === "ILS") return { ok: true, agorot: signed, fx: null };
  if (cur === "INVALID") return { ok: false, reason: "unknown_currency", detail: `chargedCurrency "${t.chargedCurrency}"` };
  const entry = rates?.get(cur);
  if (!entry || entry.error) return { ok: false, reason: "fx_unavailable", detail: `${cur}: ${entry?.error ?? "rate not loaded"}` };
  const r = rateOn(entry.series, date);
  if (!r.ok && r.reason === "not_yet_published") {
    const waited = businessDaysAfter(date, today);
    const last = entry.series[entry.series.length - 1]?.date ?? "none";
    if (waited > MAX_WAIT_BUSINESS_DAYS) return { ok: false, reason: "fx_stale", detail: `${cur} on ${date}: no bank rate on or after it ${waited} publication days later (last published ${last})` };
    return { ok: false, reason: "fx_not_yet_published", detail: `${cur} on ${date}: waiting (${waited} publication days)` };
  }
  if (!r.ok) return { ok: false, reason: r.reason === "gap_too_wide" ? "fx_gap" : "fx_unavailable", detail: `${cur} on ${date}: ${r.reason}` };
  return { ok: true, agorot: convertAgorot(signed, r.rate), fx: { currency: cur, foreignAgorot: signed, rate: r.rate.rate, date: r.rate.date } };
}

// "שער יציג 3.005 (11.08.2026)", with the billing currency named when it is not the purchase one.
export function fxNote(fx, purchaseCurrency) {
  const [y, m, d] = fx.date.split("-");
  return `שער יציג ${fx.currency === purchaseCurrency ? "" : `${fx.currency} `}${fx.rate} (${d}.${m}.${y})`;
}

// ── Plausibility: the booked shekels against the PURCHASE currency ──────────
// Whatever is booked must be close to the original amount × the Bank of Israel
// rate of the original currency. The card's own conversion runs 0-5% off the
// bank's rate (its fee); a foreign number booked as shekels is 65-70% off. 15%
// catches that and lets a real charge through. An installment line is checked
// against its share: the original divided by the number of installments.
// A check that cannot run is NEVER a pass on the line the old bug lives on: a
// foreign purchase whose billing currency is missing or ILS (nothing was
// converted, so the figure is the card site's own). deriveRows holds it as
// fx_unverified (no bank rate for its currency, one the bank does not publish, no
// original amount, an unreadable currency); one whose day's rate is not out yet
// waits, then turns fx_unverified after 3 publication days. Only the owner's
// "book" ack, with the amount on the statement, writes it. On a line converted
// here at the bank rate of its billing currency, a check that cannot run is
// listed (deriveRows plausibilitySkipped), not held.
export const MAX_PLAUSIBLE_DEVIATION = 0.15;
// The note on a row written or corrected at the owner's statement amount (a "book" ack).
export const MANUAL_NOTE = "סכום לפי דף החיוב, אושר ידנית";
// The held charges a "book" ack may write (any other reason takes only "skip").
const BOOKABLE_LINE = new Set(["fx_implausible", "fx_unverified"]);

// What the purchase is worth in shekels at the bank rate of its own currency on its day:
// { ok: true, agorot (unsigned), rate, currency, original } or { ok: false, cause, detail }.
// cause: 'shekel_purchase' (nothing to check), 'no_original', 'invalid_currency', 'no_rate',
// 'not_yet_published'. For an installment the expectation is its share (original / total).
export function expectedShekelAgorot(t, date, rates) {
  const cur = normalizeCurrency(t?.originalCurrency);
  if (!cur || cur === "ILS") return { ok: false, cause: "shekel_purchase", detail: null };
  if (cur === "INVALID") return { ok: false, cause: "invalid_currency", detail: `unreadable purchase currency "${t?.originalCurrency}"` };
  // An installment is one part of the purchase: its share is the original / the number of parts.
  const total = t?.installments ? Number(t.installments.total) : 1;
  const parts = Number.isInteger(total) && total > 1 ? total : 1;
  const part = parts > 1 ? `installment ${t.installments.number ?? "?"}/${parts}` : "";
  const pre = part ? `${part}: ` : "";
  const orig = toAgorot(t?.originalAmount);
  if (!orig) return { ok: false, cause: "no_original", detail: `${part ? `${part} of ` : ""}a ${cur} purchase with no original amount` };
  const entry = rates?.get(cur);
  if (!entry || entry.error) return { ok: false, cause: "no_rate", detail: `${pre}no bank rate for the purchase currency ${cur} (${entry?.error ?? "not loaded"})` };
  const r = rateOn(entry.series, date);
  if (!r.ok) return { ok: false, cause: r.reason === "not_yet_published" ? "not_yet_published" : "no_rate", detail: `${pre}no bank ${cur} rate for ${date} (${r.reason})` };
  const share = Math.abs(orig) / parts;
  return {
    ok: true, agorot: share * r.rate.rate, rate: r.rate, currency: cur, original: Math.abs(orig) / 100, parts,
    label: parts > 1 ? `${part} (${Math.round(share) / 100} ${cur} of ${Math.abs(orig) / 100} ${cur})` : `${Math.abs(orig) / 100} ${cur}`,
  };
}
// { ok: true, checked: true, deviation } · { ok: false, reason: 'fx_implausible', detail } ·
// { ok: true, checked: false, cause, skipped } (skipped null only for a shekel purchase).
export function checkPlausible(t, date, ilsAgorot, rates) {
  const e = expectedShekelAgorot(t, date, rates);
  if (!e.ok) return { ok: true, checked: false, cause: e.cause, skipped: e.detail };
  const deviation = Math.abs(ilsAgorot) / e.agorot - 1;
  if (Math.abs(deviation) > MAX_PLAUSIBLE_DEVIATION) {
    const what = `₪${(Math.abs(ilsAgorot) / 100).toFixed(2)} for ${e.label}, which is ₪${(e.agorot / 100).toFixed(2)} at the bank rate ${e.rate.rate} (${(deviation * 100).toFixed(1)}%)`;
    // An installment far from its share cannot be proven either way (an uneven split, or the
    // part reported as the original): unverified, held.
    if (e.parts > 1) return { ok: false, reason: "fx_unverified", detail: `${what}: the installment amount cannot be proven. Only a "book" ack with the statement amount writes it.` };
    return { ok: false, reason: "fx_implausible", detail: `${what}: the billing currency "${t?.chargedCurrency ?? "missing"}" looks wrong` };
  }
  return { ok: true, checked: true, deviation, skipped: null };
}
// The owner's "book" amount against the purchase: { ok: true } within 15%, { ok: false, detail }
// further off (refused unless the ack carries override_reason), { ok: true, unchecked } with no rate.
export function checkAckAmount(t, date, amountAgorot, rates) {
  const e = expectedShekelAgorot(t, date, rates);
  if (!e.ok) return { ok: true, unchecked: e.detail ?? "a shekel purchase: nothing to compare the amount with" };
  const deviation = Math.abs(amountAgorot) / e.agorot - 1;
  if (Math.abs(deviation) > MAX_PLAUSIBLE_DEVIATION) {
    return { ok: false, detail: `the ack writes ₪${(Math.abs(amountAgorot) / 100).toFixed(2)} for ${e.label}, which is ₪${(e.agorot / 100).toFixed(2)} at the bank rate ${e.rate.rate} (${(deviation * 100).toFixed(1)}%)` };
  }
  return { ok: true, deviation };
}

// ── No foreign charge is lost silently: the pending file ────────────────────
// A charge that is not written (no usable bank rate, an implausible or unverifiable
// amount, or a charge the app may already hold twice), and an older row the history
// pass could not correct by itself, is kept in a file next to the other state of
// this computer and re-checked on EVERY run, also after it left the fetch window.
// The run stays red while anything in it fails. An entry leaves the file only when
// it is written or corrected, when the row is gone or fine again, or when the owner
// acknowledges it in fx-ack.json, the same folder, with an explicit action:
//   [{ "card_txn_id": "isracard-1111:123456789", "action": "skip", "reason": "a refund I checked" },
//    { "card_txn_id": "isracard-1111:900000001", "action": "book", "amount_shekel": 50,
//      "reason": "₪50 on the statement" },
//    { "key": "row:5f0c2d4e-…", "action": "skip", "reason": "the accountant has it" }]
// "skip": never write it (an older row: leave it as it is). "book": only for a charge
// held as fx_implausible or fx_unverified, and for an older row listed as fx_unproven,
// fx_near_one or fx_third_currency: written (or corrected) at amount_shekel, the
// figure on the statement, with the note MANUAL_NOTE. That amount is checked against
// the purchase at the bank rate; more than 15% off is refused (red) unless the ack
// also has "override_reason". Written without a rate to check it, it is said in the
// run's amber notes. Any other "book" is refused and stays red.
// A charge without a transaction number is acked by the "key" the run prints; an
// older row by "row:<its id>". A file with one bad entry is not used at all (red),
// and the importer never rewrites it.
// A charge waiting for its day's rate is kept but does not red the run until it turns
// fx_stale / fx_unverified. A row locked in a package already SENT to the accountant
// is listed once (that run is red), kept as "locked" without redding later runs, and
// leaves with a "skip" ack. Never inside a vault or the code folder: it holds merchant names.
export function fxStatePaths(id) {
  const HOME = process.env.HOME || process.env.USERPROFILE || ".";
  const dir = process.platform === "win32"
    ? join(process.env.LOCALAPPDATA || join(HOME, "AppData", "Local"), "hotzaot")
    : join(HOME, "Library", "Application Support", "hotzaot");
  return {
    dir, pending: join(dir, `fx-pending-${id}.json`), ack: join(dir, "fx-ack.json"), undone: join(dir, "fx-undone.json"),
    awaiting: join(dir, `fx-history-awaiting-${id}.json`), attention: join(dir, "fx-attention.json"),
    decided: join(dir, "fx-decided-rows.json"),
  };
}
// fx-decided-rows.json: rows the owner decided on through the key of their CHARGE (its transaction
// number, or the "nokey:" key of one without), recorded by the importer the run the charge settled,
// with the exact row it matched: { version: 1, rows: { <row id>: { action, ack_key, why, date } } }.
// The history pass honours only "row:<id>" acks and this file, so a decision follows its one row after
// the charge left the fetch window, and never reaches a sibling row (the parts of an installment share
// a transaction number). The importer adds to it and never removes; fx-ack.json is never rewritten.
export function parseDecided(text) {
  if (text === null || text === undefined || String(text).trim() === "") return { rows: {}, map: new Map() };
  try {
    const o = JSON.parse(text);
    if (!o || o.version !== 1 || typeof o.rows !== "object" || Array.isArray(o.rows)) return { error: "not a {version: 1, rows: {…}} object" };
    return { rows: o.rows, map: new Map(Object.entries(o.rows)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
export function mergeDecided(rows, decided) {
  const out = { ...(rows ?? {}) };
  for (const d of decided ?? []) if (!out[d.row_id]) out[d.row_id] = { action: d.action, ack_key: d.ack_key, why: d.why, date: d.date };
  return { version: 1, rows: out };
}
// fx-history-awaiting-<id>.json: the in-place corrections a --post run found and did NOT make, with
// the list's code. A morning never rewrites a row already in the app: it lists them here, and the
// run stays red until the owner said yes and a run with --fix-history --approve <code> made them, or
// he said no to a row with a "skip" ack. The importer rewrites this file on every --post run; it is
// the record of the list, the approval is the code.
export function parseAwaiting(text) {
  if (text === null || text === undefined || String(text).trim() === "") return { approved: new Set(), rows: [] };
  try {
    const o = JSON.parse(text);
    if (!o || o.version !== 1 || !Array.isArray(o.rows)) return { error: "not a {version: 1, rows: [...]} object", approved: new Set(), rows: [] };
    return { approved: new Set(o.rows.map((r) => r?.approval).filter(Boolean)), rows: o.rows };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e), approved: new Set(), rows: [] };
  }
}
export const awaitingFile = (provider, awaiting, nowIso, code = null) => ({ version: 1, updated: nowIso, provider, code, rows: awaiting });
// The approval code of a would-correct list: a short hash of exactly which rows change, from which
// amount to which. The listing prints it; --fix-history --approve <code> corrects only when the list
// at that moment has the same code, so a list that changed since the owner saw it is never applied.
export function correctionsCode(approvals) {
  if (!approvals?.length) return null;
  return createHash("sha256").update([...approvals].sort().join("\n")).digest("hex").slice(0, 8);
}
// fx-attention.json: what waits for the owner, one entry per connection, for the agent's health
// check (CONNECT.md): charges and rows that wait for his decision, the oldest of them, those
// waiting for a bank rate (no decision needed), rows locked in a package sent to the accountant,
// and in-place corrections waiting for his yes. Written on every --post run, also when all are 0.
export function attentionEntry(pendingLines, historyAwaiting, nowIso) {
  const all = Object.values(pendingLines ?? {});
  const red = redPending(pendingLines);
  const days = red.map((e) => e.occurred_at).filter(Boolean).sort();
  return {
    updated: nowIso, decisions: red.length, oldest: days[0] ?? null,
    waiting_rate: all.filter((e) => e.state === "waiting").length, locked: all.filter((e) => e.state === "locked").length,
    history_awaiting: historyAwaiting,
  };
}
export function mergeAttention(text, provider, entry) {
  let o = null;
  try { o = text ? JSON.parse(text) : null; } catch { o = null; }
  const connections = o && typeof o.connections === "object" && !Array.isArray(o.connections) ? o.connections : {};
  return { version: 1, connections: { ...connections, [provider]: entry } };
}
// The key of one line: its card_txn_id as deriveRows writes it, else what it visibly is.
// occurrence: the second and later identical charges without a number on the same day get #2, #3
// (the first keeps the plain key, so an earlier pending entry still matches).
// An installment line adds its part, "#p2/6": the parts of one purchase share a number, and a skip or
// book must reach exactly one part. A line without installments keeps exactly its earlier key.
export function installmentPart(t) {
  const total = Number(t?.installments?.total);
  const n = t?.installments?.number;
  return Number.isInteger(total) && total > 1 && n !== undefined && n !== null && String(n).trim() !== "" ? `#p${String(n).trim()}/${total}` : "";
}
export function lineKey(label, t, date, occurrence = 1) {
  const id = t?.identifier;
  const part = installmentPart(t);
  if (id !== undefined && id !== null && String(id).trim() !== "") return `${label}:${String(id).trim()}${part}`;
  const base = `nokey:${label}|${date}|${String(t?.description ?? "").trim()}|${t?.chargedAmount}|${t?.chargedCurrency ?? ""}${part}`;
  return occurrence > 1 ? `${base}#${occurrence}` : base;
}
// The card_txn_id a line key stands for (null for a line without a number, or an older row).
export const txnIdOfKey = (key) => {
  const k = String(key ?? "");
  return !k || k.startsWith("nokey:") || k.startsWith("row:") ? null : k.replace(/#p[^#]*$/, "");
};
// The keys of one account's lines, in order. A line put back from the pending file keeps its own key.
export function accountKeys(label, txns) {
  const count = new Map();
  return (txns ?? []).map((t) => {
    if (t?._key) return t._key;
    const date = israelDate(t?.date) ?? israelDate(t?.processedDate);
    const base = lineKey(label, t, date);
    if (!base.startsWith("nokey:")) return base;
    const n = (count.get(base) ?? 0) + 1;
    count.set(base, n);
    return lineKey(label, t, date, n);
  });
}
export function parsePending(text) {
  if (text === null || text === undefined || String(text).trim() === "") return { lines: {} };
  try {
    const o = JSON.parse(text);
    if (!o || typeof o !== "object" || !o.lines || typeof o.lines !== "object" || Array.isArray(o.lines)) return { error: "not a {version, lines:{…}} object" };
    // An installment line written before its key carried the part: the same entry under its key now.
    const lines = {};
    for (const [key, e] of Object.entries(o.lines)) {
      const part = key.startsWith("row:") || key.includes("#p") ? "" : installmentPart(e?.line);
      const m = key.startsWith("nokey:") ? key.match(/^(.*?)(#\d+)?$/) : [key, key, ""];
      const k = part ? `${m[1]}${part}${m[2] ?? ""}` : key;
      lines[k] = part ? { ...e, key: k } : e;
    }
    return { lines };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
// → { byKey: Map(key → { action, reason, amountAgorot, overrideReason }), errors }. Any bad entry
// (no key, no reason, no valid action, a key twice, a book without a usable amount_shekel, an empty
// override_reason or one on a skip) makes the WHOLE file unusable: byKey empty, the errors red the run.
export function parseAcks(text) {
  const empty = new Map();
  if (text === null || text === undefined || String(text).trim() === "") return { byKey: empty, errors: [] };
  let list;
  try {
    const o = JSON.parse(text);
    list = Array.isArray(o) ? o : o?.acks;
    if (!Array.isArray(list)) return { byKey: empty, errors: ["the ack file is not a list of {card_txn_id, action, reason}"] };
  } catch (e) {
    return { byKey: empty, errors: [`the ack file is not JSON: ${e instanceof Error ? e.message : String(e)}`] };
  }
  const byKey = new Map();
  const errors = [];
  list.forEach((a, i) => {
    const key = String(a?.card_txn_id ?? a?.key ?? "").trim();
    const reason = String(a?.reason ?? "").trim();
    const action = a?.action;
    const where = `ack #${i + 1}${key ? ` (${key})` : ""}`;
    if (!key) { errors.push(`${where} has no card_txn_id or key`); return; }
    if (reason.length < 3) { errors.push(`${where} has no reason`); return; }
    if (action !== "skip" && action !== "book") { errors.push(`${where} has no valid action ("skip" or "book")`); return; }
    if (byKey.has(key)) { errors.push(`${where} is listed twice`); return; }
    let amountAgorot = null;
    if (action === "book") {
      const n = toAgorot(a?.amount_shekel);
      if (!n) { errors.push(`${where} is "book" without a usable amount_shekel`); return; }
      amountAgorot = Math.abs(n);
    }
    let overrideReason = null;
    if (a?.override_reason !== undefined && a?.override_reason !== null) {
      overrideReason = String(a.override_reason).trim();
      if (action !== "book") { errors.push(`${where} has an override_reason but is not "book"`); return; }
      if (overrideReason.length < 3) { errors.push(`${where} has an empty override_reason`); return; }
    }
    byKey.set(key, { action, reason, amountAgorot, overrideReason });
  });
  return errors.length ? { byKey: empty, errors } : { byKey, errors };
}
const KEEP_FIELDS = ["identifier", "date", "processedDate", "description", "memo", "chargedAmount", "chargedCurrency", "originalAmount", "originalCurrency", "installments", "status"];
function storedLine(t) {
  const out = {};
  for (const k of KEEP_FIELDS) if (t?.[k] !== undefined) out[k] = t[k];
  return out;
}
// The scraped accounts plus every pending CHARGE the scrape no longer brought (marked _fromPending,
// carrying its own _key), under its card. The scrape wins when both have the key. Older-row entries
// ("row:<id>") are not charges and stay out of this list.
export function withPending(accounts, pendingLines, labelBase = "isracard") {
  const seen = new Set();
  const out = (accounts ?? []).map((a) => ({ ...a, txns: [...(a.txns ?? [])] }));
  for (const a of out) for (const k of accountKeys(`${labelBase}-${last4(a.accountNumber)}`, a.txns)) seen.add(k);
  let added = 0;
  for (const [key, e] of Object.entries(pendingLines ?? {})) {
    if (key.startsWith("row:") || seen.has(key) || !e?.line || !e.last4) continue;
    let a = out.find((x) => last4(x.accountNumber) === e.last4);
    if (!a) { a = { accountNumber: e.last4, txns: [] }; out.push(a); }
    a.txns.push({ ...e.line, _fromPending: true, _key: key });
    added += 1;
  }
  return { accounts: out, added };
}
// outcomes: Map key → { kind, reason, detail, line, last4, occurredAt, row }. 'booked', 'acked' and
// 'clear' leave; 'failed', 'waiting' and 'locked' stay (first_seen kept). A key not in outcomes
// keeps its entry: nothing leaves by omission.
export function nextPending(prevLines, outcomes, nowIso) {
  const lines = { ...(prevLines ?? {}) };
  for (const [key, o] of outcomes) {
    if (o.kind === "booked" || o.kind === "acked" || o.kind === "clear") { delete lines[key]; continue; }
    if (o.kind === "unknown") continue;
    const prev = lines[key];
    lines[key] = {
      key, card_txn_id: txnIdOfKey(key), occurred_at: o.occurredAt, state: o.kind,
      reason: o.reason, detail: o.detail ?? null, first_seen: prev?.first_seen ?? nowIso, last_seen: nowIso,
      last4: o.last4 ?? null, line: o.line ? storedLine(o.line) : null, row: o.row ?? null,
    };
  }
  return lines;
}
export const redPending = (lines) => Object.values(lines ?? {}).filter((e) => e.state !== "waiting" && e.state !== "locked");
// fx-undone.json: rows the owner put back with --undo-fx. The importer never corrects them again.
export function parseUndone(text) {
  if (text === null || text === undefined || String(text).trim() === "") return { ids: new Set(), rows: {} };
  try {
    const o = JSON.parse(text);
    if (!o || typeof o.rows !== "object" || Array.isArray(o.rows)) return { error: "not a {version, rows:{…}} object" };
    return { ids: new Set(Object.keys(o.rows)), rows: o.rows };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

// ── Rows an older kit wrote at the FOREIGN number ($100 booked as ₪100) ─────
// The fixed row for the same charge has another amount, so another fingerprint:
// inserting it would count the charge twice. The old row is corrected in place
// instead: amount, net, the rate note in its description and the fingerprint the
// importer computes now, so the next run finds it and does nothing (idempotent).
// Owner decisions on the row (scope, category, review) are kept.
//   rows, converted: deriveRows(...).rows / .converted (a charge written at the owner's
//     "book" amount is in converted too: an old row at the card site's figure is corrected to it)
//   existing: [{ id, card_txn_id, occurred_at, vendor, amount_gross, vat_amount, description, content_fingerprint }]
// A charge with a transaction number is matched by it and its day. One without (some card sites give none) is
// matched by day + merchant + description (without the rate note) + the foreign amount in it; more
// than one candidate on either side is ambiguous: a conflict, and its fixed twin is NOT inserted.
// The same charge already in the app at ANOTHER amount (the owner fixed it by hand, or put it back
// with --undo-fx) is KEPT as it is and its twin is not inserted either: card_txn_id is not unique in
// the schema, so this is enforced here, before the upsert. A difference of more than 1 agora from the
// bank-rate figure is logged. A charge written by the owner's "book" ack whose row is already in the
// app more than 15% away from the ack amount is NOT settled (disagree, booked_row_disagrees): nothing
// is changed or added, it stays red, and only a "skip" ack (or fixing the row by hand) clears it.
// A row locked in a package sent to the accountant is not touched.
// Returns { updates, skip: Set(fingerprints not to insert), conflicts, kept, lockedHits, disagree }.
const sameText = (a, b) => String(a ?? "").trim().toLowerCase().replace(/\s+/g, " ") === String(b ?? "").trim().toLowerCase().replace(/\s+/g, " ");
const RATE_NOTE_RE = / · שער יציג [^·]*$| · שער יציג [^·]*(?= · )/;
const withoutNotes = (d) => String(d ?? "").replace(RATE_NOTE_RE, "").replace(` · ${MANUAL_NOTE}`, "");
export function planFxCorrections(rows, converted, existing, { undone = new Set(), locked = new Set() } = {}) {
  const all = existing ?? [];
  const byFp = new Map(rows.map((r) => [r.content_fingerprint, r]));
  const fps = new Set(all.map((e) => e.content_fingerprint));
  const used = new Set();
  const updates = [];
  const skip = new Set();
  const conflicts = [];
  const kept = [];
  const lockedHits = [];
  const disagree = [];
  const foreignOf = (c) => Math.abs(c.foreignAgorot);
  const correct = (old, c, r) => {
    used.add(old.id);
    if (fps.has(c.content_fingerprint)) {
      conflicts.push({ id: old.id, content_fingerprint: c.content_fingerprint, occurred_at: c.occurred_at, vendor: r?.vendor ?? null, foreign: foreignOf(c) / 100, why: "twice" });
      return;
    }
    skip.add(c.content_fingerprint);
    if (locked.has(old.id)) { lockedHits.push({ id: old.id, occurred_at: c.occurred_at, vendor: r?.vendor ?? null, from: Number(old.amount_gross), to: r.amount_gross }); return; }
    const desc = String(old.description ?? "").trim();
    const description = desc.includes("שער יציג") || desc.includes(MANUAL_NOTE) ? desc : [desc, c.note].filter(Boolean).join(" · ");
    updates.push({
      id: old.id,
      key: `row:${old.id}`,
      from: Number(old.amount_gross),
      patch: { amount_gross: r.amount_gross, amount_net: r.amount_gross - Number(old.vat_amount ?? 0), description, content_fingerprint: r.content_fingerprint },
      row: r,
      lineKey: c.key ?? null,
    });
  };
  // One line per existing row: the charges of one group all have the same bank-rate amount.
  const keep = (olds, cs, c0) => {
    for (const c of cs) skip.add(c.content_fingerprint);
    const r = byFp.get(c0.content_fingerprint);
    for (const o of olds) {
      used.add(o.id);
      const have = Number(o.amount_gross);
      const item = { id: o.id, key: c0.key ?? null, content_fingerprint: c0.content_fingerprint, occurred_at: c0.occurred_at, vendor: r?.vendor ?? null, have, computed: r.amount_gross, diff: Math.abs(have - r.amount_gross), undone: undone.has(o.id), manual: Boolean(c0.manual) };
      if (c0.manual && Math.abs(have / r.amount_gross - 1) > MAX_PLAUSIBLE_DEVIATION) disagree.push(item);
      else kept.push(item);
    }
  };
  const atForeign = (e, c) => Number(e.amount_gross) === foreignOf(c) && !undone.has(e.id);
  for (const c of converted ?? []) {
    if (!c.card_txn_id) continue;
    // Same number AND same day: the parts of one installment purchase can share a number.
    const same = all.filter((e) => e.card_txn_id === c.card_txn_id && String(e.occurred_at).slice(0, 10) === c.occurred_at && !used.has(e.id));
    if (!same.length) continue; // a new charge
    const r = byFp.get(c.content_fingerprint);
    const twin = same.find((e) => e.content_fingerprint === c.content_fingerprint);
    const olds = same.filter((e) => e !== twin && atForeign(e, c));
    if (twin) {
      // Already written fixed. An old row at the foreign figure next to it is the charge twice.
      for (const o of olds) { used.add(o.id); conflicts.push({ id: o.id, content_fingerprint: c.content_fingerprint, occurred_at: c.occurred_at, vendor: r?.vendor ?? null, foreign: foreignOf(c) / 100, why: "twice" }); }
      continue;
    }
    if (same.length === 1 && olds.length === 1) { correct(olds[0], c, r); continue; }
    keep(same, [c], c); // there at another amount (fixed by hand, undone, or more than one row): kept as it is
  }
  const noId = (converted ?? []).filter((c) => !c.card_txn_id);
  const groups = new Map();
  for (const c of noId) {
    const r = byFp.get(c.content_fingerprint);
    const g = [c.occurred_at, normalizeVendor(r?.vendor), normalizeVendor(c.oldDescription), c.foreignAgorot].join("|");
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  }
  for (const cs of groups.values()) {
    const c0 = cs[0];
    const r0 = byFp.get(c0.content_fingerprint);
    const mine = new Set(cs.map((c) => c.content_fingerprint));
    const twins = all.filter((e) => mine.has(e.content_fingerprint));
    const cands = all.filter((e) => !e.card_txn_id && !used.has(e.id) && !mine.has(e.content_fingerprint)
      && String(e.occurred_at).slice(0, 10) === c0.occurred_at && sameText(e.vendor, r0?.vendor)
      && sameText(withoutNotes(e.description), c0.oldDescription));
    if (!cands.length) continue; // new charges, or already written fixed (the upsert ignores those)
    const atF = cands.filter((e) => atForeign(e, c0));
    if (twins.length && atF.length) {
      for (const o of atF) { used.add(o.id); conflicts.push({ id: o.id, content_fingerprint: c0.content_fingerprint, occurred_at: c0.occurred_at, vendor: r0?.vendor ?? null, foreign: foreignOf(c0) / 100, why: "twice" }); }
      continue;
    }
    if (cs.length === 1 && cands.length === 1 && atF.length === 1) { correct(cands[0], c0, r0); continue; }
    if (!atF.length && cands.length + twins.length === cs.length) { keep(cands, cs, c0); continue; }
    // Rows that could be these charges, or charges that could be these rows: which is which cannot be
    // told, so nothing is corrected and nothing is inserted.
    for (const o of cands) used.add(o.id);
    for (const c of cs) skip.add(c.content_fingerprint);
    conflicts.push({ id: cands.map((o) => o.id).join(","), content_fingerprint: c0.content_fingerprint, occurred_at: c0.occurred_at, vendor: r0?.vendor ?? null, foreign: foreignOf(c0) / 100, why: "ambiguous" });
  }
  return { updates, skip, conflicts, kept, lockedHits, disagree };
}

// ── The same bug in rows of ANY age: the history pass ───────────────────────
// A row an older kit wrote at the foreign number carries its trace: "· N CUR" in
// the description (CUR not ILS), amount_gross = N × 100, and no rate note. The
// importer never fetches lines older than its window again, so it finds such rows
// in the app's own table, across all history, and corrects each in place with the
// bank rate of ITS day (the same rule: that day's rate, else the last one before
// it once a later publication proves the gap). A row is corrected only when its
// stored fingerprint proves which card it came from (the fingerprint is recomputed
// from it); one that cannot be proved (fx_unproven), or a currency whose rate is
// within 15% of 1 (fx_near_one: the figure could be either), is listed for the owner.
// A purchase billed in a THIRD currency (AUD bought, USD billed, the USD figure booked
// as shekels) leaves another trace: "· N CUR" without a rate note and an amount more
// than 15% BELOW N × the bank rate of CUR (fx_third_currency). Its billing currency is
// not in the app, so it cannot be corrected here. All three are red until the owner
// acks them: "skip" leaves the row as it is, "book" writes the statement amount.
const SIGNATURE_RE = /(^|· )(\d+(?:\.\d+)?) ([A-Z]{3})( ·|$)/;
const INSTALLMENT_RE = /תשלום\s*\d+\s*(מתוך|\/)/;
const traceOf = (e) => {
  const d = String(e.description ?? "");
  if (d.includes("שער יציג") || d.includes(MANUAL_NOTE)) return null;
  const m = SIGNATURE_RE.exec(d);
  return m && m[3] !== "ILS" ? { n: Number(m[2]), cur: m[3] } : null;
};
// Which card wrote a row: its fingerprint recomputed with its own label (a row with a transaction
// number) or with each card label this run knows (one without). null = not proven.
function proveRow(e, labels, date = String(e.occurred_at).slice(0, 10), amount = Number(e.amount_gross)) {
  const tryLabels = e.card_txn_id ? [String(e.card_txn_id).split(":")[0]] : (labels ?? []);
  for (const l of tryLabels) for (let i = 1; i <= 9; i += 1) if (fingerprint(l, date, amount, e.vendor ?? "", i) === e.content_fingerprint) return { label: l, index: i };
  return null;
}
// A row of this connection: by the prefix of its transaction number. A row without one only when its
// fingerprint proves it came from a card of this run (labels): another connection's rows are never
// listed or corrected here, and a row no connection can prove is left out of every history pass.
const ofThisConnection = (e, txnPrefix, labels) => (e.card_txn_id
  ? !(txnPrefix && !String(e.card_txn_id).startsWith(txnPrefix))
  : Boolean(proveRow(e, labels)));
export function historySignatureRows(existing, { txnPrefix = null, labels = [], skipIds = new Set() } = {}) {
  return (existing ?? []).filter((e) => {
    if (skipIds.has(e.id) || !ofThisConnection(e, txnPrefix, labels)) return false;
    const tr = traceOf(e);
    return Boolean(tr && Math.round(tr.n * 100) === Number(e.amount_gross));
  });
}
export function historySuspectRows(existing, { txnPrefix = null, labels = [], skipIds = new Set() } = {}) {
  return (existing ?? []).filter((e) => {
    if (skipIds.has(e.id) || !ofThisConnection(e, txnPrefix, labels)) return false;
    const tr = traceOf(e);
    return Boolean(tr && Number(e.amount_gross) > 0 && Math.round(tr.n * 100) !== Number(e.amount_gross) && !INSTALLMENT_RE.test(String(e.description)));
  });
}
export function historyRateNeeds(rowsWithTrace) {
  const needs = new Map();
  for (const e of rowsWithTrace) {
    const cur = SIGNATURE_RE.exec(String(e.description))[3];
    const date = String(e.occurred_at).slice(0, 10);
    const n = needs.get(cur);
    if (!n) needs.set(cur, { from: date, to: date });
    else { if (date < n.from) n.from = date; if (date > n.to) n.to = date; }
  }
  return needs;
}
// labels: the card labels this run knows (`${provider}-${last4}`), tried on a row without a
// transaction number. takenFps: every fingerprint the table holds now. acks: parseAcks byKey
// ("row:<id>" keys). locked: ids of rows in a package sent to the accountant.
// Returns { updates, booked, waiting, failed, conflicts, problems, acked, misuse, amber, locked, unchecked }.
export function planHistoryFixes(sigRows, suspects, { labels = [], rates, today = israelDate(new Date()), takenFps = new Set(), acks = new Map(), locked = new Set(), decided = new Map() }) {
  const out = { updates: [], booked: [], waiting: [], failed: [], conflicts: [], problems: [], acked: [], misuse: [], amber: [], locked: [], unchecked: [] };
  const prove = (e, date, amount) => proveRow(e, labels, date, amount);
  const itemOf = (e) => ({ id: e.id, key: `row:${e.id}`, occurred_at: String(e.occurred_at).slice(0, 10), vendor: e.vendor ?? null, description: String(e.description ?? ""), from: Number(e.amount_gross), currency: traceOf(e).cur, foreign: traceOf(e).n });
  // A row the importer cannot fix by itself: the owner's ack decides, else it is red.
  // The owner's decision on ONE row: a "row:<id>" ack, or the row recorded in fx-decided-rows.json when
  // an ack on its charge settled it. Never an ack by a transaction number: installment parts share it.
  const ackOf = (e, key) => {
    const a = acks.get(key);
    if (a) return a;
    const d = decided.get(e.id);
    // Settled in the window (left as it is, or kept at the owner's statement amount): left as it is.
    return d ? { action: "skip", reason: `decided by the ${d.action} ack ${d.ack_key} on its charge (${d.date})` } : undefined;
  };
  const problem = (e, item, reason, why, proof) => {
    const ack = ackOf(e, item.key);
    if (ack?.action === "skip") { out.acked.push({ ...item, reason, why, ack: ack.reason }); return; }
    if (ack?.action === "book") {
      if (locked.has(e.id)) { out.locked.push({ ...item, to: ack.amountAgorot }); return; }
      const chk = checkAckAmount({ originalAmount: item.foreign, originalCurrency: item.currency }, item.occurred_at, ack.amountAgorot, rates);
      if (!chk.ok && !ack.overrideReason) { out.misuse.push({ ...item, reason, why: `the "book" ack is refused: ${chk.detail}. Check the statement amount, or add "override_reason".` }); out.problems.push({ ...item, reason, why }); return; }
      if (!chk.ok) out.amber.push(`${item.occurred_at} ${item.vendor}: corrected by ack to ₪${(ack.amountAgorot / 100).toFixed(2)} although ${chk.detail} (override_reason: ${ack.overrideReason})`);
      else if (chk.unchecked) out.amber.push(`${item.occurred_at} ${item.vendor}: corrected by ack to ₪${(ack.amountAgorot / 100).toFixed(2)} without a check (${chk.unchecked})`);
      const to = ack.amountAgorot;
      const newFp = proof ? fingerprint(proof.label, item.occurred_at, to, e.vendor ?? "", proof.index) : e.content_fingerprint;
      if (newFp !== e.content_fingerprint && takenFps.has(newFp)) { out.conflicts.push({ ...item, to, why: "twice" }); return; }
      out.booked.push({ ...item, to, patch: { amount_gross: to, amount_net: to - Number(e.vat_amount ?? 0), description: `${item.description} · ${MANUAL_NOTE}`, content_fingerprint: newFp }, ack: ack.reason });
      takenFps.add(newFp);
      return;
    }
    out.problems.push({ ...item, reason, why });
  };
  for (const e of sigRows) {
    const item = itemOf(e);
    const proof = prove(e, item.occurred_at, item.from);
    if (!proof) { problem(e, item, "fx_unproven", "its fingerprint does not prove which card it came from", null); continue; }
    // The owner already decided on this row ("skip": leave it; "book": his statement amount): that
    // decides, not the bank rate.
    if (ackOf(e, item.key)) { problem(e, item, "fx_owner_ack", "the owner's ack decides", proof); continue; }
    const booked = bookedAgorot({ chargedCurrency: item.currency }, -item.from, item.occurred_at, rates, today);
    if (!booked.ok) {
      if (booked.reason === "fx_not_yet_published") out.waiting.push({ ...item, why: booked.detail });
      else out.failed.push({ ...item, why: `${booked.reason}: ${booked.detail}` });
      continue;
    }
    if (Math.abs(booked.fx.rate - 1) < MAX_PLAUSIBLE_DEVIATION) { problem(e, item, "fx_near_one", `the ${item.currency} rate ${booked.fx.rate} is too close to 1 to tell a foreign figure from shekels`, proof); continue; }
    const to = Math.abs(booked.agorot);
    const newFp = fingerprint(proof.label, item.occurred_at, to, e.vendor ?? "", proof.index);
    if (takenFps.has(newFp)) { out.conflicts.push({ ...item, to, why: "twice" }); continue; }
    if (locked.has(e.id)) { out.locked.push({ ...item, to }); continue; }
    const description = item.description.replace(SIGNATURE_RE, (all, pre, n, c, post) => `${pre}${n} ${c} · ${fxNote(booked.fx, c)}${post}`);
    out.updates.push({ ...item, to, patch: { amount_gross: to, amount_net: to - Number(e.vat_amount ?? 0), description, content_fingerprint: newFp } });
    takenFps.add(newFp);
  }
  for (const e of suspects) {
    const item = itemOf(e);
    const exp = expectedShekelAgorot({ originalAmount: item.foreign, originalCurrency: item.currency }, item.occurred_at, rates);
    if (!exp.ok) {
      if (exp.cause !== "not_yet_published") out.unchecked.push({ ...item, why: exp.detail });
      continue;
    }
    const deviation = item.from / exp.agorot - 1;
    if (deviation >= -MAX_PLAUSIBLE_DEVIATION) continue; // a shekel-billed foreign purchase: fine
    problem(e, item, "fx_third_currency", `₪${(item.from / 100).toFixed(2)} for ${item.foreign} ${item.currency}, which is ₪${(exp.agorot / 100).toFixed(2)} at the bank rate ${exp.rate.rate} (${(deviation * 100).toFixed(1)}%): probably billed in another currency and booked at that figure`, prove(e, item.occurred_at, item.from));
  }
  return out;
}

// A package already sent to the accountant: the database refuses the update (guard_sent_package_rows).
const isCpaLock = (msg) => /SENT cpa_package/i.test(String(msg ?? ""));
// The snapshot written before the first correction: fx-history-before-<date>.json in the state
// folder, never overwritten (a second one the same day is -2, -3, …). --undo-fx reads it.
export function writeFxSnapshot(dir, today, payload) {
  mkdirSync(dir, { recursive: true });
  for (let i = 1; i < 100; i += 1) {
    const f = join(dir, `fx-history-before-${today}${i > 1 ? `-${i}` : ""}.json`);
    try { writeFileSync(f, JSON.stringify(payload, null, 2), { flag: "wx" }); return f; } catch (e) { if (e?.code !== "EEXIST") throw e; }
  }
  throw new Error(`100 correction snapshots for ${today} already exist in ${dir}`);
}

// The one function in this file that writes rows, and only through the database client it is
// handed (import.mjs / connect.mjs pass the signed-in app client; test.mjs passes a fake). Runs
// before the upsert:
//   1) reads every card row of the app once (paged), and which packages were sent to the accountant;
//   2) rows at the foreign number that this run brought again → corrected in place (planFxCorrections),
//      their fixed twin is NOT inserted; the same charge at another amount is kept as it is;
//   3) older rows with the old bug's trace, of any age → corrected in place at the rate of their own
//      day; the ones it cannot fix by itself are red until acked (planHistoryFixes).
// dryRun: nothing is written; every correction it WOULD make is listed (the preview).
// Otherwise, before the first write, the before rows go to a snapshot file (snapshotDir) that
// --undo-fx restores from. Every update is guarded by the row's old amount: a row someone changed
// since the read is left alone and reported. A row in a sent package is "locked": listed once
// (newLocked, red that run), then kept quietly in the pending file until a "skip" ack.
// pendingLines: this run's pending file, for which locked rows were already listed and which
// older-row entries are resolved. undone: ids the owner restored with --undo-fx.
// held: this run's charges held for the owner (deriveRows fxProblems): a row in the app for the same
// charge is part of that decision, and the history pass leaves it alone.
// fixHistory: false (every morning) = NO row already in the app is rewritten: every correction is
// listed and returned as awaiting (the caller saves it to fx-history-awaiting-<id>.json, the run is
// red; the dry run lists them the same way). true (--fix-history, after the owner's yes) = the list
// is made only when its code (correctionsCode) is approveCode, the code of the listing he saw;
// otherwise nothing is corrected and refused is set. A "skip" ack on a row (row:<id>, or the key of
// its charge) takes it off the list for good: the row stays as it is.
// Returns { toWrite, corrected, failed, conflicts, kept, history, rowOutcomes, newLocked, snapshotFile,
//   planned, awaiting, code, refused, disagree, unsettled: Map(content_fingerprint → { reason, detail }),
//   decided: rows decided this run through their charge's key, for fx-decided-rows.json (mergeDecided) }.
// ackedLines: this run's charges skipped by their key (deriveRows acked); decidedRows: the parsed
// fx-decided-rows.json map.
// unsettled: charges of this run NOT to be marked written although they are in toWrite's skip list
// (a book ack the app's row disagrees with, or a correction waiting for the owner's yes).
export async function applyFxCorrections(db, {
  rows, converted, txnPrefix = null, labels = [], fetcher = null, today = israelDate(new Date()), log = console.log,
  dryRun = false, acks = new Map(), pendingLines = {}, undone = new Set(), snapshotDir = null, provider = "",
  held = [], fixHistory = false, approveCode = null, ackedLines = [], decidedRows = new Map(),
}) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("transactions")
      .select("id,card_txn_id,occurred_at,vendor,amount_gross,vat_amount,amount_net,description,content_fingerprint,cpa_package_id")
      .eq("source", "card_scan").order("id", { ascending: true }).range(from, from + 999);
    if (error) throw new Error(`Reading the card rows failed: ${error.message}`);
    all.push(...(data ?? []));
    if ((data ?? []).length < 1000) break;
  }
  const sent = new Set();
  if (all.some((e) => e.cpa_package_id)) {
    const { data, error } = await db.from("cpa_packages").select("id").eq("status", "sent");
    if (error) log(`  (could not read which accountant packages were sent: ${error.message}; a locked row shows when its update is refused)`);
    for (const p of data ?? []) sent.add(p.id);
  }
  const locked = new Set(all.filter((e) => e.cpa_package_id && sent.has(e.cpa_package_id)).map((e) => e.id));
  const byId = new Map(all.map((e) => [e.id, e]));
  const money = (a) => `₪${(Number(a) / 100).toFixed(2)}`;

  const plan = planFxCorrections(rows, converted, all, { undone, locked });
  const handled = new Set(undone);
  for (const u of plan.updates) handled.add(u.id);
  for (const c of plan.conflicts) for (const id of String(c.id).split(",")) handled.add(id);
  for (const k of plan.kept) handled.add(k.id);
  for (const l of plan.lockedHits) handled.add(l.id);
  for (const x of plan.disagree) handled.add(x.id);
  // A charge held this run for the owner's decision: its row in the app (an older kit wrote it) waits
  // with it. Matched by transaction number and day, or, without a number, by day and merchant.
  const rowsOfCharge = (h) => {
    const id = txnIdOfKey(h.key);
    return all.filter((e) => String(e.occurred_at).slice(0, 10) === h.date
      && (id ? e.card_txn_id === id : (!e.card_txn_id && sameText(e.vendor, h.vendor))));
  };
  for (const h of held ?? []) for (const e of rowsOfCharge(h)) handled.add(e.id);
  // A decision on a charge, by its key, follows the ONE row it matched (fx-decided-rows.json).
  const decidedNow = [];
  const decide = (id, ackKey, why, action = "skip") => {
    if (decidedRows.has(id) || decidedNow.some((d) => d.row_id === id)) return;
    decidedNow.push({ row_id: id, action, ack_key: ackKey, why, date: today });
  };
  for (const a of ackedLines ?? []) {
    const m = rowsOfCharge(a);
    if (m.length === 1) decide(m[0].id, a.key, "a skip ack on its charge");
  }
  for (const k of plan.kept) if (k.manual && k.key) decide(k.id, k.key, "a book ack on its charge; the app's row, within 15%, kept", "book");
  const decided = new Map([...decidedRows, ...decidedNow.map((d) => [d.row_id, d])]);
  const sig = historySignatureRows(all, { txnPrefix, labels, skipIds: handled });
  const sus = historySuspectRows(all, { txnPrefix, labels, skipIds: new Set([...handled, ...sig.map((e) => e.id)]) });
  const rates = fetcher && (sig.length || sus.length) ? await loadBoiRates(historyRateNeeds([...sig, ...sus]), fetcher) : new Map();
  const taken = new Set(all.map((e) => e.content_fingerprint));
  for (const u of plan.updates) taken.add(u.patch.content_fingerprint);
  const hp = planHistoryFixes(sig, sus, { labels, rates, today, takenFps: taken, acks, locked, decided });

  // Locked rows: listed in full the first time, quietly after (the pending file remembers).
  const lockedAll = [
    ...plan.lockedHits.map((l) => ({ ...l, key: `row:${l.id}` })),
    ...hp.locked.map((l) => ({ id: l.id, key: l.key, occurred_at: l.occurred_at, vendor: l.vendor, from: l.from, to: l.to })),
  ];
  const lockedSkipped = lockedAll.filter((l) => acks.get(l.key)?.action === "skip");
  const lockedOpen = lockedAll.filter((l) => acks.get(l.key)?.action !== "skip");
  const newLocked = lockedOpen.filter((l) => pendingLines?.[l.key]?.state !== "locked");
  for (const l of newLocked) log(`  ✗ locked: ${l.occurred_at} ${l.vendor} is in a package already sent to the accountant, so it was NOT corrected (${money(l.from)}, the bank rate gives ${money(l.to)}). For the accountant: an amendment. Listed once; acknowledge it with {"key": "${l.key}", "action": "skip", "reason": "…"} once handled.`);
  const quietLocked = lockedOpen.length - newLocked.length;
  if (quietLocked) log(`  (${quietLocked} rows stay locked in a package sent to the accountant, listed on an earlier run; a "skip" ack clears each)`);

  for (const k of plan.kept) {
    const by = k.manual ? "your \"book\" ack says" : "the bank rate gives";
    if (k.undone) log(`  (kept as you restored it with --undo-fx: ${k.occurred_at} ${k.vendor} ${money(k.have)}; ${by} ${money(k.computed)})`);
    else if (k.diff > 1) log(`  kept as it is: ${k.occurred_at} ${k.vendor} is in the app at ${money(k.have)}, ${by} ${money(k.computed)} (difference ${money(k.diff)}${k.manual ? ", within 15%" : ""}). The app's row stays as the owner has it; no second row is added.`);
  }
  const unsettled = new Map();
  for (const x of plan.disagree) {
    const detail = `the app already holds this charge at ${money(x.have)} (row ${x.id}); your "book" ack says ${money(x.computed)}, more than 15% apart`;
    log(`  ✗ [key ${x.key}] ${x.occurred_at} ${x.vendor}: ${detail}. Nothing was changed or added. Fix the row by hand in the app, or change the ack to "skip".`);
    unsettled.set(x.content_fingerprint, { reason: "booked_row_disagrees", detail });
  }

  // The owner said no to correcting a row of this run ("skip", by "row:<id>" or by the charge's key):
  // the row stays as it is, its twin is not added, and the charge is settled.
  const ownerNo = [];
  const planUpdates = plan.updates.filter((u) => {
    const byRow = acks.get(u.key);
    const a = byRow ?? (u.lineKey ? acks.get(u.lineKey) : undefined);
    if (a?.action !== "skip") return true;
    if (!byRow) decide(u.id, u.lineKey, "a skip ack on its charge, on its in-place correction");
    ownerNo.push({ key: u.key, id: u.id, what: `${u.row.occurred_at} ${u.row.vendor}`, from: u.from, ack: a.reason });
    return false;
  });
  for (const o of ownerNo) log(`  (left as it is by your ack [key ${o.key}]: ${o.what} ${money(o.from)}: ${o.ack})`);
  const writes = [
    ...planUpdates.map((u) => ({ id: u.id, key: u.key, from: u.from, patch: u.patch, what: `${u.row.occurred_at} ${u.row.vendor}`, kind: "this run" })),
    ...hp.updates.map((u) => ({ id: u.id, key: u.key, from: u.from, patch: u.patch, what: `${u.occurred_at} ${u.vendor}`, kind: "older row" })),
    ...hp.booked.map((u) => ({ id: u.id, key: u.key, from: u.from, patch: u.patch, what: `${u.occurred_at} ${u.vendor}`, kind: "by your ack" })),
  ];
  const rowOutcomes = new Map();
  const rowInfo = (id) => { const e = byId.get(id); return e ? { id, occurred_at: String(e.occurred_at).slice(0, 10), vendor: e.vendor ?? null, amount_gross: Number(e.amount_gross), description: e.description ?? null } : { id }; };
  const failed = [];
  const history = { corrected: 0, failed: [], conflicts: hp.conflicts, problems: hp.problems, waiting: hp.waiting, unchecked: hp.unchecked, acked: hp.acked, misuse: hp.misuse, amber: hp.amber, booked: 0 };
  let corrected = 0;
  let snapshotFile = null;
  // No row already in the app is rewritten without the owner's yes: --fix-history makes the list only
  // when it is the one he saw (its code); otherwise every correction waits.
  const approval = (w) => `${w.id}|${w.from}|${w.patch.amount_gross}`;
  const code = correctionsCode(writes.map(approval));
  // --fix-history makes the list only when it is the one the owner saw: the same code.
  const refused = !dryRun && fixHistory && writes.length && approveCode !== code ? { code, given: approveCode } : null;
  const toApply = dryRun || !fixHistory || refused ? [] : writes;
  const waits = writes.filter((w) => !toApply.includes(w)); // the dry run too: it exits as --post would
  const awaiting = waits.map((w) => ({ approval: approval(w), id: w.id, key: w.key, kind: w.kind, what: w.what, from: w.from, to: w.patch.amount_gross, description: w.patch.description }));
  const no = (w) => `to keep it as it is: {"key": "${w.key}", "action": "skip", "reason": "…"}`;
  for (const w of waits) {
    if (!dryRun) log(`  waits for the owner's yes (${w.kind}): ${w.what}: ${money(w.from)} → ${money(w.patch.amount_gross)} · ${w.patch.description} (${no(w)})`);
    if (w.kind === "this run") {
      const u = plan.updates.find((x) => x.id === w.id);
      if (u) unsettled.set(u.row.content_fingerprint, { reason: "fx_history_awaiting", detail: `the row already in the app is corrected only after the owner's yes (--fix-history --approve <code>); ${no(w)}` });
    }
  }
  const codeLine = () => log(`  ${waits.length} corrections in place, list code ${code}. Only after the owner's yes to exactly this list: --post --fix-history --approve ${code}.`);
  if (refused) log(`  ✗ --approve ${refused.given ?? "(none)"} is not the code of the list now (${code}): nothing was corrected. The list now is above; show it to the owner, and only after his yes run again with --approve ${code}.`);
  else if (waits.length && !dryRun) codeLine();
  if (dryRun) {
    for (const w of writes) log(`  would correct (${w.kind}): ${w.what}: ${money(w.from)} → ${money(w.patch.amount_gross)} · ${w.patch.description} (${no(w)})`);
    if (!writes.length) log("  the correction pass would change no row");
    else codeLine();
  } else {
    if (toApply.length && snapshotDir) {
      // Before the first write: the rows as they are now, to undo with --undo-fx.
      snapshotFile = writeFxSnapshot(snapshotDir, today, {
        version: 1, created: new Date().toISOString(), provider,
        rows: toApply.map((w) => {
          const e = byId.get(w.id);
          return { id: w.id, what: w.what, kind: w.kind, before: { amount_gross: Number(e.amount_gross), amount_net: Number(e.amount_net ?? Number(e.amount_gross) - Number(e.vat_amount ?? 0)), description: e.description ?? null, content_fingerprint: e.content_fingerprint }, after: w.patch };
        }),
      });
      log(`  before any correction, the rows as they were: ${snapshotFile} (undo: --undo-fx "${snapshotFile}")`);
    }
    for (const w of toApply) {
      const { data, error } = await db.from("transactions").update(w.patch).eq("id", w.id).eq("amount_gross", w.from).select("id");
      const why = error ? error.message : (data ?? []).length !== 1 ? "the row changed since it was read" : null;
      if (why && isCpaLock(why)) {
        // Sent to the accountant between the read and the write: the same as a locked row.
        const l = { id: w.id, key: w.key, occurred_at: rowInfo(w.id).occurred_at, vendor: rowInfo(w.id).vendor, from: w.from, to: w.patch.amount_gross };
        lockedOpen.push(l);
        if (pendingLines?.[w.key]?.state !== "locked") { newLocked.push(l); log(`  ✗ locked: ${l.occurred_at} ${l.vendor} was sent to the accountant before it could be corrected. Listed once; "skip" ack once handled.`); }
        continue;
      }
      if (why) {
        const f = { ...w, why };
        if (w.kind === "this run") failed.push(f); else history.failed.push(f);
        log(`  ✗ could not correct ${w.what} (${money(w.from)} → ${money(w.patch.amount_gross)}): ${why}`);
        continue;
      }
      rowOutcomes.set(w.key, { kind: "booked" });
      if (w.kind === "this run") corrected += 1;
      else if (w.kind === "older row") history.corrected += 1;
      else history.booked += 1;
      log(`  corrected (${w.kind}): ${w.what}: was ${money(w.from)}, now ${money(w.patch.amount_gross)} · ${w.patch.description}`);
    }
  }
  for (const c of plan.conflicts) {
    log(c.why === "ambiguous"
      ? `  ✗ ${c.occurred_at} ${c.vendor}: more than one row or charge at the foreign figure (${c.foreign}) matches, so which is which cannot be told. Nothing was corrected or added; fix it by hand, then acknowledge it in fx-ack.json.`
      : `  ✗ ${c.occurred_at} ${c.vendor}: the app holds this charge twice, once at the foreign figure (${c.foreign}) and once fixed. Delete the one at ${c.foreign}.`);
  }
  for (const f of hp.failed) log(`  ✗ could not correct the older row ${f.occurred_at} ${f.vendor} (${money(f.from)}, ${f.currency}): ${f.why}`);
  history.failed.push(...hp.failed);
  for (const c of hp.conflicts) log(`  ✗ ${c.occurred_at} ${c.vendor}: the app holds this charge twice, once at ${money(c.from)} and once at ${money(c.to)}. Delete the wrong one.`);
  for (const p of hp.problems) log(`  ✗ not corrected, for the owner [key ${p.key}]: ${p.occurred_at} ${p.vendor} ${money(p.from)} · ${p.description}: ${p.reason}, ${p.why}`);
  for (const m of hp.misuse) log(`  ✗ [key ${m.key}] ${m.occurred_at} ${m.vendor}: ${m.why}`);
  for (const a of hp.acked) log(`  (left as it is by your ack [key ${a.key}]: ${a.occurred_at} ${a.vendor} ${money(a.from)}: ${a.ack})`);
  for (const u of hp.unchecked) log(`  (older row NOT checked: ${u.occurred_at} ${u.vendor} ${money(u.from)} · ${u.description}: ${u.why})`);
  for (const w of hp.waiting) log(`  (older row waits for its bank rate: ${w.occurred_at} ${w.vendor}: ${w.why})`);

  // The pending file's older-row entries.
  for (const p of hp.problems) rowOutcomes.set(p.key, { kind: "failed", reason: p.reason, detail: p.why, occurredAt: p.occurred_at, row: rowInfo(p.id) });
  for (const a of [...hp.acked, ...lockedSkipped, ...ownerNo]) rowOutcomes.set(a.key, { kind: "acked" });
  for (const l of lockedOpen) rowOutcomes.set(l.key, { kind: "locked", reason: "fx_locked_sent_package", detail: `in a package sent to the accountant: ${money(l.from)}, the bank rate gives ${money(l.to)}`, occurredAt: l.occurred_at, row: rowInfo(l.id) });
  const stillOpen = new Set([...hp.unchecked, ...hp.waiting, ...hp.failed, ...history.failed, ...waits].map((x) => `row:${x.id}`));
  if (!dryRun) {
    for (const key of Object.keys(pendingLines ?? {})) {
      if (!key.startsWith("row:") || rowOutcomes.has(key) || stillOpen.has(key)) continue;
      rowOutcomes.set(key, { kind: "clear" }); // the row is fine now, fixed by hand, or gone
    }
  }
  const toWrite = rows.filter((r) => !plan.skip.has(r.content_fingerprint));
  return { toWrite, corrected, failed, conflicts: plan.conflicts, kept: plan.kept, history, rowOutcomes, newLocked, snapshotFile, planned: writes.length, awaiting, code, refused, disagree: plan.disagree, unsettled, decided: decidedNow };
}

// --undo-fx: puts rows back as a snapshot file holds them, ONLY where the row still holds exactly
// what the correction wrote (amount, description and fingerprint); a row changed since is listed and
// left alone, and one already back as it was is skipped. dryRun lists what it would restore. Returns
// { restored, already, changed, gone, locked, failed }
// (ids, and for changed/locked/failed the reason).
export function parseSnapshot(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return { error: `not JSON: ${e instanceof Error ? e.message : String(e)}` }; }
  if (!o || o.version !== 1 || !Array.isArray(o.rows)) return { error: "not a correction snapshot (version 1, rows)" };
  for (const r of o.rows) {
    if (!r?.id || !r.before || !r.after || !Number.isInteger(r.before.amount_gross) || !Number.isInteger(r.after.amount_gross)) return { error: `row ${r?.id ?? "?"} has no before/after amounts` };
  }
  return { snapshot: o };
}
export async function undoFxCorrections(db, snapshot, { dryRun = true, log = console.log } = {}) {
  const out = { restored: [], already: [], changed: [], gone: [], locked: [], failed: [] };
  const ids = snapshot.rows.map((r) => r.id);
  const now = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from("transactions").select("id,amount_gross,description,content_fingerprint").in("id", ids.slice(i, i + 100));
    if (error) throw new Error(`Reading the rows to restore failed: ${error.message}`);
    for (const e of data ?? []) now.set(e.id, e);
  }
  const money = (a) => `₪${(Number(a) / 100).toFixed(2)}`;
  for (const r of snapshot.rows) {
    const e = now.get(r.id);
    if (!e) { out.gone.push({ id: r.id }); log(`  gone since: ${r.what ?? r.id} (nothing to restore)`); continue; }
    const holds = Number(e.amount_gross) === r.after.amount_gross && (e.description ?? null) === (r.after.description ?? null) && e.content_fingerprint === r.after.content_fingerprint;
    const back = Number(e.amount_gross) === r.before.amount_gross && (e.description ?? null) === (r.before.description ?? null) && e.content_fingerprint === r.before.content_fingerprint;
    if (back) { out.already.push(r.id); log(`  already as it was before the correction: ${r.what ?? r.id} (${money(e.amount_gross)})`); continue; }
    if (!holds) { out.changed.push({ id: r.id, why: `now ${money(e.amount_gross)} · ${e.description}` }); log(`  changed since the correction, left alone: ${r.what ?? r.id}: now ${money(e.amount_gross)}, the correction wrote ${money(r.after.amount_gross)}`); continue; }
    if (dryRun) { out.restored.push(r.id); log(`  would restore: ${r.what ?? r.id}: ${money(r.after.amount_gross)} → ${money(r.before.amount_gross)} · ${r.before.description}`); continue; }
    const { data, error } = await db.from("transactions")
      .update({ amount_gross: r.before.amount_gross, amount_net: r.before.amount_net, description: r.before.description, content_fingerprint: r.before.content_fingerprint })
      .eq("id", r.id).eq("amount_gross", r.after.amount_gross).eq("content_fingerprint", r.after.content_fingerprint).select("id");
    if (error && isCpaLock(error.message)) { out.locked.push({ id: r.id, why: error.message }); log(`  ✗ locked, not restored: ${r.what ?? r.id} is in a package sent to the accountant`); continue; }
    if (error) { out.failed.push({ id: r.id, why: error.message }); log(`  ✗ could not restore ${r.what ?? r.id}: ${error.message}`); continue; }
    if ((data ?? []).length !== 1) { out.changed.push({ id: r.id, why: "changed between the read and the write" }); log(`  changed since the correction, left alone: ${r.what ?? r.id}`); continue; }
    out.restored.push(r.id);
    log(`  restored: ${r.what ?? r.id}: ${money(r.after.amount_gross)} → ${money(r.before.amount_gross)}`);
  }
  return out;
}

/**
 * accounts: the scraper's result.accounts ([{ accountNumber, txns: [...] }]).
 * opts.label: which card company the lines came from (providers.mjs id; isracard by default, the
 *   name every Isracard row already carries in its fingerprint).
 * opts.businessCards: last-4 digits the owner said are business cards.
 * opts.memory: Map normalizeVendor(vendor) -> { scope, category, recognized_pct }.
 * opts.rates: loadBoiRates(rateNeeds(accounts), fetch), for charges billed in a foreign currency.
 *   Pass rateNeeds(accounts, { withPurchase: true }) so the plausibility check has its rates.
 * opts.today: 'YYYY-MM-DD' in Israel (tests); the real day by default.
 * opts.acks: parseAcks(...).byKey: the owner's "skip" / "book" decisions (see the pending file).
 * Returns { rows, perCard, skipped, signProblem, fxProblems, converted, outcomes, booked,
 *   plausibilitySkipped, acked, ackMisuse, amber }:
 *   ackMisuse: "book" acks refused (more than 15% off the purchase without override_reason, or on a
 *     charge not held as fx_implausible / fx_unverified): each charge stays held, and the run is red
 *   amber: charges written at a "book" amount that could not be checked, or past 15% by override
 *   outcomes: Map key → { kind: 'failed' | 'waiting' | 'acked', ... } for nextPending
 *   booked: [{ key, content_fingerprint, line, last4, occurredAt }] per row, in order
 */
export function deriveRows(accounts, opts = {}) {
  const business = new Set((opts.businessCards ?? []).map(String));
  const memory = opts.memory ?? new Map();
  const rows = [];
  const perCard = {};
  const skipped = { pending: 0, refund: 0, zero: 0, undated: 0, badAmount: 0, fxWaiting: 0, fx: 0, fxAcked: 0, fxBooked: 0 };
  const fxProblems = []; // lines with no usable rate or an implausible amount, listed by name so none disappears unseen
  const converted = []; // { content_fingerprint, card_txn_id, occurred_at, foreignAgorot, note, oldDescription } of the converted rows
  const acks = opts.acks ?? new Map();
  const outcomes = new Map();
  const booked = [];
  const plausibilitySkipped = [];
  const acked = [];
  const ackMisuse = [];
  const amber = [];
  const today = opts.today ?? israelDate(new Date());
  const seen = new Map();
  let completed = 0;
  let negatives = 0;

  for (const a of accounts ?? []) {
    const l4 = last4(a.accountNumber);
    const label = `${opts.label ?? "isracard"}-${l4}`;
    const cardScope = business.has(l4) ? "business" : "personal";
    perCard[l4] ??= { lines: 0, rows: 0, totalAgorot: 0, scope: cardScope };
    const keys = accountKeys(label, a.txns); // A3: a second identical charge without a number gets #2
    for (const [ti, t] of (a.txns ?? []).entries()) {
      perCard[l4].lines += 1;
      // Posted lines only. A pending charge changes its date and amount when it
      // posts, and would come back as a second row.
      if (String(t.status ?? "completed").toLowerCase() !== "completed") { skipped.pending += 1; continue; }
      completed += 1;
      const signed = toAgorot(t.chargedAmount);
      if (signed === null) { skipped.badAmount += 1; continue; }
      if (signed < 0) negatives += 1;
      // Negative is a charge. A positive line is a refund or credit: skipped and
      // counted, never booked, because a refund is not spending.
      if (signed === 0) { skipped.zero += 1; continue; }
      if (signed > 0) { skipped.refund += 1; continue; }
      const occurredAt = israelDate(t.date) ?? israelDate(t.processedDate);
      if (!occurredAt) { skipped.undated += 1; continue; }
      // chargedAmount is in chargedCurrency: shekels, or a foreign currency to convert (see above).
      const key = keys[ti];
      const vendorText = String(t.description ?? "").trim();
      let fx = bookedAgorot(t, signed, occurredAt, opts.rates, today);
      // Then the booked shekels against the purchase currency (15%).
      if (fx.ok) {
        const plaus = checkPlausible(t, occurredAt, fx.agorot, opts.rates);
        if (!plaus.ok) fx = plaus;
        else if (!fx.fx && !plaus.checked && plaus.cause !== "shekel_purchase") {
          // The old bug's own shape: a foreign purchase, nothing converted (billing currency missing
          // or ILS), and no check possible. Held, never written green.
          const waited = businessDaysAfter(occurredAt, today);
          fx = plaus.cause === "not_yet_published" && waited <= MAX_WAIT_BUSINESS_DAYS
            ? { ok: false, reason: "fx_not_yet_published", detail: `${plaus.skipped}: the shekel figure cannot be checked yet, waiting (${waited} publication days)` }
            : { ok: false, reason: "fx_unverified", detail: `${plaus.skipped}; billed as "${t.chargedCurrency ?? "missing"}" ${t.chargedAmount}, which cannot be checked against the purchase. Only a "book" ack with the statement amount writes it.` };
        } else if (plaus.skipped) plausibilitySkipped.push({ key, date: occurredAt, vendor: vendorText, why: plaus.skipped });
      }
      if (!fx.ok) {
        const problem = { key, date: occurredAt, vendor: vendorText, amount: t.chargedAmount, currency: t.chargedCurrency, reason: fx.reason, detail: fx.detail, fromPending: Boolean(t._fromPending) };
        const ack = acks.get(key);
        const hold = (p) => {
          skipped.fx += 1;
          fxProblems.push(p);
          outcomes.set(key, { kind: "failed", reason: p.reason, detail: p.detail, line: t, last4: l4, occurredAt });
        };
        if (fx.reason === "fx_not_yet_published") {
          skipped.fxWaiting += 1; // normal: the next run books it
          outcomes.set(key, { kind: "waiting", reason: fx.reason, detail: fx.detail, line: t, last4: l4, occurredAt });
          continue;
        }
        if (ack?.action === "skip") {
          skipped.fxAcked += 1;
          acked.push({ ...problem, ack: ack.reason });
          outcomes.set(key, { kind: "acked" });
          continue;
        }
        if (ack?.action === "book" && !BOOKABLE_LINE.has(fx.reason)) {
          ackMisuse.push({ ...problem, why: `a "book" ack only writes a charge held as fx_implausible or fx_unverified; this one is ${fx.reason}. Use "skip", or let the next run book it` });
          hold(problem);
          continue;
        }
        if (ack?.action === "book") {
          // Written at the owner's statement amount, checked against the purchase at the bank rate.
          const chk = checkAckAmount(t, occurredAt, ack.amountAgorot, opts.rates);
          const shekels = `₪${(ack.amountAgorot / 100).toFixed(2)}`;
          if (!chk.ok && !ack.overrideReason) {
            ackMisuse.push({ ...problem, why: `the "book" ack is refused: ${chk.detail}. Check the statement amount, or add "override_reason"` });
            hold(problem);
            continue;
          }
          if (!chk.ok) amber.push(`${occurredAt} ${vendorText} [key ${key}]: written by your ack at ${shekels} although ${chk.detail} (override_reason: ${ack.overrideReason})`);
          else if (chk.unchecked) amber.push(`${occurredAt} ${vendorText} [key ${key}]: written by your ack at ${shekels} without a check (${chk.unchecked})`);
          skipped.fxBooked += 1;
          fx = { ok: true, agorot: -ack.amountAgorot, fx: null, manual: true, scraperAgorot: signed };
        } else {
          hold(problem);
          continue;
        }
      }
      const money = fx;

      const agorot = Math.abs(money.agorot);
      const vendor = String(t.description ?? "").trim();
      const base = fingerprint(label, occurredAt, agorot, vendor);
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);

      const mem = memory.get(normalizeVendor(vendor));
      // A merchant the owner already filed keeps his decision. A business card
      // makes an unknown merchant business; everything else is personal.
      const scope = mem?.scope ?? cardScope;
      const isBusiness = scope === "business";

      const parts = [];
      const memo = String(t.memo ?? "").trim();
      if (memo) parts.push(memo);
      const cur = String(t.originalCurrency ?? "").trim().toUpperCase();
      // The amount is shekels: what the card billed in shekels, or the foreign
      // billing at the Bank of Israel rate. The original currency, and the rate
      // when one was used, are kept in the description.
      if (cur && cur !== "ILS") {
        const orig = toAgorot(t.originalAmount);
        parts.push(orig ? `${Math.abs(orig) / 100} ${cur}` : cur);
      }
      const fxAt = parts.length;
      if (money.fx) parts.push(fxNote(money.fx, cur));
      else if (money.manual) parts.push(MANUAL_NOTE);
      const inst = t.installments;
      // Isracard often puts the same "תשלום N מתוך M" in the memo already; say it once.
      if (inst && Number(inst.total) > 1 && !/תשלום\s*\d/.test(memo)) parts.push(`תשלום ${inst.number ?? "?"} מתוך ${inst.total}`);

      rows.push({
        occurred_at: occurredAt,
        scope,
        direction: "expense",
        category: mem?.category ?? null,
        vendor: vendor || null,
        description: parts.join(" · ") || null,
        amount_gross: agorot,
        vat_amount: 0,
        amount_net: agorot,
        recognized_pct: isBusiness ? (mem?.recognized_pct ?? null) : null,
        // Personal rows count right away. A business merchant the owner already
        // filed (scope + category, on /sort) counts right away too; an unknown
        // one on a business card waits for the owner.
        review_status: isBusiness && !mem?.category ? "needs_review" : "confirmed",
        source: "card_scan",
        content_fingerprint: n > 1 ? fingerprint(label, occurredAt, agorot, vendor, n) : base,
        card_txn_id: t.identifier !== undefined && t.identifier !== null && String(t.identifier).trim() !== ""
          ? `${label}:${String(t.identifier).trim()}` : null,
      });
      const r = rows[rows.length - 1];
      booked.push({ key, content_fingerprint: r.content_fingerprint, line: t, last4: l4, occurredAt });
      if (money.fx) {
        // oldDescription: what an older kit wrote for this charge (no rate note), to find it without a transaction number.
        const oldDescription = parts.filter((_, i) => i !== fxAt).join(" · ") || null;
        converted.push({ key, content_fingerprint: r.content_fingerprint, card_txn_id: r.card_txn_id, occurred_at: r.occurred_at, foreignAgorot: money.fx.foreignAgorot, note: fxNote(money.fx, cur), oldDescription });
      }
      if (money.manual) {
        const oldDescription = parts.filter((_, i) => i !== fxAt).join(" · ") || null;
        converted.push({ key, manual: true, content_fingerprint: r.content_fingerprint, card_txn_id: r.card_txn_id, occurred_at: r.occurred_at, foreignAgorot: money.scraperAgorot, note: MANUAL_NOTE, oldDescription });
      }
      perCard[l4].rows += 1;
      perCard[l4].totalAgorot += agorot;
    }
  }
  // If the card company ever flips its sign convention, every charge would look
  // like a refund and the import would quietly bring in nothing.
  const signProblem = completed > 0 && negatives === 0;
  return { rows, perCard, skipped, signProblem, fxProblems, converted, outcomes, booked, plausibilitySkipped, acked, ackMisuse, amber };
}

// ── The bank (Bank Hapoalim): account lines in, transaction rows out ─────────
// Money out is an expense, money in is income, both personal. Card lines:
//
// NETWORK_RE: Bank Hapoalim books each charge of its cards as its own line named
//   after the network ("מסטרקרד"). The wording does not say WHICH card, so a line
//   is skipped only when the card importer (B2) brought a charge of the same
//   amount within 7 days (opts.cardRows, one for one). An unmatched line younger
//   than 10 days is left for a later morning (the card may not have come in yet,
//   say Isracard blocked one morning); older, it is a card B2 does not pull: KEPT,
//   waiting for the owner. Only while B2 is working (opts.cardFresh): with B2
//   stuck, an unmatched line is never kept, or every charge B2 brings back later
//   would be counted twice. Money IN on such a line
//   is a card refund: skipped, like the card importer skips refunds.
// ISRACARD_BILL_RE: a monthly Isracard bill, the total of charges B2 already
//   brought one by one: skipped, and counted in `skipped.cardBill`.
// OTHER_CARD_RE: a bill of a card company B2 cannot pull (Amex, Max, Cal, Diners,
//   Leumi Card). It is the only record of those purchases: KEPT, waiting. Money
//   IN on such a line is a refund: skipped, like the card importer.
// SAVINGS_RE: money moved to or from savings, or between the owner's own
//   accounts, is neither spending nor income: skipped and counted.
export const NETWORK_RE = /מסטרקרד|מאסטרקארד|מאסטרכרד|mastercard|^\s*ויזה\s*$|^\s*visa\s*$/i;
export const ISRACARD_BILL_RE = /ישראכרט|isracard/i;
export const OTHER_CARD_RE = /ישראכרט|isracard|אמריקן\s*אקספרס|אמקס|\bamex\b|ויזה|(^|\s)כאל(\s|$)|מקס\s*איט|(^|\s)מקס(\s|$)|לאומי\s*קארד|דיינרס|כרטיס(י)?\s*אשראי|\bvisa\b|\bmax\s*it\b|diners|\bcal\b/i;
// Words as whole words: "מקס" is a card company, "מקסים" is a shop. Plain text in, so a phrase the
// owner gave in the fitting step can never be a broken pattern.
// The card_txn_id of every card row starts with this (deriveRows: `${label}-${last4}:${identifier}`),
// so the rows of one card company can be found again. Rows from a site that gives no transaction
// number have no card_txn_id at all.
export const cardTxnPrefix = (id) => `${id}-`;

// For which days a card company's monthly bill in a bank is covered by its charges in the app (and so
// skipped). Returns null when it is not covered at all: then the bill is the only record and is kept.
//   connected: the card is connected now (stored + its ready file; Isracard: stored)
//   stored:    its details are stored (maybe being stored again, before the window run)
//   okMs:      its last good morning (ms), or null
//   firstMs:   its oldest charge in the app (ms, found by cardTxnPrefix), or null
// A bill pays for the month before it, so it is covered from 30 days after the oldest charge on. A
// card that ran but left no findable rows (an older install) keeps the old rule: always covered.
// A card that never ran and has no rows covers nothing. A stopped card covers up to 35 days after its
// last good morning.
export function cardBillCoverage({ connected, stored, okMs, firstMs }) {
  const DAY = 86400000;
  const from = firstMs === null || firstMs === undefined ? null : firstMs + 30 * DAY;
  if (connected) return { from, until: null };
  if (stored && from !== null) return { from, until: null };
  if (okMs !== null && okMs !== undefined) return { from, until: okMs + 35 * DAY };
  return null;
}

// Whole words, so "מקס" never matches inside "מקסים". A Hebrew word may carry up to two of the
// letters Hebrew glues in front (ל, ב, ה, ו, מ, ש, כ): "לישראכרט" is still Isracard.
export function wordsRe(words) {
  const list = (words ?? []).map((w) => String(w).trim()).filter(Boolean)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s*"));
  return list.length ? new RegExp(`(^|[^\\p{L}])[ובלמהשכ]{0,2}(${list.join("|")})($|[^\\p{L}])`, "iu") : null;
}
export const SAVINGS_RE = /הפקדה\s*ל(ח|חי)סכון|הפקדה\s*ל(פ|פי)קדון|משיכה\s*מ(פ|פי)קדון|משיכה\s*מ(ח|חי)סכון|פרעון\s*(פ|פי)קדון|העברה\s*בין\s*חשבונות|קרן\s*השתלמות|קופת\s*גמל/;
export const WAIT_NOTE = {
  network: "חיוב בכרטיס שלא נמצא בחיובי הכרטיס שנמשכים לאפליקציה. אם הכרטיס הזה כבר נמשך, לא לרשום",
  other: "חיוב של חברת אשראי שלא מחוברת לאפליקציה. זה הרישום היחיד של הקניות האלה",
};

/**
 * opts.label: which bank (providers.mjs id; hapoalim by default, as every row it wrote carries).
 * opts.billWords: how the bills of the CONNECTED card companies are worded (skipped: their charges
 *   came one by one). Isracard's by default. A bill of any other card company is kept (OTHER_CARD_RE).
 * opts.bills: the same, per card company, with the days its charges cover:
 *   [{ words, from, until }] (ms; null = open). A bill dated before `from` (its charges are older than
 *   anything the card brought) or after `until` (the card was stopped) is the only record of those
 *   purchases, so it is kept, waiting for the owner, like a bill of a card that was never connected.
 * opts.cardLineWords / opts.leaveOutWords: the owner's own wording from the fitting step
 *   (bank-config.json): more per-charge card lines, and more moves that are neither spending nor income.
 */
export function deriveBankRows(accounts, opts = {}) {
  const memory = opts.memory ?? new Map();
  const BILL_RE = opts.billWords ? wordsRe(opts.billWords) : opts.bills ? null : ISRACARD_BILL_RE;
  const BILLS = (opts.bills ?? []).map((b) => ({ re: wordsRe(b.words), from: b.from ?? null, until: b.until ?? null })).filter((b) => b.re);
  const LINE_RE = wordsRe(opts.cardLineWords);
  const OUT_RE = wordsRe(opts.leaveOutWords);
  const from = opts.from ?? null; // config.json bankFrom: lines before it came from an export file (mission C)
  // Card charges B2 brought, as a pool: each matches one bank line at most.
  const pool = (opts.cardRows ?? []).map((c) => ({ day: Date.parse(c.occurred_at), agorot: Number(c.amount_gross), used: false }));
  const rows = [];
  const perAccount = {};
  const today = opts.today ? Date.parse(opts.today) : Date.now();
  const cardFresh = opts.cardFresh !== false;
  const skipped = { pending: 0, cardBill: 0, cardMatched: 0, cardRefund: 0, cardDeferred: 0, savings: 0, beforeFrom: 0, zero: 0, undated: 0, badAmount: 0 };
  const waiting = { network: 0, other: 0 };
  const leftOut = []; // the savings lines, printed by name so none disappears unseen
  const seen = new Map();
  for (const a of accounts ?? []) {
    const acct = String(a.accountNumber ?? "").replace(/\D/g, "").slice(-4) || "????";
    const label = `${opts.label ?? "hapoalim"}-${acct}`;
    perAccount[acct] ??= { out: 0, outAgorot: 0, in: 0, inAgorot: 0 };
    for (const t of a.txns ?? []) {
      if (String(t.status ?? "completed").toLowerCase() !== "completed") { skipped.pending += 1; continue; }
      const signed = toAgorot(t.chargedAmount);
      if (signed === null) { skipped.badAmount += 1; continue; }
      if (signed === 0) { skipped.zero += 1; continue; }
      const text = `${t.description ?? ""} ${t.memo ?? ""}`.trim();
      const desc = String(t.description ?? "").trim();
      let wait = null;
      if (NETWORK_RE.test(desc) || (LINE_RE && LINE_RE.test(desc))) {
        if (signed > 0) { skipped.cardRefund += 1; continue; }
        const day = Date.parse(t.date);
        const hit = pool.find((c) => !c.used && c.agorot === -signed && Math.abs(c.day - day) <= 7 * 86400000);
        if (hit) { hit.used = true; skipped.cardMatched += 1; continue; }
        if (!cardFresh || today - day < 10 * 86400000) { skipped.cardDeferred += 1; continue; }
        wait = "network";
      } else if (BILL_RE && BILL_RE.test(text)) { skipped.cardBill += 1; continue; }
      else if (BILLS.some((b) => b.re.test(text))) {
        const day = Date.parse(t.date);
        const covered = BILLS.some((b) => b.re.test(text) && (b.from === null || day >= b.from) && (b.until === null || day <= b.until));
        if (covered) { skipped.cardBill += 1; continue; }
        if (signed > 0) { skipped.cardRefund += 1; continue; }
        wait = "other";
      }
      else if (OTHER_CARD_RE.test(text)) {
        if (signed > 0) { skipped.cardRefund += 1; continue; }
        wait = "other";
      }
      else if (SAVINGS_RE.test(text) || (OUT_RE && OUT_RE.test(text))) { skipped.savings += 1; leftOut.push({ date: t.date, description: desc, amount: signed / 100 }); continue; }
      const occurredAt = israelDate(t.date) ?? israelDate(t.processedDate);
      if (!occurredAt) { skipped.undated += 1; continue; }
      if (from && occurredAt < from) { skipped.beforeFrom += 1; continue; }
      if (wait) waiting[wait] += 1;
      const agorot = Math.abs(signed);
      const out = signed < 0;
      const vendor = String(t.description ?? "").trim();
      const key = ["bank", plainVendor(label), occurredAt, String(signed), plainVendor(vendor)].join("|");
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      const mem = out && !wait ? memory.get(normalizeVendor(vendor)) : null;
      const memo = [wait ? WAIT_NOTE[wait] : "", String(t.memo ?? "").trim()].filter(Boolean).join(" · ");
      rows.push({
        occurred_at: occurredAt,
        scope: mem?.scope ?? "personal",
        direction: out ? "expense" : "income",
        category: mem?.category ?? null,
        vendor: vendor || null,
        description: memo || null,
        amount_gross: agorot,
        vat_amount: 0,
        amount_net: agorot,
        recognized_pct: mem?.scope === "business" ? (mem?.recognized_pct ?? null) : null,
        review_status: wait || (mem?.scope === "business" && !mem?.category) ? "needs_review" : "confirmed",
        source: "bank_import",
        content_fingerprint: "bank:" + createHash("sha256").update(n > 1 ? `${key}|${n}` : key).digest("hex"),
        card_txn_id: null,
      });
      if (out) { perAccount[acct].out += 1; perAccount[acct].outAgorot += agorot; }
      else { perAccount[acct].in += 1; perAccount[acct].inAgorot += agorot; }
    }
  }
  return { rows, perAccount, skipped, waiting, leftOut };
}

// The library can put the login it sent into an error message (issue 1223: Isracard and Amex, on a
// page that is not JSON), and that request is form-encoded. Every message that is printed, logged or
// written to a hold file goes through here first (fail() and hold() in import.mjs and connect.mjs): each stored value is cut out, raw, URL-encoded (both ways) and JSON-escaped, and so is whatever
// follows a login field's name.
export function redact(text, secrets = []) {
  let s = String(text ?? "");
  for (const v of secrets) {
    const t = String(v ?? "").trim();
    if (t.length < 3) continue;
    const formEnc = new URLSearchParams({ v: t }).toString().slice(2);
    for (const form of new Set([t, encodeURIComponent(t), formEnc, JSON.stringify(t).slice(1, -1)])) s = s.split(form).join("***");
  }
  s = s.replace(/(\b(password|card6Digits|card6|userCode|username|nationalID|otpLongTermToken|num|id)"?\s*[:=]\s*)("[^"]*"|[^\s,&}]+)/gi, "$1***");
  return s;
}
