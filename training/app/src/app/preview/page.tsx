import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppThemeProvider } from "@/components/ThemeToggle";
import { TopBar } from "@/components/TopBar";
import { readPlan } from "@/lib/plan";
import { sampleLog, sampleProgram } from "@/lib/sample";
import { localDateKey } from "@/lib/training";
import { TrainingBoard } from "../(app)/TrainingBoard";
import planFile from "../../../plan/plan.json";
import { HistoryPreview } from "./HistoryPreview";

// ── /preview: the owner's own plan, before there is an account ───────────────
// Development only: 404 in a deployed build, and the middleware lets it through
// without a login only in development. The plan is the real plan/plan.json, the
// history is made up (lib/sample.ts). No database and no account: what is marked
// here stays in the open tab (lib/preview-mode.ts).
//   /preview                the main screen and the workout
//   /preview?view=history   the history
export default async function PreviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const history = (await searchParams).view === "history";
  const { plan, problems } = readPlan(planFile);
  const today = localDateKey(new Date()); // the owner's own computer, so its own clock
  const program = plan ? sampleProgram(plan) : null;
  const log = program ? sampleLog(program, today) : null;

  return (
    <AppThemeProvider>
      <main className="main pv" dir="rtl">
        <TopBar at={history ? "/history" : "/"} />
        <div className="content">
          <p className="pv-note" role="note">
            תצוגה מקדימה. התוכנית היא שלך, ההיסטוריה מומצאת. מה שמסמנים כאן לא נשמר, ורענון של הדף מחזיר הכל להתחלה.
          </p>
          {!plan && (
            <div className="pv-note" role="alert">
              <b>יש טעות בקובץ של התוכנית. תגידו לתמיר, והוא יתקן.</b>
              <pre dir="ltr">{problems.join("\n")}</pre>
            </div>
          )}
          {program && log && !history && <TrainingBoard {...program} {...log} weeks={[]} clips={[]} />}
          {program && log && history && (
            <Suspense fallback={null}>
              <div className="page-head">
                <h1>היסטוריה</h1>
              </div>
              <HistoryPreview program={program} log={log} today={today} />
            </Suspense>
          )}
        </div>
      </main>
    </AppThemeProvider>
  );
}
