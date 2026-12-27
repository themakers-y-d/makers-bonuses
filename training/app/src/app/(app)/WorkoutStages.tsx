"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { Check, Pause, Play, Plus, SkipForward, Undo2 } from "lucide-react";
import type { SetValue } from "./set-store";
import type { TrainingExercise } from "@/lib/training";
import { AT_MAX, doseOf, loadText } from "@/lib/coach";
import { stationName } from "@/lib/program";
import { emomSlot, restOptions } from "@/lib/stages";
import { mmss } from "./WorkoutClock";
import { BodyQuestions, LighterDay } from "./BodyCheck";
import { Numbers, OpenSets } from "./ExerciseSheet";
import { NextStage, Saved, Screen, type StageOf, type View } from "./WorkoutMode";
import { worldAt } from "./room-view";
import { Equipment, Glyph, type Lift, Roll, SetCells, Sign, type StepUp, type Tone, Words, calm, doseParts } from "./rooms";

// ── The stages of the workout mode ───────────────────────────────────────────
// Every one of them is a Screen: the middle is what to do, the bottom is the
// thumb's.

const kgOf = (v: SetValue): number | null => (v.weight ? Number(v.weight) : null);
const liftIn = (v: View, e: TrainingExercise): Lift => v.room!.lifts.find((l) => l.exercise.id === e.id)!;
const shareOf = ({ log }: View, e: TrainingExercise): number => Math.min(1, log.doneCount(e) / Math.max(1, log.asked(e)));

// ── Before the first stage ───────────────────────────────────────────────────
// Four taps and it goes on by itself. When the body is low it waits for them.
const GO_ON_MS = 900;

export function BodyStage({ v }: { v: View }) {
  const { body, wk } = v;
  const { complete, low, lighter } = body;
  const moveOn = complete && !low && !lighter;
  const done = useRef(wk.asked);
  useEffect(() => {
    done.current = wk.asked;
  }, [wk.asked]);
  const now = body.answers.map((a) => a.value).join();
  // Changing an answer starts the count again.
  useEffect(() => {
    if (!moveOn) return;
    const id = window.setTimeout(() => done.current(), GO_ON_MS);
    return () => window.clearTimeout(id);
  }, [moveOn, now]);

  return (
    <Screen
      v={v}
      title="לפני שמתחילים"
      dock={
        <button
          type="button"
          className="wm-big"
          data-soft={body.answered > 0 ? undefined : ""}
          onClick={() => {
            if (!complete) body.skip();
            wk.asked();
          }}
        >
          <span>{body.answered > 0 ? "לחימום" : "לדלג, ישר לחימום"}</span>
        </button>
      }
    >
      <h2 className="wm-name rx-cas">איך הגוף היום</h2>
      <BodyQuestions body={body} />
      <LighterDay body={body} />
    </Screen>
  );
}

// ── Warm up ──────────────────────────────────────────────────────────────────
// Neutral, and it drains into the colour of the first room.
export function WarmupStage({ v }: { v: View }) {
  const { wk, clock, own, ticking } = v;
  const steps = wk.plan?.warmup ?? [];
  if (own && !ticking) {
    return (
      <Screen v={v} title="חימום" tone={{ world: worldAt(wk.stages, wk.nextOf(0)) }} dock={<NextStage v={v} />}>
        <h2 className="wm-name rx-cas" data-mid="">
          החימום נגמר
        </h2>
      </Screen>
    );
  }
  if (own) {
    const step = steps[clock.index];
    const next = steps[clock.index + 1];
    return (
      <Screen
        v={v}
        title="חימום"
        water={{
          id: String(own.run.id),
          left: Math.max(0, clock.total - clock.elapsed),
          total: clock.total,
          paused: clock.paused,
          wet: { world: "neutral" },
          dry: { world: worldAt(wk.stages, wk.nextOf(0)) },
        }}
        dock={<PauseButtons v={v} />}
      >
        <div className="rx-clock">
          <Roll value={mmss(clock.remaining)} />
        </div>
        <div className="wm-step">
          <p>{clock.paused ? "מושהה" : `${clock.index + 1} מתוך ${steps.length}`}</p>
          <h2 className="rx-cas">
            <Words>{step?.name ?? ""}</Words>
          </h2>
          <p>{step?.detail}</p>
        </div>
        <p className="wm-next">{next ? `אחר כך: ${next.name}` : "השלב האחרון"}</p>
      </Screen>
    );
  }
  return (
    <Screen
      v={v}
      title="חימום"
      dock={
        <div className="wm-pair">
          <button type="button" className="wm-big" onClick={wk.startWarmup}>
            <span>
              <Play size={24} fill="currentColor" aria-hidden /> להתחיל חימום
            </span>
          </button>
          <button type="button" className="wm-side" onClick={() => v.go(wk.nextOf(0))}>
            <SkipForward size={22} strokeWidth={2.4} aria-hidden />
            לדלג
          </button>
        </div>
      }
    >
      <Sign sign={{ n: String(wk.stages[0].minutes), unit: "דקות", title: "חימום מודרך", note: "" }} />
      <ol className="wm-steps">
        {steps.map((s) => (
          <li key={s.name} style={{ flexGrow: s.seconds }}>
            <span>{s.name}</span>
            <b className="rx-n">{mmss(s.seconds)}</b>
          </li>
        ))}
      </ol>
      <p className="wm-next">כאב חד או סחרחורת? עוצרים. לחץ בחזה? עוצרים ומתקשרים 101.</p>
    </Screen>
  );
}

// The way out of a set, of an exercise or of a whole section. It asks which.
export function SkipButton({ v, label = "לדלג" }: { v: View; label?: string }) {
  return (
    <button type="button" className="wm-side" onClick={() => v.openSheet("skip")}>
      <SkipForward size={22} strokeWidth={2.4} aria-hidden />
      {label}
    </button>
  );
}

function PauseButtons({ v }: { v: View }) {
  const { clock } = v;
  // tb-clock-acts: the sound recovery leaves taps on the clock's buttons alone.
  return (
    <div className="wm-pair tb-clock-acts">
      <button type="button" className="wm-big" onClick={clock.togglePause}>
        <span>
          {clock.paused ? <Play size={26} fill="currentColor" aria-hidden /> : <Pause size={26} fill="currentColor" aria-hidden />}
          {clock.paused ? "להמשיך" : "להשהות"}
        </span>
      </button>
      {v.stage.kind === "emom" ? (
        <SkipButton v={v} />
      ) : (
        <button type="button" className="wm-side" onClick={clock.skip}>
          <SkipForward size={22} strokeWidth={2.4} aria-hidden />
          לדלג
        </button>
      )}
    </div>
  );
}

// ── What to lift now, or after the rest: the words on one side, the iron on the other
function Subject({ v, exercise, value, above }: { v: View; exercise: TrainingExercise; value: SetValue; above: string }) {
  const lift = liftIn(v, exercise);
  const dose = doseParts(exercise, value);
  return (
    <div className="wm-subject">
      <div>
        <p>{above}</p>
        <h2 className="rx-cas">
          <Words>{lift.name}</Words>
        </h2>
        <div className="wm-dose">
          {dose.n && <span className="rx-n">{dose.n}</span>}
          <span>{dose.unit}</span>
        </div>
      </div>
      <Equipment key={exercise.id} id={exercise.id} kind={lift.kind} kg={kgOf(value)} ink={lift.ink} level={1} hero />
    </div>
  );
}

// ── EMOM ─────────────────────────────────────────────────────────────────────
// Every station owns the whole screen: the first is the room itself, the others
// flood it with their ink. One station alone takes turns with itself.
export function EmomStage({ v, stage }: { v: View; stage: StageOf<"emom"> }) {
  const { wk, log, clock, own, ticking } = v;
  const { emom, group } = stage;
  const lifts = v.room!.lifts;

  if (own && ticking) {
    const minute = own.from + clock.index;
    const cur = emomSlot(emom, minute);
    const value = log.value(cur.exercise, cur.set);
    // The run's own length: a lighter day chosen half way does not cut it.
    const minutes = own.from + own.run.steps.length - 1;
    const after = minute < minutes ? emomSlot(emom, minute + 1) : null;
    const same = after?.exercise.id === cur.exercise.id;
    const w = after ? log.value(after.exercise, after.set) : null;
    // A station the owner skipped keeps its minutes, and they are rest.
    const resting = log.off(cur.exercise);
    const restNext = !!after && log.off(after.exercise);
    const load = after && w && !same && !restNext ? loadText(w.reps, w.weight) || doseOf(after.exercise).text : "";
    const toneOf = (m: number): Tone => {
      const k = lifts.length === 1 ? (m - 1) % 2 : (m - 1) % lifts.length;
      return k === 0 ? "room" : { flood: (lifts[k] ?? lifts[0]).ink };
    };
    return (
      <Screen
        v={v}
        title={stage.title}
        water={{
          id: `${own.run.id}-${clock.index}`,
          left: clock.remaining,
          total: clock.step?.seconds ?? 60,
          paused: clock.paused,
          wet: toneOf(minute),
          dry: after ? toneOf(minute + 1) : { world: worldAt(wk.stages, wk.nextOf(wk.state!.stage)) },
        }}
        dock={
          <>
            <Saved v={v} />
            <PauseButtons v={v} />
          </>
        }
      >
        <div className="rx-clock" data-two="">
          <Roll value={String(clock.remaining).padStart(2, "0")} />
        </div>
        <Minutes stage={stage} v={v} minute={minute} />
        {resting ? (
          <div className="wm-step">
            <p>{`${clock.paused ? "מושהה, " : ""}דקה ${minute} מתוך ${minutes}`}</p>
            <h2 className="rx-cas">מנוחה</h2>
            <p>דילגת על {liftIn(v, cur.exercise).name}</p>
          </div>
        ) : (
          <Subject
            v={v}
            exercise={cur.exercise}
            value={value}
            above={`${clock.paused ? "מושהה, " : ""}דקה ${minute} מתוך ${minutes}`}
          />
        )}
        <p className="wm-next">
          {after && !same && !restNext && <Glyph kind={liftIn(v, after.exercise).kind} kg={w && kgOf(w)} ink={liftIn(v, after.exercise).ink} />}
          <span>
            {after ? "הדקה הבאה: " : "הדקה האחרונה"}
            {after && <b>{restNext ? "מנוחה" : same ? "אותו תרגיל" : liftIn(v, after.exercise).name}</b>}
            {load && `, ${load}`}
          </span>
        </p>
      </Screen>
    );
  }

  const from = wk.emomFrom(stage);
  const begun = group.exercises.some((e) => log.doneCount(e) > 0);
  if (from > emom.minutes) return <BlockDone v={v} exercises={group.exercises} />;
  return (
    <Screen
      v={v}
      title={stage.title}
      dock={
        <div className="wm-pair">
          <button type="button" className="wm-big" onClick={() => wk.startEmom(stage, from)}>
            <span>
              <Play size={24} fill="currentColor" aria-hidden />
              <span>
                <Words>{begun ? `להמשיך מדקה ${from}` : `להתחיל ${emom.minutes - from + 1} דקות`}</Words>
              </span>
            </span>
          </button>
          {begun && (
            <button type="button" className="wm-side" onClick={() => wk.startEmom(stage, 1)}>
              מהתחלה
            </button>
          )}
          <SkipButton v={v} />
        </div>
      }
    >
      <Sign sign={{ ...v.room!.sign, note: group.block?.format ?? "" }} />
      {lifts.map((l, k) => (
        <Editor key={l.exercise.id} v={v} lift={l} hero={k === 0} />
      ))}
    </Screen>
  );
}

// Every minute of the EMOM, a row for each station.
function Minutes({ v: { log }, stage, minute }: { v: View; stage: StageOf<"emom">; minute: number }) {
  const { stations, minutes } = stage.emom;
  const n = stations.length;
  return (
    <div className="wm-mins" data-zip={n === 2 ? "" : undefined} style={{ "--c": minutes / n + 0.5 } as CSSProperties} aria-hidden="true">
      {stations.map((e, s) => (
        <div key={e.id}>
          {Array.from({ length: Math.ceil((minutes - s) / n) }, (_, r) => (
            <i key={r} data-on={log.value(e, r + 1).done ? "" : undefined} data-now={r * n + s + 1 === minute ? "" : undefined} />
          ))}
        </div>
      ))}
    </div>
  );
}

// ── One exercise with its numbers, before it starts ──────────────────────────
export function Editor({ v, lift, hero, children }: { v: View; lift: Lift; hero?: boolean; children?: React.ReactNode }) {
  const { exercise } = lift;
  return (
    <section className="wm-ex" data-ri={lift.ink}>
      <Equipment id={exercise.id} kind={lift.kind} kg={lift.kg} ink={lift.ink} level={shareOf(v, exercise)} hero={hero} />
      <div>
        <h3 className="rx-cas">
          <Words>{lift.name}</Words>
        </h3>
        <div className="rx-last">{[doseOf(exercise).suffix || doseOf(exercise).text, lift.last].filter(Boolean).join(" · ")}</div>
      </div>
      {!lift.off && <OpenSets exercise={exercise} log={v.log} mem={v.memory.get(exercise.id)} />}
      {children}
    </section>
  );
}

// ── Sets with rest ───────────────────────────────────────────────────────────
// The set that was just done fills in front of them before the rest rises over it.
const FILLED_MS = 620;

export function SetsStage({ v, stage }: { v: View; stage: StageOf<"sets"> }) {
  const { wk, log, own, ticking } = v;
  const [filled, setFilled] = useState<number | null>(null);
  useEffect(() => {
    if (filled === null) return;
    const id = window.setTimeout(() => setFilled(null), FILLED_MS);
    return () => window.clearTimeout(id);
  }, [filled]);

  const k = filled ?? wk.currentSlot(stage);
  if (k < 0) return <BlockDone v={v} exercises={stage.group.exercises} />;
  if (own && ticking && filled === null) return <Rest v={v} stage={stage} k={k} />;

  const { exercise, set } = stage.slots[k];
  const lift = liftIn(v, exercise);
  const value = log.value(exercise, set);
  const dose = doseParts(exercise, value);
  const next = wk.currentSlot(stage, k + 1);
  const seconds = next >= 0 ? wk.restFor(stage, wk.restInto(stage, k, next)) : 0;
  const other = next >= 0 ? stage.slots[next].exercise : null;
  const saved = wk.state!.saved;
  const n = lift.values.length;

  function done() {
    if (filled !== null) return; // the second half of a double tap
    if (!calm()) setFilled(k);
    wk.doneSet();
  }
  const up = (to: StepUp) => log.setOpen(exercise, { reps: to.reps, weight: to.weight });

  return (
    <Screen
      v={v}
      title={stage.title}
      dock={
        <>
          {filled === null && saved && (saved.exerciseId !== exercise.id || v.fixing) && <Saved v={v} />}
          <div className="wm-pair" data-ri={lift.ink}>
            <button type="button" className="wm-big" data-ink="" onClick={done}>
              <span>
                <Check size={26} strokeWidth={3} aria-hidden /> סיימתי סט
              </span>
              <small>
                {seconds > 0
                  ? `ואז ${mmss(seconds)} מנוחה`
                  : other
                    ? `ואז ישר ל${stationName(other.name)}`
                    : "הסט האחרון בחלק הזה"}
              </small>
            </button>
            <SkipButton v={v} />
          </div>
        </>
      }
    >
      <div className="wm-lift">
        <h2 className="rx-cas">
          <Words>{lift.name}</Words>
        </h2>
        <p>
          סט <b className="rx-n">{set}</b> מתוך {log.planned(exercise)}
        </p>
      </div>
      <p className="wm-last">{lift.last}</p>
      <div className="wm-duel">
        <div className="wm-reps" data-len={dose.n.length} data-ri={lift.ink}>
          {dose.n && <span className="rx-n">{dose.n}</span>}
          <small>{dose.unit}</small>
        </div>
        <Equipment
          key={exercise.id}
          id={exercise.id}
          kind={lift.kind}
          kg={kgOf(value)}
          ink={lift.ink}
          level={shareOf(v, exercise)}
          label={`${lift.name}, סיימתי סט ${set}`}
          hero
          onTap={done}
        />
      </div>
      <Numbers
        exercise={exercise}
        reps={value.reps}
        weight={value.weight}
        onReps={(reps) => log.setOpen(exercise, { reps }, set, true)}
        onWeight={(weight) => log.setOpen(exercise, { weight }, set)}
      />
      {lift.up && !value.done && (
        <button type="button" className="rx-up" onClick={() => up(lift.up!)}>
          <Plus size={18} strokeWidth={2.6} aria-hidden />
          <span>{lift.up.label}</span>
        </button>
      )}
      {set === 1 && v.memory.get(exercise.id)?.atMax && <p className="wm-last">{AT_MAX}.</p>}
      <SetCells
        name={lift.name}
        values={lift.values}
        ink={lift.ink}
        optional={lift.optional}
        current={set}
        perRow={n > 7 ? Math.ceil(n / 2) : n}
        onToggle={(i) => wk.tapSet(exercise, i)}
      />
    </Screen>
  );
}

// The rest between the set before this one and this one. The screen floods with
// the ink of what comes, and drains as the seconds go.
function Rest({ v, stage, k }: { v: View; stage: StageOf<"sets">; k: number }) {
  const { wk, log, clock } = v;
  const own = v.own!;
  const { exercise, set } = stage.slots[k];
  const kind = own.rest ?? (k > 0 ? (stage.slots[k - 1].rest ?? "after") : "after");
  const chosen = wk.restFor(stage, kind);
  const times = Array.from(new Set([...restOptions(stage.group), chosen])).filter((t) => t > 0).sort((a, b) => a - b);
  return (
    <Screen
      v={v}
      title="מנוחה"
      water={{
        id: String(own.run.id),
        left: clock.remaining,
        total: own.from + (clock.step?.seconds ?? clock.remaining),
        paused: clock.paused,
        wet: { flood: liftIn(v, exercise).ink },
        dry: "room",
        rising: own.from === 0,
      }}
      dock={
        <>
          <Saved v={v} />
          {times.length > 1 && !v.fixing && (
            <div className="wm-opts" role="group" aria-label="אורך המנוחה">
              {times.map((t) => (
                <button key={t} type="button" dir="ltr" aria-pressed={t === chosen} onClick={() => wk.changeRest(kind, t)}>
                  {mmss(t)}
                </button>
              ))}
            </div>
          )}
          <div className="wm-pair">
            <button type="button" className="wm-big" onClick={clock.paused ? clock.togglePause : wk.stopClock}>
              <span>{clock.paused ? "להמשיך את המנוחה" : "מתחילים עכשיו"}</span>
            </button>
            <SkipButton v={v} />
          </div>
        </>
      }
    >
      <div className="rx-clock">
        <Roll value={mmss(clock.remaining)} />
      </div>
      <Subject
        v={v}
        exercise={exercise}
        value={log.value(exercise, set)}
        above={`${clock.paused ? "המנוחה מושהית" : "אחרי המנוחה"}, סט ${set} מתוך ${log.planned(exercise)}`}
      />
    </Screen>
  );
}

export function Back({ v, exercise }: { v: View; exercise: TrainingExercise }) {
  return (
    <button type="button" className="wm-back" onClick={() => v.wk.unskip([exercise])}>
      <Undo2 size={20} strokeWidth={2.4} aria-hidden />
      להחזיר את התרגיל
    </button>
  );
}

// ── A block that is over ─────────────────────────────────────────────────────
export function BlockDone({ v, exercises }: { v: View; exercises: TrainingExercise[] }) {
  const { log } = v;
  const off = exercises.filter((e) => log.off(e));
  const none = off.length > 0 && exercises.every((e) => log.doneCount(e) === 0);
  const open = exercises.reduce((n, e) => n + Math.max(0, log.planned(e) - log.doneCount(e)), 0);
  return (
    <Screen v={v} title={v.stage.title} dock={<NextStage v={v} />}>
      <h2 className="wm-name rx-cas">{none && open === 0 ? "דילגת על החלק הזה" : open > 0 ? "סוף החלק הזה" : "החלק הזה סגור"}</h2>
      <p className="wm-last">
        {off.length > 0 && open === 0 ? "אפשר להחזיר תרגיל, או להמשיך הלאה." : open > 0 ? `${open === 1 ? "סט אחד לא סומן" : `${open} סטים לא סומנו`}. נגיעה בסט מסמנת אותו.` : "כל הסטים סומנו."}
      </p>
      {exercises.map((e, k) => {
        const lift = liftIn(v, e);
        const n = lift.values.length;
        return (
          <section key={e.id} className="wm-ex" data-ri={lift.ink}>
            <Equipment id={e.id} kind={lift.kind} kg={lift.kg} ink={lift.ink} level={shareOf(v, e)} hero={k === 0} />
            <div>
              <h3 className="rx-cas">
                <Words>{lift.name}</Words>
              </h3>
              <div className="rx-last">
                {lift.off ? lift.last : `${log.doneCount(e)} מתוך ${log.planned(e)} סטים`}
              </div>
            </div>
            {lift.off && <Back v={v} exercise={e} />}
            <SetCells
              name={lift.name}
              values={lift.values}
              ink={lift.ink}
              optional={lift.optional}
              off={lift.off}
              perRow={n > 7 ? Math.ceil(n / 2) : n}
              onToggle={(i) => log.toggle(e, i)}
            />
          </section>
        );
      })}
    </Screen>
  );
}
