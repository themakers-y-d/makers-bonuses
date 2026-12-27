"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { type TrainingDay, type TrainingExercise, addDays, exercisesOf, localDateKey } from "@/lib/training";
import { type DayPlan, stationName } from "@/lib/program";
import { doseOf, loadText } from "@/lib/coach";
import { doubleTap } from "@/lib/double-tap";
import {
  type RestKind,
  type Slot,
  type Stage,
  emomSlot,
  groupBlocks,
  restSeconds,
  stagesOf,
} from "@/lib/stages";
import type { ClockStep, WorkoutClockApi } from "./WorkoutClock";
import { elapsedOf } from "./WorkoutClock";
import type { SetLog } from "./useSetLog";
import { enqueueMeta, takeBackTime } from "./set-store";
import { setOff } from "./today-choice";
import { type RaceRun, raceKey, raceLeftAt, raceOver, togglePause } from "@/lib/race";
import {
  type WorkoutState,
  getNoWorkout,
  getWorkout,
  leftAt,
  patchWorkout,
  rememberRest,
  runSeconds,
  savedRest,
  setWorkout,
  startAfterFinish,
  subscribeWorkout,
  touchWorkout,
} from "./workout-store";

// ── Today, also for a tab that stayed open overnight ─────────────────────────
// Computed after mount (the server renders in UTC), and again every time the
// app comes back to the front: iOS keeps a tab alive for days, and yesterday's
// date would log this morning's sets on yesterday. A workout that crosses
// midnight keeps its own date until it is over.
const OVERNIGHT_MS = 3 * 3600000;

export function useToday(fixed?: string): string | null {
  const router = useRouter();
  const [today, setToday] = useState<string | null>(fixed ?? null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (fixed) return;
    function check() {
      if (document.visibilityState !== "visible") return;
      const w = getWorkout();
      const now = localDateKey(new Date());
      const live = w && w.finishedMin === null && w.date === addDays(now, -1) && Date.now() - w.lastAt < OVERNIGHT_MS;
      setToday(live ? w.date : now);
    }
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
    };
  }, [fixed]);
  useEffect(() => {
    if (shown.current && today && shown.current !== today) router.refresh();
    shown.current = today;
  }, [today, router]);
  return today;
}

// ── The workout itself ───────────────────────────────────────────────────────
// Lives on the board, not in the full screen view, so an EMOM goes on being
// logged while the board is on the screen.
// The end of the workout holds a race that is still going on. Back in it, it
// goes on from the same second when the owner says so.
function held(race: RaceRun | null | undefined, now: number): RaceRun | null {
  return race && race.pausedAt === null ? togglePause(race, now) : (race ?? null);
}

export function useWorkout(
  today: string | null,
  days: TrainingDay[],
  exercises: TrainingExercise[],
  clock: WorkoutClockApi,
  log: SetLog,
  options: {
    lighter: ReadonlySet<string>; // one set less today, see lib/light-day.ts
    askBody: boolean; // the body check opens a workout that starts now
  },
) {
  const { lighter, askBody } = options;
  const raw = useSyncExternalStore(subscribeWorkout, getWorkout, getNoWorkout);
  const state = raw && raw.date === today ? raw : null;

  const planOf = useCallback(
    (dayId: string): { plan: DayPlan | null; stages: Stage[]; dayKey: string } => {
      const day = days.find((d) => d.id === dayId);
      const plan = day?.plan ?? null;
      return { plan, stages: stagesOf(plan, groupBlocks(plan, exercisesOf(dayId, exercises)), lighter), dayKey: day?.key ?? "" };
    },
    [days, exercises, lighter],
  );
  const dayId = state?.dayId ?? null;
  const { plan, stages, dayKey } = useMemo(
    () => (dayId ? planOf(dayId) : { plan: null, stages: [] as Stage[], dayKey: "" }),
    [dayId, planOf],
  );
  const active = !!state && state.finishedMin === null;

  // Yesterday's workout is not resumed.
  useEffect(() => {
    if (today && getWorkout() && getWorkout()!.date !== today) setWorkout(null);
  }, [today]);

  // Nor one whose workout or stage is not in the program any more.
  const { stop } = clock;
  const lost = !!state && days.length > 0 && (!days.some((d) => d.id === state.dayId) || !stages[state.stage]);
  useEffect(() => {
    if (!lost) return;
    if (getWorkout()?.clock) stop();
    setWorkout(null);
  }, [lost, stop]);

  // ── The clock and the state follow each other ──
  const restored = useRef(false);
  const { restore } = clock;
  useEffect(() => {
    if (!today || restored.current) return;
    // A task later, so the double mount of development does not stop it.
    const id = window.setTimeout(() => {
      restored.current = true;
      const w = getWorkout();
      if (!w || w.date !== today || !w.clock) return;
      const { run, kind } = w.clock;
      const now = Date.now();
      const total = runSeconds(run);
      const over = !run.pausedAt && elapsedOf(run, now) >= total;
      const left = leftAt(w, now);
      if (left !== null) {
        const held = { ...run, pausedAt: left };
        patchWorkout({ clock: { ...w.clock, run: held } });
        restore(held);
      } else if (over && kind !== "emom") {
        patchWorkout({ clock: null, ...(kind === "warmup" ? { stage: w.stage + 1 } : {}) });
      } else restore(run);
      touchWorkout();
    }, 0);
    return () => window.clearTimeout(id);
  }, [today, restore]);

  const run = clock.run;
  useEffect(() => {
    const c = getWorkout()?.clock;
    if (!c || !restored.current) return;
    if (run?.id !== c.run.id) patchWorkout({ clock: null });
    else if (run !== c.run) patchWorkout({ clock: { ...c, run } });
  }, [run]);

  const mine = state?.clock && run?.id === state.clock.run.id ? state.clock : null;

  // The same for a tab that stayed alive: before anything is logged, and before
  // a new sign of life hides how long the owner was gone.
  const { holdAt } = clock;
  const holdIfLeft = useCallback((): boolean => {
    const w = getWorkout();
    const left = w && leftAt(w, Date.now());
    if (!w?.clock || left === null) return false;
    const held = holdAt(left);
    if (!held) return false;
    patchWorkout({ clock: { ...w.clock, run: held } });
    return true;
  }, [holdAt]);

  // ── The race: a gong on every full minute, like every other clock ──
  // Here and not in the race's own screen, so it goes on over the board too. In
  // another section of the workout it is silent.
  const { setBeat } = clock;
  const at = state ? stages[state.stage] : undefined;
  const atRace = at && "group" in at ? raceKey(dayKey, at.group) : "";
  const onRace = active && atRace !== "" && state.race?.blockKey === atRace;
  const race = onRace && !raceOver(state.race!) ? state.race! : null;
  useEffect(() => {
    if (!race) return;
    const { startedAt, pausedAt, pausedTotal } = race;
    setBeat({ startedAt, pausedAt, pausedTotal, until: raceLeftAt(race) });
  }, [race, setBeat]);
  const racing = !!race;
  useEffect(() => {
    if (racing) return () => setBeat(null);
  }, [racing, setBeat]);

  // ── EMOM: a minute that ran out by itself is a set done ──
  // Works from the clock's position, so minutes that passed with the phone
  // locked are all here at once. A skipped minute is looked at and left open.
  const { index, finished } = clock;
  const { mark, off } = log;
  useEffect(() => {
    const w = getWorkout();
    const c = w?.clock;
    if (!w || !c || c.kind !== "emom" || !run || run.id !== c.run.id) return;
    const stage = stages.find((s) => s.key === c.key);
    if (stage?.kind !== "emom" || holdIfLeft()) return;
    const passed = finished ? run.steps.length : index;
    const fresh: number[] = [];
    for (let k = 0; k < passed; k += 1) if (!c.handled.includes(k)) fresh.push(k);
    if (fresh.length === 0) return;
    patchWorkout({ clock: { ...c, run, handled: [...c.handled, ...fresh] } });
    let count = 0;
    let last: WorkoutState["saved"] = null;
    for (const k of fresh) {
      const { exercise, set } = emomSlot(stage.emom, c.from + k);
      if (set > exercise.sets_count || off(exercise)) continue;
      const skipped = run.skipped.includes(k);
      if (!skipped && mark(exercise, set)) count += 1;
      last = { exerciseId: exercise.id, set, count, skipped };
    }
    if (last) patchWorkout({ saved: { ...last, count } });
  }, [index, finished, run, stages, mark, off, holdIfLeft]);

  // ── Signs of life ──
  useEffect(() => {
    if (!active) return;
    const beat = () => {
      holdIfLeft();
      touchWorkout();
    };
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") beat();
    }, 10000);
    document.addEventListener("visibilitychange", beat);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", beat);
    };
  }, [active, holdIfLeft]);

  // ── Actions ──
  const actions = useMemo(() => {
    const cur = () => getWorkout()!;
    const stageNow = () => stages[cur().stage];
    const ownsClock = () => !!cur().clock;

    function stopMine() {
      if (!ownsClock()) return;
      patchWorkout({ clock: null });
      clock.stop();
    }

    // The minute it goes on from, never one of a skipped station: that one is only
    // rest. Past the last minute when nothing is left to do.
    function emomFrom({ emom }: Extract<Stage, { kind: "emom" }>): number {
      let from = 1;
      for (let m = emom.minutes; m >= 1 && from === 1; m -= 1) {
        const { exercise, set } = emomSlot(emom, m);
        if (log.value(exercise, set).done) from = m + 1;
      }
      for (let m = from; m <= emom.minutes; m += 1) if (!log.off(emomSlot(emom, m).exercise)) return m;
      return emom.minutes + 1;
    }

    function startEmom(stage: Extract<Stage, { kind: "emom" }>, from: number) {
      const { emom } = stage;
      const steps: ClockStep[] = [];
      for (let m = from; m <= emom.minutes; m += 1) {
        const { exercise, set } = emomSlot(emom, m);
        const v = log.value(exercise, set);
        const load = loadText(v.reps, v.weight) || doseOf(exercise).text;
        steps.push({
          label: log.off(exercise) ? "מנוחה" : stationName(exercise.name),
          sub: `דקה ${m} מתוך ${emom.minutes}${load && !log.off(exercise) ? ` · ${load}` : ""}`,
          seconds: 60,
        });
      }
      const started = clock.start({ title: stage.title, steps });
      if (started) patchWorkout({ clock: { kind: "emom", key: stage.key, from, handled: [], run: started }, saved: null });
    }

    function restKey(stageKey: string, kind: RestKind) {
      return `${dayKey}:${stageKey}:${kind}`;
    }
    function restFor(stage: Extract<Stage, { kind: "sets" }>, kind: RestKind): number {
      return savedRest(restKey(stage.key, kind)) ?? restSeconds(stage.group, kind);
    }
    // rested = seconds of this rest that already passed (its length was changed).
    function startRest(stage: Extract<Stage, { kind: "sets" }>, kind: RestKind, seconds: number, next: Slot | null, rested = 0) {
      const started = clock.start({
        title: "המנוחה",
        steps: [{ label: "מנוחה", sub: next ? `הבא: ${stationName(next.exercise.name)}` : stage.title, seconds }],
      });
      if (started) patchWorkout({ clock: { kind: "rest", key: stage.key, from: rested, rest: kind, handled: [], run: started } });
    }

    // The set the owner is on: the first open one from their place in the order.
    // gone = skipped in this very tap, the log does not know it yet.
    function currentSlot(stage: Extract<Stage, { kind: "sets" }>, from = cur().cursor[stage.key] ?? 0, gone?: ReadonlySet<string>): number {
      for (let k = from; k < stage.slots.length; k += 1) {
        const s = stage.slots[k];
        if (!gone?.has(s.exercise.id) && !log.off(s.exercise) && !log.value(s.exercise, s.set).done) return k;
      }
      return -1;
    }
    // The rest on the way from one set to another. Not the one written on the
    // first: with its partner skipped, a set is followed by the next round.
    function restInto(stage: Extract<Stage, { kind: "sets" }>, from: number, to: number): RestKind {
      return stage.group.block && stage.slots[to].set === stage.slots[from].set ? "between" : "after";
    }
    // After a skip: the clock and the rest fit what comes now.
    function settle(gone?: ReadonlySet<string>) {
      const stage = stageNow();
      const w = cur();
      if (!stage || !("group" in stage)) return;
      const out = (e: TrainingExercise) => !!gone?.has(e.id) || log.off(e);
      const { race } = w;
      if (stage.kind === "sets" && stage.race !== null) {
        // For time it is all of it or nothing. A time that was finished stays.
        if (!stage.group.exercises.every(out) || !race || raceOver(race) || race.blockKey !== raceKey(dayKey, stage.group)) return;
        stopMine();
        patchWorkout({ race: null });
        return;
      }
      if (stage.kind === "emom") {
        if (!stage.group.exercises.some((e) => !out(e) && log.doneCount(e) < log.planned(e))) stopMine();
        return;
      }
      const c = w.clock?.kind === "rest" ? w.clock : null;
      const k = currentSlot(stage, undefined, gone);
      if (k < 0) {
        if (c) stopMine();
        return;
      }
      const { lastSet } = w;
      if (!lastSet || lastSet.key !== stage.key || !stage.slots[lastSet.slot] || !(c || w.open)) return;
      if (c?.run.pausedAt) return; // the owner stopped it, it does not start by itself
      const kind = restInto(stage, lastSet.slot, k);
      if (kind === lastSet.rest) return;
      patchWorkout({ lastSet: { ...lastSet, rest: kind } });
      const now = Date.now();
      const rested = Math.round(c ? c.from + elapsedOf(c.run, now) : (now - lastSet.at) / 1000);
      const seconds = restFor(stage, kind);
      if (seconds > rested) startRest(stage, kind, seconds - rested, stage.slots[k], rested);
      else if (c) stopMine();
    }
    // Done with these for today: the sets that are open are not asked for any
    // more, and what was marked stays. From the board and from the workout.
    function skip(list: TrainingExercise[]) {
      const gone = new Set(list.filter((e) => !log.off(e)).map((e) => e.id));
      if (gone.size === 0 || !today) return;
      setOff(today, [...gone], true);
      const w = getWorkout();
      const stage = w && w.date === today ? stages[w.stage] : null;
      if (!stage || !("group" in stage) || !stage.group.exercises.some((e) => gone.has(e.id))) return;
      settle(gone);
      patchWorkout({ saved: { exerciseId: [...gone][gone.size - 1], set: 0, count: 0, skipped: true } });
    }
    const place = (key: string, k: number) => ({ cursor: { ...cur().cursor, [key]: k } });

    function firstOpenStage(id: string): number {
      const list = planOf(id).stages;
      const all = list.flatMap((s) => (s.kind === "emom" || s.kind === "sets" ? s.group.exercises : []));
      if (!all.some((e) => log.doneCount(e) > 0)) return 0;
      const k = list.findIndex(
        (s) => (s.kind === "emom" || s.kind === "sets") && s.group.exercises.some((e) => log.doneCount(e) < log.planned(e)),
      );
      return k < 0 ? list.length - 1 : k;
    }

    return {
      // minutes = the length saved for a workout that is closed and reopened.
      begin(id: string, atKey?: string, minutes?: number | null) {
        touchWorkout(); // hours away are taken out before the end is set
        const w = getWorkout();
        const now = Date.now();
        const at = atKey ? planOf(id).stages.findIndex((s) => s.key === atKey) : -1;
        if (w && w.date === today && w.dayId === id) {
          // Reopened after it was closed: the time in between is not workout, so
          // it stands at the length that was saved and goes on from there.
          const back =
            w.finishedMin !== null
              ? { finishedMin: null, guess: null, startedAt: now - (minutes ?? w.finishedMin) * 60000, lastAt: now, endedAt: now }
              : {};
          const leaves = at >= 0 && stages[at]?.kind !== "finish";
          const move = at >= 0 && at !== w.stage;
          const ends = move && !leaves;
          if (move && w.clock) clock.stop();
          setWorkout({ ...w, ...back, open: true, ...(at >= 0 ? { stage: at } : {}), ...(leaves ? { endedAt: null, startedAt: startAfterFinish({ ...w, ...back }, now) } : {}), ...(ends ? { endedAt: now, before: w.stage, asking: false, race: held(w.race, now) } : {}), ...(move ? { clock: null, saved: null } : {}) });
          return;
        }
        if (w?.clock) clock.stop();
        const open = firstOpenStage(id);
        const stage = at >= 0 ? at : open;
        const of = planOf(id);
        // Everything was marked on the board and no clock ever ran: the time of
        // this tap is not the length of the workout.
        const ends = of.stages[stage]?.kind === "finish";
        setWorkout({
          date: today!,
          dayId: id,
          startedAt: now,
          lastAt: now,
          stage,
          asking: askBody && stage === 0,
          open: true,
          cursor: {},
          clock: null,
          saved: null,
          endedAt: ends ? now : null,
          finishedMin: null,
          before: ends ? open : null,
          guess: ends ? (minutes ?? of.plan?.minutes ?? null) : null,
        });
      },
      close: () => patchWorkout({ open: false }),
      asked: () => patchWorkout({ asking: false }),
      go(to: number) {
        touchWorkout();
        stopMine();
        const stage = Math.max(0, Math.min(stages.length - 1, to));
        const now = Date.now();
        const w = cur();
        patchWorkout(
          stages[stage].kind === "finish"
            ? { stage, saved: null, endedAt: w.endedAt ?? now, race: held(w.race, now), ...(w.stage !== stage ? { before: w.stage } : {}) }
            : { stage, saved: null, endedAt: null, startedAt: startAfterFinish(w, now) },
        );
        touchWorkout();
      },
      startWarmup() {
        if (!plan) return;
        const started = clock.start({
          title: "החימום",
          steps: plan.warmup.map((s) => ({ label: s.name, sub: s.detail, seconds: s.seconds })),
        });
        if (started) patchWorkout({ clock: { kind: "warmup", key: "warm", from: 1, handled: [], run: started } });
      },
      emomFrom,
      startEmom,
      stopClock: stopMine,
      restFor,
      currentSlot,
      restInto,

      // The next stage with something to do in it.
      nextOf(at: number): number {
        for (let k = at + 1; k < stages.length; k += 1) {
          const s = stages[k];
          if (!("group" in s) || s.group.exercises.some((e) => !log.off(e))) return k;
        }
        return stages.length - 1;
      },

      // "סיימתי סט": save, move on, and rest if the block rests here.
      doneSet() {
        const stage = stageNow();
        if (stage?.kind !== "sets") return;
        const k = currentSlot(stage);
        if (k < 0 || doubleTap("done-set")) return; // one button for every exercise, so one name
        const { exercise, set } = stage.slots[k];
        log.mark(exercise, set);
        touchWorkout();
        const next = currentSlot(stage, k + 1);
        const kind = next >= 0 ? restInto(stage, k, next) : "after";
        const seconds = next >= 0 ? restFor(stage, kind) : 0;
        patchWorkout({
          ...place(stage.key, k + 1),
          saved: { exerciseId: exercise.id, set, count: 1, skipped: false },
          lastSet: { key: stage.key, slot: k, at: Date.now(), rest: kind },
        });
        if (seconds > 0) startRest(stage, kind, seconds, stage.slots[next]);
        else stopMine();
      },
      skipSet() {
        const stage = stageNow();
        if (stage?.kind !== "sets") return;
        const k = currentSlot(stage);
        if (k < 0) return;
        patchWorkout({ ...place(stage.key, k + 1), saved: null });
        settle();
      },
      skip,
      // The section ends here, with what was done in it.
      endStage() {
        const stage = stageNow();
        if (!stage || !("group" in stage)) return;
        const open = (e: TrainingExercise) =>
          stage.kind === "sets"
            ? stage.slots.some((s) => s.exercise.id === e.id && !log.value(e, s.set).done)
            : Array.from({ length: stage.emom.minutes }, (_, k) => emomSlot(stage.emom, k + 1)).some(
                (s) => s.exercise.id === e.id && !log.value(e, s.set).done,
              );
        skip(stage.group.exercises.filter(open));
        stopMine();
        // Also when every set was marked by hand and there was nothing to skip.
        const { race } = cur();
        if (race && !raceOver(race) && race.blockKey === raceKey(dayKey, stage.group)) patchWorkout({ race: null });
      },
      // Back to them, each from its first open set, wherever the owner is now.
      unskip(list: TrainingExercise[]) {
        if (!today) return;
        const ids = new Set(list.map((e) => e.id));
        setOff(today, [...ids], false);
        const w = getWorkout();
        if (!w || w.date !== today) return;
        const cursor = { ...w.cursor };
        for (const s of stages) {
          if (s.kind !== "sets") continue;
          const k = s.slots.findIndex((x) => ids.has(x.exercise.id) && !log.value(x.exercise, x.set).done);
          if (k >= 0 && k < (cursor[s.key] ?? 0)) cursor[s.key] = k;
        }
        patchWorkout({ cursor, ...(w.saved?.set === 0 && ids.has(w.saved.exerciseId) ? { saved: null } : {}) });
      },
      // A tap on a set: done becomes open and the owner is back on it, open becomes
      // done without moving them or starting a rest.
      tapSet(exercise: TrainingExercise, set: number) {
        const was = log.value(exercise, set).done;
        log.toggle(exercise, set);
        const stage = stageNow();
        if (!was || stage?.kind !== "sets") return;
        const k = stage.slots.findIndex((s) => s.exercise.id === exercise.id && s.set === set);
        if (k < 0) return;
        if (cur().clock?.kind === "rest") stopMine();
        patchWorkout({ ...place(stage.key, k), saved: null, lastSet: null });
      },
      // Another rest, from the moment this one began, and remembered.
      changeRest(kind: RestKind, seconds: number) {
        const stage = stageNow();
        if (stage?.kind !== "sets") return;
        rememberRest(restKey(stage.key, kind), seconds);
        const c = cur().clock;
        if (c?.kind !== "rest") return;
        const rested = Math.round(c.from + elapsedOf(c.run, Date.now()));
        const k = currentSlot(stage);
        if (seconds > rested) startRest(stage, kind, seconds - rested, k >= 0 ? stage.slots[k] : null, rested);
        else stopMine();
      },
      finish(minutes: number, notes: string | undefined) {
        const w = cur();
        stopMine();
        clock.stop(); // also a free timer: closed is quiet
        enqueueMeta(w.date, w.dayId, { durationMin: minutes, ...(notes !== undefined ? { notes } : {}) });
        patchWorkout({ finishedMin: minutes, open: false, saved: null });
      },
      // The rest after round n of a block done for time. The race itself is in
      // useRace, on its own clock.
      restAfterRound(n: number) {
        const stage = stageNow();
        if (stage?.kind !== "sets") return;
        const next = stage.slots.find((s) => s.set === n + 1) ?? null;
        const seconds = next ? restFor(stage, "after") : 0;
        if (seconds > 0) startRest(stage, "after", seconds, next);
        else stopMine();
      },
      discard() {
        const w = cur();
        stopMine();
        clock.stop();
        if (w.race) takeBackTime(w.date, w.dayId, w.race);
        setWorkout(null);
      },
    };
  }, [clock, dayKey, log, plan, planOf, stages, today, askBody]);

  // A clock the owner would lose by ending the workout now. A rest is not one.
  const midClock = active && ((!!mine && mine.kind !== "rest" && !clock.finished) || (!!race && race.pausedAt === null));

  return { ...actions, state, active, plan, stages, planOf, clockOf: mine, midClock };
}

export type Workout = ReturnType<typeof useWorkout>;
