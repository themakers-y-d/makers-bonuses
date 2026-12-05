// ── The month against the budget: pure math (no I/O, unit-tested) ──────────
// Personal spending this month, from every source that counts (card import,
// bank, Gmail, phone; never a linked duplicate), against the personal budget
// the owner saved in the finance back office. The saved version is the plan; the working
// copy there is a draft, used only when nothing was ever saved.

export const NO_CAT = "בלי סיווג";

export interface MonthRow {
  category: string | null;
  amount_gross: number;
}
export interface BudgetRow {
  category: string;
  monthly_limit_agorot: number;
  saved_limit_agorot: number | null;
}
export interface MonthLine {
  category: string;
  spent: number;
  budget: number; // 0 = no budget for this line
  over: number; // agorot above the budget, 0 when within
}
export interface MonthPicture {
  spent: number;
  budget: number;
  day: number;
  days: number;
  uncategorized: number;
  lines: MonthLine[]; // over-budget first (biggest overrun), then by spend
}

export function daysInMonth(ym: string): number {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthPicture(today: string, rows: MonthRow[], budgets: BudgetRow[]): MonthPicture {
  const ym = today.slice(0, 7);
  // Same as the console's saved total: once any line was saved, a line with no
  // saved value counts 0. Only when nothing was ever saved is the draft used.
  const anySaved = budgets.some((b) => b.saved_limit_agorot !== null);
  const limit = new Map<string, number>();
  for (const b of budgets) limit.set(b.category, anySaved ? (b.saved_limit_agorot ?? 0) : b.monthly_limit_agorot);
  const spentBy = new Map<string, number>();
  for (const r of rows) {
    const k = r.category ?? NO_CAT;
    spentBy.set(k, (spentBy.get(k) ?? 0) + r.amount_gross);
  }
  const lines: MonthLine[] = [...spentBy.entries()]
    .filter(([k]) => k !== NO_CAT)
    .map(([category, spent]) => {
      const budget = limit.get(category) ?? 0;
      return { category, spent, budget, over: budget > 0 ? Math.max(0, spent - budget) : 0 };
    })
    .concat(
      // A budgeted line with nothing spent yet still shows (it is in the total).
      [...limit.entries()]
        .filter(([k, v]) => v > 0 && !spentBy.has(k))
        .map(([category, budget]) => ({ category, spent: 0, budget, over: 0 })),
    )
    .sort((a, b) => b.over - a.over || b.spent - a.spent || b.budget - a.budget || a.category.localeCompare(b.category));
  return {
    spent: [...spentBy.values()].reduce((s, n) => s + n, 0),
    budget: [...limit.values()].reduce((s, n) => s + n, 0),
    day: Number(today.slice(8, 10)),
    days: daysInMonth(ym),
    uncategorized: spentBy.get(NO_CAT) ?? 0,
    lines,
  };
}
