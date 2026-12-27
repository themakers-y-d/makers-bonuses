"use client";

import { type CSSProperties, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { TrainingDay, TrainingExercise, TrainingSession } from "@/lib/training";
import type { SetRow } from "@/lib/progress";
import { type SetValue, enqueueSets, getServerState, getState, subscribe } from "../set-store";
import { type FixExercise, type Numbers, type Source, cleanNumbers, fixExercises, markNumbers, startNumbers, textOf, unmarkValue } from "./set-fix";
import type { Look } from "@/lib/kinds";
import { Equipment, type PrintData, Print, Words } from "../rooms";
import { dayMonth, setsCount } from "./format";

// ── Correcting the marks of a past workout ───────────────────────────────────
// A cell per set, with the numbers a tap would write already on it. Every tap
// goes into the same queue the board uses, so it works without reception and
// the last tap wins. Sets that were logged before keep their own numbers.

export type FixData = {
  days: TrainingDay[];
  exercises: TrainingExercise[];
  sessions: TrainingSession[];
  sets: SetRow[]; // unmarked rows too: they hold numbers written that day
  prints: Map<string, PrintData>; // by session, of the rows above
  look: (name: string) => Look;
  today: string;
};

type Write = { ex: FixExercise; set: number; value: SetValue | null };
const cellKey = (ex: FixExercise, set: number) => `${ex.id}|${set}`;

function sourceText(s: Source, today: string): string {
  if (s.kind === "day") return "לפי מה שסימנת באותו יום.";
  if (s.kind === "unmarked") return "לפי מספרים שכתבת באותו יום בלי לסמן.";
  if (s.kind === "earlier") return `המשקל מהפעם הקודמת, ${dayMonth(s.date, today)}.`;
  return s.kind === "target" ? "לא נרשם משקל לפני כן, אז זה היעד מהתוכנית. לבדוק שזה מה שהרמת." : "";
}

export function FixSets({ session, data, onClose }: { session: TrainingSession; data: FixData; onClose: () => void }) {
  const { today } = data;
  const date = session.session_date;
  const dayId = session.day_id ?? "";
  // How it was when the correction opened: where the first numbers come from,
  // what an unmarked old set goes back to, and what "undo" returns to.
  const [start] = useState(() =>
    fixExercises(session, data.days, data.exercises, data.sets).map((ex) => ({
      ex,
      numbers: startNumbers(ex, session, data.sessions, data.sets),
      was: new Map(ex.rows.map((r) => [r.set_index, { ...textOf(r), done: r.done }])),
    })),
  );
  const [typed, setTyped] = useState<Record<string, Numbers>>({});

  const live = new Map(data.sets.filter((s) => s.session_id === session.id).map((s) => [`${s.exercise_id}|${s.set_index}`, s]));
  const rows = start.map(({ ex, numbers, was }) => {
    const fields = typed[ex.id] ?? numbers;
    const clean = cleanNumbers(fields);
    const indexes = [...new Set([
      ...Array.from({ length: ex.planned }, (_, i) => i + 1),
      ...[...was].filter(([, v]) => v.done).map(([i]) => i),
    ])].sort((a, b) => a - b);
    const cells = indexes.map((set) => {
      const now = live.get(cellKey(ex, set));
      const old = was.get(set);
      const done = !!now?.done;
      const next = markNumbers(old, !!typed[ex.id], clean);
      return { set, done, shown: done ? textOf(now!) : next, next };
    });
    return { ex, was, fields, typed: !!typed[ex.id], source: numbers.source, clean, cells };
  });
  type Row = (typeof rows)[number];

  function send(writes: Write[]) {
    if (writes.length > 0) enqueueSets(writes.map(({ ex, set, value }) => ({ slot: { date, dayId, exerciseId: ex.id, set }, value })));
  }
  const openCells = (r: Row): Write[] =>
    r.cells.flatMap((c) => (!c.done && c.next && c.set <= r.ex.planned ? [{ ex: r.ex, set: c.set, value: { ...c.next, done: true } }] : []));

  // New numbers reach only the sets marked in this correction.
  function leaveField(r: Row) {
    if (!r.typed || !r.clean) return;
    const { reps, weight } = r.clean;
    send(r.cells
      .filter((c) => c.done && !r.was.get(c.set)?.done && (c.shown?.reps !== reps || c.shown?.weight !== weight))
      .map((c) => ({ ex: r.ex, set: c.set, value: { reps, weight, done: true } })));
  }

  // Everything that differs from how it was when this opened.
  const changed: Write[] = rows.flatMap((r) =>
    r.cells.flatMap((c) => {
      const old = r.was.get(c.set);
      const same = c.done === !!old?.done && (!c.done || (c.shown?.reps === old?.reps && c.shown?.weight === old?.weight));
      return same ? [] : [{ ex: r.ex, set: c.set, value: old ?? null }];
    }),
  );
  const openAll = rows.flatMap(openCells);
  // Off with everything. "להחזיר למה שהיה" stands right under it.
  const doneCells: Write[] = rows.flatMap((r) =>
    r.cells.flatMap((c) => (c.done ? [{ ex: r.ex, set: c.set, value: unmarkValue(r.was.get(c.set)) }] : [])),
  );
  const allValid = rows.every((r) => r.clean !== null);

  return (
    <div className="hx-fix" role="group" aria-label="תיקון סימון">
      <SaveState date={date} dayId={dayId} print={data.prints.get(session.id)!} />
      <p className="hx-text">לוחצים על סט כדי לסמן או לבטל. המספרים שכתובים עליו הם מה שיישמר.</p>
      {rows.map((r) => {
        const marked = r.cells.filter((c) => c.done).length;
        const open = openCells(r).length;
        const { kind, world: ink } = data.look(r.ex.name);
        const kg = Number(r.clean?.weight) || null;
        const n = r.cells.length;
        const per = n <= 5 ? Math.max(n, 3) : n === 6 ? 3 : 4;
        return (
          <div key={r.ex.id} className="hx-fix-ex" data-ri={ink}>
            <div className="hx-fix-head">
              <span className="hx-fix-obj">
                <Equipment kind={kind} kg={kg} ink={ink} level={n > 0 ? marked / n : 0} />
              </span>
              <span className="hx-grow">
                <span className="rx-cas"><Words>{r.ex.name}</Words></span>
                <span className="hx-small">{r.ex.planned > 0 ? `${marked} מתוך ${n} סומנו` : `${setsCount(marked)}. כבר לא בתוכנית, אפשר רק לבטל סימון.`}</span>
              </span>
              {r.ex.planned > 0 && (
                <button type="button" className="rx-btn" disabled={open === 0} onClick={() => send(openCells(r))} aria-label={`לסמן הכל, ${r.ex.name}`}>
                  לסמן הכל
                </button>
              )}
            </div>
            <div className="rx-cells" data-full={marked === n ? "" : undefined} style={{ "--rx-cw": `${100 / per}%` } as CSSProperties}>
              {r.cells.map((c) => {
                const lines = cellText(c.shown).map((t) => <span key={t}>{t}</span>);
                return (
                  <button
                    key={c.set}
                    type="button"
                    className="rx-cell"
                    aria-pressed={c.done}
                    aria-label={`סט ${c.set}, ${cellText(c.shown).join(", ")}`}
                    disabled={!c.done && !c.next}
                    onClick={() => {
                      if (c.done) send([{ ex: r.ex, set: c.set, value: unmarkValue(r.was.get(c.set)) }]);
                      else if (c.next) send([{ ex: r.ex, set: c.set, value: { ...c.next, done: true } }]);
                    }}
                  >
                    <span>{lines}</span>
                    <b aria-hidden="true">{lines}</b>
                  </button>
                );
              })}
            </div>
            {r.ex.planned > 0 && (
              <div className="hx-form">
                {(["weight", "reps"] as const).map((f) => (
                  <label key={f} className="rx-label">
                    {f === "weight" ? "ק״ג" : "חזרות"}
                    <input
                      className="rx-input"
                      inputMode={f === "weight" ? "decimal" : "numeric"}
                      value={r.fields[f]}
                      aria-invalid={r.clean === null}
                      onChange={(e) => setTyped((t) => ({ ...t, [r.ex.id]: { reps: r.fields.reps, weight: r.fields.weight, [f]: e.target.value } }))}
                      onBlur={() => leaveField(r)}
                    />
                  </label>
                ))}
                <p className="hx-small wide">
                  {r.clean === null
                    ? "המספרים לא תקינים, אז אי אפשר לסמן איתם."
                    : r.typed
                      ? "המספרים שכתבת. הם חלים רק על סטים שמסמנים בתיקון הזה."
                      : sourceText(r.source, today)}
                </p>
              </div>
            )}
          </div>
        );
      })}
      <div className="hx-fix-foot">
        {rows.some((r) => r.ex.planned > 0) && (
          <button type="button" className="rx-btn" data-main="" disabled={openAll.length === 0 || !allValid} onClick={() => send(openAll)}>
            <span><Words>{openAll.length === 0 ? "כל האימון מסומן" : `לסמן הכל באימון, ${setsCount(openAll.length)}`}</Words></span>
          </button>
        )}
        {doneCells.length > 0 && (
          <button type="button" className="rx-btn" onClick={() => send(doneCells)}>
            לבטל את כל הסימונים, {setsCount(doneCells.length)}
          </button>
        )}
        {changed.length > 0 && (
          <button type="button" className="rx-btn" onClick={() => { setTyped({}); send(changed); }}>
            להחזיר למה שהיה
          </button>
        )}
        <button type="button" className="rx-btn" onClick={onClose}>
          לסגור את התיקון
        </button>
      </div>
    </div>
  );
}

function cellText(n: Numbers | null): string[] {
  if (!n) return ["לא תקין"];
  const reps = n.reps === "" ? "" : n.reps === "1" ? "חזרה אחת" : `${n.reps} חזרות`;
  const lines = [n.weight === "" ? "" : `${n.weight} ק״ג`, reps].filter(Boolean);
  return lines.length > 0 ? lines : ["בלי מספרים"];
}

// Saved means the server answered. Until then the sets are only on this phone.
// The small print fills with every tap, and stays in sight while the owner marks.
function SaveState({ date, dayId, print }: { date: string; dayId: string; print: PrintData }) {
  const store = useSyncExternalStore(subscribe, getState, getServerState);
  const mine = `${date}|${dayId}|`; // the start of every slotKey of this workout
  const pending = Object.values(store.entries).filter((e) => e.kind === "set" && e.key.startsWith(mine)).length;
  const wrote = Object.keys(store.confirmed).some((k) => k.startsWith(mine));
  const text =
    pending === 0
      ? wrote ? "נשמר" : ""
      : !store.waiting && !store.needsLogin
        ? "שומר"
        : `${pending === 1 ? "שינוי אחד ממתין" : `${pending} שינויים ממתינים`} לשמירה, על הטלפון הזה בלבד.`;
  return (
    <div className="hx-fix-state">
      <span className="rx-thumb" aria-hidden="true"><Print data={print} title="" date="" crop="art" /></span>
      <div className="hx-grow">
        <span className="hx-count">{print.done} מתוך {print.total} סטים</span>
        <span className="hx-small" aria-live="polite">{text}</span>
      </div>
      {pending > 0 && store.needsLogin && <Link href="/login" className="rx-btn">להתחבר מחדש</Link>}
      {pending > 0 && store.needsReload && (
        <button type="button" className="rx-btn" onClick={() => window.location.reload()}>יש גרסה חדשה, לרענן</button>
      )}
    </div>
  );
}
