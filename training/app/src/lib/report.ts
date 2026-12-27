// ── The report for the coach ─────────────────────────────────────────────────
// Pure. The coach has no access to the database, on purpose: the owner copies
// this text and pastes it in the chat. Compact and plain, with the keys of
// plan.json, so the coach can go straight from a line here to a line there.

import type { SetRow } from "./progress.ts";
import { secondsText } from "./race.ts";
import { readShape } from "./session-shape.ts";
import {
  type TrainingDaily,
  type TrainingDay,
  type TrainingExercise,
  type TrainingSession,
  type TrainingTime,
  CHECKIN_FIELDS,
  addDays,
  cycleDays,
  exercisesOf,
  fmtKg,
  weekStart,
} from "./training.ts";

export const REPORT_WEEKS = 8;

export type ReportInput = {
  owner: string;
  title: string;
  weekTarget: number;
  days: TrainingDay[];
  exercises: TrainingExercise[];
  sessions: TrainingSession[];
  sets: SetRow[];
  daily: TrainingDaily[];
  times: Pick<TrainingTime, "session_id" | "block_key" | "splits">[];
  today: string;
};

// "10@40" = 10 reps with 40 kg. A set without either is only a set.
function load(reps: number | null, kg: number | null): string {
  if (reps === null && !kg) return "";
  return `${reps ?? ""}${kg ? `@${fmtKg(kg)}` : ""}`;
}
function planned(sets: number, reps: number | null, kg: number | null): string {
  const one = load(reps, kg);
  return one === "" ? `${sets} סטים` : `${sets}x${one}`;
}
function doneText(rows: SetRow[]): string {
  if (rows.length === 0) return "לא בוצע";
  const all = [...rows].sort((a, b) => a.set_index - b.set_index).map((r) => load(r.reps, r.weight_kg === null ? null : Number(r.weight_kg)));
  if (all.every((t) => t === "")) return all.length === 1 ? "סט אחד" : `${all.length} סטים`;
  if (all.every((t) => t === all[0])) return `${all.length}x${all[0]}`;
  return all.map((t) => t || "סט").join(", ");
}

const answersOf = (d: TrainingDaily | undefined) =>
  CHECKIN_FIELDS.filter((f) => d?.[f.key] != null)
    .map((f) => `${f.label} ${d?.[f.key]}`)
    .join(", ");
// One line stays one line, also when the note was written on two.
const flat = (s: string) => s.replace(/\s+/g, " ").trim();

export function coachReport(input: ReportInput): string {
  const { days, exercises, today } = input;
  // Whole weeks, this one included.
  const since = addDays(weekStart(today), -7 * (REPORT_WEEKS - 1));
  const inside = (d: string) => d >= since && d <= today;
  const dayOf = new Map(days.map((d) => [d.id, d]));
  const exOf = new Map(exercises.map((e) => [e.id, e]));
  const dailyOf = new Map(input.daily.map((d) => [d.log_date, d]));
  const setsOf = new Map<string, SetRow[]>();
  for (const s of input.sets) if (s.done) setsOf.set(s.session_id, [...(setsOf.get(s.session_id) ?? []), s]);

  const sessions = input.sessions
    .filter((s) => inside(s.session_date) && ((setsOf.get(s.id)?.length ?? 0) > 0 || !!s.notes))
    .sort((a, b) => (a.session_date < b.session_date ? 1 : a.session_date > b.session_date ? -1 : 0));
  const trained = new Set(sessions.filter((s) => setsOf.has(s.id)).map((s) => s.session_date));

  const out: string[] = [];
  out.push("סיכום אימונים לתמיר");
  out.push([input.owner && `של ${input.owner}`, `תוכנית: ${input.title}`, `נכון ל-${today}`].filter(Boolean).join(" | "));
  out.push(`3x10@40 = 3 סטים של 10 חזרות עם 40 ק״ג. בדיקת הגוף היא מ-1 עד 5, ו-5 תמיד טוב: ישנתי מצוין, שום דבר לא כואב, רגוע, יש חשק.`);
  out.push("");

  out.push(`ימי אימון בשבוע, ${REPORT_WEEKS} שבועות (היעד ${input.weekTarget}), לפי יום ראשון שפותח:`);
  const weeks = Array.from({ length: REPORT_WEEKS }, (_, i) => addDays(since, 7 * i));
  out.push(weeks.map((w) => `${w}: ${[...trained].filter((d) => weekStart(d) === w).length}`).join(" | "));
  out.push("");

  out.push("התוכנית עכשיו, לפי מפתח:");
  for (const day of cycleDays(days)) {
    out.push(`${day.key} | ${day.name}`);
    for (const e of exercisesOf(day.id, exercises)) {
      const moved = e.target_weight_kg !== null && e.plan_weight_kg !== null && Number(e.target_weight_kg) !== Number(e.plan_weight_kg);
      const kg = e.target_weight_kg === null ? "" : ` | משקל נוכחי ${fmtKg(Number(e.target_weight_kg))} ק״ג${moved ? ` (בקובץ ${fmtKg(Number(e.plan_weight_kg))})` : ""}`;
      out.push(`  ${day.key}/${e.key} | ${e.name} | ${e.dose}${kg}`);
    }
  }
  out.push("");

  out.push(sessions.length === 0 ? "עוד אין אימונים בתקופה הזאת." : "האימונים, מהחדש לישן (תוכנן | בוצע):");
  for (const s of sessions) {
    const day = s.day_id ? dayOf.get(s.day_id) : undefined;
    const rows = setsOf.get(s.id) ?? [];
    out.push(
      [s.session_date, day ? `${day.key}${day.active ? "" : " (ירד מהתוכנית)"} ${day.name}` : "אימון חופשי", s.duration_min ? `${s.duration_min} דקות` : "בלי זמן"].join(" | "),
    );
    // What it asked for on the day it was done, never what the plan asks now.
    const seats = (readShape(s.shape)?.blocks ?? []).flatMap((b) => b.seats);
    const extra = [...new Set(rows.map((r) => r.exercise_id))].filter((id) => !seats.some((x) => x.id === id));
    for (const x of seats) {
      const e = exOf.get(x.id);
      out.push(`  ${e?.key ?? "תרגיל שנמחק"} | ${planned(x.sets, x.reps, x.kg)} | ${doneText(rows.filter((r) => r.exercise_id === x.id))}`);
    }
    for (const id of extra) out.push(`  ${exOf.get(id)?.key ?? "תרגיל שנמחק"} | לא ידוע | ${doneText(rows.filter((r) => r.exercise_id === id))}`);
    for (const t of input.times.filter((t) => t.session_id === s.id && t.splits.length > 0)) {
      out.push(`  זמן ל-${t.block_key.split(":")[1] ?? t.block_key}: ${secondsText(t.splits[t.splits.length - 1])}`);
    }
    const body = answersOf(dailyOf.get(s.session_date));
    if (body) out.push(`  גוף: ${body}`);
    if (s.notes) out.push(`  הערה: ${flat(s.notes)}`);
  }

  const alone = input.daily
    .filter((d) => inside(d.log_date) && !sessions.some((s) => s.session_date === d.log_date) && answersOf(d) !== "")
    .sort((a, b) => (a.log_date < b.log_date ? 1 : -1));
  if (alone.length > 0) {
    out.push("");
    out.push("בדיקת גוף בימים בלי אימון:");
    for (const d of alone) out.push(`${d.log_date} | ${answersOf(d)}`);
  }
  return out.join("\n");
}
