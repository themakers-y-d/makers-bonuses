// ── Cash vs ATM withdrawals: pure planning (no I/O, unit-tested) ────────────
// The problem: the bank import records an ATM withdrawal ("משיכה מבנקט") as
// a personal expense, and the cash the owner then spends and reports from the phone
// is an expense too, so the same shekels count twice.
//
// The model: a withdrawal is a pool. Cash reported from the phone is taken out
// of the pools dated on or before it, newest pool first, and only when a pool
// is empty does the next older one pay. Once a pool has paid anything, the bank
// row stops counting (duplicate_of -> a "remainder" row) and the remainder row
// carries only what was not reported yet:
//   withdrawal 1,000, reported 350  ->  entries 350 + remainder 650 = 1,000.
// Counted total = every withdrawal + only the cash reported beyond ALL earlier
// withdrawals together (that cash came from somewhere else). Nothing counts
// twice. The plan is recomputed on every load, so a withdrawal the monthly bank
// import brings in late takes its cash back from the older pool by itself.
// A cash entry dated before the first known withdrawal stays on its own.
//
// Undo, if ever needed: delete the rows with content_fingerprint like
// 'cashrest:%'. The FK (ON DELETE SET NULL) frees the bank rows by itself.

export const ATM_RE = /משיכה מבנקט|משיכת מזומן|כספומט/;
export const CASH_REST_PREFIX = "cashrest:";

export interface Withdrawal {
  id: string;
  occurred_at: string; // YYYY-MM-DD
  amount_gross: number; // agorot
  category: string | null;
  duplicate_of: string | null;
  // How much phone cash this pool may take. Default: the whole amount.
  cap?: number;
  // A pool whose remainder row was sent to the accountant: it is filled first,
  // up to its cap (what it had already taken), so a withdrawal imported later
  // never takes that cash away from it.
  frozen?: boolean;
}

export interface CashEntry {
  id: string;
  occurred_at: string;
  amount_gross: number;
}

export interface PoolPlan {
  withdrawal: Withdrawal;
  reported: number; // agorot of phone cash this pool paid for
  remainder: number; // agorot still not reported (never below 0)
  // true = the bank row must point at the remainder row; false = the bank row
  // counts on its own and no remainder row should exist.
  split: boolean;
}

export function planCash(withdrawals: Withdrawal[], entries: CashEntry[]): PoolPlan[] {
  const plans: PoolPlan[] = [...withdrawals]
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id))
    .map((w) => ({ withdrawal: w, reported: 0, remainder: Math.min(w.cap ?? w.amount_gross, w.amount_gross), split: false }));
  const es = [...entries].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at) || a.id.localeCompare(b.id));
  for (const e of es) {
    let left = e.amount_gross;
    for (const frozenPass of [true, false]) {
      for (let i = plans.length - 1; i >= 0 && left > 0; i--) {
        const p = plans[i];
        if (!!p.withdrawal.frozen !== frozenPass) continue;
        if (p.withdrawal.occurred_at > e.occurred_at || p.remainder === 0) continue;
        const take = Math.min(p.remainder, left);
        p.remainder -= take;
        p.reported += take;
        left -= take;
      }
    }
    // left > 0 here: cash beyond every earlier withdrawal; it counts on its own.
  }
  for (const p of plans) {
    p.split = p.reported > 0;
    p.remainder = p.withdrawal.amount_gross - p.reported;
  }
  return plans;
}

// A stable id for a withdrawal's remainder row, so two page loads at once can
// never create two of them (the second insert hits the primary key).
// hashHex = sha256 hex of `${CASH_REST_PREFIX}${withdrawalId}` (server side).
export function remainderId(hashHex: string): string {
  const h = hashHex.slice(0, 32);
  // Shape it as a v4-looking UUID (version and variant nibbles fixed).
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
