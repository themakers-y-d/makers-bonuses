import type { createClient } from "./supabase/server";
import type { Held, PlanStore } from "./plan-sync";
import { readPlan } from "./plan";
import { type Program, joinPlan } from "./program";
import type { DayRow, ExerciseRow } from "./training";

// The database side of plan-sync, under the owner's own session.
type Db = Awaited<ReturnType<typeof createClient>>;

// The server runs on UTC; the training day is an Israeli one.
export function israelToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
}

const PAGE_ROWS = 1000;
const MAX_PAGES = 10;
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

// PostgREST answers with 1000 rows at most, silently, so a read that can pass
// that is paged. Any failure throws: a log with holes must never look whole.
export async function readAll<T>(page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const { data, error } = await page(i * PAGE_ROWS, (i + 1) * PAGE_ROWS - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_ROWS) return rows;
  }
  throw new Error("history_too_large");
}

export function planStore(db: Db): PlanStore {
  return {
    async read(): Promise<Held> {
      const [state, days, exercises] = await Promise.all([
        db.from("training_plan_state").select("hash, plan").maybeSingle(),
        readAll<DayRow>((a, b) => db.from("training_days").select("*").order("sort_order").order("id").range(a, b)),
        readAll<ExerciseRow>((a, b) => db.from("training_exercises").select("*").order("sort_order").order("id").range(a, b)),
      ]);
      if (state.error) throw new Error(state.error.message);
      const row = state.data as { hash: string; plan: unknown } | null;
      return { hash: row?.hash ?? "", plan: row?.plan ?? null, days, exercises };
    },
    async apply(w) {
      const { data, error } = await db.rpc("training_apply_plan", {
        p_from: w.from,
        p_hash: w.hash,
        p_plan: w.plan,
        p_days: w.days,
        p_exercises: w.exercises,
        p_today: israelToday(),
      });
      if (error) throw new Error(error.message);
      return data as "applied" | "already" | "moved";
    },
  };
}

// The program as it stands in the database, for the server actions. It never
// syncs: a new file enters only when a page is loaded.
export async function storedProgram(db: Db): Promise<Program | null> {
  const held = await planStore(db).read();
  const { plan } = readPlan(held.plan);
  return plan ? joinPlan(plan, held.days, held.exercises) : null;
}
