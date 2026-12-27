"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, CheckCheck, ChevronLeft, Minus, Plus, RotateCcw, Undo2 } from "lucide-react";
import { type TrainingExercise, exercisesOf, fmtKg, formatDayLong } from "@/lib/training";
import { movementName } from "@/lib/progress";
import { newHeaviest, setVolume } from "@/lib/coach";
import { stationName } from "@/lib/program";
import { raceKey } from "@/lib/race";
import { lookBook } from "@/lib/kinds";
import { shapeOf } from "@/lib/session-shape";
import { FilmNudge } from "./history/FilmNudge";
import { timeToday } from "./set-store";
import { NotYet, cleanReps } from "./parts";
import { patchWorkout } from "./workout-store";
import { Screen, type View } from "./WorkoutMode";
import { Glyph, Print, Words, calm, printData } from "./rooms";

// ── Finish ───────────────────────────────────────────────────────────────────
// The workout comes out as a print, the same one the history will keep.

const SHORT_MIN = 10; // less than this is not the length of a whole workout

export function FinishStage({ v, minutes }: { v: View; minutes: number }) {
  const { wk, log, data, today, day, orderedDays, clips } = v;
  const state = wk.state!;
  const session = data.sessions.find((s) => s.session_date === state.date && s.day_id === state.dayId);
  const before = log.metaOf(state.dayId)?.notes ?? session?.notes ?? "";
  const [typed, setTyped] = useState<string | null>(null);
  // null = not touched here. Only a note changed on this screen is sent, so
  // it never replaces one written on the board with an empty field.
  const [notes, setNotes] = useState<string | null>(null);
  const duration = typed ?? String(minutes);

  const { list, done, total, asked, kg, best, print } = useMemo(() => {
    const list = exercisesOf(state.dayId, data.exercises);
    const rows = list.flatMap((exercise) =>
      log.all(exercise).filter((s) => s.done).map((s) => ({ exercise, reps: Number(s.reps), kg: Number(s.weight) })),
    );
    const times = wk.stages.flatMap((s) => {
      if (s.kind !== "sets" || s.race === null) return [];
      const block_key = raceKey(day.key, s.group);
      const row = data.times.find((t) => t.session_date === state.date && t.block_key === block_key)?.splits ?? null;
      const splits = timeToday(state.date, state.dayId, block_key, row);
      return splits ? [{ block_key, splits }] : [];
    });
    return {
      list,
      done: rows.length,
      total: list.reduce((n, e) => n + log.planned(e), 0),
      asked: list.reduce((n, e) => n + log.asked(e), 0), // what was skipped is still part of the workout here
      kg: rows.reduce((n, r) => n + setVolume(r.exercise, r.reps, r.kg), 0),
      best: newHeaviest(rows, data.exercises, data.sessions, data.sets, today),
      print: printData({
        // The shape the history will hold: what was kept with the first set, or
        // the plan as it is now for a workout that is not on the server yet.
        shape: session?.shape ?? shapeOf(day, data.exercises),
        exercises: list,
        times,
        sets: list.flatMap((e) =>
          log.all(e).map((s, k) => ({
            exercise_id: e.id,
            set_index: k + 1,
            reps: s.reps ? Number(s.reps) : null,
            weight_kg: s.weight ? Number(s.weight) : null,
            done: s.done,
          })),
        ),
      }),
    };
  }, [data, log, wk.stages, day, state.dayId, state.date, today, session]);
  const look = useMemo(() => lookBook(data.exercises, movementName), [data.exercises]);

  const off = list.filter((e) => log.off(e));
  const missing = list.filter((e) => log.doneCount(e) < log.planned(e));
  const step = (d: number) => setTyped(String(Math.max(1, Math.min(600, Number(duration || 0) + d))));

  // "I did all of it": every set that is still open, with the numbers it shows.
  // What was skipped stays skipped, and what is already marked is not touched.
  // filled = exactly the sets this tap marked, so the undo takes back only them.
  const [filled, setFilled] = useState<{ sets: { exercise: TrainingExercise; set: number }[]; guess: number | null } | null>(null);
  const left = missing.reduce((n, e) => n + log.planned(e) - log.doneCount(e), 0);
  function didAll() {
    const sets = missing.flatMap((exercise) => {
      const open = log.all(exercise).flatMap((x, k) => (x.done ? [] : [k + 1]));
      return open.slice(0, log.planned(exercise) - log.doneCount(exercise)).map((set) => ({ exercise, set }));
    });
    setFilled({ sets, guess: state.guess ?? null });
    for (const e of missing) log.markAll(e);
    // The app was opened only at the end: the few minutes it ran are not the workout.
    if (minutes < SHORT_MIN && wk.plan) patchWorkout({ guess: Math.max(minutes, wk.plan.minutes) });
  }
  function takeBack() {
    if (!filled) return;
    for (const { exercise, set } of filled.sets) if (log.value(exercise, set).done) log.toggle(exercise, set);
    patchWorkout({ guess: filled.guess });
    setFilled(null);
  }

  // Back to the very section it ended from.
  const from = state.before ?? -1;
  const back = wk.stages[from] && wk.stages[from].kind !== "finish" && (
    <button type="button" className="wm-back" onClick={() => wk.go(from)}>
      <Undo2 size={20} strokeWidth={2.4} aria-hidden /> עוד לא סיימתי, חזרה לאימון
    </button>
  );

  // Every time the buttons change places, a second half of a double tap meets
  // nothing: it must not save, close or mark.
  const face = done === 0 ? "none" : filled ? "filled" : "some";

  return (
    <Screen
      v={v}
      title={done === 0 ? "לא סומן אף סט" : done >= total && off.length === 0 ? "אימון מלא" : "סוף האימון"}
      tone="page"
      dock={
        <NotYet key={face} className="wm-dock">
          {done === 0 ? (
            <>
              {left > 0 && (
                <button type="button" className="wm-big" onClick={didAll}>
                  <span>
                    <CheckCheck size={26} strokeWidth={2.6} aria-hidden /> עשיתי הכל
                  </span>
                  <small>לסמן את כל {left} הסטים</small>
                </button>
              )}
              <button type="button" className="wm-back" onClick={wk.discard}>
                <RotateCcw size={20} strokeWidth={2.4} aria-hidden /> לסגור בלי לשמור
              </button>
            </>
          ) : (
            <button
              type="button"
              className="wm-big"
              onClick={() => wk.finish(Math.max(1, Number(duration) || minutes), notes === null || notes.trim() === before.trim() ? undefined : notes.trim())}
            >
              <span>
                <Check size={26} strokeWidth={3} aria-hidden /> לשמור ולסגור
              </span>
            </button>
          )}
          {filled ? (
            <button type="button" className="wm-back" onClick={takeBack}>
              <Undo2 size={20} strokeWidth={2.4} aria-hidden /> {filled.sets.length === 1 ? "סומן סט אחד" : `סומנו ${filled.sets.length} סטים`}, ביטול
            </button>
          ) : (
            back
          )}
        </NotYet>
      }
    >
      {done > 0 && (
        <Arrive>
          <Print data={print} title={day.name} date={`${formatDayLong(state.date)} ${state.date.slice(0, 4)}`} />
        </Arrive>
      )}
      <div className="wm-stats">
        <div>
          <button type="button" onClick={() => step(-1)} aria-label="דקה פחות">
            <Minus size={22} strokeWidth={2.4} />
          </button>
          <label>
            <input
              className="rx-n"
              value={duration}
              onChange={(e) => setTyped(cleanReps(e.target.value).slice(0, 3))}
              onFocus={(e) => e.target.select()}
              inputMode="numeric"
              aria-label="משך האימון בדקות"
            />
            <span>{state.guess === minutes && typed === null ? "דקות לפי התוכנית" : "דקות"}</span>
          </label>
          <button type="button" onClick={() => step(1)} aria-label="דקה יותר">
            <Plus size={22} strokeWidth={2.4} />
          </button>
        </div>
        <p>
          <b className="rx-n">
            {done}/{asked}
          </b>
          <span>סטים</span>
        </p>
        <p>
          <b className="rx-n">{Math.round(kg).toLocaleString("en-US")}</b>
          <span>ק״ג הורמו</span>
        </p>
      </div>
      {best.map((b) => (
        <p key={b.name} className="wm-best">
          <Glyph kind={look(b.name).kind} ink={look(b.name).world} kg={null} />
          <span>
            {b.name}: <b>{fmtKg(b.kg)} ק״ג</b>, הכי כבד ב-90 הימים האחרונים. קודם {fmtKg(b.before)}.
          </span>
        </p>
      ))}
      {done > 0 && missing.length > 0 && (
        <div className="wm-missing">
          <NotYet className="wm-all">
            <button type="button" data-all="" onClick={didAll}>
              <CheckCheck size={22} strokeWidth={2.4} aria-hidden />
              <span>עשיתי הכל, לסמן גם את השאר</span>
              <b className="rx-n">{left}</b>
            </button>
          </NotYet>
          {missing.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => wk.go(wk.stages.findIndex((s) => "group" in s && s.group.exercises.some((x) => x.id === e.id)))}
            >
              <span>{stationName(e.name)}</span>
              <b className="rx-n">
                {log.doneCount(e)}/{log.planned(e)}
              </b>
              <ChevronLeft size={20} strokeWidth={2.4} aria-hidden />
            </button>
          ))}
        </div>
      )}
      {done > 0 && off.length > 0 && (
        <p className="wm-last">
          {off.map((e) => (log.doneCount(e) > 0 ? `${stationName(e.name)}: ${log.doneCount(e)} מתוך ${log.asked(e)} סטים` : `דילגת על ${stationName(e.name)}`)).join(". ")}.
        </p>
      )}
      {done > 0 && (
        <textarea
          className="wm-note"
          value={notes ?? before}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={2000}
          rows={2}
          placeholder="הערה, רשות"
          aria-label="הערה על האימון"
        />
      )}
      {done > 0 && (
        <NotYet key={face} className="wm-all">
          <button type="button" className="wm-link" onClick={v.close}>
            <Words>תיקון סטים לפני השמירה</Words>
          </button>
        </NotYet>
      )}
      {done > 0 && <FilmNudge clips={clips} days={orderedDays} exercises={data.exercises} sessions={data.sessions} sets={data.sets} today={today} />}
    </Screen>
  );
}

// Out of the press in three pulls.
function Arrive({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const paper = box.current?.firstElementChild;
    if (!paper || calm()) return;
    const run = paper.animate(
      [
        { transform: "translateY(-100%)" },
        { transform: "translateY(-62%)", offset: 0.3 },
        { transform: "translateY(-58%)", offset: 0.38 },
        { transform: "translateY(-24%)", offset: 0.68 },
        { transform: "translateY(-20%)", offset: 0.76 },
        { transform: "none" },
      ],
      { duration: 1500, easing: "linear" },
    );
    return () => run.cancel();
  }, []);
  return (
    <div ref={box} className="wm-press">
      {children}
    </div>
  );
}
