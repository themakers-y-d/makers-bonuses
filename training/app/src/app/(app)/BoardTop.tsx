"use client";

import { type ReactNode, useState } from "react";
import { ArrowLeftRight, CalendarDays, Check, Flag, Pencil, Play, Plus, Trash2, Undo2, X } from "lucide-react";
import { type TrainingDay, dayLabel, formatDayLong } from "@/lib/training";
import type { DayPlan } from "@/lib/program";
import { type Clash, tagName } from "@/lib/coach";
import { onDay, weekday } from "@/lib/week-plan";
import { mmss } from "./WorkoutClock";
import type { SetLog } from "./useSetLog";
import type { Workout } from "./useWorkout";
import { LETTERS } from "./WeekPlan";
import { SectionLine, lineOf } from "./Section";
import { useSure } from "./parts";
import { type PrintData, type RoomModel, Thumb, Words } from "./rooms";

// ── The day on screen ────────────────────────────────────────────────────────
// The strip says which day, this says what is in it, and one big button says
// what to do. Everything that changes a choice stands in one quiet row under it.

function Act({ icon, onClick, open, children }: { icon: ReactNode; onClick: () => void; open?: boolean; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={open}>
      {icon}
      {children}
    </button>
  );
}
const ICON = { size: 19, strokeWidth: 2.4, "aria-hidden": true } as const;

// The same row for every planned workout, today or ahead: another workout,
// another day, or off the week.
export type Seat = {
  dates: { date: string; open: boolean; n: string | null }[]; // the seven days of its week, and what stands there
  onMove: (to: string) => void;
  onDrop: () => void;
};
function SeatActs({ date, seat, onChange, children }: { date: string; seat: Seat | null; onChange: () => void; children?: ReactNode }) {
  const [moving, setMoving] = useState(false);
  return (
    <>
      <div className="bd-acts">
        <Act icon={<ArrowLeftRight {...ICON} />} onClick={onChange}>
          אימון אחר
        </Act>
        {seat && (
          <Act icon={<CalendarDays {...ICON} />} open={moving} onClick={() => setMoving(!moving)}>
            יום אחר
          </Act>
        )}
        {seat && (
          <Act icon={<X {...ICON} />} onClick={seat.onDrop}>
            להוריד
          </Act>
        )}
        {children}
      </div>
      {seat && moving && (
        <div className="bd-move" role="group" aria-label="לאיזה יום להעביר">
          {seat.dates.map((d, i) => (
            <button
              key={d.date}
              type="button"
              disabled={!d.open}
              aria-pressed={d.date === date}
              aria-label={`${weekday(d.date)}${d.n ? `, שם עכשיו אימון ${d.n}` : ""}`}
              onClick={() => {
                setMoving(false);
                if (d.date !== date) seat.onMove(d.date);
              }}
            >
              {LETTERS[i]}
              {d.n && <small className="rx-n">{d.n}</small>}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// ── Today ────────────────────────────────────────────────────────────────────
export function Hero({
  day,
  plan,
  today,
  wk,
  done,
  total,
  note,
  rest,
  savedMinutes,
  seat,
  back,
  onBack,
  others,
  onOther,
  onChange,
  onCancel,
}: {
  day: TrainingDay;
  plan: DayPlan | null;
  today: string;
  wk: Workout;
  done: number;
  total: number;
  note: string | null;
  rest: boolean; // nothing stands on the strip today
  savedMinutes: number | null;
  seat: Seat | null; // it stands on the strip today
  back: TrainingDay | null; // the owner picked another one, this is what was here
  onBack: () => void;
  others: { day: TrainingDay; done: number }[]; // also marked today
  onOther: (id: string) => void;
  onChange: () => void;
  onCancel: () => void;
}) {
  const here = wk.state?.dayId === day.id ? wk.state : null;
  const running = !!here && here.finishedMin === null;
  const closed = !!here && here.finishedMin !== null;
  const elsewhere = wk.active && !here;
  const minutes = savedMinutes ?? here?.finishedMin ?? null;
  const [sure, ask] = useSure();
  const [leave, askLeave] = useSure();
  const begin = () => wk.begin(day.id, undefined, minutes);
  // Something to end: a workout that is going on, or sets marked here that were
  // never closed with a length.
  const canEnd = running || (done > 0 && !here && !elsewhere && savedMinutes === null);
  const [stop, askStop] = useSure();
  const end = () => wk.begin(day.id, "end", minutes);
  return (
    <section className="bd-hero" aria-label="היום">
      <p>
        <b>היום</b>, {formatDayLong(today)} · {dayLabel(day)}
      </p>
      <h1 className="rx-cas">
        <Words>{day.name}</Words>
      </h1>
      {(done > 0 || closed) && (
        <p>
          {done} מתוך {total} סטים{minutes ? `, ${minutes} דקות` : ""}
        </p>
      )}
      {note && !here && <p>{note}</p>}
      {leave && elsewhere && <p role="status">האימון שהתחלת ייעצר. הסטים שסימנת בו נשמרים.</p>}
      <button type="button" className="bd-cta rx-cas" data-soft={rest && !here && !elsewhere ? "" : undefined} onClick={() => (elsewhere ? askLeave(begin) : begin())}>
        {closed ? <Check size={26} strokeWidth={3} aria-hidden /> : <Play size={24} fill="currentColor" aria-hidden />}
        <span>
          <Words>
            {closed
              ? "האימון נסגר"
              : elsewhere
                ? leave
                  ? "כן, לעבור"
                  : "לעבור לאימון הזה"
                : running || done > 0
                  ? "להמשיך באימון"
                  : rest
                    ? "לעשות אותו היום"
                  : plan
                    ? `להתחיל אימון, ${plan.minutes} דקות`
                    : "להתחיל אימון"}
          </Words>
        </span>
      </button>
      {canEnd && (
        <button type="button" className="bd-end rx-cas" onClick={() => (running && wk.midClock ? askStop(end) : end())}>
          <Flag size={22} strokeWidth={2.4} aria-hidden />
          <span>{stop && wk.midClock ? "השעון ייעצר. לסיים?" : "סיום אימון"}</span>
        </button>
      )}
      <SeatActs date={today} seat={done === 0 ? seat : null} onChange={onChange}>
        {back && done === 0 && (
          <Act icon={<Undo2 {...ICON} />} onClick={onBack}>
            בחזרה ל{dayLabel(back)}
          </Act>
        )}
        {done > 0 && (
          <Act icon={<Trash2 {...ICON} />} onClick={() => ask(onCancel)}>
            {sure ? "בטוח? לבטל הכל" : "ביטול הסימונים"}
          </Act>
        )}
      </SeatActs>
      {others.map((o) => (
        <button key={o.day.id} type="button" className="bd-other" onClick={() => onOther(o.day.id)}>
          היום סומן גם {dayLabel(o.day)}, {o.done === 1 ? "סט אחד" : `${o.done} סטים`}. <b>לראות</b>
        </button>
      ))}
    </section>
  );
}

// ── A day ahead: what is planned, and every way to change it ─────────────────
export function DayAhead({
  date,
  day,
  rooms,
  clash,
  seat,
  onToday,
  onChange,
}: {
  date: string;
  day: TrainingDay | null;
  rooms: RoomModel[];
  clash: Clash | null; // a workout of the same kind of load, too near
  seat: Seat | null; // null = a week that cannot be changed now
  onToday: () => void;
  onChange: () => void;
}) {
  if (!day) {
    return (
      <section className="bd-hero" aria-label={formatDayLong(date)}>
        <p>{formatDayLong(date)}</p>
        <h1 className="rx-cas">מנוחה</h1>
        {seat && (
          <button type="button" className="bd-cta rx-cas" data-soft="" onClick={onChange}>
            <Plus size={24} strokeWidth={2.6} aria-hidden /> <span>להוסיף אימון</span>
          </button>
        )}
      </section>
    );
  }
  return (
    <>
      <section className="bd-hero" aria-label={formatDayLong(date)}>
        <p>
          {formatDayLong(date)} · {dayLabel(day)}
        </p>
        <h1 className="rx-cas">
          <Words>{day.name}</Words>
        </h1>
        {clash && <p>יש {tagName(clash.tag)} גם {onDay(clash.date)}. צריך {clash.hours} שעות ביניהם.</p>}
        <button type="button" className="bd-cta rx-cas" data-soft="" onClick={onToday}>
          <Play size={24} fill="currentColor" aria-hidden /> <span>לעשות אותו היום</span>
        </button>
        {seat && <SeatActs date={date} seat={seat} onChange={onChange} />}
      </section>
      <div className="sc-list">
        {rooms.map((r) => (
          <SectionLine key={r.group.key} {...lineOf(r)} side={r.group.block ? `${r.group.block.minutes} ד׳` : undefined} share={0} />
        ))}
      </div>
    </>
  );
}

// ── A day behind: what was marked, and the way to correct it ─────────────────
export type PastWorkout = { id: string; day: TrainingDay | null; done: number; total: number; print: PrintData | null };

export function DayPast({ date, list, onFix }: { date: string; list: PastWorkout[]; onFix: (id: string) => void }) {
  return (
    <section className="bd-hero" aria-label={formatDayLong(date)}>
      <p>{formatDayLong(date)}</p>
      {list.length === 0 && <h1 className="rx-cas">לא סומן אימון</h1>}
      {list.map((w) => (
        <div key={w.id} className="bd-past">
          <Thumb data={w.print} />
          <div>
            <h1 className="rx-cas">
              <Words>{w.day?.name ?? "אימון חופשי"}</Words>
            </h1>
            <p>
              {w.day ? `${dayLabel(w.day)}, ` : ""}
              {w.done} מתוך {w.total} סטים
            </p>
            {w.day && (
              <div className="bd-acts">
                <Act icon={<Pencil {...ICON} />} onClick={() => onFix(w.id)}>
                  לתקן או לבטל סימון
                </Act>
              </div>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}

export function Waiting({ log }: { log: SetLog }) {
  const what = log.waitingSets > 0 ? `${log.waitingSets === 1 ? "סט אחד ממתין" : `${log.waitingSets} סטים ממתינים`} לשמירה` : "סיכום האימון ממתין לשמירה";
  return (
    <div className="bd-waiting" data-ask={log.needsLogin ? "" : undefined} role="status">
      <span>{log.needsLogin ? "צריך להתחבר מחדש. הסטים שמורים." : `${what}. הכל שמור בטלפון.`}</span>
      {log.needsLogin && (
        <button type="button" onClick={() => window.location.assign("/login")}>
          התחברות
        </button>
      )}
      {log.needsReload && (
        <button type="button" onClick={() => window.location.reload()}>
          לטעון מחדש
        </button>
      )}
    </div>
  );
}

// ── Warm up: the first line of the workout ───────────────────────────────────
export function Warmup({
  plan,
  open,
  elsewhere,
  onToggle,
  onStart,
}: {
  plan: DayPlan;
  open: boolean;
  elsewhere: boolean; // another workout is running, and this would stop it
  onToggle: () => void;
  onStart: () => void;
}) {
  const [leave, askLeave] = useSure();
  const minutes = String(Math.round(plan.warmup.reduce((n, s) => n + s.seconds, 0) / 60));
  return (
    <>
      <SectionLine id="room-warm" world="neutral" n={minutes} unit="דקות" title="חימום" sub={`${plan.warmup.length} שלבים`} open={open} onTap={onToggle} />
      {open && (
        <div className="bd-warm rx-deep" data-rw="neutral">
          <ol className="bd-steps">
            {plan.warmup.map((s) => (
              <li key={s.name}>
                <b>{s.name}</b>
                <span className="rx-n">{mmss(s.seconds)}</span>
                <small>{s.detail}</small>
              </li>
            ))}
          </ol>
          <button type="button" className="rx-btn" data-main="" onClick={() => (elsewhere ? askLeave(onStart) : onStart())}>
            <Play size={18} fill="currentColor" aria-hidden /> {leave && elsewhere ? "לעצור את האימון השני?" : "למסך החימום"}
          </button>
        </div>
      )}
    </>
  );
}
