"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, Pause, Play, RotateCcw } from "lucide-react";
import { type TrainingExercise, formatDayShort } from "@/lib/training";
import type { Kind } from "@/lib/kinds";
import { type PastRun, type Rivals, deltaText, raceDelta, raceElapsed, secondsText } from "@/lib/race";
import { mmss } from "./WorkoutClock";
import { NextStage, Screen, type StageOf, type View } from "./WorkoutMode";
import { BlockDone, Editor, SkipButton } from "./WorkoutStages";
import { Glyph, Roll, Sign, Words } from "./rooms";
import { useRace } from "./useRace";
import { NotYet } from "./parts";

// ── Race yourself ────────────────────────────────────────────────────────────
// The number of the block is the course. It fills round by round, and the pace
// of the last run climbs inside it at the same time.

function useTick(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const look = () => setNow(Date.now());
    look();
    if (!on) return;
    const id = window.setInterval(look, 250);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", look);
    };
  }, [on]);
  return now;
}

// Who the owner is up against: one line when the last run is also the best one.
function lines({ last, best }: Rivals): { label: string; short: string; run: PastRun }[] {
  return last === best || last.seconds === best.seconds
    ? [{ label: "הפעם הקודמת, וגם השיא", short: "הקודמת", run: last }]
    : [
        { label: "הפעם הקודמת", short: "הקודמת", run: last },
        { label: "השיא", short: "השיא", run: best },
      ];
}

// How far a run was, 0 to 1, after so many seconds. Even inside a round.
function paceAt({ splits }: PastRun, elapsed: number): number {
  const k = splits.findIndex((s) => elapsed < s);
  if (k < 0) return 1;
  const from = splits[k - 1] ?? 0;
  return (k + (elapsed - from) / Math.max(1, splits[k] - from)) / splits.length;
}

// "20 הליקופטר לכל כיוון, 20 הלו, 10 פולאובר" out of the note of the exercise.
const MOVES: Record<string, Kind> = { הליקופטר: "helicopter", הלו: "halo", פולאובר: "pullover" };
function recipeOf(cue: string | null): { n: string; name: string; kind: Kind }[] {
  return [...(cue ?? "").matchAll(/(\d+) (הליקופטר|הלו|פולאובר)/g)].map(([, n, name]) => ({ n, name, kind: MOVES[name] }));
}

export function RaceStage({ v, stage, rounds }: { v: View; stage: StageOf<"sets">; rounds: number }) {
  const { wk, log, clock, data, today } = v;
  const { exercises, block } = stage.group;
  const lifts = v.room!.lifts;
  const race = useRace({ wk, log, clock, times: data.times, today, dayKey: v.day.key, group: stage.group, rounds, exercises });
  const { run, against } = race;
  const now = useTick(!!run && !race.over && run.pausedAt === null);

  // Marked by hand on the board, without a clock: nothing left to race.
  if (!run && exercises.every((e) => log.off(e) || log.doneCount(e) >= e.sets_count)) return <BlockDone v={v} exercises={exercises} />;

  if (!run) {
    return (
      <Screen
        v={v}
        title={raceTitle(stage.title)}
        dock={
          <div className="wm-pair">
            <button type="button" className="wm-big" onClick={race.start}>
              <span>
                <Play size={24} fill="currentColor" aria-hidden />
                <span>
                  <Words>{`להתחיל, ${rounds} סבבים`}</Words>
                </span>
              </span>
            </button>
            <SkipButton v={v} />
          </div>
        }
      >
        <Sign sign={{ ...v.room!.sign, note: block?.format ?? "" }} />
        <Targets against={against} />
        {lifts.map((l, k) => (
          <Editor key={l.exercise.id} v={v} lift={l} hero={k === 0} />
        ))}
      </Screen>
    );
  }

  if (race.left(now)) {
    return (
      <Screen
        v={v}
        title={stage.title}
        dock={
          <button type="button" className="wm-big" onClick={race.clear}>
            <span>
              <RotateCcw size={24} strokeWidth={2.4} aria-hidden /> שעון חדש
            </span>
          </button>
        }
      >
        <h2 className="wm-name rx-cas" data-mid="">
          הזמן הזה לא נספר
        </h2>
        <p className="wm-last">עברו יותר מ-20 דקות בלי סוף סבב. הסטים שסומנו נשארים.</p>
      </Screen>
    );
  }

  const elapsed = raceElapsed(run, now);
  const n = run.splits.length;
  const course = <Course number={courseNumber(stage.title, rounds)} mine={n / rounds} rival={against ? paceAt(against.last, elapsed) : null} />;

  if (race.over) {
    const faster = run.kept === false && run.beat ? run.beat[run.beat.length - 1] : null; // from earlier today
    const record = faster === null && !!against && elapsed < against.best.seconds;
    return (
      <Screen
        v={v}
        title={`${stage.title}, ${rounds} סבבים`}
        dock={
          <>
            <button type="button" className="wm-undo" onClick={race.undo}>
              לא סיימתי, חזרה לשעון
            </button>
            <NotYet>
              <NextStage v={v} />
            </NotYet>
          </>
        }
      >
        {course}
        <h2 className="wm-name rx-cas">{!against && faster === null ? "זה הזמן לנצח" : record ? "שיא חדש" : "סיימת"}</h2>
        <div className="rc-time">
          <Roll value={mmss(elapsed)} />
        </div>
        {against && (
          <p className="wm-last">
            {record
              ? `${secondsText(against.best.seconds - elapsed)} מהר יותר מהשיא הקודם.`
              : lines(against)
                  .map((l) => `מול ${l.label}: ${deltaText(elapsed - l.run.seconds)}`)
                  .join(". ") + "."}
          </p>
        )}
        {faster !== null && <p className="wm-last">היום כבר היה {mmss(faster)}, וזה הזמן שנשמר.</p>}
        <Splits splits={run.splits} rounds={rounds} past={against?.last ?? null} />
      </Screen>
    );
  }

  const goal = against?.last.splits[n];
  const inside = (
    <>
      {course}
      {against && goal !== undefined && (
        <p className="rc-key">
          <span>
            <i data-me="" />
            {n === 0 ? "אני" : `סגרת ${n} מתוך ${rounds}`}
          </span>
          <span>
            <i />
            {elapsed < goal ? `הפעם הקודמת סוגרת סבב ${n + 1} בעוד ${mmss(goal - elapsed)}` : `הפעם הקודמת כבר סגרה סבב ${n + 1}`}
          </span>
        </p>
      )}
      <div className="rc-time">
        <Roll value={mmss(elapsed)} />
        {against && <Gaps against={against} splits={run.splits} elapsed={elapsed} />}
      </div>
      <p className="wm-last">
        {run.pausedAt !== null ? "מושהה, " : ""}
        {race.resting ? `אחרי סבב ${n}, מנוחה ${mmss(clock.remaining)}` : `סבב ${n + 1} מתוך ${rounds}`}
        {!against && ". זה הזמן הראשון, והוא יהיה הזמן לנצח."}
      </p>
      <Splits splits={run.splits} rounds={rounds} past={against?.last ?? null} />
      <Recipe exercises={exercises} />
    </>
  );
  const dock = (
    <>
      {n > 0 && (
        <button type="button" className="wm-undo" onClick={race.undo}>
          לבטל את סוף סבב {n}
        </button>
      )}
      <div className="wm-pair tb-clock-acts">
        {run.pausedAt !== null ? (
          <button type="button" className="wm-big" onClick={race.togglePause}>
            <span>
              <Play size={26} fill="currentColor" aria-hidden /> להמשיך
            </span>
          </button>
        ) : race.resting ? (
          <button type="button" className="wm-big" onClick={race.endRest}>
            <span>
              <span>
                <Words>{`מתחילים סבב ${n + 1}`}</Words>
              </span>
            </span>
            <small>השעון של המרוץ ממשיך לרוץ</small>
          </button>
        ) : (
          <button type="button" className="wm-big" onClick={race.endRound}>
            <span>
              <Check size={26} strokeWidth={3} aria-hidden />
              <span>
                <Words>{n + 1 === rounds ? "סיימתי" : `סוף סבב ${n + 1}`}</Words>
              </span>
            </span>
            {goal !== undefined && (
              <small>{elapsed < goal ? `לסגור לפני ${mmss(goal)} כדי לנצח את הקודמת` : `הפעם הקודמת סגרה אותו ב-${mmss(goal)}`}</small>
            )}
          </button>
        )}
        {run.pausedAt === null ? (
          <button type="button" className="wm-side" onClick={race.togglePause}>
            <Pause size={22} strokeWidth={2.4} aria-hidden />
            השהה
          </button>
        ) : (
          <SkipButton v={v} label="לסיים" />
        )}
      </div>
    </>
  );
  const own = v.own;
  return (
    <Screen
      v={v}
      title={raceTitle(stage.title)}
      water={
        race.resting && own
          ? {
              id: String(own.run.id),
              left: clock.remaining,
              total: own.from + (clock.step?.seconds ?? clock.remaining),
              paused: clock.paused,
              wet: { flood: lifts[0].ink },
              dry: "room",
              rising: true,
            }
          : undefined
      }
      dock={dock}
    >
      {inside}
    </Screen>
  );
}

const raceTitle = (title: string) => (title.includes("על זמן") ? title : `${title} על זמן`);

// "300", "100 סווינג": the number in the name of the block is what is run. A
// block without one is run by its rounds.
function courseNumber(title: string, rounds: number): string {
  return title.match(/(?<!\d)\d{2,3}(?!\d)/)?.[0] ?? String(rounds);
}

// The course. Three copies of one number, each behind its own window.
function Course({ number, mine, rival }: { number: string; mine: number; rival: number | null }) {
  const pane = (share: number) => ({ transform: `translateY(${100 - share * 100}%)` });
  const inside = (share: number) => ({ transform: `translateY(${share * 100 - 100}%)` });
  return (
    <div className="rc-course rx-n" data-len={number.length} role="img" aria-label={`${Math.round(mine * 100)} אחוז מהדרך`}>
      <div data-l="0">
        <span>{number}</span>
      </div>
      {rival !== null && (
        <div data-l="1" style={pane(rival)}>
          <span style={inside(rival)}>{number}</span>
        </div>
      )}
      <div data-l="2" style={pane(mine)}>
        <span style={inside(mine)}>{number}</span>
      </div>
    </div>
  );
}

// Against the last run and against the best one, the way raceDelta says it.
function Gaps({ against, splits, elapsed }: { against: Rivals; splits: number[]; elapsed: number }) {
  return (
    <div className="rc-gaps">
      {lines(against).map((l) => {
        const d = raceDelta(splits, elapsed, l.run);
        const far = d === null ? 0 : Math.abs(d);
        return (
          <p key={l.label} data-late={d !== null && d > 0 ? "" : undefined} aria-label={`מול ${l.label}: ${d === null ? "עד סוף הסבב" : deltaText(d)}`}>
            {d !== null && <b className="rx-n">{far < 60 ? far : mmss(far)}</b>}
            <span aria-hidden="true">
              {d === null ? "יוצאים לדרך" : `${far === 1 ? "שנייה" : far < 60 ? "שניות" : "דקות"} ${d <= 0 ? "לפני" : "אחרי"}`}
              <br />
              {l.short}
            </span>
          </p>
        );
      })}
    </div>
  );
}

// Every round as a bar: behind it the same round last time.
const FLOOR = 0.45; // a bar starts here, so ten seconds of difference can be seen
function Splits({ splits, rounds, past }: { splits: number[]; rounds: number; past: PastRun | null }) {
  const rows = useMemo(() => {
    const each = (list: number[]) => list.map((s, i) => s - (list[i - 1] ?? 0));
    const me = each(splits);
    const then = past ? each(past.splits) : [];
    const top = Math.max(1, ...me, ...then);
    const low = Math.min(top, ...me, ...then) * FLOOR;
    const height = (s: number | undefined) => (s === undefined ? 0 : (s - low) / Math.max(1, top - low));
    return Array.from({ length: rounds }, (_, i) => ({ me: me[i], then: then[i], meH: height(me[i]), thenH: height(then[i]) }));
  }, [splits, rounds, past]);
  return (
    <ol className="rc-splits" aria-label="הזמן של כל סבב">
      {rows.map((r, i) => (
        <li
          key={i}
          data-me={r.me === undefined ? undefined : ""}
          aria-label={`סבב ${i + 1}${r.me === undefined ? "" : `, ${mmss(r.me)}, בסופו השעון היה ${mmss(splits[i])}`}${r.then === undefined ? "" : `, בפעם הקודמת ${mmss(r.then)}`}`}
        >
          <span>
            {r.then !== undefined && <i style={{ transform: `scaleY(${r.thenH})` }} />}
            {r.me !== undefined && <i data-me="" style={{ transform: `scaleY(${r.meH})` }} />}
          </span>
          <b>{r.me !== undefined ? mmss(r.me) : r.then !== undefined ? mmss(r.then) : i + 1}</b>
        </li>
      ))}
    </ol>
  );
}

function Recipe({ exercises }: { exercises: TrainingExercise[] }) {
  const moves = recipeOf(exercises[0]?.cue ?? null);
  if (moves.length === 0) return null;
  return (
    <div className="rc-recipe">
      {moves.map((m) => (
        <p key={m.name}>
          <Glyph kind={m.kind} kg={null} />
          <span>
            <b className="rx-n">{m.n}</b> {m.name}
          </span>
        </p>
      ))}
    </div>
  );
}

function Targets({ against }: { against: Rivals | null }) {
  if (!against) return <p className="wm-last">זה הזמן הראשון. הוא יהיה הזמן לנצח בפעם הבאה.</p>;
  return (
    <dl className="rc-targets">
      {lines(against).map((l) => (
        <div key={l.label}>
          <dd className="rx-n">{mmss(l.run.seconds)}</dd>
          <dt>
            {l.label}, {formatDayShort(l.run.date)}
          </dt>
        </div>
      ))}
    </dl>
  );
}

// ── On the board, under the sign of the block ────────────────────────────────
export function RaceNote({ against, today }: { against: Rivals | null; today: number | null }) {
  if (today !== null) return <p className="rc-note">היום: {mmss(today)}</p>;
  if (!against) return <p className="rc-note">עוד אין זמן שמור. הראשון יהיה הזמן לנצח.</p>;
  return (
    <p className="rc-note">
      {lines(against)
        .map((l) => `${l.label}: ${mmss(l.run.seconds)}`)
        .join(". ")}
    </p>
  );
}
