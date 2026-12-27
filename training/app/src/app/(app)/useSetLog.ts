"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { type TrainingExercise, type TrainingSession, type TrainingSet, type TrainingTime, fmtKg } from "@/lib/training";
import type { ExerciseMemory } from "@/lib/coach";
import {
  type Draft,
  type SetValue,
  type SlotRef,
  dropOldDrafts,
  enqueueSets,
  flush,
  getServerState,
  getState,
  metaKey,
  onReject,
  setDrafts,
  slotKey,
  subscribe,
  timeKey,
} from "./set-store";

// ── The log of today, one source for the board and the workout mode ──────────
// What a set shows, first match wins: numbers moved on screen (draft), a write
// on its way, a write the server took, the row the page was loaded with, and
// last the prefill (last time's kg, or the target). Only the last one is not
// evidence of anything, so it is never written by itself.

export type { SetValue };
type Numbers = { reps?: string; weight?: string };

const REFUSED = {
  meta: "השרת לא קיבל את סיכום האימון.",
  body: "השרת לא קיבל את התשובה על הגוף.",
  time: "השרת לא קיבל את הזמן.",
  week: "התוכנית לא נשמרה. אם כבר אישרת תוכנית לשבוע הזה, היא זו שמופיעה.",
};

function same(a: SetValue, b: SetValue): boolean {
  return a.reps === b.reps && a.weight === b.weight && a.done === b.done;
}

export function useSetLog(
  today: string | null,
  sessions: TrainingSession[],
  sets: TrainingSet[],
  memory: Map<string, ExerciseMemory>,
  lighter: ReadonlySet<string>, // exercises whose last set is optional today
  skipped: ReadonlySet<string>, // exercises the owner is done with today, whatever was marked
) {
  const store = useSyncExternalStore(subscribe, getState, getServerState);
  const date = today ?? "";

  // Today's rows as the server sent them, by exercise and set.
  const rows = useMemo(() => {
    const ids = new Set(sessions.filter((s) => s.session_date === today).map((s) => s.id));
    const m = new Map<string, TrainingSet>();
    for (const s of sets) if (ids.has(s.session_id)) m.set(`${s.exercise_id}|${s.set_index}`, s);
    return m;
  }, [sessions, sets, today]);

  useEffect(() => {
    if (!date) return;
    dropOldDrafts(date);
    void flush();
  }, [date]);

  useEffect(
    () =>
      onReject((e) => {
        if (e.kind !== "set") {
          toast.error(REFUSED[e.kind], { id: `${e.kind}-refused` });
          return;
        }
        // Back to what the server holds, with their numbers still on the screen.
        const held = getState().confirmed[e.key];
        setDrafts({ [e.key]: e.value && !held?.done ? { value: { ...e.value, done: false } } : null });
        toast.error("השרת לא קיבל את הסט, הסימון בוטל.", { id: "set-refused" });
      }),
    [],
  );

  const api = useMemo(() => {
    const slot = (ex: TrainingExercise, i: number): SlotRef => ({ date, dayId: ex.day_id, exerciseId: ex.id, set: i });
    const untouched = (ex: TrainingExercise): SetValue => {
      const p = memory.get(ex.id)?.prefill;
      return {
        reps: p?.reps ?? (ex.target_reps != null ? String(ex.target_reps) : ""),
        weight: p?.weight ?? (ex.target_weight_kg != null ? fmtKg(Number(ex.target_weight_kg)) : ""),
        done: false,
      };
    };
    const written = (ex: TrainingExercise, i: number, s = getState()): SetValue => {
      const key = slotKey(slot(ex, i));
      const e = s.entries[key];
      if (e?.kind === "set") return e.value ?? untouched(ex);
      if (key in s.confirmed) return s.confirmed[key] ?? untouched(ex);
      const row = rows.get(`${ex.id}|${i}`);
      const base = untouched(ex);
      if (!row) return base;
      // A done set shows what was logged, blanks included.
      return {
        reps: row.reps != null ? String(row.reps) : row.done ? "" : base.reps,
        weight: row.weight_kg != null ? fmtKg(Number(row.weight_kg)) : row.done ? "" : base.weight,
        done: row.done,
      };
    };
    const value = (ex: TrainingExercise, i: number, s = getState()): SetValue =>
      s.drafts[slotKey(slot(ex, i))]?.value ?? written(ex, i, s);
    const all = (ex: TrainingExercise, s = getState()): SetValue[] =>
      Array.from({ length: ex.sets_count }, (_, k) => value(ex, k + 1, s));

    // An untap clears the row instead of saving done:false, also when the
    // numbers moved first: an undone row on the project lift would count as an
    // unclean session. So does a value typed back to what an untouched set shows.
    function put(ex: TrainingExercise, items: [number, SetValue][]) {
      const drafts: Record<string, Draft | null> = {};
      const writes = items.map(([i, v]) => {
        const clear = !v.done && (written(ex, i).done || same(v, untouched(ex)));
        drafts[slotKey(slot(ex, i))] = clear && !same(v, untouched(ex)) ? { value: v } : null;
        return { slot: slot(ex, i), value: clear ? null : v };
      });
      setDrafts(drafts);
      enqueueSets(writes);
    }

    const doneCount = (ex: TrainingExercise, s = getState()) => all(ex, s).filter((v) => v.done).length;
    // How many sets today asks for. On a lighter day one less, and a set marked
    // over it counts like any other.
    const asked = (ex: TrainingExercise): number =>
      lighter.has(ex.id) ? Math.max(ex.sets_count - 1, doneCount(ex)) : ex.sets_count;
    // Once the owner skipped the rest of it, what the owner did is all there is.
    const planned = (ex: TrainingExercise): number => (skipped.has(ex.id) ? doneCount(ex) : asked(ex));

    return {
      value,
      all,
      doneCount,
      asked,
      planned,
      off: (ex: TrainingExercise): boolean => skipped.has(ex.id),
      // The set that is there and not asked for.
      optional: (ex: TrainingExercise, i: number) => lighter.has(ex.id) && i === ex.sets_count && asked(ex) < ex.sets_count,

      toggle(ex: TrainingExercise, i: number) {
        const v = value(ex, i);
        put(ex, [[i, { ...v, done: !v.done }]]);
      },
      // Marks a set with the numbers on screen. A set already done is left alone.
      mark(ex: TrainingExercise, i: number): boolean {
        const v = value(ex, i);
        if (v.done || i > ex.sets_count) return false;
        put(ex, [[i, { ...v, done: true }]]);
        return true;
      },
      // Other numbers for a set that is done. It stays done.
      fix(ex: TrainingExercise, i: number, patch: Numbers) {
        const v = value(ex, i);
        if (v.done) put(ex, [[i, { ...v, ...patch }]]);
      },
      markAll(ex: TrainingExercise) {
        const open = all(ex)
          .map((v, k): [number, SetValue] => [k + 1, v])
          .filter(([, v]) => !v.done)
          .slice(0, planned(ex) - doneCount(ex));
        if (open.length > 0) put(ex, open.map(([i, v]) => [i, { ...v, done: true }]));
      },
      // Takes every mark off, and gives back the way to put them back. The numbers
      // stay on the screen.
      clear(list: TrainingExercise[]): () => void {
        const was = list.map((ex) => ({
          ex,
          items: all(ex)
            .map((v, k): [number, SetValue] => [k + 1, v])
            .filter(([, v]) => v.done),
        })).filter(({ items }) => items.length > 0);
        for (const { ex, items } of was) put(ex, items.map(([i, v]) => [i, { ...v, done: false }]));
        return () => {
          for (const { ex, items } of was) {
            setDrafts(Object.fromEntries(items.map(([i]) => [slotKey(slot(ex, i)), null])));
            enqueueSets(items.map(([i, v]) => ({ slot: slot(ex, i), value: v })));
          }
        };
      },
      // On screen only, for the open sets: from set `from`, or only that one.
      setOpen(ex: TrainingExercise, patch: Numbers, from = 1, only = false) {
        const drafts: Record<string, Draft> = {};
        all(ex).forEach((v, k) => {
          const i = k + 1;
          if (v.done || i < from || (only && i !== from)) return;
          drafts[slotKey(slot(ex, i))] = { value: { ...v, ...patch } };
        });
        setDrafts(drafts);
      },
      // One field of one set, while typing.
      type(ex: TrainingExercise, i: number, patch: Numbers) {
        const key = slotKey(slot(ex, i));
        const v = value(ex, i);
        setDrafts({ [key]: { value: { ...v, ...patch }, base: getState().drafts[key]?.base ?? v } });
      },
      // Leaving the field. Only typing that changed something is written.
      blur(ex: TrainingExercise, i: number) {
        const key = slotKey(slot(ex, i));
        const d = getState().drafts[key];
        if (!d?.base) return;
        if (same(d.value, d.base)) setDrafts({ [key]: same(d.value, written(ex, i)) ? null : { value: d.value } });
        else put(ex, [[i, d.value]]);
      },
    };
  }, [date, memory, rows, lighter, skipped]);

  // The workout the owner marked in today, also before the page's own rows know it.
  const queuedDayId =
    Object.values(store.entries).flatMap((e) => (e.kind === "set" && e.date === today && e.value?.done ? [e.dayId] : []))[0] ??
    Object.entries(store.confirmed).find(([k, v]) => v?.done && k.startsWith(`${date}|`))?.[0].split("|")[1] ??
    null;
  const metaOf = useCallback(
    (dayId: string) => {
      const e = store.entries[metaKey(date, dayId)] ?? store.taken[metaKey(date, dayId)];
      return e?.kind === "meta" ? e : null;
    },
    [store, date],
  );

  const metaStatus = useCallback(
    (dayId: string, hasRow: boolean): "none" | "saving" | "waiting" | "saved" => {
      const key = metaKey(date, dayId);
      if (store.entries[key]) return store.waiting ? "waiting" : "saving";
      return store.taken[key] || hasRow ? "saved" : "none";
    },
    [store, date],
  );
  // Seconds of a timed block finished today.
  const timeOf = useCallback(
    (dayId: string, blockKey: string, times: TrainingTime[], sessionId: string | undefined): number | null => {
      const e = store.entries[timeKey(date, dayId, blockKey)] ?? store.taken[timeKey(date, dayId, blockKey)];
      if (e?.kind === "time") return e.splits ? e.splits[e.splits.length - 1] : null;
      return times.find((t) => t.session_id === sessionId && t.block_key === blockKey)?.seconds ?? null;
    },
    [store, date],
  );

  // One object per change of the log, so a clock tick re-renders no exercise.
  return useMemo(
    () => ({
      ...api,
      waitingSets: store.waiting ? Object.values(store.entries).filter((e) => e.kind === "set").length : 0,
      waitingMeta: store.waiting && Object.values(store.entries).some((e) => e.kind === "meta" || e.kind === "time"),
      needsReload: store.needsReload,
      needsLogin: store.needsLogin,
      queuedDayId,
      metaOf,
      metaStatus,
      timeOf,
    }),
    [api, store, queuedDayId, metaOf, metaStatus, timeOf],
  );
}

export type SetLog = ReturnType<typeof useSetLog>;
