"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { type TrainingDay, addDays, weekStart } from "@/lib/training";
import type { Trained } from "@/lib/coach";
import { type PlanDay, type PlanInput, type Proposal, type Scheduled, type TrainingWeek, type WeekPlan, offeredWeek, proposeWeek, samePlan, schedule } from "@/lib/week-plan";
import { enqueueWeek, getServerState, getState, subscribe, weekKey } from "./set-store";
import { saveDraft, useWeekDraft } from "./week-draft";

// ── The weekly plan, from the log to the board ───────────────────────────────
// What stands for a week, first match wins: an approval or its undo on the way,
// one the server took, the row the page was loaded with. The row of the same
// approval wins over what was sent: only it says which weights really moved.
//
// Before an approval the week is their too: what the owner changed in the proposal is a
// draft on this phone, and it stands on the strip like an approved one.

function useHour(): number {
  const [hour, setHour] = useState(0);
  useEffect(() => {
    const look = () => setHour(new Date().getHours());
    look();
    const id = window.setInterval(look, 60000);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return hour;
}

function useApproved(weeks: TrainingWeek[]) {
  const { entries, taken, waiting } = useSyncExternalStore(subscribe, getState, getServerState);
  return useMemo(() => {
    const planOf = (start: string): WeekPlan | null => {
      const found = weeks.find((w) => w.week_start === start);
      const row = found?.accepted_at ? found.plan : null;
      const e = entries[weekKey(start)] ?? taken[weekKey(start)];
      if (e?.kind !== "week") return row;
      return e.plan && row && samePlan(e.plan, row) ? row : e.plan;
    };
    const statusOf = (start: string): "saving" | "waiting" | "saved" =>
      !entries[weekKey(start)] ? "saved" : waiting ? "waiting" : "saving";
    const starts = new Set([
      ...weeks.map((w) => w.week_start),
      ...[...Object.values(entries), ...Object.values(taken)].flatMap((e) => (e.kind === "week" ? [e.date] : [])),
    ]);
    const plans = Array.from(starts).flatMap((s) => planOf(s) ?? []);
    return { planOf, statusOf, plans };
  }, [entries, taken, waiting, weeks]);
}

export function useWeekPlan(today: string | null, weeks: TrainingWeek[], days: TrainingDay[]) {
  const hour = useHour();
  const approved = useApproved(weeks);
  const start = today ? offeredWeek(today, hour) : "";
  const draft = useWeekDraft(start);

  return useMemo(() => {
    const now = today ? weekStart(today) : "";
    const scheduleOf = (week: string, trained: Trained[]) => {
      const plan = today ? approved.planOf(week) : null;
      return plan && today ? schedule(plan, week, trained, days, today) : [];
    };
    return {
      start,
      next: start > now, // Saturday evening: the week on the table is the next one
      end: start ? addDays(start, 6) : "",
      plan: today ? approved.planOf(start) : null,
      plans: approved.plans,
      status: approved.statusOf(start),
      // The board follows the week the owner is in, also while the next one is offered.
      following: (trained: Trained[]) => scheduleOf(now, trained),
      // The days of the week on the table: approved, or their draft, or Tamir's.
      shown: (trained: Trained[], proposal: Proposal | null): Scheduled[] => {
        const plan = today ? (approved.planOf(start) ?? draft ?? (proposal && asPlan(proposal))) : null;
        return plan && today ? schedule(plan, start, trained, days, today) : [];
      },
      draft: today && !approved.planOf(start) ? draft : null,
      // Not while an undo is still on the phone: a new approval would replace it
      // in the queue, and the server would never hear that the old one is off.
      propose: (input: PlanInput) =>
        today && approved.statusOf(start) === "saved" && !approved.planOf(start) ? proposeWeek(input, start) : null,
      approve: (plan: WeekPlan) => {
        if (!getState().entries[weekKey(start)]) enqueueWeek(start, plan);
      },
      // Other days for the week. An approved one is saved with every change, and
      // the weights that went up with it stay.
      edit: (chosen: PlanDay[]) => {
        const plan = approved.planOf(start);
        if (plan) enqueueWeek(start, { ...plan, days: chosen }, true);
        else if (today) saveDraft(start, { v: 1, from: draft?.from ?? (start > today ? start : today), approvedOn: today, days: chosen, raises: [] });
      },
      // Back to what Tamir offered.
      reset: () => saveDraft(start, null),
      // And their own draft again, the very same one.
      restore: (was: WeekPlan) => saveDraft(start, was),
      // Not approved any more, and the days stay on the strip as their draft.
      undo: () => {
        const plan = approved.planOf(start);
        if (plan) saveDraft(start, { ...plan, raises: [] });
        enqueueWeek(start, null);
      },
    };
  }, [today, start, draft, approved, days]);
}

function asPlan(p: Proposal): WeekPlan {
  return { v: 1, from: p.from, approvedOn: p.from, days: p.days, raises: [] };
}

export type WeekPlanApi = ReturnType<typeof useWeekPlan>;
