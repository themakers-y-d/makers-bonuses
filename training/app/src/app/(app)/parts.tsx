"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Minus, Plus, X } from "lucide-react";
import { type TrainingExercise, fmtKg, youtubeEmbedUrl, youtubeVideo } from "@/lib/training";
import type { ExerciseMemory } from "@/lib/coach";
import type { World } from "@/lib/kinds";
import { type StepUp, TimerPanel, Words } from "./rooms";
import { lockScroll } from "./rooms/scroll-lock";
import { type ClockStep, type WorkoutClockApi, clockFace, mmss } from "./WorkoutClock";

// ── Pieces shared by the board and the workout mode ──────────────────────────

// Digits and at most one decimal point, so "1.2.3" can never become NaN.
export function cleanKg(raw: string): string {
  const s = raw.replace(/[^\d.]/g, "");
  const dot = s.indexOf(".");
  return dot < 0 ? s : s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
}
export function cleanReps(raw: string): string {
  return raw.replace(/[^\d]/g, "");
}
// The same limits as in the database.
export const MAX_REPS = 1000;
export const MAX_KG = 1000;
export function stepReps(value: string, delta: number): string {
  return String(Math.max(0, Math.min(MAX_REPS, Math.round(Number(value || 0) + delta))));
}
export function stepKg(value: string, delta: number): string {
  return fmtKg(Math.max(0, Math.min(MAX_KG, Math.round((Number(value || 0) + delta) * 100) / 100)));
}

// The kettlebells there are. A weight typed between two of them steps to the
// nearest one on its way, and past the ends nothing moves.
const BELLS = [4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 36, 40, 44, 48];
export function stepBell(value: string, delta: number): string {
  const now = Number(value || 0);
  const to = delta > 0 ? BELLS.find((b) => b > now) : [...BELLS].reverse().find((b) => b < now);
  return to === undefined ? value : fmtKg(to);
}

// The step is earned, and the open sets are still under it.
export function stepUpFor(mem: ExerciseMemory | undefined, lead: { reps: string; weight: string }): StepUp | null {
  const up = mem?.stepUp;
  if (!up || (lead.weight === up.weight && lead.reps === up.reps) || Number(lead.weight) > Number(up.weight)) return null;
  return up;
}

// A − value + control. RTL: the minus sits on the right (start), the plus on
// the left, like every Hebrew number stepper.
export function Stepper({
  label,
  name = label,
  value,
  inputMode,
  step = 1,
  bells = false,
  onStep,
  onType,
}: {
  label: string;
  name?: string; // for the screen reader, when the label alone is not enough
  value: string;
  inputMode: "numeric" | "decimal";
  step?: number;
  bells?: boolean; // kettlebells: a step is the next one, not a number of kg
  onStep: (delta: number) => void;
  onType: (raw: string) => void;
}) {
  return (
    <span className="pt-stepper" role="group" aria-label={name}>
      <button type="button" onClick={() => onStep(-step)} aria-label={bells ? "הפעמון הקל יותר" : `פחות ${fmtKg(step)} ${label}`}>
        <Minus size={20} strokeWidth={2.4} />
      </button>
      <label>
        <input
          value={value}
          onChange={(e) => onType(e.target.value)}
          onFocus={(e) => e.target.select()}
          inputMode={inputMode}
          enterKeyHint="done"
          aria-label={name}
        />
        <span>{label}</span>
      </label>
      <button type="button" onClick={() => onStep(step)} aria-label={bells ? "הפעמון הכבד יותר" : `עוד ${fmtKg(step)} ${label}`}>
        <Plus size={20} strokeWidth={2.4} />
      </button>
    </span>
  );
}

// ── A row that opens ─────────────────────────────────────────────────────────
export function Fold({
  title,
  meta,
  open: initial = false,
  children,
}: {
  title: string;
  meta?: React.ReactNode;
  open?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="pt-fold" data-open={open ? "" : undefined}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="rx-cas">{title}</span>
        <span className="pt-fold-meta">{meta}</span>
        <ChevronDown size={22} strokeWidth={2.4} aria-hidden />
      </button>
      {open && <div className="pt-fold-body">{children}</div>}
    </div>
  );
}

// ── A sheet from the bottom, in the colour of its room ───────────────────────
export function Sheet({
  world,
  title,
  onClose,
  children,
}: {
  world?: World; // none = paper, not a room
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const unlock = lockScroll();
    box.current?.focus({ preventScroll: true });
    return () => {
      unlock();
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return createPortal(
    <div
      className="pt-scrim"
      dir="rtl"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation(); // the workout under it stays
        onClose();
      }}
    >
      <div ref={box} className={world ? "pt-sheet rx-deep" : "pt-sheet rx-page"} data-rw={world} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <header>
          <h2 className="rx-cas">
            <Words>{title}</Words>
          </h2>
          <button type="button" className="pt-x" onClick={onClose} aria-label="לסגור">
            <X size={24} strokeWidth={2.4} />
          </button>
        </header>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ── Demo and notes ───────────────────────────────────────────────────────────
// The demo opens inside the app, never a jump out to YouTube (nocookie embed,
// plays inline on iPhone). The iframe exists only while
// it is open, so a closed demo costs nothing and closing it stops the video.
export function DemoVideo({ exercise }: { exercise: TrainingExercise }) {
  const video = youtubeVideo(exercise.video_url);
  if (!video) return null;
  return (
    <div className="pt-video" data-vertical={video.vertical ? "" : undefined}>
      <iframe
        src={youtubeEmbedUrl(video)}
        title={exercise.video_title ?? `הדגמה: ${exercise.name}`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}

export function hasNotes(e: TrainingExercise): boolean {
  return !!e.cue || (e.cues?.length ?? 0) > 0 || (e.mistakes?.length ?? 0) > 0;
}

export function ExerciseNotes({ exercise }: { exercise: TrainingExercise }) {
  const lists = [
    { title: "מה לחפש", items: exercise.cues ?? [] },
    { title: "שגיאות נפוצות", items: exercise.mistakes ?? [] },
  ].filter((l) => l.items.length > 0);
  if (!hasNotes(exercise)) return null;
  return (
    <div className="pt-notes">
      {exercise.cue && <p>{exercise.cue}</p>}
      {lists.map((l) => (
        <section key={l.title}>
          <h3>{l.title}</h3>
          {l.items.map((c, i) => (
            <p key={i}>{c}</p>
          ))}
        </section>
      ))}
    </div>
  );
}

// ── Timers ───────────────────────────────────────────────────────────────────
const UP_LIMIT_MIN = 180;

function minuteSteps(n: number, sub: (m: number) => string): ClockStep[] {
  return Array.from({ length: n }, (_, k) => ({ label: `דקה ${k + 1}`, sub: sub(k + 1), seconds: 60 }));
}

// Every part has a timer that counts up or down, with a choice of times. A gong on every full minute, three at the end of
// a countdown (WorkoutClock). The block's own rests are among the times.
const PART_TIMES = [20, 30, 45, 60, 90, 120, 180, 300, 480, 600, 900, 1200, 1800]; // seconds

export function usePartTimer(title: string, suggest: number, clock: WorkoutClockApi) {
  const times = useMemo(
    () => (PART_TIMES.includes(suggest) ? PART_TIMES : [...PART_TIMES, suggest].sort((a, b) => a - b)),
    [suggest],
  );
  const [direction, setDirection] = useState<"down" | "up">("down");
  const [seconds, setSeconds] = useState(suggest);
  // Its own run title, so the block's EMOM (titled like the block) never reads
  // as this timer, and this timer's stop never ends the EMOM.
  const runTitle = `טיימר · ${title}`;
  const running = clock.run?.title === runTitle && !clock.finished;

  function start() {
    if (direction === "up") {
      clock.start({
        title: runTitle,
        display: "up",
        steps: minuteSteps(UP_LIMIT_MIN, () => "גונג בכל דקה שלמה"),
      });
      return;
    }
    const full = Math.floor(seconds / 60);
    const rest = seconds % 60;
    const steps = minuteSteps(full, () => `מתוך ${rest ? mmss(seconds) : full}`);
    if (rest) steps.push({ label: full ? `דקה ${full + 1}` : `${rest} ש׳`, sub: full ? `מתוך ${mmss(seconds)}` : title, seconds: rest });
    clock.start({ title: runTitle, display: "down", steps });
  }

  return {
    times,
    direction,
    setDirection,
    seconds,
    setSeconds,
    running,
    face: running ? clockFace(clock) : direction === "up" ? "0:00" : mmss(seconds),
    toggle: running ? clock.stop : start,
  };
}

export function TimerChoice({ t }: { t: ReturnType<typeof usePartTimer> }) {
  return (
    <TimerPanel
      direction={t.direction}
      times={t.times}
      value={t.seconds}
      labelOf={mmss}
      onDirection={t.setDirection}
      onPick={t.setSeconds}
    />
  );
}

// Asks once more in place, and forgets by itself.
export function useSure(): [boolean, (then: () => void) => void] {
  const [sure, setSure] = useState(false);
  const asked = useRef(0);
  useEffect(() => {
    if (!sure) return;
    const id = window.setTimeout(() => setSure(false), 4000);
    return () => window.clearTimeout(id);
  }, [sure]);
  return [
    sure,
    (then) => {
      // The second half of a double tap is not an answer.
      if (sure && Date.now() - asked.current < 500) return;
      asked.current = Date.now();
      if (sure) then();
      setSure(!sure);
    },
  ];
}

// The button that ends the race becomes the way on: the second half of a double
// tap must not take them off the screen with their time.
export function NotYet({ children, className = "wm-pair" }: { children: React.ReactNode; className?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 900);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className={className} inert={!ready}>
      {children}
    </div>
  );
}
