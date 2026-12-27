"use client";

import { type ReactNode, useState } from "react";
import { type Stage, restSeconds } from "@/lib/stages";
import type { WorkoutClockApi } from "./WorkoutClock";
import type { Workout } from "./useWorkout";
import { Foot, Room, type RoomActions, type RoomModel } from "./rooms";
import { SectionLine, lineOf } from "./Section";
import { TimerChoice, usePartTimer, useSure } from "./parts";

// ── One section on the board ─────────────────────────────────────────────────
// Closed it is one line. Open it is its room, and the ways to start it.
export function BoardRoom({
  model,
  stage,
  on,
  note,
  wk,
  clock,
  dayId,
  open: shown,
  onToggle,
  onBack,
}: {
  model: RoomModel;
  stage: Stage | undefined;
  on: RoomActions;
  note?: ReactNode;
  wk: Workout;
  clock: WorkoutClockApi;
  dayId: string;
  open: boolean; // the room itself, or one line
  onToggle: () => void;
  onBack: () => void; // every exercise of it, not skipped any more
}) {
  const { group, done } = model;
  const [open, setOpen] = useState(false);
  const timer = usePartTimer(group.title, stage?.kind === "emom" ? stage.minutes * 60 : restSeconds(group, "after"), clock);

  // Straight into the full screen with the clock running: the tap that opens it
  // is also the tap that lets the gong sound.
  function start() {
    if (stage?.kind !== "emom") {
      wk.begin(dayId, stage?.key);
      return;
    }
    const already = wk.clockOf?.key === stage.key && wk.state?.dayId === dayId;
    wk.begin(dayId, stage.key);
    const from = wk.emomFrom(stage);
    if (!already && from <= stage.emom.minutes) wk.startEmom(stage, from);
  }

  // Another workout is running, and this would stop it: one more tap.
  const elsewhere = wk.active && wk.state?.dayId !== dayId;
  const [leave, askLeave] = useSure();

  // All of it skipped: the button that starts it brings it back first.
  const skipped = model.total === 0 && model.lifts.some((l) => l.off);
  const id = `room-${group.key}`;
  if (!shown) return <SectionLine id={id} {...lineOf(model)} open={false} onTap={onToggle} />;
  return (
    <Room
      id={id}
      onClose={onToggle}
      model={model}
      on={on}
      note={note}
      foot={
        <Foot
          label={skipped ? "להחזיר את החלק" : leave && elsewhere ? "לעצור את האימון השני?" : stage?.kind === "emom" ? `${done > 0 ? "להמשיך" : "להתחיל"} EMOM ${stage.emom.minutes}` : done > 0 ? "ממשיכים כאן" : "מתחילים כאן"}
          onStart={() => (skipped ? onBack() : elsewhere ? askLeave(start) : start())}
          timer={{ face: timer.face, running: timer.running, open, onTap: timer.toggle, onOpen: () => setOpen(!open) }}
        >
          <TimerChoice t={timer} />
        </Foot>
      }
    />
  );
}
