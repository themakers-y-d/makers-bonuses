"use client";

import { useMemo, useSyncExternalStore } from "react";
import { CHECKIN_FIELDS, type CheckinKey, type TrainingDaily } from "@/lib/training";
import { LOW_ANSWER, LOW_COUNT } from "@/lib/light-day";
import { bodyKey, enqueueBody, getServerState, getState, subscribe } from "./set-store";
import { chooseToday, useTodayChoice } from "./today-choice";

// ── How the body is today ────────────────────────────────────────────────────
// Four answers of the DAY, not of a workout. A tap goes into the phone's queue
// like a set does: it never waits, the last one wins, and what the screen says
// about it ("נשמר", "ממתין לקליטה") is what is really so.

export type AnswerStatus = "saving" | "waiting" | "saved";

export function useBodyCheck(today: string | null, daily: TrainingDaily[]) {
  const store = useSyncExternalStore(subscribe, getState, getServerState);
  const { lighter, skipped } = useTodayChoice(today);

  return useMemo(() => {
    const key = bodyKey(today ?? "");
    const row = daily.find((d) => d.log_date === today);
    const waiting = store.entries[key];
    const taken = store.taken[key];
    const queued = waiting?.kind === "body" ? waiting.values : {};
    const values = { ...row, ...(taken?.kind === "body" ? taken.values : {}), ...queued };
    const answers = CHECKIN_FIELDS.map((f) => ({
      ...f,
      value: values[f.key] ?? null,
      status: (!(f.key in queued) ? "saved" : store.waiting ? "waiting" : "saving") as AnswerStatus,
    }));
    const answered = answers.filter((a) => a.value !== null).length;
    return {
      answers,
      answered,
      complete: answered === CHECKIN_FIELDS.length,
      needsLogin: store.needsLogin && waiting !== undefined,
      low: answers.filter((a) => (a.value ?? 5) <= LOW_ANSWER).length >= LOW_COUNT,
      lighter,
      skipped,
      answer(k: CheckinKey, value: number) {
        if (today) enqueueBody(today, { [k]: value });
      },
      setLighter(v: boolean) {
        if (today) chooseToday(today, { lighter: v });
      },
      skip() {
        if (today) chooseToday(today, { skipped: true });
      },
    };
  }, [store, daily, today, lighter, skipped]);
}

export type BodyCheckApi = ReturnType<typeof useBodyCheck>;
