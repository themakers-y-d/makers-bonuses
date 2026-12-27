"use client";

import { type CSSProperties, type ReactNode, memo } from "react";
import { CheckCheck, ChevronDown, Play, Plus, SkipForward, SlidersHorizontal, Timer, Undo2, X } from "lucide-react";
import { doubleTap } from "@/lib/double-tap";
import { type TrainingExercise, youtubeVideo } from "@/lib/training";
import { type Lift, type RoomModel, type Sign as SignText, type StepUp, askedFor } from "./model";
import { Equipment } from "./Equipment";
import { SetCells } from "./SetCells";
import { Words } from "./Words";

// What a room can ask for. The names on the right are the ones that answer.
export type RoomActions = {
  toggle: (ex: TrainingExercise, set: number) => void; // log.toggle
  mark: (ex: TrainingExercise, set: number) => void; // log.mark, from a tap on the object
  markAll: (ex: TrainingExercise) => void; // log.markAll
  clear: (ex: TrainingExercise) => void; // every mark of it off
  skip: (ex: TrainingExercise, off: boolean) => void; // the rest of it, or back to it
  demo: (ex: TrainingExercise) => void;
  edit: (ex: TrainingExercise) => void; // reps, kg, every set, notes
  up: (ex: TrainingExercise, to: StepUp) => void; // log.setOpen
};

// ── One section of the workout ───────────────────────────────────────────────
export function Room({
  model,
  id,
  on,
  note,
  foot,
  onClose,
}: {
  model: RoomModel;
  id?: string;
  on: RoomActions;
  note?: ReactNode; // under the sign
  foot?: ReactNode;
  onClose?: () => void; // back to one line
}) {
  return (
    <section
      id={id}
      className="rx-room rx-deep"
      data-rw={model.world}
      aria-label={[model.group.title, model.group.block?.format].filter(Boolean).join(", ")}
    >
      <Pin sign={model.sign} done={model.done} total={model.total} />
      {onClose && (
        <button type="button" className="rx-close" onClick={onClose} aria-expanded="true" aria-label={`לסגור את ${model.sign.title}`}>
          לסגור <ChevronDown size={20} strokeWidth={2.4} aria-hidden />
        </button>
      )}
      <Sign sign={model.sign} />
      {note}
      <Lifts model={model} on={on} />
      {foot}
    </section>
  );
}

// Apart from the rest, so a clock that ticks in the foot draws no exercise.
const Lifts = memo(function Lifts({ model, on }: { model: RoomModel; on: RoomActions }) {
  const { layout, lifts, between } = model;
  if (layout === "twins") return <Twins a={lifts[0]} b={lifts[1]} between={between} on={on} />;
  if (layout === "zip") return <Zip a={lifts[0]} b={lifts[1]} on={on} />;
  return <Stack lifts={lifts} on={on} minutes={layout === "stack"} />;
});

// Stays on top while the room is on screen. useRoomTint() brings it in.
export function Pin({ sign, done, total }: { sign: SignText; done: number; total: number }) {
  return (
    <div className="rx-pin" aria-hidden="true">
      <div className="rx-pin-row">
        <span className="rx-n">{sign.n}</span>
        <span className="rx-cas">
          <Words>{sign.unit === "EMOM" ? `EMOM ${sign.title}` : sign.title}</Words>
        </span>
        <span className="rx-count">
          {total > 0 ? `${done}/${total}` : ""}
        </span>
        <span className="rx-bar" style={{ transform: `scaleX(${total ? done / total : 0})` }} />
      </div>
    </div>
  );
}

// The format as a number on the wall.
export function Sign({ sign }: { sign: SignText }) {
  return (
    <header className="rx-sign" data-len={sign.n.length}>
      <span className="rx-n">{sign.n}</span>
      <div className="rx-sign-text">
        <div className="rx-unit">{sign.unit}</div>
        <h2 className="rx-cas">
          <Words>{sign.title}</Words>
        </h2>
        {sign.note && <p>{sign.note}</p>}
      </div>
    </header>
  );
}

export function Foot({
  label,
  onStart,
  timer,
  children,
}: {
  label: string;
  onStart: () => void;
  timer: {
    face: string; // the suggested time, or the running clock
    running: boolean;
    open: boolean; // the panel with up, down and all the times
    onTap: () => void;
    onOpen: () => void;
  };
  children?: ReactNode; // the panel
}) {
  return (
    <>
      <div className="rx-foot">
        <button type="button" className="rx-go rx-cas" onClick={onStart}>
          <Play size={20} fill="currentColor" aria-hidden />
          <span>
            <Words>{label}</Words>
          </span>
        </button>
        <button type="button" className="rx-tm" onClick={timer.onTap} aria-label={timer.running ? "לעצור את הטיימר" : `להתחיל טיימר, ${timer.face}`}>
          {timer.running ? <X size={20} strokeWidth={2.4} aria-hidden /> : <Timer size={20} strokeWidth={2.4} aria-hidden />}
          <span dir="ltr">{timer.face}</span>
        </button>
        <button type="button" className="rx-tm" onClick={timer.onOpen} aria-expanded={timer.open} aria-label="בחירת זמן וכיוון">
          <ChevronDown size={20} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      {timer.open && children}
    </>
  );
}

export function TimerPanel({
  direction,
  times,
  value,
  labelOf,
  onDirection,
  onPick,
}: {
  direction: "down" | "up";
  times: number[]; // seconds
  value: number;
  labelOf: (seconds: number) => string; // mmss
  onDirection: (d: "down" | "up") => void;
  onPick: (seconds: number) => void;
}) {
  return (
    <div className="rx-tpanel" role="group" aria-label="טיימר">
      <button type="button" aria-pressed={direction === "down"} onClick={() => onDirection("down")}>
        יורד
      </button>
      <button type="button" aria-pressed={direction === "up"} onClick={() => onDirection("up")}>
        עולה
      </button>
      {direction === "down" &&
        times.map((t) => (
          <button key={t} type="button" dir="ltr" aria-pressed={t === value} onClick={() => onPick(t)}>
            {labelOf(t)}
          </button>
        ))}
    </div>
  );
}

// ── The structures ───────────────────────────────────────────────────────────
// A superset: two objects on one link, and the link says how long to breathe.
export function Twins({ a, b, between, on }: { a: Lift; b: Lift; between: number; on: RoomActions }) {
  return (
    <div className="rx-twins">
      {[a, b].map((l) => (
        <div key={l.exercise.id} className="rx-ex" data-ri={l.ink}>
          <Tool lift={l} on={on} />
          <Name lift={l} />
          <DoseLine lift={l} />
          <div className="rx-last">{l.last}</div>
          <Up lift={l} on={on} />
          <Cells lift={l} on={on} />
          <Acts lift={l} on={on} />
        </div>
      ))}
      <div className="rx-link">
        {between ? (
          <span>
            <span className="rx-lat">{between}</span>
            <br />
            <small>שניות</small>
          </span>
        ) : (
          <span>ומיד</span>
        )}
      </div>
    </div>
  );
}

// An EMOM of two: odd minutes above, even below, half a cell apart. From eight
// columns up they stand straight, so a cell never gets under 44px.
export function Zip({ a, b, on }: { a: Lift; b: Lift; on: RoomActions }) {
  const n = a.values.length;
  return (
    <>
      <Station lift={a} on={on} />
      <div className="rx-zip" data-straight={n > 7 ? "" : undefined} style={{ "--rx-c": n + 0.5 } as CSSProperties}>
        <Cells lift={a} on={on} minuteOf={(i) => 2 * i - 1} side="a" />
        <Cells lift={b} on={on} minuteOf={(i) => 2 * i} side="b" />
      </div>
      <Station lift={b} on={on} flip />
    </>
  );
}

// Any other number of stations, one under the other. In an EMOM the cells carry
// their minute.
export function Stack({ lifts, on, minutes = false }: { lifts: Lift[]; on: RoomActions; minutes?: boolean }) {
  return (
    <div className="rx-stack">
      {lifts.map((l, k) => (
        <div key={l.exercise.id}>
          <Station lift={l} on={on} flip={k % 2 === 1} />
          <Cells lift={l} on={on} minuteOf={minutes ? (i) => (i - 1) * lifts.length + k + 1 : undefined} oneRow />
        </div>
      ))}
    </div>
  );
}

export function Station({ lift, on, flip = false }: { lift: Lift; on: RoomActions; flip?: boolean }) {
  return (
    <div className="rx-ex rx-station" data-flip={flip ? "" : undefined} data-ri={lift.ink}>
      <Tool lift={lift} on={on} />
      <div className="rx-station-text">
        <Name lift={lift} />
        <DoseLine lift={lift} />
        <div className="rx-last">{lift.last}</div>
        <Up lift={lift} on={on} />
        <Acts lift={lift} on={on} />
      </div>
    </div>
  );
}

// ── The parts of one exercise ────────────────────────────────────────────────
function Tool({ lift, on }: { lift: Lift; on: RoomActions }) {
  return (
    <Equipment
      id={lift.exercise.id}
      kind={lift.kind}
      kg={lift.kg}
      ink={lift.ink}
      level={lift.done / Math.max(1, lift.off ? lift.values.length : askedFor(lift))}
      label={lift.next ? `${lift.name}, לסמן סט ${lift.next}` : `${lift.name}, ${lift.off ? lift.last : "כל הסטים סומנו"}`}
      onTap={() => {
        if (lift.next && !doubleTap()) on.mark(lift.exercise, lift.next);
      }}
    />
  );
}

function Name({ lift }: { lift: Lift }) {
  return (
    <h3 className="rx-cas">
      <Words>{lift.name}</Words>
    </h3>
  );
}

// Always there, so the two sides of a superset keep the same rows.
function Up({ lift, on }: { lift: Lift; on: RoomActions }) {
  const { up } = lift;
  return (
    <div>
      {up && (
        <button type="button" className="rx-up" onClick={() => on.up(lift.exercise, up)}>
          <Plus size={18} strokeWidth={2.6} aria-hidden />
          <span>{up.label}</span>
        </button>
      )}
    </div>
  );
}

export function DoseLine({ lift }: { lift: Lift }) {
  return (
    <div className="rx-dose">
      {lift.dose.n && <span className="rx-n">{lift.dose.n}</span>}
      <span>{lift.dose.unit}</span>
    </div>
  );
}

function Cells({
  lift,
  on,
  minuteOf,
  side,
  oneRow = false,
}: {
  lift: Lift;
  on: RoomActions;
  minuteOf?: (set: number) => number;
  side?: "a" | "b";
  oneRow?: boolean;
}) {
  // Ten in one row are 38px wide on a phone, so they go in two.
  const n = lift.values.length;
  const perRow = side || oneRow ? (n > 8 ? Math.ceil(n / 2) : n) : undefined;
  return (
    <SetCells
      name={lift.name}
      values={lift.values}
      ink={lift.ink}
      optional={lift.optional}
      off={lift.off}
      minuteOf={minuteOf}
      perRow={perRow}
      side={side}
      onToggle={(set) => on.toggle(lift.exercise, set)}
    />
  );
}

function Acts({ lift, on }: { lift: Lift; on: RoomActions }) {
  const { exercise } = lift;
  const full = lift.done >= askedFor(lift);
  return (
    <div className="rx-acts">
      {lift.off ? (
        <button type="button" onClick={() => on.skip(exercise, false)} aria-label={`להחזיר את ${lift.name}`}>
          <Undo2 size={19} strokeWidth={2.4} aria-hidden />
          להחזיר
        </button>
      ) : (
      <button
        type="button"
        onClick={() => (full ? on.clear(exercise) : on.markAll(exercise))}
        aria-label={`${full ? "לבטל" : "לסמן"} את כל הסטים של ${lift.name}`}
      >
        {full ? <Undo2 size={19} strokeWidth={2.4} aria-hidden /> : <CheckCheck size={19} strokeWidth={2.4} aria-hidden />}
        {full ? "לבטל הכל" : "לסמן הכל"}
      </button>
      )}
      {!full && (
        <button type="button" onClick={() => on.skip(exercise, true)} aria-label={`לדלג על ${lift.done > 0 ? "שאר הסטים של " : ""}${lift.name}`}>
          <SkipForward size={19} strokeWidth={2.4} aria-hidden />
          לדלג
        </button>
      )}
      {youtubeVideo(exercise.video_url) && (
        <button type="button" onClick={() => on.demo(exercise)} aria-label={`הדגמה של ${lift.name}`}>
          <Play size={19} strokeWidth={2.4} aria-hidden />
          הדגמה
        </button>
      )}
      <button type="button" onClick={() => on.edit(exercise)} aria-label={`שינוי, ${lift.name}`}>
        <SlidersHorizontal size={19} strokeWidth={2.4} aria-hidden />
        שינוי
      </button>
    </div>
  );
}
