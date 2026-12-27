"use client";

import { useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import type { ExerciseLog, SessionLog } from "@/lib/progress";
import { movementName } from "@/lib/progress";
import { CHECKIN_FIELDS, type TrainingDaily, dayLabel, daysAgoLabel, formatDayLong } from "@/lib/training";
import { usePaths } from "@/components/paths";
import { Glyph, Print, type PrintData, Thumb, Words, growFrom } from "../rooms";
import { type FixData, FixSets } from "./FixSets";
import { dayLong, setsCount, setsLine } from "./format";

export type HistoryData = FixData & { daily: Map<string, TrainingDaily> };

// One workout: a tappable row with its print, and under it the print in full
// size and the sets as they were marked.
// The row counts what was done. What was planned is said once, inside.
export function WorkoutRow({
  log,
  open,
  onToggle,
  onLift,
  relativeTo,
  fix,
}: {
  log: SessionLog;
  open: boolean;
  onToggle: () => void;
  onLift: (name: string) => void;
  relativeTo?: string; // today: adds "לפני 3 ימים" (a month heading already gives the year)
  fix: HistoryData;
}) {
  const { session, day, done, planned } = log;
  const { home } = usePaths();
  const [fixing, setFixing] = useState(false);
  // Today has one place to mark in, the board. An old workout has something to
  // correct only if something is marked in it.
  const isToday = session.session_date >= fix.today;
  const canFix = !!day && !isToday && (done > 0 || fixing || day.active);
  // The four answers belong to the day, so two workouts on one date show the same.
  const answers = fix.daily.get(session.session_date);
  const scores = CHECKIN_FIELDS.filter((f) => answers?.[f.key] != null);
  const name = day ? day.name : "אימון חופשי";
  const print = fix.prints.get(session.id)!;
  const drawn = done > 0 || fixing;
  const thumb = useRef<HTMLSpanElement | null>(null);
  const [from, setFrom] = useState<DOMRect | null>(null); // where the big print grows from
  return (
    <div className="hx-workout">
      <button
        type="button"
        className="hx-workout-row"
        aria-expanded={open}
        onClick={() => {
          setFrom(thumb.current?.getBoundingClientRect() ?? null);
          onToggle();
        }}
      >
        <Thumb data={drawn ? print : null} hold={thumb} />
        <span className="hx-grow">
          <span className="rx-cas"><Words>{name}</Words></span>
          <span className="hx-small">
            {day ? `${dayLabel(day)} · ` : ""}
            {relativeTo
              ? `${dayLong(session.session_date, relativeTo)} · ${daysAgoLabel(session.session_date, relativeTo)}`
              : formatDayLong(session.session_date)}
          </span>
          <span className="hx-count">{done > 0 ? setsCount(done) : "לא סומן"}</span>
        </span>
        <ChevronDown size={24} className={open ? "hx-chev open" : "hx-chev"} aria-hidden="true" />
      </button>
      {open && (
        <div className="hx-detail rx-deep" data-rw={print.strips[0]?.world ?? "neutral"}>
          {drawn && <BigPrint data={print} title={name} date={`${formatDayLong(session.session_date)} ${session.session_date.slice(0, 4)}`} from={from} />}
          {!fixing && log.exercises.length > 0 && (
            <div className="hx-detail-list">
              {log.exercises.map((ex) => {
                const { kind, world } = fix.look(ex.name);
                return (
                  <button key={ex.exerciseId} type="button" className="hx-detail-ex" onClick={() => onLift(movementName(ex.name))} aria-label={`${ex.name}, לגרף`}>
                    <Glyph kind={kind} kg={topKg(ex)} ink={world} />
                    <span className="hx-grow">
                      <span className="rx-cas"><Words>{ex.name}</Words></span>
                      <span className="hx-dose">{setsLine(ex)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          {done === 0 && !fixing && <p className="hx-text">לא סומנו סטים ביום הזה.</p>}
          {(done > 0 && planned > done) || session.duration_min ? (
            <p className="hx-text">
              {[
                done > 0 && planned > done ? `${done} מתוך ${planned} סטים בתוכנית` : "",
                session.duration_min ? `${session.duration_min} דקות` : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          {scores.length > 0 && <p className="hx-text">{scores.map((f) => `${f.label} ${answers?.[f.key]}`).join(" · ")}</p>}
          {session.notes && <p className="hx-note">{session.notes}</p>}
          {isToday && day && <Link href={home} className="rx-btn">את היום מסמנים במסך האימון</Link>}
          {canFix && !fixing && (
            <button type="button" className="rx-btn" onClick={() => setFixing(true)}>
              תיקון סימון
            </button>
          )}
          {canFix && fixing && <FixSets session={session} data={fix} onClose={() => setFixing(false)} />}
        </div>
      )}
    </div>
  );
}

const topKg = (ex: ExerciseLog) => ex.sets.reduce<number | null>((m, s) => (s.weight_kg && s.weight_kg > (m ?? 0) ? s.weight_kg : m), null);

function BigPrint({ data, title, date, from }: { data: PrintData; title: string; date: string; from: DOMRect | null }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [start] = useState(from);
  useLayoutEffect(() => growFrom(box.current, start), [start]);
  return (
    <div ref={box} className="hx-print">
      <Print data={data} title={title} date={date} />
    </div>
  );
}
