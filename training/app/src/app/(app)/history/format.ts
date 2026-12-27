import type { ExerciseLog, LiftRecord, Metric } from "@/lib/progress";
import { fmtKg, formatDayLong } from "@/lib/training";
import type { World } from "@/lib/kinds";

// Hebrew wording shared by the history cards.

const MONTHS = [
  "ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני",
  "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר",
];
const MONTHS_SHORT = ["ינו׳", "פבר׳", "מרץ", "אפר׳", "מאי", "יוני", "יולי", "אוג׳", "ספט׳", "אוק׳", "נוב׳", "דצמ׳"];

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}
export function monthShort(month: number): string {
  return MONTHS_SHORT[month - 1];
}
// "15 בדצמבר", with the year only when it is not this one.
export function dayMonth(key: string, today: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${d} ב${MONTHS[m - 1]}${key.slice(0, 4) === today.slice(0, 4) ? "" : ` ${y}`}`;
}

// "שלישי, 22 בדצמבר", with the year only when it is not this one.
export function dayLong(key: string, today: string): string {
  return `${formatDayLong(key)}${key.slice(0, 4) === today.slice(0, 4) ? "" : ` ${key.slice(0, 4)}`}`;
}

export function count(n: number, one: string, many: string): string {
  return n === 1 ? one : `${n} ${many}`;
}
export const setsCount = (n: number) => count(n, "סט אחד", "סטים");
export const workoutsCount = (n: number) => count(n, "אימון אחד", "אימונים");

export function unitOf(metric: Metric): string {
  if (metric === "kg") return "ק״ג";
  return metric === "reps" ? "חזרות" : "סטים";
}

export function recordValue(r: Pick<LiftRecord, "kg" | "reps">): { main: string; unit: string; reps: string } {
  if (r.kg) return { main: fmtKg(r.kg), unit: "ק״ג", reps: r.reps ? `× ${r.reps}` : "" };
  return { main: String(r.reps ?? ""), unit: "חזרות", reps: "" };
}

// "5 סטים של 3 · 20 ק״ג" when they are all alike, otherwise the reps in order,
// grouped by weight: "3, 3, 2 חזרות · 20 ק״ג".
export function setsLine(ex: ExerciseLog): string {
  const groups: { kg: number | null; reps: (number | null)[] }[] = [];
  for (const s of ex.sets) {
    const kg = s.weight_kg || null;
    const last = groups[groups.length - 1];
    if (last && last.kg === kg) last.reps.push(s.reps);
    else groups.push({ kg, reps: [s.reps] });
  }
  return groups
    .map((g) => {
      const same = g.reps.every((r) => r === g.reps[0]);
      const n = g.reps.length;
      const reps = same
        ? g.reps[0] === null
          ? setsCount(n)
          : `${setsCount(n)} של ${g.reps[0]}`
        : `${g.reps.map((r) => r ?? "?").join(", ")} חזרות`;
      return g.kg ? `${reps} · ${fmtKg(g.kg)} ק״ג` : reps;
    })
    .join(" / ");
}

// What a colour says, wherever it has to be written out.
export const WORLD_NAME: Record<World, string> = {
  pull: "משיכה", push: "דחיפה", swing: "סווינג", legs: "רגליים", arms: "ידיים", abs: "בטן", neutral: "אחר",
};
