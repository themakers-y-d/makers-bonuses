"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronLeft } from "lucide-react";
import { type TrainingDay, type TrainingExercise, addDays, dayLabel, fmtKg, formatDayLong, formatDayShort, weekStart } from "@/lib/training";
import type { Trained } from "@/lib/coach";
import {
  type PlanLine,
  type PlanRaise,
  type Proposal,
  type RuleId,
  type Scheduled,
  onDay,
  planNotes,
  ruleText,
  standing,
  usedRules,
  weekday,
} from "@/lib/week-plan";
import type { WeekPlanApi } from "./useWeekPlan";
import { type Band, bandsOf } from "./room-view";
import { Sheet } from "./parts";
import { UNDO, WEEK_TOAST } from "./undo";
import { bands } from "./rooms";

export const LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];

// ── The week ─────────────────────────────────────────────────────────────────
// One strip of seven days, and it is how the owner moves around: a tap on a day shows
// that day under it. A day the owner trained wears the colours of what the owner did, a
// planned day the same colours as a ghost. What to say is decided in
// lib/week-plan.ts, not here.
type Common = {
  today: string;
  days: TrainingDay[];
  exercises: TrainingExercise[];
  done: Map<string, Band[]>; // date -> what was trained, in colours
  date: string; // the day on screen
  onDate: (date: string) => void;
};

export function Week({
  api,
  proposal,
  raises,
  list,
  trained,
  streak,
  weekTarget,
  ...common
}: Common & {
  api: WeekPlanApi;
  proposal: Proposal | null;
  raises: PlanRaise[];
  list: Scheduled[];
  trained: Trained[];
  streak: string | null;
  weekTarget: number;
}) {
  const { today } = common;
  const [open, setOpen] = useState(false);
  const now = useRef(api); // the undo in a message runs on the week as it is then
  useEffect(() => {
    now.current = api;
  }, [api]);
  const start = weekStart(today);
  const n = Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => trained.some((t) => t.date === d)).length;
  const asks = !api.plan && !!proposal && api.status === "saved" && (list.length > 0 || !!api.draft);

  function approve(without: ReadonlySet<string>) {
    if (!proposal) return;
    api.approve({
      v: 1,
      from: api.draft?.from ?? proposal.from,
      approvedOn: today,
      days: standing(list),
      raises: raises.filter((r) => !without.has(r.exerciseId)),
    });
    setOpen(false);
    toast("השבוע אושר", {
      ...UNDO,
      id: WEEK_TOAST,
      action: {
        label: "ביטול",
        // The days stay on the strip, also before the server has heard.
        onClick: () => now.current.undo(),
      },
    });
  }
  function reset() {
    const was = api.draft;
    api.reset();
    toast("חזרנו להצעה של תמיר", { ...UNDO, id: WEEK_TOAST, action: { label: "ביטול", onClick: () => was && now.current.restore(was) } });
  }
  function undo() {
    api.undo();
    toast.dismiss(WEEK_TOAST);
  }

  return (
    <section className="bd-week" aria-label="השבוע">
      <div className="bd-week-n">
        <p>
          <b className="rx-n">{n}</b>
          <span>
            מתוך {weekTarget} השבוע
          </span>
        </p>
        {(api.plan || proposal) && (
          <button type="button" onClick={() => setOpen(true)}>
            התוכנית <ChevronLeft size={18} strokeWidth={2.4} aria-hidden />
          </button>
        )}
      </div>
      {streak && <p className="bd-streak">{streak}</p>}
      {api.next && <Strip {...common} start={start} planned={api.following(trained)} />}
      {api.next && <h2 className="bd-week-next">השבוע הבא</h2>}
      <Strip {...common} start={api.start} planned={list} />
      {asks && (
        <div className="bd-ask">
          <p>
            <b>{api.draft ? "השבוע, עוד לא מאושר" : "ההצעה של תמיר"}</b>
            <small>{raises.length > 0 ? `כולל ${raises.length === 1 ? "עלייה אחת" : `${raises.length} עליות`} במשקל` : "לשינוי, לוחצים על יום"}</small>
          </p>
          <button type="button" className="rx-btn" onClick={() => (raises.length > 0 ? setOpen(true) : approve(new Set()))}>
            {raises.length > 0 ? "לראות ולאשר" : "לאשר"}
          </button>
        </div>
      )}
      {!api.plan && api.status !== "saved" && (
        <p className="bd-ask" role="status">
          {api.status === "waiting" ? "ביטול האישור ממתין לקליטה." : "האישור מתבטל."}
        </p>
      )}
      {open && (
        <PlanSheet
          api={api}
          proposal={proposal}
          raises={raises}
          list={list}
          days={common.days}
          exercises={common.exercises}
          weekTarget={weekTarget}
          asks={asks}
          onApprove={approve}
          onReset={reset}
          onUndo={undo}
          onClose={() => setOpen(false)}
        />
      )}
    </section>
  );
}

function Strip({ start, planned, today, days, exercises, done, date: shown, onDate }: Common & { start: string; planned: Scheduled[] }) {
  return (
    <ol className="bd-strip">
      {LETTERS.map((letter, i) => {
        const date = addDays(start, i);
        const was = done.get(date);
        const seat = was ? undefined : planned.find((p) => p.on === date && !p.doneOn);
        const day = seat && days.find((d) => d.id === seat.dayId);
        const said = `${date === today ? "היום, " : ""}${formatDayLong(date)}${was ? ", היה אימון" : day ? `, מתוכנן ${dayLabel(day)}, ${day.name}` : ", בלי אימון"}`;
        return (
          <li key={date} data-done={was ? "" : undefined} data-today={date === today ? "" : undefined}>
            <button type="button" aria-label={said} aria-pressed={date === shown} onClick={() => onDate(date)}>
              {was && <i style={{ backgroundImage: bands(was) }} />}
              {day && <i data-ghost="" style={{ backgroundImage: bands(bandsOf(day, exercises)) }} />}
              <span>{letter}</span>
              {was && <Check size={18} strokeWidth={3} aria-hidden />}
              {day && <b className="rx-n">{dayLabel(day).match(/\d+/)?.[0]}</b>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function Lines({ title, lines }: { title: string; lines: PlanLine[] }) {
  if (lines.length === 0) return null;
  return (
    <section>
      <h3>{title}</h3>
      {lines.map((l) => (
        <p key={l.text}>{l.text}</p>
      ))}
    </section>
  );
}

function DayName({ id, days }: { id: string; days: TrainingDay[] }) {
  const d = days.find((x) => x.id === id);
  return d ? (
    <>
      <b>{dayLabel(d)}</b> {d.name}
    </>
  ) : null;
}

// ── The plan, in words ───────────────────────────────────────────────────────
// Everything behind the strip, for when the owner asks. The days themselves are changed
// on the strip.
function PlanSheet({
  api,
  proposal,
  raises,
  list,
  days,
  exercises,
  weekTarget,
  asks,
  onApprove,
  onReset,
  onUndo,
  onClose,
}: {
  api: WeekPlanApi;
  proposal: Proposal | null;
  raises: PlanRaise[];
  list: Scheduled[];
  days: TrainingDay[];
  exercises: TrainingExercise[];
  weekTarget: number;
  asks: boolean;
  onApprove: (without: ReadonlySet<string>) => void;
  onReset: () => void;
  onUndo: () => void;
  onClose: () => void;
}) {
  const [without, setWithout] = useState<ReadonlySet<string>>(new Set());
  const { plan, status } = api;
  // The same movement in two workouts goes up in each on its own.
  const raiseName = (r: PlanRaise, all: PlanRaise[]) => {
    const day = all.filter((x) => x.name === r.name).length > 1 ? days.find((d) => d.id === r.dayId) : undefined;
    return day ? `${r.name}, ${dayLabel(day)}` : r.name;
  };
  const notes = proposal && !plan ? planNotes(proposal, standing(list), days) : [];
  return (
    <Sheet title={api.next ? "השבוע הבא עם תמיר" : "השבוע עם תמיר"} onClose={onClose}>
      <div className="bd-plan">
        <p role="status">
          {plan
            ? status === "saved"
              ? "מאושר ונשמר. כל שינוי ביום נשמר מיד."
              : status === "waiting"
                ? "מאושר, וממתין לקליטה."
                : "שומר."
            : "עוד לא אושר. לשינוי, סוגרים ולוחצים על יום."}
        </p>
        {list.length === 0 && <p>אין אימונים מתוכננים.</p>}
        <ol>
          {list.map((d) => (
            <li key={`${d.dayId}|${d.date}`} className="bd-row">
              <span className="bd-when">
                <b>{weekday(d.on ?? d.date)}</b>
                <span>{formatDayShort(d.on ?? d.date)}</span>
              </span>
              <div>
                <span>
                  <DayName id={d.dayId} days={days} />
                </span>
                <small>
                  {d.doneOn
                    ? "נעשה"
                    : d.on === null
                      ? "לא סומן, וכבר לא נכנס השבוע"
                      : d.on !== d.date
                        ? `זז, היה מתוכנן ${onDay(d.date)}`
                        : d.why}
                </small>
              </div>
              {d.doneOn && <Check size={22} strokeWidth={3} aria-hidden />}
            </li>
          ))}
        </ol>

        {asks && raises.length > 0 && (
          <section>
            <h3>איפה עולים במשקל</h3>
            {raises.map((r) => (
              <label key={r.exerciseId} className="pt-check">
                <input
                  type="checkbox"
                  checked={!without.has(r.exerciseId)}
                  onChange={(e) => {
                    const next = new Set(without);
                    if (e.target.checked) next.delete(r.exerciseId);
                    else next.add(r.exerciseId);
                    setWithout(next);
                  }}
                />
                <span>
                  {raiseName(r, raises)}: מ-{fmtKg(r.from)} ל-<b>{fmtKg(r.to)} ק״ג</b>
                  <small>{r.why}</small>
                </span>
              </label>
            ))}
          </section>
        )}
        {plan && plan.raises.length > 0 && (
          <section>
            <h3>המשקלים שעלו</h3>
            {plan.raises.map((r) => (
              <p key={r.exerciseId}>
                {raiseName(r, plan.raises)}: מ-{fmtKg(r.from)} ל-{fmtKg(r.to)} ק״ג{status === "saved" && r.applied === false ? ". התוכנית לא שינתה אותו" : ""}
              </p>
            ))}
          </section>
        )}

        {asks && (
          <button type="button" className="rx-btn bd-stick" data-main="" onClick={() => onApprove(without)}>
            <Check size={20} strokeWidth={3} aria-hidden /> לאשר את השבוע
          </button>
        )}
        {api.draft && proposal && (
          <button type="button" className="rx-btn" onClick={onReset}>
            בחזרה להצעה של תמיר
          </button>
        )}
        {plan && (
          <button type="button" className="rx-btn" onClick={onUndo}>
            {plan.raises.length > 0 ? "לבטל את האישור, כולל המשקלים" : "לבטל את האישור"}
          </button>
        )}

        {proposal && !plan && (
          <details>
            <summary>למה ככה</summary>
            <div className="bd-plan">
              <Lines title="מה היה" lines={proposal.did} />
              <Lines title="מה הלאה" lines={notes} />
              <Rules lines={[...proposal.did, ...proposal.days, ...raises, ...notes]} sayOf={(id) => ruleText(id, days, exercises, weekTarget)} />
            </div>
          </details>
        )}
      </div>
    </Sheet>
  );
}

function Rules({ lines, sayOf }: { lines: { basis: PlanLine["basis"] }[]; sayOf: (id: RuleId) => ReturnType<typeof ruleText> }) {
  const used = usedRules(lines).map((id) => ({ id, ...sayOf(id) })).filter((r) => r.text);
  if (used.length === 0) return null;
  return (
    <section>
      <h3>הכללים</h3>
      {used.map((r) => (
        <p key={r.id}>
          {r.text}. <small>{r.source}</small>
        </p>
      ))}
    </section>
  );
}
