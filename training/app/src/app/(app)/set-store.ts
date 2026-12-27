"use client";

import type { CheckinKey } from "@/lib/training";
import { type RaceRun, raceOver } from "@/lib/race";
import type { WeekPlan } from "@/lib/week-plan";
import { isPreview } from "@/lib/preview-mode";
import {
  type WriteResult,
  approveWeek,
  clearSet,
  saveBody,
  saveMeta,
  saveSet,
  saveTime,
  undoWeek,
} from "./training-actions";

// ── The set store: what is on screen, and what is still on its way ───────────
// A gym has bad reception, so a tap never waits for the network and
// is never lost to it. Every write goes into a queue on the phone first and
// leaves it only when the server answered.
//
//   entries    writes not confirmed yet, one per set, the last one wins (a
//              cleared set is an entry too). Kept in localStorage. The minutes
//              and note of a workout, the body check of a day, the time of a
//              race and an approved week travel in the same queue.
//   confirmed  the sets the server took in this page's life, over the page's
//              props, which can lag one refresh behind. taken = the same for
//              everything that is not a set.
//   drafts     numbers changed on screen and not written: steppers, a
//              suggestion, a field being typed in. Kept on the phone as well,
//              so a reload mid workout does not lose the weight the owner set.
//
// Order: one request at a time, oldest first, and an entry is dropped only if it
// is still the very write that was sent (seq). A newer tap on the same set
// replaces the entry and goes out after it, so an old value never lands last.
//
// No network, no answer, an expired login or a new deploy: the entry stays and
// is tried again, after the ones that failed less, so one that never goes through
// holds up nothing else. Only a write the server said it refuses is rolled back.
//
// localStorage is the queue itself, not a copy: every change reads it again and
// touches only its own keys, so two open tabs do not erase each other's sets.
//
// One module for the whole tab, so it survives moving between pages.

export type SetValue = { reps: string; weight: string; done: boolean };
export type SlotRef = { date: string; dayId: string; exerciseId: string; set: number };
type SetEntry = SlotRef & { kind: "set"; key: string; seq: number; value: SetValue | null }; // null = cleared
type MetaEntry = {
  kind: "meta";
  key: string;
  seq: number;
  date: string;
  dayId: string;
  durationMin?: number | null;
  notes?: string;
};
export type BodyValues = Partial<Record<CheckinKey, number | null>>;
// By day, not by workout. Two answers in a row are one entry with both.
type BodyEntry = { kind: "body"; key: string; seq: number; date: string; values: BodyValues };
type TimeEntry = {
  kind: "time";
  key: string;
  seq: number;
  date: string;
  dayId: string;
  blockKey: string;
  splits: number[] | null; // null = taken back
  gone?: number[]; // seconds of the runs the owner took back: only these may be replaced by a slower one
};
type WeekEntry = { kind: "week"; key: string; seq: number; date: string; plan: WeekPlan | null; edit?: boolean }; // null = approval undone, edit = only the days
export type Entry = SetEntry | MetaEntry | BodyEntry | TimeEntry | WeekEntry;
type NewEntry = Entry extends infer E ? (E extends Entry ? Omit<E, "seq"> : never) : never;
// base = what the field showed before the owner started typing; undefined = the
// numbers moved without typing, so leaving a field must not write them.
export type Draft = { value: SetValue; base?: SetValue };

export type StoreState = {
  entries: Readonly<Record<string, Entry>>;
  confirmed: Readonly<Record<string, SetValue | null>>;
  taken: Readonly<Record<string, Entry>>;
  drafts: Readonly<Record<string, Draft>>;
  waiting: boolean; // worth telling them: a try failed, or it takes long
  needsReload: boolean; // a new version was deployed under this open tab
  needsLogin: boolean;
};

const EMPTY: StoreState = { entries: {}, confirmed: {}, taken: {}, drafts: {}, waiting: false, needsReload: false, needsLogin: false };
const QUEUE_KEY = "tb-set-queue-v1";
const DRAFT_KEY = "tb-set-drafts-v1";
const RETRY_MS = 15000;
const SLOW_MS = 5000;
// Older than this it is given up, and the owner is told which workout it was
// (useDroppedNotice): never dropped without a word.
const STALE_MS = 30 * 86400000;
const DROPPED_KEY = "tb-set-dropped-v1";

export function slotKey(s: SlotRef): string {
  return `${s.date}|${s.dayId}|${s.exerciseId}|${s.set}`;
}
export function metaKey(date: string, dayId: string): string {
  return `${date}|${dayId}|meta`;
}
export function bodyKey(date: string): string {
  return `${date}|body`;
}
export function timeKey(date: string, dayId: string, blockKey: string): string {
  return `${date}|${dayId}|time|${blockKey}`;
}
export function weekKey(start: string): string {
  return `${start}|week`;
}

function read<T>(key: string): Record<string, T> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(key) ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, T>) : {};
  } catch {
    return {};
  }
}
function write(key: string, v: object): boolean {
  try {
    if (Object.keys(v).length === 0) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    return false; // private mode: the queue lives as long as the tab
  }
}
function fresh(entries: Record<string, Entry>): Record<string, Entry> {
  const min = Date.now() - STALE_MS;
  const old = Object.entries(entries).filter(([, e]) => e.seq <= min);
  // Always a new object: the callers write into it, and commit saves to the
  // phone only when it is not the one already in the state.
  if (old.length === 0) return { ...entries };
  const kept = Object.fromEntries(Object.entries(entries).filter(([, e]) => e.seq > min));
  // First on the list of what was lost, only then out of the queue.
  if (write(DROPPED_KEY, { ...read<Entry>(DROPPED_KEY), ...Object.fromEntries(old) })) write(QUEUE_KEY, kept);
  return kept;
}
export function getDropped(): Entry[] {
  return Object.values(read<Entry>(DROPPED_KEY));
}
export function clearDropped() {
  write(DROPPED_KEY, {});
}

let state: StoreState = EMPTY;
let loaded = false;
let stored = true; // the last write to localStorage went through
const listeners = new Set<() => void>();
const rejectListeners = new Set<(e: Entry) => void>();

function commit(patch: Partial<StoreState>) {
  if (patch.entries && patch.entries !== state.entries) stored = write(QUEUE_KEY, patch.entries);
  if (patch.drafts && patch.drafts !== state.drafts) write(DRAFT_KEY, patch.drafts);
  state = { ...state, ...patch };
  listeners.forEach((f) => f());
}

export function getState(): StoreState {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    state = { ...EMPTY, entries: fresh(read<Entry>(QUEUE_KEY)), drafts: read<Draft>(DRAFT_KEY) };
  }
  return state;
}
function queue(): Record<string, Entry> {
  getState();
  return fresh(stored ? read<Entry>(QUEUE_KEY) : state.entries);
}
export function getServerState(): StoreState {
  return EMPTY;
}

export function onReject(f: (e: Entry) => void): () => void {
  rejectListeners.add(f);
  return () => {
    rejectListeners.delete(f);
  };
}

export function setDrafts(patch: Record<string, Draft | null>) {
  const drafts = { ...getState().drafts };
  for (const [k, d] of Object.entries(patch)) {
    if (d) drafts[k] = d;
    else delete drafts[k];
  }
  commit({ drafts });
}

// Drafts of another day are numbers nobody will mark any more.
export function dropOldDrafts(today: string) {
  const drafts = Object.fromEntries(Object.entries(getState().drafts).filter(([k]) => k.startsWith(`${today}|`)));
  if (Object.keys(drafts).length !== Object.keys(state.drafts).length) commit({ drafts });
}

function nextSeq(entries: Record<string, Entry>): number {
  return Math.max(Date.now(), ...Object.values(entries).map((e) => e.seq + 1), sending ? sending.seq + 1 : 0);
}

export function enqueueSets(items: { slot: SlotRef; value: SetValue | null }[]) {
  const entries = queue();
  let seq = nextSeq(entries);
  for (const { slot, value } of items) {
    const key = slotKey(slot);
    entries[key] = { ...slot, kind: "set", key, seq: seq++, value };
  }
  commit({ entries });
  void flush();
}

// What a second write adds to one that is still here, or to one already taken.
function merged(prev: Entry | undefined, next: Entry): Entry {
  if (prev?.kind === "meta" && next.kind === "meta") return { ...prev, ...next };
  if (prev?.kind === "body" && next.kind === "body") return { ...next, values: { ...prev.values, ...next.values } };
  if (prev?.kind === "time" && next.kind === "time") return { ...next, gone: [...(prev.gone ?? []), ...(next.gone ?? [])] };
  return next;
}
function enqueue(e: NewEntry) {
  const entries = queue();
  const next = { ...e, seq: nextSeq(entries) } as Entry;
  commit({ entries: { ...entries, [e.key]: merged(entries[e.key], next) } });
  void flush();
}

export function enqueueMeta(date: string, dayId: string, patch: { durationMin?: number | null; notes?: string }) {
  enqueue({ ...patch, kind: "meta", key: metaKey(date, dayId), date, dayId });
}
export function enqueueBody(date: string, values: BodyValues) {
  enqueue({ kind: "body", key: bodyKey(date), date, values });
}
export function enqueueTime(date: string, dayId: string, blockKey: string, splits: number[] | null, gone: number[] = []) {
  enqueue({ kind: "time", key: timeKey(date, dayId, blockKey), date, dayId, blockKey, splits, gone });
}
// The time that stands for a block today: on its way, taken, or on the page.
export function timeToday(date: string, dayId: string, blockKey: string, row: number[] | null): number[] | null {
  const key = timeKey(date, dayId, blockKey);
  const e = queue()[key] ?? getState().taken[key];
  return e?.kind === "time" ? e.splits : row;
}
// A finished run the owner takes back: the one it replaced stands again.
export function takeBackTime(date: string, dayId: string, run: RaceRun) {
  if (!raceOver(run) || run.kept === false) return;
  enqueueTime(date, dayId, run.blockKey, run.beat ?? null, [run.splits[run.splits.length - 1]]);
}
export function enqueueWeek(start: string, plan: WeekPlan | null, edit = false) {
  enqueue({ kind: "week", key: weekKey(start), date: start, plan, edit });
}

// ── Sending ──────────────────────────────────────────────────────────────────
let sending: Entry | null = null;
let busy = false;
let retry: number | undefined;
let slow: number | undefined;
const tries = new Map<string, number>(); // failed tries of one write
const idOf = (e: Entry) => `${e.key}|${e.seq}`;
const triesOf = (e: Entry) => tries.get(idOf(e)) ?? 0;

async function send(e: Entry): Promise<WriteResult> {
  if (isPreview()) return "ok"; // it stays on the screen until the page is loaded again
  if (e.kind === "body") return saveBody(e.date, e.values);
  if (e.kind === "time") return saveTime(e.date, e.dayId, e.blockKey, e.splits, e.gone ?? []);
  if (e.kind === "week") return e.plan ? approveWeek(e.date, e.plan, e.edit === true) : undoWeek(e.date);
  if (e.kind === "meta") {
    return saveMeta(e.date, e.dayId, {
      ...(e.durationMin !== undefined ? { durationMin: e.durationMin } : {}),
      ...(e.notes !== undefined ? { notes: e.notes } : {}),
    });
  }
  if (!e.value) return clearSet(e.date, e.dayId, e.exerciseId, e.set);
  return saveSet(e.date, e.dayId, e.exerciseId, e.set, {
    reps: e.value.reps === "" ? null : Number(e.value.reps),
    weightKg: e.value.weight === "" ? null : Number(e.value.weight),
    done: e.value.done,
  });
}

// With an expired login the action never runs: the middleware sends every
// request to /login, and all the browser sees is an answer that makes no sense.
async function sentToLogin(): Promise<boolean> {
  try {
    const res = await fetch(window.location.pathname, { method: "HEAD", redirect: "manual", cache: "no-store" });
    return res.type === "opaqueredirect";
  } catch {
    return false;
  }
}

export async function flush(): Promise<void> {
  if (busy || typeof window === "undefined") return;
  busy = true;
  commit({ entries: queue() });
  window.clearTimeout(slow);
  slow = window.setTimeout(() => {
    if (Object.keys(state.entries).length > 0) commit({ waiting: true });
  }, SLOW_MS);
  const tried = new Set<string>();
  let needsLogin = false;
  let needsReload = false;
  for (;;) {
    const e = Object.values(state.entries)
      .filter((x) => !tried.has(idOf(x)))
      .sort((a, b) => triesOf(a) - triesOf(b) || a.seq - b.seq)[0];
    if (!e) break;
    sending = e;
    let result: WriteResult | "unreachable";
    try {
      result = await send(e);
    } catch (err) {
      result = "unreachable";
      needsLogin = await sentToLogin();
      needsReload = !needsLogin && err instanceof Error && err.name === "UnrecognizedActionError";
    }
    sending = null;
    if (result === "ok" || result === "refused") {
      const { [e.key]: cur, ...rest } = queue();
      // Replaced by a newer tap while it was out: that one is sent next, and it
      // decides what is on screen.
      const last = cur?.seq === e.seq;
      // Refused: the page's own row decides again what stands for that week.
      const { [e.key]: old, ...others } = state.taken;
      const taken = result === "refused" && e.kind === "week" && old ? others : state.taken;
      tries.delete(idOf(e));
      commit({
        entries: last ? rest : queue(),
        ...(result !== "ok"
          ? { taken }
          : e.kind === "set"
            ? { confirmed: { ...state.confirmed, [e.key]: e.value } }
            : { taken: { ...taken, [e.key]: e.kind === "time" ? e : merged(old, e) } }),
      });
      if (result === "refused" && last) rejectListeners.forEach((f) => f(e));
      continue;
    }
    tries.set(idOf(e), triesOf(e) + 1);
    tried.add(idOf(e));
    commit({ waiting: true });
    if (result === "retry") continue; // the server is there: the others may pass
    if (result === "login") needsLogin = true;
    break; // nothing gets through now
  }
  busy = false;
  window.clearTimeout(slow);
  window.clearTimeout(retry);
  const left = Object.keys(state.entries).length > 0;
  if (left) retry = window.setTimeout(() => void flush(), RETRY_MS);
  if (state.waiting !== left || state.needsLogin !== needsLogin || state.needsReload !== needsReload) {
    commit({ waiting: left, needsLogin, needsReload });
  }
}

// ── Subscribe, and try again whenever the phone may be back ──────────────────
function wakeUp() {
  if (document.visibilityState === "visible") void flush();
}
// Another tab of the app wrote its own queue: take it over, never overwrite it.
function onStorage(ev: StorageEvent) {
  if (ev.key !== QUEUE_KEY) return;
  state = { ...state, entries: read<Entry>(QUEUE_KEY) };
  listeners.forEach((f) => f());
}

export function subscribe(f: () => void): () => void {
  if (listeners.size === 0) {
    window.addEventListener("online", wakeUp);
    window.addEventListener("pageshow", wakeUp);
    document.addEventListener("visibilitychange", wakeUp);
    window.addEventListener("storage", onStorage);
  }
  listeners.add(f);
  return () => {
    listeners.delete(f);
    if (listeners.size > 0) return;
    window.removeEventListener("online", wakeUp);
    window.removeEventListener("pageshow", wakeUp);
    document.removeEventListener("visibilitychange", wakeUp);
    window.removeEventListener("storage", onStorage);
  };
}
