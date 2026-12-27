"use client";

import { useState } from "react";
import { type TrainingExercise, youtubeVideo } from "@/lib/training";
import { stationName } from "@/lib/program";
import type { World } from "@/lib/kinds";
import { emomSlot } from "@/lib/stages";
import type { StageOf, View } from "./WorkoutMode";
import { Back, Editor } from "./WorkoutStages";
import { type RoomModel, SetCells } from "./rooms";
import { DemoVideo, ExerciseNotes, Sheet } from "./parts";

// ── What opens from the bottom of the workout ────────────────────────────────

export function SetsSheet({ v, room, world, onClose }: { v: View; room: RoomModel; world: World; onClose: () => void }) {
  return (
    <Sheet world={world} title="סטים" onClose={onClose}>
      {room.lifts.map((l) => {
        const n = l.values.length;
        return (
          <Editor key={l.exercise.id} v={v} lift={l}>
            {l.off && <Back v={v} exercise={l.exercise} />}
            <SetCells
              name={l.name}
              values={l.values}
              ink={l.ink}
              optional={l.optional}
              off={l.off}
              perRow={n > 7 ? Math.ceil(n / 2) : n}
              onToggle={(i) => v.wk.tapSet(l.exercise, i)}
            />
          </Editor>
        );
      })}
    </Sheet>
  );
}

export function DemoSheet({
  list,
  first,
  world,
  onClose,
}: {
  list: TrainingExercise[];
  first: string; // the one the owner is on
  world: World;
  onClose: () => void;
}) {
  const [id, setId] = useState(first);
  const exercise = list.find((e) => e.id === id) ?? list[0];
  return (
    <Sheet world={world} title={stationName(exercise.name)} onClose={onClose}>
      <DemoVideo key={exercise.id} exercise={exercise} />
      {!youtubeVideo(exercise.video_url) && <p>לתרגיל הזה אין סרטון.</p>}
      {list.length > 1 && (
        <div className="rx-chips" role="group" aria-label="תרגיל">
          {list.map((e) => (
            <button key={e.id} type="button" className="rx-chip" aria-pressed={e.id === exercise.id} onClick={() => setId(e.id)}>
              {stationName(e.name)}
            </button>
          ))}
        </div>
      )}
      <ExerciseNotes exercise={exercise} />
    </Sheet>
  );
}

// ── Skip: only this, the rest of it, or all of it ────────────────────────────
// The choices follow the moment: the clock may turn a minute under them, so what
// a line says is always what its tap does.
export function SkipSheet({ v, stage, world, onClose }: { v: View; stage: StageOf<"emom" | "sets">; world: World; onClose: () => void }) {
  const { wk, log, clock, own, ticking } = v;
  const { exercises } = stage.group;
  const open = exercises.filter((e) => !log.off(e) && log.doneCount(e) < log.planned(e));
  const race = stage.kind === "sets" && stage.race !== null;
  const lines: { key: string; title: string; sub: string; act: () => void }[] = [];

  const rest = (e: TrainingExercise) => {
    const done = log.doneCount(e);
    const name = stationName(e.name);
    lines.push(
      done > 0
        ? { key: e.id, title: `את שאר הסטים של ${name}`, sub: `נשארים היום עם ${done} מתוך ${log.asked(e)}`, act: () => wk.skip([e]) }
        : { key: e.id, title: `את כל התרגיל, ${name}`, sub: "לא עושים אותו היום", act: () => wk.skip([e]) },
    );
  };

  if (race) {
    /* one thing, for time: all of it or nothing */
  } else if (stage.kind === "sets") {
    const k = wk.currentSlot(stage);
    if (k >= 0) {
      const { exercise } = stage.slots[k];
      const next = wk.currentSlot(stage, k + 1);
      const to = next >= 0 ? stage.slots[next] : null;
      const left = log.planned(exercise) - log.doneCount(exercise);
      const some = log.doneCount(exercise) > 0;
      if (left > 1) {
        const then = !to ? "וזה סוף החלק" : to.exercise.id === exercise.id ? `ממשיכים לסט ${to.set}` : `ממשיכים ל${stationName(to.exercise.name)}`;
        lines.push({ key: "one", title: "רק את הסט הזה", sub: then, act: wk.skipSet });
      }
      // On its last open set the two are the same thing.
      if (left > 1 || !some) rest(exercise);
      else lines.push({ key: "one", title: "את הסט האחרון", sub: `נשארים היום עם ${log.doneCount(exercise)} מתוך ${log.asked(exercise)}`, act: () => wk.skip([exercise]) });
    }
  } else {
    if (own && ticking) {
      const minute = own.from + clock.index;
      const { exercise } = emomSlot(stage.emom, minute);
      lines.push({ key: "one", title: "רק את הדקה הזאת", sub: `דקה ${minute}, ${log.off(exercise) ? "מנוחה" : stationName(exercise.name)}`, act: clock.skip });
    }
    if (open.length > 1) open.forEach(rest);
  }
  if (race || stage.kind === "emom" || open.length > 1) {
    const some = exercises.some((e) => log.doneCount(e) > 0);
    lines.push({
      key: "all",
      title: some ? "לסיים כאן את החלק" : "את כל החלק",
      sub: race && some ? "הסטים שסומנו נשארים, הזמן לא נשמר" : some ? "מה שסומן נשאר" : "לא עושים אותו היום",
      act: wk.endStage,
    });
  }

  return (
    <Sheet world={world} title={race && exercises.some((e) => log.doneCount(e) > 0) ? "לסיים את החלק" : "על מה לדלג"} onClose={onClose}>
      <div className="pt-skip">
        {lines.map((l) => (
          <button
            key={l.key}
            type="button"
            onClick={() => {
              l.act();
              onClose();
            }}
          >
            <b>{l.title}</b>
            <span>{l.sub}</span>
          </button>
        ))}
      </div>
      <p className="pt-quiet">תרגיל שדילגת עליו אפשר להחזיר בכל רגע.</p>
    </Sheet>
  );
}
