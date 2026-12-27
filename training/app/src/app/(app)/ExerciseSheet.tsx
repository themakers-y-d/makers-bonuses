"use client";

import { Check, Plus } from "lucide-react";
import { type TrainingExercise, daysAgoLabel, youtubeVideo } from "@/lib/training";
import { AT_MAX, type ExerciseMemory, doseOf } from "@/lib/coach";
import { stationName } from "@/lib/program";
import type { Ink, World } from "@/lib/kinds";
import type { SetLog } from "./useSetLog";
import { DemoVideo, ExerciseNotes, Sheet, Stepper, cleanKg, cleanReps, hasNotes, stepBell, stepKg, stepReps, stepUpFor } from "./parts";

// ── The numbers of one exercise ──────────────────────────────────────────────
// Used by the board's sheet, by the workout's sheet, and before a block starts.

export function lastText(mem: ExerciseMemory | undefined, today: string): string | null {
  return mem?.last ? `${daysAgoLabel(mem.last.date, today)}: ${mem.last.text}` : null;
}

export const hasReps = (e: TrainingExercise, reps: string) => e.target_reps != null || reps !== "";
export const hasWeight = (e: TrainingExercise, weight: string) => e.target_weight_kg != null || weight !== "";

// The plus and minus of one exercise. Kettlebells go to the next one that exists,
// everything else by the step the plan gives it.
const PLATES_KG = 2.5;
function stepsOf(e: TrainingExercise): { bells: boolean; step: number } {
  if (e.goal) return { bells: false, step: e.goal.stepKg };
  if (e.needs.some((n) => n === "kettlebell" || n === "kettlebell-pair")) return { bells: true, step: PLATES_KG };
  return { bells: false, step: "step_kg" in e.progress ? e.progress.step_kg : PLATES_KG };
}

// Reps and kg with their steppers. Bodyweight movements get no kg, unless a
// weight was already logged.
export function Numbers({
  exercise,
  reps,
  weight,
  showReps = hasReps(exercise, reps),
  showWeight = hasWeight(exercise, weight),
  of = "",
  onReps,
  onWeight,
}: {
  exercise: TrainingExercise;
  reps: string;
  weight: string;
  showReps?: boolean;
  showWeight?: boolean;
  of?: string; // for the screen reader: which sets
  onReps: (v: string, typing: boolean) => void;
  onWeight: (v: string, typing: boolean) => void;
}) {
  if (!showReps && !showWeight) return null;
  const { bells, step } = stepsOf(exercise);
  return (
    <div className="pt-numbers">
      {showReps && (
        <Stepper
          label="חזרות"
          name={`חזרות${of}`}
          value={reps}
          inputMode="numeric"
          onStep={(d) => onReps(stepReps(reps, d), false)}
          onType={(raw) => onReps(cleanReps(raw), true)}
        />
      )}
      {showWeight && (
        <Stepper
          label="ק״ג"
          name={`ק״ג${of}`}
          value={weight}
          inputMode="decimal"
          step={step}
          bells={bells}
          onStep={(d) => onWeight(bells ? stepBell(weight, d) : stepKg(weight, d), false)}
          onType={(raw) => onWeight(cleanKg(raw), true)}
        />
      )}
    </div>
  );
}

// All the open sets at once, and the step up when it is due.
export function OpenSets({ exercise, log, mem }: { exercise: TrainingExercise; log: SetLog; mem: ExerciseMemory | undefined }) {
  const all = log.all(exercise);
  const lead = all.find((v) => !v.done);
  if (!lead) return null;
  const up = stepUpFor(mem, lead);
  return (
    <>
      <Numbers
        exercise={exercise}
        reps={lead.reps}
        weight={lead.weight}
        showReps={exercise.target_reps != null || all.some((v) => v.reps !== "")}
        showWeight={exercise.target_weight_kg != null || all.some((v) => v.weight !== "")}
        of=" לכל הסטים"
        onReps={(reps) => log.setOpen(exercise, { reps })}
        onWeight={(weight) => log.setOpen(exercise, { weight })}
      />
      {up && (
        <button type="button" className="rx-up" onClick={() => log.setOpen(exercise, { reps: up.reps, weight: up.weight })}>
          <Plus size={18} strokeWidth={2.6} aria-hidden />
          <span>{up.label}</span>
        </button>
      )}
      {mem?.atMax && <p className="pt-quiet">{AT_MAX}.</p>}
    </>
  );
}

export type ExercisePanel = { kind: "edit" | "demo"; exercise: TrainingExercise; world: World; ink: Ink };

export function ExerciseSheet({
  panel,
  log,
  mem,
  today,
  onClose,
}: {
  panel: ExercisePanel;
  log: SetLog;
  mem: ExerciseMemory | undefined;
  today: string;
  onClose: () => void;
}) {
  const { kind, exercise, world, ink } = panel;
  return (
    <Sheet world={world} title={stationName(exercise.name)} onClose={onClose}>
      {kind === "demo" ? (
        <>
          <DemoVideo exercise={exercise} />
          {!youtubeVideo(exercise.video_url) && <p>לתרגיל הזה אין סרטון.</p>}
        </>
      ) : (
        <div className="pt-edit" data-ri={ink}>
          <p className="pt-quiet">{[exercise.dose, lastText(mem, today)].filter(Boolean).join(" · ")}</p>
          <EveryOpen exercise={exercise} log={log} mem={mem} />
          <EachSet exercise={exercise} log={log} />
        </div>
      )}
      {hasNotes(exercise) && <ExerciseNotes exercise={exercise} />}
    </Sheet>
  );
}

function EveryOpen({ exercise, log, mem }: { exercise: TrainingExercise; log: SetLog; mem: ExerciseMemory | undefined }) {
  const open = log.all(exercise).filter((v) => !v.done);
  if (open.length === 0) return null;
  const mixed = open.some((v) => v.reps !== open[0].reps || v.weight !== open[0].weight);
  const { text } = doseOf(exercise);
  if (text && open.every((v) => v.reps === "" && v.weight === "") && exercise.target_weight_kg == null) return null;
  return (
    <section>
      <h3>
        {open.length < exercise.sets_count ? "כל הסטים הפתוחים" : "כל הסטים"}
        {mixed ? ", עכשיו שונים זה מזה" : ""}
      </h3>
      <OpenSets exercise={exercise} log={log} mem={mem} />
    </section>
  );
}

function EachSet({ exercise, log }: { exercise: TrainingExercise; log: SetLog }) {
  const all = log.all(exercise);
  const showWeight = exercise.target_weight_kg != null || all.some((v) => v.weight !== "");
  return (
    <section>
      <h3>כל סט בנפרד</h3>
      {all.map((v, k) => {
        const i = k + 1;
        return (
          <div key={i} className="pt-set">
            <button
              type="button"
              className="rx-cell"
              aria-label={v.done ? `לבטל סימון לסט ${i}` : `לסמן סט ${i} כבוצע`}
              aria-pressed={v.done}
              onClick={() => log.toggle(exercise, i)}
            >
              <span>{i}</span>
              <b aria-hidden="true">
                <Check size={24} strokeWidth={3} />
              </b>
            </button>
            <label>
              <input
                className="rx-input"
                value={v.reps}
                onChange={(e) => log.type(exercise, i, { reps: cleanReps(e.target.value) })}
                onBlur={() => log.blur(exercise, i)}
                inputMode="numeric"
                aria-label={`חזרות בסט ${i}`}
              />
              <span>חזרות</span>
            </label>
            {showWeight && (
              <label>
                <input
                  className="rx-input"
                  value={v.weight}
                  onChange={(e) => log.type(exercise, i, { weight: cleanKg(e.target.value) })}
                  onBlur={() => log.blur(exercise, i)}
                  inputMode="decimal"
                  aria-label={`משקל בסט ${i}`}
                />
                <span>ק״ג</span>
              </label>
            )}
          </div>
        );
      })}
    </section>
  );
}
