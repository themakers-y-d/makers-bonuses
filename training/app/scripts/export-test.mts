// "העתק סיכום לתמיר": the text the owner pastes to the coach.

import { type ReportInput, REPORT_WEEKS, coachReport } from "../src/lib/report.ts";
import { sampleLog, sampleProgram } from "../src/lib/sample.ts";
import type { Plan } from "../src/lib/plan.ts";
import { shapeOf } from "../src/lib/session-shape.ts";
import { exercisesOf } from "../src/lib/training.ts";
import { check, did, emptyLog, lift, plan, programOf, readJson, same, workout } from "./test-kit.mts";

const TODAY = "2026-02-25"; // a Wednesday
const p = programOf(plan([workout("a", [lift("squat"), lift("plank", { reps: null, weight_kg: null, dose: "3 סטים של 30 שניות" })]), workout("b")]));
const log = emptyLog();
did(log, p, "a", "2025-12-30");
did(log, p, "a", "2026-02-20", { plank: { sets: 0 } });
did(log, p, "b", "2026-02-24", { squat: { sets: 2, kg: 20 } });
log.sessions.forEach((s) => {
  const day = p.days.find((d) => d.id === s.day_id)!;
  s.shape = shapeOf(day, p.exercises);
});
log.sessions[2].notes = "הברך\nקצת הרגישה";
log.daily.push({ log_date: "2026-02-24", sleep: 4, soreness: 2 }, { log_date: "2026-02-22", stress: 1 }, { log_date: "2025-12-30", sleep: 1 });

const input: ReportInput = { ...p, ...log, times: [], today: TODAY };
input.exercises = p.exercises.map((e) => (e.key === "squat" && e.day_id === p.days[0].id ? { ...e, target_weight_kg: 24 } : e));
const text = coachReport(input);
const lines = text.split("\n");

check("it opens with who, which program and when", text.includes("של דנה") && text.includes("תוכנית: בדיקה") && text.includes(`נכון ל-${TODAY}`));
check("eight weeks, by the Sunday that opens each", REPORT_WEEKS === 8 && lines.some((l) => l.split(" | ").length === 8 && l.startsWith("2026-01-04: 0") && l.endsWith("2026-02-22: 1")));
check("older than that stays out", !text.includes("2025-12-30"));
check("the weight now, with its key, and the one in the file", text.includes("a/squat | תרגיל squat | 3 סטים של 8 | משקל נוכחי 24 ק״ג (בקובץ 16)"));
check("a workout: date, key, name, minutes", lines.includes("2026-02-24 | b אימון של b | 30 דקות"));
check("planned against done", lines.includes("  squat | 3x8@16 | 2x8@20") && lines.includes("  squat | 3x8@16 | 3x8@16"));
check("an exercise that was not done is said", lines.includes("  plank | 3 סטים | לא בוצע"));
check("the body check and the note, one line each", lines.includes("  גוף: שינה 4, כאב שרירים 2") && lines.includes("  הערה: הברך קצת הרגישה"));
check("a body check on a day without a workout is there too", lines.includes("2026-02-22 | סטרס 1"));
check("newest first", text.indexOf("2026-02-24 | b") < text.indexOf("2026-02-20 | a"));

// A workout that left the plan, and one whose picture was never kept.
const later = { ...input, days: p.days.map((d) => (d.key === "b" ? { ...d, active: false, plan: null } : d)), exercises: input.exercises.map((e) => (e.day_id === p.days[1].id ? { ...e, active: false } : e)) };
const old = coachReport(later);
check("an archived workout keeps its lines and says so", old.includes("b (ירד מהתוכנית)") && old.includes("  squat | 3x8@16 | 2x8@20") && !old.includes("b/squat"));
const bare = coachReport({ ...input, sessions: input.sessions.map((s) => ({ ...s, shape: null })) });
check("without the picture the planned is unknown and the done stays", bare.includes("  squat | לא ידוע | 2x8@20"));

const none = coachReport({ ...p, sessions: [], sets: [], daily: [], times: [], today: TODAY });
check("an empty log is still a report", none.includes("עוד אין אימונים") && none.includes("a/squat"));
same("no owner name, no hole in the text", coachReport({ ...input, owner: "" }).split("\n")[1], `תוכנית: בדיקה | נכון ל-${TODAY}`);

const shipped = sampleProgram(readJson("../plan/plan.json") as Plan);
const long = coachReport({ ...shipped, ...sampleLog(shipped, TODAY), today: TODAY });
check("plain text only, and short enough to paste", !/undefined|NaN|null|\*\*|\t/.test(text + old + bare + none + long) && long.length < 12000, long.length);
check("every exercise of the plan is in it with its key", shipped.days.every((d) => exercisesOf(d.id, shipped.exercises).every((e) => long.includes(`${d.key}/${e.key} | `))));
