"use client";

import "../rooms.css";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  type TrainingDay,
  type TrainingExercise,
  type TrainingSession,
  type TrainingSet,
  type TrainingDaily,
  type TrainingTime,
  addDays,
  cycleDays,
  dayLabel,
  daysAgoLabel,
  exercisesOf,
  goalExerciseOf,
} from "@/lib/training";
import { lastWorkout, movementName } from "@/lib/progress";
import { lookBook } from "@/lib/kinds";
import {
  type ExerciseMemory,
  exerciseMemory,
  restBefore,
  streakNote,
  streakOf,
  suggestNext,
  tagName,
  trainedSessions,
} from "@/lib/coach";
import { groupBlocks } from "@/lib/stages";
import { stationName } from "@/lib/program";
import { lighterExercises, lowDays } from "@/lib/light-day";
import { raceKey, rivals } from "@/lib/race";
import { roadOf } from "@/lib/road";
import type { Clip } from "@/lib/clips";
import {
  type PlanDay,
  type TrainingWeek,
  approvedRaises,
  dropDay,
  dueRaises,
  onDay,
  clashNear,
  putDay,
  standing,
  suggestPlanned,
} from "@/lib/week-plan";
import { ClockBar, useWorkoutClock } from "./WorkoutClock";
import { useSetLog } from "./useSetLog";
import { useToday, useWorkout } from "./useWorkout";
import { RaceNote } from "./Race";
import { SessionNote } from "./SessionNote";
import { Week } from "./WeekPlan";
import { useBodyCheck } from "./useBodyCheck";
import { useDroppedNotice } from "./useDroppedNotice";
import { useWeekPlan } from "./useWeekPlan";
import { WorkoutMode } from "./WorkoutMode";
import { DayAhead, DayPast, Hero, type PastWorkout, type Seat, Waiting, Warmup } from "./BoardTop";
import { DayPicker } from "./DayPicker";
import { FixSheet } from "./FixSheet";
import { BoardRoom } from "./BoardRoom";
import { BodyFold, GoalFold, Last, Resume } from "./BoardTail";
import { type ExercisePanel, ExerciseSheet } from "./ExerciseSheet";
import { type Band, bandsOf, roomView } from "./room-view";
import { type RoomActions, calm, useRoomTint } from "./rooms";
import { printsOf } from "./history/history-prints";
import { touchedWorkouts, withWrites } from "./history/set-fix";
import { enqueueMeta, enqueueTime, getServerState, getState, subscribe, timeToday } from "./set-store";
import { chooseToday, setOff, useTodayChoice } from "./today-choice";
import { getWorkout, setWorkout } from "./workout-store";
import { UNDO, WEEK_TOAST } from "./undo";
import { Fold } from "./parts";

// ── The training board ───────────────────────────────────────────────────────
// One path down the screen: the day on the strip, the workout of that
// day, its sections. A section is one line until it is tapped, and then it is a
// room in the colour of what it trains; one is open at a time. Every choice can
// be changed or taken back from where it was made. The workout itself runs in
// WorkoutMode. What is not used every day is folded at the bottom.

const NO_ROOMS = { plan: null, stages: [], rooms: [] };

export function TrainingBoard({
  owner,
  title,
  weekTarget,
  days,
  exercises,
  sessions,
  sets,
  daily,
  times = [],
  weeks = [],
  clips = null,
  fixedToday,
}: {
  owner: string; // first name, may be empty
  title: string; // the name of the program
  weekTarget: number; // workouts a week, from the plan
  days: TrainingDay[];
  exercises: TrainingExercise[];
  sessions: TrainingSession[];
  sets: TrainingSet[];
  daily: TrainingDaily[];
  times?: TrainingTime[]; // every finished timed block, not only this window
  weeks?: TrainingWeek[];
  clips?: Clip[] | null; // null = could not be read
  fixedToday?: string; // preview harness only
}) {
  const clock = useWorkoutClock();
  const today = useToday(fixedToday);
  const [shownDate, setShownDate] = useState<string | null>(null); // null = today
  const [picking, setPicking] = useState(false);
  const [fixing, setFixing] = useState<string | null>(null); // a past workout
  const [openRoom, setOpenRoom] = useState<string | null>(null); // "day:section"
  const choice = useTodayChoice(today);

  const orderedDays = useMemo(() => [...days].sort((a, b) => a.sort_order - b.sort_order), [days]);
  const cycle = useMemo(() => cycleDays(orderedDays), [orderedDays]);
  const week = useWeekPlan(today, weeks, orderedDays);
  useDroppedNotice(orderedDays);
  const raises = useMemo(() => approvedRaises(week.plans), [week.plans]);
  const memory = useMemo(
    () => (today ? exerciseMemory(exercises, sessions, sets, today, raises, lowDays(daily)) : new Map<string, ExerciseMemory>()),
    [exercises, sessions, sets, daily, today, raises],
  );
  const body = useBodyCheck(today, daily);
  const lighter = useMemo(
    () => (body.lighter ? lighterExercises(orderedDays, exercises) : new Set<string>()),
    [body.lighter, orderedDays, exercises],
  );
  const skippedToday = useMemo(() => new Set(choice.off), [choice.off]);
  const log = useSetLog(today, sessions, sets, memory, lighter, skippedToday);
  const wk = useWorkout(today, orderedDays, exercises, clock, log, {
    lighter,
    askBody: !body.complete && !body.skipped,
  });

  const trained = useMemo(() => (today ? trainedSessions(sessions, sets, today) : []), [sessions, sets, today]);
  const proposal = useMemo(
    () => (today ? week.propose({ days: orderedDays, exercises, sessions, sets, daily, times, today, weekTarget }) : null),
    [week, orderedDays, exercises, sessions, sets, daily, times, today, weekTarget],
  );
  // Marked today, by workout, before the server has answered.
  const todayDone = useMemo(
    () =>
      orderedDays.flatMap((d) => {
        const n = exercises.reduce((k, e) => (e.day_id === d.id ? k + log.doneCount(e) : k), 0);
        return n > 0 ? [{ day: d, done: n }] : [];
      }),
    [orderedDays, exercises, log],
  );
  const trainedNow = useMemo(
    () =>
      today
        ? [...todayDone.map((t) => ({ date: today, dayId: t.day.id, done: t.done })), ...trained.filter((t) => t.date !== today)]
        : [],
    [today, todayDone, trained],
  );
  // The days on the strip: approved, or as the owner changed them, or as offered.
  const planned = useMemo(() => week.shown(trainedNow, proposal), [week, trainedNow, proposal]);
  const thisWeek = useMemo(() => (week.next ? week.following(trainedNow) : planned), [week, trainedNow, planned]);
  const due = useMemo(() => {
    if (!today || !proposal) return [];
    const ids = Array.from(new Set(standing(planned).map((d) => d.dayId)));
    return dueRaises({ days: orderedDays, exercises, sessions, sets, daily, times, today, weekTarget }, ids);
  }, [proposal, planned, orderedDays, exercises, sessions, sets, daily, times, today, weekTarget]);
  const suggestion = useMemo(
    () =>
      today
        ? suggestPlanned(suggestNext(orderedDays, sessions, sets, today), orderedDays, thisWeek, trained, today)
        : null,
    [orderedDays, sessions, sets, today, thisWeek, trained],
  );

  // On screen: what was picked, else the workout in progress, else a workout
  // whose sets are still waiting on the phone, else the suggestion.
  const byId = (id: string | null | undefined) => (id ? orderedDays.find((d) => d.id === id) : undefined);
  const natural = byId(wk.state?.dayId) ?? byId(log.queuedDayId) ?? suggestion?.day ?? null;
  const day = byId(choice.dayId) ?? natural;

  const dayExercises = useMemo(() => exercisesOf(day?.id, exercises), [exercises, day]);
  const todaySession = useMemo(
    () => sessions.find((s) => s.session_date === today && s.day_id === day?.id) ?? null,
    [sessions, today, day],
  );
  const goalExercise = useMemo(() => goalExerciseOf(exercises), [exercises]);
  // The one count of the goal, here and on the server: a workout in progress
  // does not lower it.
  const road = useMemo(
    () => (today ? roadOf(goalExercise, sessions, sets, today) : null),
    [goalExercise, sessions, sets, today],
  );
  const data = useMemo(() => ({ sessions, sets, exercises, times }), [sessions, sets, exercises, times]);

  // The rooms of the workout on screen.
  const { planOf, skip, unskip } = wk;
  // Made again on every tick of a clock, and a tick must not draw the open room.
  const acts = useRef({ skip, unskip });
  useEffect(() => {
    acts.current = { skip, unskip };
  }, [skip, unskip]);
  const { plan, stages, rooms } = useMemo(() => {
    if (!today || !day) return NO_ROOMS;
    const { plan, stages } = planOf(day.id);
    const stageOf = (key: string) => stages.find((s) => s.key === key);
    return { plan, stages, rooms: groupBlocks(plan, dayExercises).map((g) => roomView(g, stageOf(g.key), log, memory, today)) };
  }, [today, day, planOf, dayExercises, log, memory]);
  const [panel, setPanel] = useState<ExercisePanel | null>(null);
  const on = useMemo((): RoomActions => {
    const show = (kind: ExercisePanel["kind"]) => (exercise: TrainingExercise) => {
      const room = rooms.find((r) => r.lifts.some((l) => l.exercise.id === exercise.id));
      const lift = room?.lifts.find((l) => l.exercise.id === exercise.id);
      if (room && lift) setPanel({ kind, exercise, world: room.world, ink: lift.ink });
    };
    return {
      toggle: log.toggle,
      mark: log.mark,
      markAll: log.markAll,
      clear: (e) => {
        const back = log.clear([e]);
        toast("הסימונים בתרגיל בוטלו", { ...UNDO, id: "clear-sets", action: { label: "להחזיר", onClick: back } });
      },
      skip: (e, off) => {
        if (off) acts.current.skip([e]);
        else {
          acts.current.unskip([e]);
          toast.dismiss("skip");
          return;
        }
        const done = log.doneCount(e);
        toast(done > 0 ? `${stationName(e.name)}: היום רק ${done === 1 ? "סט אחד" : `${done} סטים`}` : `דילגת על ${stationName(e.name)}`, {
          ...UNDO,
          id: "skip",
          action: { label: "להחזיר", onClick: () => acts.current.unskip([e]) },
        });
      },
      up: (e, { reps, weight }) => log.setOpen(e, { reps, weight }),
      demo: show("demo"),
      edit: show("edit"),
    };
  }, [log, rooms]);

  // The days before today, with what the phone just corrected over them.
  const { entries, confirmed } = useSyncExternalStore(subscribe, getState, getServerState);
  const past = useMemo(() => {
    const before = sessions.filter((x) => x.session_date !== today);
    const rows = withWrites(before, sets, { entries, confirmed });
    return { sessions: before, sets: rows, prints: printsOf(before, rows, exercises, times) };
  }, [sessions, sets, entries, confirmed, today, exercises, times]);
  const last = useMemo(() => {
    if (!today) return null;
    const before = new Set(past.sessions.map((s) => s.id));
    const rows = [...past.sets, ...sets.filter((x) => !before.has(x.session_id))];
    return lastWorkout(sessions, rows, orderedDays, exercises, today, todaySession?.id ?? null);
  }, [past, sessions, sets, orderedDays, exercises, today, todaySession]);
  const doneIn = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const s of past.sets) if (s.done) out.set(s.session_id, (out.get(s.session_id) ?? new Set()).add(s.exercise_id));
    return out;
  }, [past]);

  // What was trained on every day, in colours: only sections the owner touched.
  const doneBands = useMemo(() => {
    const out = new Map<string, Band[]>();
    const add = (date: string, list: Band[]) => out.set(date, [...(out.get(date) ?? []), ...list]);
    for (const s of past.sessions) {
      const ids = doneIn.get(s.id);
      const of = orderedDays.find((d) => d.id === s.day_id);
      if (!ids) continue;
      const list = of ? bandsOf(of, exercises, (e) => ids.has(e.id)) : [];
      add(s.session_date, list.length ? list : [{ world: "neutral", min: 10 }]);
    }
    if (today) for (const d of orderedDays) add(today, bandsOf(d, exercises, (e) => log.doneCount(e) > 0));
    if (today && out.get(today)?.length === 0) out.delete(today);
    return out;
  }, [past, doneIn, today, orderedDays, exercises, log]);

  // An open room replaces a line in place: the line the owner tapped stays under their
  // finger, and only then the room moves up to the top.
  const held = useRef<{ id: string; top: number } | null>(null);
  const toggleRoom = useCallback((dayId: string, key: string) => {
    const id = `room-${key}`;
    held.current = { id, top: document.getElementById(id)?.getBoundingClientRect().top ?? 0 };
    setOpenRoom((cur) => (cur === `${dayId}:${key}` ? null : `${dayId}:${key}`));
  }, []);
  useLayoutEffect(() => {
    const was = held.current;
    held.current = null;
    const el = was && document.getElementById(was.id);
    if (!was || !el) return;
    const { top } = el.getBoundingClientRect();
    if (openRoom) {
      window.scrollBy(0, top - was.top);
      el.scrollIntoView({ behavior: calm() ? "auto" : "smooth", block: "start" });
    } else if (top < 0) el.scrollIntoView({ block: "center" });
  }, [openRoom]);

  const root = useRef<HTMLDivElement>(null);
  const modeDay = byId(wk.state?.dayId);
  const showing = !!wk.state?.open && !!modeDay && !!wk.stages[wk.state.stage];
  useRoomTint(root, !!day && !showing);

  if (!today || !day) {
    return <div className="bd-loading">{days.length === 0 ? "אין עדיין תוכנית. תבקשו מתמיר לכתוב אותה." : ""}</div>;
  }

  const done = dayExercises.reduce((n, e) => n + log.doneCount(e), 0);
  const soon = done === 0 ? restBefore(day, orderedDays, trained, today) : null;
  const note = soon
    ? `${tagName(soon.tag)} היה ${daysAgoLabel(soon.date, today)}. התוכנית מבקשת ${soon.hours} שעות בין שני אימונים כאלה.`
    : done === 0 && !choice.dayId && day.id === suggestion?.day.id
      ? suggestion.reason
      : null;
  const meta = log.metaOf(day.id);
  const minutes = meta?.durationMin !== undefined ? meta.durationMin : (todaySession?.duration_min ?? null);
  const noteText = meta?.notes ?? todaySession?.notes ?? "";

  // ── The day on screen, and changing the week ──
  // Fewer workouts than times a week: the same one may stand on two days.
  const repeats = cycle.length < weekTarget;
  const weekEnd = addDays(week.start, 6);
  const date = shownDate && shownDate !== today ? shownDate : today;
  // The first day that can still get a workout. Today only until the owner trained.
  const editFrom = [week.start, todayDone.length > 0 ? addDays(today, 1) : today].sort()[1];
  const canEdit = (d: string) => d >= editFrom && d <= weekEnd;
  const seatOn = (d: string) => [...planned, ...thisWeek].find((x) => x.on === d && !x.doneOn) ?? null;
  const numberOn = (d: string) => {
    const of = byId(seatOn(d)?.dayId);
    return of ? (dayLabel(of).match(/\d+/)?.[0] ?? null) : null;
  };
  const dates = Array.from({ length: 7 }, (_, i) => addDays(week.start, i)).map((d) => ({ date: d, open: canEdit(d), n: numberOn(d) }));
  const seatFor = (of: TrainingDay, on: string): Seat => ({
    dates,
    onMove: (to) => moveTo(of, to),
    onDrop: () => {
      editWeek(dropDay(planned, on), `${dayLabel(of)} ירד מהשבוע`);
      if (on === today) chooseToday(today, { dayId: null });
    },
  });
  const ahead = date > today ? (byId(seatOn(date)?.dayId) ?? null) : null;
  const aheadRooms = ahead
    ? groupBlocks(planOf(ahead.id).plan, exercisesOf(ahead.id, exercises)).map((g) =>
        roomView(g, undefined, log, memory, today),
      )
    : [];

  // Undo brings back the week and also what was on the screen. The message is gone
  // once the week is approved or cancelled, so the week it holds is still true.
  function editWeek(next: PlanDay[], said: string) {
    const before = standing(planned);
    const untouched = !week.plan && week.draft === null;
    const was = { dayId: choice.dayId, shown: shownDate };
    week.edit(next);
    toast(said, {
      ...UNDO,
      id: WEEK_TOAST,
      action: {
        label: "ביטול",
        onClick: () => {
          if (untouched) week.reset();
          else week.edit(before);
          chooseToday(today!, { dayId: was.dayId });
          setShownDate(was.shown);
        },
      },
    });
  }
  // What a new place means for the others, in words.
  function saidOf(of: TrainingDay, to: string): string {
    const here = byId(seatOn(to)?.dayId);
    const had = planned.some((d) => d.dayId === of.id && d.on && !d.doneOn);
    const at = to === today ? "היום" : onDay(to);
    if (here && here.id !== of.id) return had ? `${dayLabel(of)} ו${dayLabel(here)} התחלפו` : `${dayLabel(of)} ${at}, במקום ${dayLabel(here)}`;
    return had ? `${dayLabel(of)} עבר ל${to === today ? at : at.slice(1)}` : `${dayLabel(of)} ${at}`;
  }
  function moveTo(of: TrainingDay, to: string) {
    editWeek(putDay(planned, of, to, editFrom, repeats), saidOf(of, to));
    if (date === today) chooseToday(today!, { dayId: null });
    setShownDate(to === today ? null : to);
  }
  function pick(to: TrainingDay) {
    setPicking(false);
    if (date === today) {
      // The strip follows, if today has a workout on it.
      if (canEdit(today) && seatOn(today) && seatOn(today)!.dayId !== to.id) {
        editWeek(putDay(planned, to, today, editFrom, repeats), saidOf(to, today));
      }
      chooseToday(today!, { dayId: to.id === natural?.id ? null : to.id });
      return;
    }
    if (canEdit(date) && seatOn(date)?.dayId !== to.id) editWeek(putDay(planned, to, date, editFrom, repeats), saidOf(to, date));
  }
  // Everything the owner marked today in this workout, off, with one tap to put it back.
  function cancelToday() {
    const of = day!;
    const races = rooms
      .filter((r) => r.group.block?.forTime)
      .flatMap((r) => {
        const key = raceKey(of.key, r.group);
        const row = times.find((t) => t.session_id === todaySession?.id && t.block_key === key)?.splits ?? null;
        const splits = timeToday(today!, of.id, key, row);
        return splits ? [{ key, splits }] : [];
      });
    const beat = wk.state?.dayId === of.id ? wk.state.race?.beat : null;
    const back = log.clear(dayExercises);
    const running = wk.state?.dayId === of.id ? getWorkout() : null;
    if (running) wk.discard();
    const last = (l: number[]) => l[l.length - 1];
    for (const r of races) enqueueTime(today!, of.id, r.key, null, [last(r.splits), ...(beat ? [last(beat)] : [])]);
    if (minutes !== null) enqueueMeta(today!, of.id, { durationMin: null });
    // What the owner skipped in it opens again, it is a workout the owner has not touched.
    const off = dayExercises.filter((e) => log.off(e)).map((e) => e.id);
    setOff(today!, off, false);
    chooseToday(today!, { dayId: of.id });
    toast(`הסימונים של ${dayLabel(of)} בוטלו`, {
      ...UNDO,
      id: "cancel-today",
      action: {
        label: "להחזיר",
        onClick: () => {
          back();
          setOff(today!, off, true);
          for (const r of races) enqueueTime(today!, of.id, r.key, r.splits);
          if (minutes !== null) enqueueMeta(today!, of.id, { durationMin: minutes });
          // Back into the workout where it stood, without the clock that ran.
          if (running && !getWorkout()) setWorkout({ ...running, open: false, clock: null, saved: null });
        },
      },
    });
  }

  // Every mark of it was just taken off here: it stays, so the owner can come back to it.
  const touched = touchedWorkouts({ entries, confirmed });
  const pastOn: PastWorkout[] = past.sessions
    .filter((s) => s.session_date === date && (doneIn.has(s.id) || touched.has(`${s.session_date}|${s.day_id}`)))
    .map((s) => ({
      id: s.id,
      day: byId(s.day_id) ?? null,
      done: past.sets.filter((x) => x.session_id === s.id && x.done).length,
      total: past.prints.get(s.id)?.total ?? 0,
      print: past.prints.get(s.id) ?? null,
    }));
  const fixSession = fixing ? past.sessions.find((s) => s.id === fixing) : undefined;

  return (
    <>
      <div ref={root} className="bd rx-page" inert={showing}>
        <p className="bd-owner">{owner ? `האימונים של ${owner}, ${title}` : title}</p>
        <Week
          api={week}
          proposal={proposal}
          raises={due}
          list={planned}
          today={today}
          days={orderedDays}
          exercises={exercises}
          trained={trainedNow}
          done={doneBands}
          streak={streakNote(streakOf(trainedNow, today), weekTarget)}
          weekTarget={weekTarget}
          date={date}
          onDate={(d) => setShownDate(d === today ? null : d)}
        />
        {(log.waitingSets > 0 || log.waitingMeta) && <Waiting log={log} />}

        {date > today ? (
          <DayAhead
            key={date}
            date={date}
            day={ahead}
            rooms={aheadRooms}
            clash={ahead && clashNear(planned, date, trainedNow, orderedDays)}
            seat={canEdit(date) ? seatFor(ahead ?? day, date) : null}
            onToday={() => {
              // In the week it moves to today. Already trained, or a week that is
              // closed: only the screen changes.
              if (canEdit(today)) moveTo(ahead!, today);
              chooseToday(today, { dayId: canEdit(today) && !wk.active ? null : ahead!.id });
              setShownDate(null);
            }}
            onChange={() => setPicking(true)}
          />
        ) : date < today ? (
          <DayPast date={date} list={pastOn} onFix={setFixing} />
        ) : (
          <>
            <Hero
              day={day}
              plan={plan}
              today={today}
              wk={wk}
              done={done}
              total={dayExercises.reduce((n, e) => n + log.planned(e), 0)}
              note={note}
              rest={done === 0 && !choice.dayId && canEdit(today) && !seatOn(today) && planned.some((d) => d.on && !d.doneOn)}
              savedMinutes={minutes}
              seat={canEdit(today) && seatOn(today)?.dayId === day.id ? seatFor(day, today) : null}
              back={natural && natural.id !== day.id ? natural : null}
              onBack={() => chooseToday(today, { dayId: null })}
              others={todayDone.filter((t) => t.day.id !== day.id)}
              onOther={(id) => chooseToday(today, { dayId: id })}
              onChange={() => setPicking(true)}
              onCancel={cancelToday}
            />
            <div className="bd-rooms sc-list">
              {plan && (
                <Warmup
                  plan={plan}
                  open={openRoom === `${day.id}:warm`}
                  elsewhere={wk.active && wk.state?.dayId !== day.id}
                  onToggle={() => toggleRoom(day.id, "warm")}
                  onStart={() => wk.begin(day.id, "warm")}
                />
              )}
              {rooms.map((room) => {
                const { group } = room;
                const key = raceKey(day.key, group);
                return (
                  <BoardRoom
                    key={`${day.id}:${group.key}`}
                    model={room}
                    stage={stages.find((s) => s.key === group.key)}
                    on={on}
                    wk={wk}
                    clock={clock}
                    dayId={day.id}
                    open={openRoom === `${day.id}:${group.key}`}
                    onToggle={() => toggleRoom(day.id, group.key)}
                    onBack={() => unskip(group.exercises)}
                    note={
                      group.block?.forTime && (
                        <RaceNote
                          against={rivals(times, key, Math.max(...group.exercises.map((e) => e.sets_count)), today)}
                          today={log.timeOf(day.id, key, times, todaySession?.id)}
                        />
                      )
                    }
                  />
                );
              })}
            </div>
          </>
        )}

        <div className="bd-tail">
          <Last last={last} print={(last && past.prints.get(last.session.id)) ?? null} today={today} />
          {goalExercise?.goal && road && (
            <GoalFold exercise={goalExercise} goal={goalExercise.goal} day={byId(goalExercise.day_id)} road={road} today={today} />
          )}
          <BodyFold body={body} />
          <Fold
            key={`${today}:${day.id}`}
            title="דקות והערה"
            meta={[minutes ? `${minutes} דקות` : "", noteText ? "יש הערה" : ""].filter(Boolean).join(", ") || `של ${dayLabel(day)} היום`}
          >
            <SessionNote date={today} dayId={day.id} minutes={minutes} notes={noteText} status={log.metaStatus(day.id, !!todaySession)} />
          </Fold>
        </div>

        {!showing && <ClockBar clock={clock} onOpen={wk.active ? () => wk.begin(wk.state!.dayId) : undefined} />}
        {!showing && !clock.run && wk.active && (
          <Resume
            key={`${date}:${day.id}`}
            here={date === today && wk.state!.dayId === day.id}
            startedAt={wk.state!.startedAt}
            soundLost={clock.soundLost}
            onOpen={() => wk.begin(wk.state!.dayId)}
          />
        )}
      </div>
      {picking && !showing && (
        <DayPicker
          title={date === today ? "איזה אימון היום" : `איזה אימון ${onDay(date)}`}
          cycle={cycle}
          exercises={exercises}
          activeId={date === today ? day.id : (ahead?.id ?? null)}
          suggestedId={suggestion?.day.id ?? null}
          list={planned}
          lastByDay={new Map([...trainedNow].reverse().map((t) => [t.dayId ?? "", t.date]))}
          today={today}
          onPick={pick}
          onClose={() => setPicking(false)}
        />
      )}
      {fixSession && !showing && (
        <FixSheet
          session={fixSession}
          data={{ days: orderedDays, exercises, sessions: past.sessions, sets: past.sets, prints: past.prints, look: lookBook(exercises, movementName), today }}
          onClose={() => setFixing(null)}
        />
      )}
      {panel && !showing && (
        <ExerciseSheet panel={panel} log={log} mem={memory.get(panel.exercise.id)} today={today} onClose={() => setPanel(null)} />
      )}
      {showing && modeDay && (
        <WorkoutMode wk={wk} log={log} clock={clock} memory={memory} day={modeDay} today={today} data={data} body={body} orderedDays={orderedDays} clips={clips} />
      )}
    </>
  );
}
