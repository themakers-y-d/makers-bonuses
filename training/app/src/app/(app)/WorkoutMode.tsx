"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  Flag,
  ListChecks,
  Pause,
  Play,
  Plus,
  SkipForward,
  Timer,
  X,
} from "lucide-react";
import { type TrainingDay, type TrainingExercise, type TrainingSession, type TrainingSet, type TrainingTime, youtubeVideo } from "@/lib/training";
import { type ExerciseMemory, loadText } from "@/lib/coach";
import type { World } from "@/lib/kinds";
import type { Clip } from "@/lib/clips";
import { stationName } from "@/lib/program";
import { type Stage, emomSlot, restSeconds } from "@/lib/stages";
import { type WorkoutClockApi, clockFace, mmss } from "./WorkoutClock";
import type { SetLog } from "./useSetLog";
import type { Workout } from "./useWorkout";
import type { BodyCheckApi } from "./useBodyCheck";
import { DemoSheet, SetsSheet, SkipSheet } from "./WorkoutSheets";
import { BodyStage, EmomStage, SetsStage, WarmupStage } from "./WorkoutStages";
import { RaceStage } from "./Race";
import { FinishStage } from "./Finish";
import { roomView, worldAt } from "./room-view";
import { SectionLine, lineOf } from "./Section";
import { Face, type RoomModel, type Tone, Water, Words, calm, growRoom, useGroundTint } from "./rooms";
import { lockScroll } from "./rooms/scroll-lock";
import { Numbers, hasReps, hasWeight } from "./ExerciseSheet";
import { Swipe } from "./Swipe";
import { Sheet, TimerChoice, usePartTimer } from "./parts";

// ── Workout mode ─────────────────────────────────────────────────────────────
// The board is for choosing and looking back; this is for the
// workout itself. One thing on the screen, a number that reads from across the
// room, and every button in reach of the thumb. A section is a room in the
// colour of what it trains, and time is water: the screen drains into the colour
// of what comes next.

export type StageOf<K extends Stage["kind"]> = Extract<Stage, { kind: K }>;
type SheetName = "sets" | "demo" | "timer" | "map" | "skip" | "end";

type Props = {
  wk: Workout;
  log: SetLog;
  clock: WorkoutClockApi;
  memory: Map<string, ExerciseMemory>;
  day: TrainingDay;
  today: string;
  data: { sessions: TrainingSession[]; sets: TrainingSet[]; exercises: TrainingExercise[]; times: TrainingTime[] };
  body: BodyCheckApi;
  orderedDays: TrainingDay[];
  clips: Clip[] | null;
};

// What every stage gets.
export type View = Props & {
  stage: Stage;
  room: RoomModel | null; // of a stage with exercises
  own: Workout["clockOf"]; // the clock of this very stage
  ticking: boolean;
  elapsed: number; // seconds of the workout
  close: () => void;
  go: (to: number) => void; // to another stage, through its card
  openSheet: (s: SheetName) => void;
  fixing: Fixing | null; // the saved set whose numbers are being corrected
  fix: (f: Fixing | null) => void;
};

// What is typed waits here and is written when the owner is done with it: the rest can
// end in the middle of a number, and "1" of "16" is not a set.
type Fixing = { key: string; reps: string; weight: string };

// The screen stays on from the first tap to the last, also between clocks.
const IDLE_MS = 30 * 60000;

function useScreenOn(clockRuns: boolean) {
  const runs = useRef(clockRuns);
  useEffect(() => {
    runs.current = clockRuns;
  }, [clockRuns]);
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    let gone = false;
    let lock: { release: () => Promise<void> } | null = null;
    let last = Date.now();
    function ask() {
      if (document.visibilityState !== "visible") return;
      nav.wakeLock
        ?.request("screen")
        .then((l) => {
          lock?.release().catch(() => {});
          lock = l;
          if (gone) l.release().catch(() => {});
        })
        .catch(() => {});
    }
    function here() {
      last = Date.now();
      ask();
    }
    // Left on a bench with nothing running: let the phone sleep.
    const idle = window.setInterval(() => {
      if (runs.current) last = Date.now();
      else if (lock && Date.now() - last > IDLE_MS) {
        lock.release().catch(() => {});
        lock = null;
      }
    }, 60000);
    const touch = () => {
      last = Date.now();
      if (!lock) ask();
    };
    ask();
    document.addEventListener("visibilitychange", here);
    window.addEventListener("pointerdown", touch);
    return () => {
      gone = true;
      window.clearInterval(idle);
      document.removeEventListener("visibilitychange", here);
      window.removeEventListener("pointerdown", touch);
      lock?.release().catch(() => {});
    };
  }, []);
}

function useNow(ms: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

// One frame of the workout. With water it stands twice, in two tones.
type Pour = { id: string; left: number; total: number; paused: boolean; wet: Tone; dry: Tone; rising?: boolean };

export function Screen({
  v,
  title,
  tone = "room",
  water,
  dock,
  children,
}: {
  v: View;
  title: string;
  tone?: Tone | "page"; // page = paper, not a room
  water?: Pour;
  dock?: React.ReactNode;
  children: React.ReactNode;
}) {
  const inside = (
    <>
      <header className="wm-head">
        <h1 className="rx-cas">
          {v.wk.state!.asking ? (
            <Words>{title}</Words>
          ) : (
            <button type="button" onClick={() => v.openSheet("map")} aria-label={`${title}, לכל חלקי האימון`}>
              <span>
                <Words>{title}</Words>
              </span>
              <ChevronDown size={22} strokeWidth={2.4} aria-hidden />
            </button>
          )}
        </h1>
        <span className="wm-elapsed" aria-label="זמן האימון">
          {mmss(Math.floor(v.elapsed))}
        </span>
        <button type="button" className="wm-out" onClick={v.close} aria-label="חזרה ללוח, האימון ממשיך">
          ללוח
          <ChevronDown size={24} strokeWidth={2.4} aria-hidden />
        </button>
      </header>
      <Segments v={v} />
      <main className="wm-main" data-water={water ? "" : undefined}>
        {children}
      </main>
      {dock && <div className="wm-dock">{dock}</div>}
      <Notices v={v} />
      {!v.wk.state!.asking && v.stage.kind !== "finish" && <Tools v={v} />}
    </>
  );
  if (tone === "page") return <div className="rx-face rx-page wm-page">{inside}</div>;
  if (!water) return <Face tone={tone}>{inside}</Face>;
  const { id, ...pour } = water;
  return (
    <Water key={id} {...pour}>
      {inside}
    </Water>
  );
}

export function WorkoutMode(props: Props) {
  const { wk, log, clock, memory, today, day } = props;
  const state = wk.state!;
  const stage = wk.stages[state.stage];
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [fixing, setFixing] = useState<Fixing | null>(null);
  if (fixing && fixing.key !== savedKey(state.saved)) setFixing(null); // another set was saved, or this one undone
  const [card, setCard] = useState<World | null>(null); // the room the owner is walking out of
  const box = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const now = useNow(1000);
  useScreenOn(!!clock.run && !clock.paused && !clock.finished);

  const world = state.asking ? "neutral" : worldAt(wk.stages, state.stage);
  const page = !state.asking && stage?.kind === "finish";
  useGroundTint(box, page ? "page" : world);

  useEffect(() => lockScroll(), []);
  // A message of the board would stand on the main button here. Its undo is also
  // in the sets of the section.
  useEffect(() => {
    toast.dismiss("skip");
    toast.dismiss("clear-sets");
  }, []);

  // A screen that was replaced takes the focus with it, and Escape needs one.
  useEffect(() => {
    if (document.activeElement === document.body) box.current?.focus({ preventScroll: true });
  });

  // In: the room on the board opens to the edges, with its object.
  useLayoutEffect(() => {
    const full = box.current;
    if (!full) return;
    const from = objectOnBoard(full);
    if (from) void growRoom(full, from);
    else if (!calm()) full.animate([{ opacity: 0, transform: "translateY(24px)" }, { opacity: 1, transform: "none" }], { duration: 260, easing: "cubic-bezier(.2,.9,.25,1)" });
  }, []);

  const room = useMemo(
    () => (stage && "group" in stage ? roomView(stage.group, stage, log, memory, today) : null),
    [stage, log, memory, today],
  );
  if (!stage) return null;

  const own = wk.clockOf && wk.clockOf.key === stage.key ? wk.clockOf : null;
  const ticking = !!own && !clock.finished;
  const elapsed = Math.max(0, ((state.endedAt ?? now) - state.startedAt) / 1000);

  // Out: the same way back. The workout goes on either way.
  async function close() {
    if (leaving.current) return;
    leaving.current = true;
    const full = box.current;
    const from = full && objectOnBoard(full);
    if (full && from) await growRoom(full, from, true);
    wk.close();
  }
  function go(to: number) {
    const next = wk.stages[to];
    if (next && "group" in next && to > state.stage && !calm()) setCard(world);
    wk.go(to);
  }

  const v: View = {
    ...props,
    stage,
    room,
    own,
    ticking,
    elapsed,
    close,
    go,
    openSheet: setSheet,
    fixing,
    fix: setFixing,
  };
  const cardAt = (d: -1 | 1) => {
    const to = state.stage + d;
    const next = state.asking || card ? null : wk.stages[to];
    if (!next) return null;
    const { world, n, unit, title } = lineAt(v, next);
    return { to, world, n, unit, title };
  };

  return createPortal(
    <div
      ref={box}
      className="wm"
      dir="rtl"
      data-rw={world}
      data-page={page ? "" : undefined}
      role="dialog"
      aria-modal="true"
      aria-label={`אימון: ${day.name}`}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") void close();
      }}
    >
      <div className="rx-ground" />
      {state.asking ? (
        <BodyStage v={v} />
      ) : stage.kind === "warmup" ? (
        <WarmupStage v={v} />
      ) : stage.kind === "emom" ? (
        <EmomStage v={v} stage={stage} />
      ) : stage.kind === "finish" ? (
        <FinishStage v={v} minutes={Math.max(1, state.guess ?? 0, Math.round(elapsed / 60))} />
      ) : stage.race !== null ? (
        <RaceStage key={stage.key} v={v} stage={stage} rounds={stage.race} />
      ) : (
        <SetsStage key={stage.key} v={v} stage={stage} />
      )}
      <Swipe box={box} cardAt={cardAt} stopsClock={ticking} onGo={(to) => to !== state.stage && wk.go(to)} />
      {card && room && <RoomCard from={card} room={room} onDone={() => setCard(null)} />}
      {sheet && (sheet === "map" || stage.kind !== "finish") && <Sheets v={v} name={sheet} world={world} onClose={() => setSheet(null)} />}
    </div>,
    document.body,
  );
}

// The same object, as it stands on the board under this screen. Only when it can
// be seen there.
function objectOnBoard(full: HTMLElement): HTMLElement | null {
  const id = full.querySelector<HTMLElement>("[data-hero]")?.dataset.ex;
  const el = id ? document.querySelector<HTMLElement>(`.bd .rx-obj[data-ex="${id}"]`) : null;
  if (!el) return null;
  const { top, bottom } = el.getBoundingClientRect();
  return bottom > 0 && top < window.innerHeight ? el : null;
}

// ── Walking into the next room ───────────────────────────────────────────────
// The owner is there from the first moment. The card only tells which room it is, and
// any tap skips it.
const CARD = { in: 320, stay: 630, out: 360 };

function RoomCard({ from, room, onDone }: { from: World; room: RoomModel; onDone: () => void }) {
  const wall = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    const el = card.current;
    if (!el || !wall.current) return;
    const { in: enter, stay, out } = CARD;
    const all = enter + stay + out;
    const o = { duration: all, fill: "both" as const };
    const walk = el.animate(
      [
        { transform: "translateX(-100%)", easing: "cubic-bezier(.2,.8,.2,1)" },
        { transform: "none", offset: enter / all },
        { transform: "none", offset: (enter + stay) / all, easing: "cubic-bezier(.6,0,.2,1)" },
        { transform: "translateX(100%)" },
      ],
      o,
    );
    const gone = wall.current.animate([{ opacity: 1 }, { opacity: 1, offset: enter / all }, { opacity: 0, offset: enter / all }, { opacity: 0 }], o);
    walk.finished.then(() => done.current()).catch(() => {});
    return () => {
      walk.cancel();
      gone.cancel();
    };
  }, []);
  const { sign } = room;
  return (
    <div className="wm-walk" onClick={onDone} aria-hidden="true">
      <div ref={wall} className="rx-ground" data-rw={from} />
      <div ref={card} className="wm-card rx-deep">
        <span className="rx-unit">{sign.unit}</span>
        <span className="rx-n" data-len={sign.n.length}>
          {sign.n}
        </span>
        <span className="rx-cas">
          <Words>{sign.title}</Words>
        </span>
      </div>
    </div>
  );
}

// ── The sections, in the proportion of their minutes ─────────────────────────
function stageShare(s: Stage, log: SetLog): number {
  if (s.kind !== "emom" && s.kind !== "sets") return 0;
  const total = s.group.exercises.reduce((n, e) => n + log.planned(e), 0);
  const done = s.group.exercises.reduce((n, e) => n + log.doneCount(e), 0);
  return total > 0 ? done / total : 0;
}

function Segments({ v: { wk, log, clock } }: { v: View }) {
  const at = wk.state!.stage;
  return (
    <div className="wm-segs" role="img" aria-label={`שלב ${at + 1} מתוך ${wk.stages.length}`}>
      {wk.stages.map((s, i) => {
        let share = stageShare(s, log);
        if (s.kind === "warmup") {
          share = i < at ? 1 : wk.clockOf?.kind === "warmup" && clock.total > 0 ? Math.min(1, clock.elapsed / clock.total) : 0;
        }
        return (
          <span key={s.key} data-now={i === at ? "" : undefined} style={{ flexGrow: Math.max(3, s.minutes) }}>
            <i style={{ transform: `scaleX(${share})` }} />
          </span>
        );
      })}
    </div>
  );
}

// ── Under the main button ────────────────────────────────────────────────────
function Notices({ v: { wk, log, clock } }: { v: View }) {
  return (
    <>
      {log.waitingSets > 0 && (
        <p className="wm-quiet">
          {log.waitingSets === 1 ? "סט אחד ממתין" : `${log.waitingSets} סטים ממתינים`} לשמירה
          {log.needsLogin ? ", צריך להתחבר מחדש" : ""}
        </p>
      )}
      {clock.soundLost && (
        <p className="wm-quiet" role="alert">
          הצליל נעצר. נגיעה אחת במסך מחזירה את הגונג
        </p>
      )}
      {clock.run && !wk.clockOf && <LooseClock clock={clock} />}
    </>
  );
}

// A timer that is not the stage's own clock (the part timer).
function LooseClock({ clock }: { clock: WorkoutClockApi }) {
  return (
    <div className="wm-loose" role="timer">
      <b className="rx-n">{clockFace(clock)}</b>
      <span>{clock.finished ? "הטיימר נגמר" : "טיימר"}</span>
      {!clock.finished && (
        <button type="button" onClick={clock.togglePause} aria-label={clock.paused ? "להמשיך את הטיימר" : "להשהות את הטיימר"}>
          {clock.paused ? <Play size={22} strokeWidth={2.4} /> : <Pause size={22} strokeWidth={2.4} />}
        </button>
      )}
      <button type="button" onClick={clock.stop} aria-label="לסגור את הטיימר">
        <X size={22} strokeWidth={2.4} />
      </button>
    </div>
  );
}

function Tools({ v: { wk, stage, go, openSheet } }: { v: View }) {
  const exercises = stage.kind === "emom" || stage.kind === "sets";
  return (
    <nav className="wm-tools" aria-label="כלים">
      {exercises && (
        <button type="button" onClick={() => openSheet("sets")}>
          <ListChecks size={26} strokeWidth={2.2} />
          <span>סטים</span>
        </button>
      )}
      {exercises && (
        <button type="button" onClick={() => openSheet("demo")}>
          <Play size={26} strokeWidth={2.2} />
          <span>{"group" in stage && stage.group.exercises.some((e) => youtubeVideo(e.video_url)) ? "הדגמה" : "הסבר"}</span>
        </button>
      )}
      <button type="button" onClick={() => openSheet("timer")}>
        <Timer size={26} strokeWidth={2.2} />
        <span>טיימר</span>
      </button>
      <button type="button" onClick={() => (wk.midClock ? openSheet("end") : go(wk.stages.length - 1))} aria-label="סיום האימון">
        <Flag size={26} strokeWidth={2.2} />
        <span>סיום</span>
      </button>
    </nav>
  );
}

function Sheets({ v, name, world, onClose }: { v: View; name: SheetName; world: World; onClose: () => void }) {
  const { wk, own, ticking, clock, stage, room } = v;
  if (name === "map") return <MapSheet v={v} onClose={onClose} />;
  if (name === "end") return <EndSheet v={v} world={world} onClose={onClose} />;
  if (name === "timer" || !room || stage.kind === "warmup" || stage.kind === "finish") {
    return (
      <Sheet world={world} title="טיימר" onClose={onClose}>
        <TimerSheet v={v} />
      </Sheet>
    );
  }
  if (name === "skip") return <SkipSheet v={v} stage={stage} world={world} onClose={onClose} />;
  if (name === "sets") return <SetsSheet v={v} room={room} world={world} onClose={onClose} />;
  const now =
    stage.kind === "emom"
      ? own && ticking
        ? emomSlot(stage.emom, own.from + clock.index).exercise
        : stage.group.exercises[0]
      : (stage.slots[wk.currentSlot(stage)]?.exercise ?? stage.group.exercises[0]);
  return <DemoSheet list={stage.group.exercises} first={now.id} world={world} onClose={onClose} />;
}

// A section in one line: on the sheet of the whole workout, and on the card of a swipe.
function lineAt({ wk, log, memory, today }: View, s: Stage) {
  if ("group" in s) return lineOf(roomView(s.group, s, log, memory, today));
  return s.kind === "warmup"
    ? { world: "neutral" as const, n: String(s.minutes), unit: "דקות", title: s.title, sub: `${wk.plan?.warmup.length ?? 0} שלבים`, side: undefined }
    : { world: "neutral" as const, n: "", unit: "", title: "סיום", sub: "דקות, הערה ושמירה", side: undefined };
}

// The whole workout on one sheet. A tap goes there.
function MapSheet({ v, onClose }: { v: View; onClose: () => void }) {
  const { wk, own, ticking } = v;
  const at = wk.state!.stage;
  return (
    <Sheet title="כל האימון" onClose={onClose}>
      {ticking && own?.kind !== "rest" && <p className="pt-quiet">מעבר לחלק אחר עוצר את השעון. מה שסומן נשאר.</p>}
      <div className="sc-list">
        {wk.stages.map((s, i) => {
          const line = lineAt(v, s);
          return (
            <SectionLine
              key={s.key}
              {...line}
              side={i === at ? "כאן" : line.side}
              now={i === at}
              onTap={() => {
                onClose();
                if (i !== at) v.go(i);
              }}
            />
          );
        })}
      </div>
    </Sheet>
  );
}

// The end from the middle of a clock asks first. Without one it goes straight to
// the finish screen: nothing is saved there yet, and it has a way back.
function EndSheet({ v, world, onClose }: { v: View; world: World; onClose: () => void }) {
  return (
    <Sheet world={world} title="לסיים את האימון?" onClose={onClose}>
      <div className="pt-edit">
        <p>השעון עדיין רץ, והסיום יעצור אותו. מה שסומן נשאר.</p>
        <button
          type="button"
          className="rx-btn"
          data-main=""
          onClick={() => {
            onClose();
            v.go(v.wk.stages.length - 1);
          }}
        >
          <Flag size={22} strokeWidth={2.4} aria-hidden />
          <span>לעצור ולסיים</span>
        </button>
        <button type="button" className="rx-btn" onClick={onClose}>
          להמשיך להתאמן
        </button>
      </div>
    </Sheet>
  );
}

function TimerSheet({ v }: { v: View }) {
  const { stage, clock, ticking } = v;
  const t = usePartTimer(
    stage.title,
    stage.kind === "sets" ? restSeconds(stage.group, "after") : stage.minutes * 60,
    clock,
  );
  return (
    <div className="pt-edit">
      {ticking && <p className="pt-quiet">טיימר חדש עוצר את השעון שרץ עכשיו.</p>}
      <TimerChoice t={t} />
      <button type="button" className="rx-btn" data-main="" onClick={t.toggle}>
        {t.running ? <X size={22} strokeWidth={2.4} aria-hidden /> : <Play size={20} fill="currentColor" aria-hidden />}
        <span>
          <Words>{t.running ? `לעצור, ${t.face}` : t.direction === "up" ? "להתחיל שעון עולה" : `להתחיל ${t.face}`}</Words>
        </span>
      </button>
    </div>
  );
}

// What was just saved, one tap to take it back (and one more to put it back).
// The numbers of it open in place, and the rest goes on under them.
export function Saved({ v }: { v: View }) {
  const { wk, log, data } = v;
  const saved = wk.state!.saved;
  const exercise = saved && data.exercises.find((e) => e.id === saved.exerciseId);
  if (!saved || !exercise) return <div className="wm-saved" data-empty="" aria-hidden />;
  if (saved.set === 0) {
    return (
      <button type="button" className="wm-saved" onClick={() => wk.unskip([exercise])}>
        <SkipForward size={20} strokeWidth={2.4} aria-hidden />
        <span>{log.doneCount(exercise) > 0 ? `${stationName(exercise.name)}: היום רק ${log.doneCount(exercise)} סטים` : `דילגת על ${stationName(exercise.name)}`}</span>
        <b>להחזיר</b>
      </button>
    );
  }
  const { done, reps, weight } = log.value(exercise, saved.set);
  if (done && (hasReps(exercise, reps) || hasWeight(exercise, weight))) {
    const key = savedKey(saved)!;
    const open = v.fixing;
    const typed = !!open && (open.reps !== reps || open.weight !== weight);
    const write = (to: Omit<Fixing, "key">) => log.fix(exercise, saved.set, { reps: to.reps, weight: to.weight });
    const step = (to: Fixing) => {
      v.fix(to);
      write(to);
    };
    return (
      <>
        {open && (
          <div
            className="wm-fix"
            onBlur={() => typed && write(open)}
            onKeyDown={(e) => e.key === "Enter" && e.target instanceof HTMLInputElement && e.target.blur()}
          >
            <Numbers
              exercise={exercise}
              reps={open.reps}
              weight={open.weight}
              showReps={hasReps(exercise, reps)}
              showWeight={hasWeight(exercise, weight)}
              of={` בסט ${saved.set} שנשמר`}
              onReps={(r, typing) => (typing ? v.fix : step)({ ...open, reps: r })}
              onWeight={(w, typing) => (typing ? v.fix : step)({ ...open, weight: w })}
            />
          </div>
        )}
        <div className="wm-saved">
          <button type="button" aria-expanded={!!open}
            onClick={() => {
              if (typed) write(open);
              v.fix(open ? null : { key, reps, weight });
            }}
          >
            <Check size={20} strokeWidth={3} aria-hidden />
            <span>
              {saved.count > 1 ? `נשמרו ${saved.count} סטים, האחרון ` : ""}
              {stationName(exercise.name)}, {`סט\u00a0${saved.set}`}
              {loadText(reps, weight) && <span>{loadText(reps, weight)}</span>}
            </span>
            <b>{typed ? "לשמור" : open ? "לסגור" : "תיקון"}</b>
          </button>
          <button type="button" onClick={() => wk.tapSet(exercise, saved.set)}>
            <b>לבטל</b>
          </button>
        </div>
      </>
    );
  }
  return (
    <button type="button" className="wm-saved" aria-pressed={done} onClick={() => wk.tapSet(exercise, saved.set)}>
      {done ? <Check size={20} strokeWidth={3} aria-hidden /> : <Plus size={20} strokeWidth={2.4} aria-hidden />}
      <span>
        {done && saved.count > 1 ? `נשמרו ${saved.count} סטים, האחרון ` : done ? "נשמר: " : "לא סומן: "}
        {stationName(exercise.name)}, סט {saved.set}
      </span>
      <b>{done ? "לבטל" : "לסמן"}</b>
    </button>
  );
}

function savedKey(saved: { exerciseId: string; set: number } | null): string | null {
  return saved && `${saved.exerciseId}|${saved.set}`;
}

// The way on, with the name of what comes next.
export function NextStage({ v }: { v: View }) {
  const to = v.wk.nextOf(v.wk.state!.stage);
  const next = v.wk.stages[to];
  if (!next) return null;
  return (
    <button type="button" className="wm-big" onClick={() => v.go(to)}>
      <span>
        <Words>{next.kind === "finish" ? "לסיום האימון" : `הבא: ${next.title}`}</Words>
      </span>
    </button>
  );
}
