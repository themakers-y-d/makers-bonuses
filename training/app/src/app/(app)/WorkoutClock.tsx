"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, SkipForward, X } from "lucide-react";

// ── The workout clock ────────────────────────────────────────────────────────
// One clock for the whole board: the guided warm up, an EMOM block, a rest
// countdown and the timer of every part are all the same thing, a list of timed
// steps. Time is derived from Date.now() on every tick, never accumulated, so a
// phone that throttles the tab comes back on the right second. Pure client
// state: nothing here writes to the DB.
//
// Sound: the owner's music always keeps playing and nothing is asked. One way, no
// setting: a gong at
// the start, on every full minute and on every step change, three at the end,
// over whatever else is playing. The gongs are scheduled on the WebAudio clock a
// minute ahead in an "ambient" audio session, which mixes with Spotify.
//
// What a web page on iOS cannot do is that AND sound with the screen locked. The
// only session that sounds when locked is "playback", and WebKit opens it
// without mixWithOthers (AudioSessionIOS.mm, setCategory), so it stops Spotify.
// So the music wins, and the wake lock keeps the screen from locking by itself
// while a clock runs. "ambient" also obeys the
// silent switch of the phone, and no page can tell that it is on.
//
// Keeping the gong alive: iOS can take the audio away mid run and never give it back:
// the context stays "interrupted", or says "running" with a clock that stands
// still, or runs muted after another app made a sound (WebKit 276016, 273511,
// 283419). So the audio clock is checked against the wall clock on every tick
// and suspend + resume is tried on its own. If that does not help, a line on
// the clock asks for a tap, and the tap opens a new context. Never a new context
// without a tap: iOS starts it locked, and the old one may still come back.

export type ClockStep = { label: string; sub?: string; seconds: number };
export type ClockRun = {
  title: string;
  steps: ClockStep[];
  // What the big number shows: the current step counting down (EMOM, warm
  // up, rest), the whole run counting up (free stopwatch), or the whole run
  // counting down (free countdown).
  display?: "step" | "up" | "down";
};

// id names the run for its whole life (startedAt moves on a skip); skipped holds
// the steps the owner skipped, so whoever logs by the clock knows what was not done.
export type RunState = ClockRun & {
  id: number;
  startedAt: number;
  pausedAt: number | null;
  pausedTotal: number;
  skipped: number[];
};

// A clock that runs somewhere else and only wants its minute gongs from here: the
// race stopwatch. It is heard whenever no run of our own is.
export type Beat = {
  startedAt: number;
  pausedAt: number | null;
  pausedTotal: number;
  until: number; // seconds, silent after it
};

type WakeLockSentinelLike = { release: () => Promise<void> };

// ── The gong ─────────────────────────────────────────────────────────────────
// A struck gong is a set of inharmonic partials that ring and fade at different
// speeds, the high ones first. Plus a hum an octave down and a slightly detuned
// twin of the fundamental, which gives the slow shimmer.
const GONG_SECONDS = 5;
const GONG_F0 = 220;
const PARTIALS: [ratio: number, amp: number, decay: number][] = [
  [0.5, 0.25, 5],
  [1, 1, 3.2],
  [1.006, 0.6, 3],
  [1.52, 0.55, 2.2],
  [2.13, 0.4, 1.6],
  [2.76, 0.28, 1.2],
  [3.47, 0.2, 0.9],
  [4.21, 0.14, 0.7],
  [5.4, 0.08, 0.35],
];
const END_GONGS = [0, 1.5, 3]; // three strikes when the run is over

function renderGong(rate: number): Float32Array {
  const n = Math.round(GONG_SECONDS * rate);
  const out = new Float32Array(n);
  const attack = Math.round(0.004 * rate);
  const fade = Math.round(0.3 * rate);
  let peak = 0;
  for (let i = 0; i < n; i += 1) {
    const t = i / rate;
    let v = 0;
    for (const [ratio, amp, decay] of PARTIALS) {
      v += amp * Math.exp(-t / decay) * Math.sin(2 * Math.PI * GONG_F0 * ratio * t);
    }
    if (i < attack) v *= i / attack;
    if (i > n - fade) v *= (n - i) / fade;
    out[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  for (let i = 0; i < n; i += 1) out[i] = (out[i] / peak) * 0.9;
  return out;
}

// Every gong of a run, in seconds from its start. Minutes are counted from the
// start of each step. In a run where some step is longer than a minute (the warm
// up), one strike says a minute passed and two say the exercise changes.
function gongsOf(r: ClockRun): number[] {
  const inner = r.steps.length > 1 && r.steps.some((s) => s.seconds > 60);
  const out: number[] = [];
  let t = 0;
  r.steps.forEach((s, i) => {
    out.push(t);
    if (inner && i > 0) out.push(t + 1);
    for (let m = 60; m < s.seconds; m += 60) out.push(t + m);
    t += s.seconds;
  });
  for (const e of END_GONGS) out.push(t + e);
  return out.sort((a, b) => a - b);
}

// The minutes of a race that runs under a rest. shift = when the race began, on
// the clock of the rest. One that falls on a strike of the rest is that strike.
function withBeat(own: number[], shift: number): number[] {
  const minutes = Array.from({ length: BEAT_MINUTES }, (_, k) => shift + k * 60);
  return [...own, ...minutes.filter((m) => m >= 0 && !own.some((t) => Math.abs(t - m) < 0.5))].sort((a, b) => a - b);
}

function secondsOf(r: ClockRun): number {
  return r.steps.reduce((n, s) => n + s.seconds, 0);
}

const BEAT_MINUTES = 180;
const LATE = 3; // seconds: a gong the phone held back this long still sounds
const AHEAD = 70; // seconds scheduled ahead on the audio clock
const CYCLE_AFTER = 1000; // ms of dead audio before suspend + resume (a start can be slow)
const CYCLE_EVERY = 5000; // ms between further tries
const LOST_AFTER = 3500; // ms of dead audio before asking for a tap
const REFRESH_EVERY = 20000; // ms between refreshes of a context that looks fine

type AudioSessionLike = EventTarget & { type: string; state?: string };
function audioSession(): AudioSessionLike | undefined {
  return (navigator as Navigator & { audioSession?: AudioSessionLike }).audioSession;
}
function newContext(): AudioContext | null {
  const Ctx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

export function elapsedOf(r: Pick<RunState, "startedAt" | "pausedAt" | "pausedTotal">, at: number): number {
  return Math.max(0, ((r.pausedAt ?? at) - r.startedAt - r.pausedTotal) / 1000);
}

export function useWorkoutClock() {
  const [run, setRunState] = useState<RunState | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // Handlers that fire outside React (taps, audio events) read the run from here. Every write goes through commit().
  const runRef = useRef<RunState | null>(null);
  const commit = useCallback((r: RunState | null) => {
    runRef.current = r;
    setRunState(r);
  }, []);

  // Every WebAudio source scheduled or ringing, with the audio time it starts,
  // so stop() can silence them and a reschedule can drop the future ones.
  // i = the event's index in sched.events, so a
  // reschedule knows exactly which events it took back.
  const ringing = useRef(new Map<AudioBufferSourceNode, { when: number; i: number }>());
  const beatRef = useRef<Beat | null>(null);
  const [beat, setBeatState] = useState<Beat | null>(null);
  // The scheduler: whose gongs, the gongs, the audio time of the clock's second 0
  // they were scheduled against, and the index of the next one not yet scheduled.
  // An index, not a time, so a boundary that lands a float epsilon "in the past"
  // after a skip is still played, never skipped.
  const sched = useRef<{ key: string; events: number[]; anchor: number | null; next: number }>({
    key: "",
    events: [],
    anchor: null,
    next: 0,
  });
  const ctx = useRef<AudioContext | null>(null);
  const gongBuf = useRef<AudioBuffer | null>(null);
  const wake = useRef<WakeLockSentinelLike | null>(null);
  const lastStep = useRef<string>("");
  // True while a run exists. A wake lock that resolves after stop() checks it
  // and releases itself instead of keeping the screen on forever.
  const active = useRef(false);

  // ── Sounds ───────────────────────────────────────────────────────────────
  const playAt = useCallback((when: number, i: number) => {
    const c = ctx.current;
    if (!c) return;
    try {
      if (!gongBuf.current) {
        const g = renderGong(c.sampleRate);
        gongBuf.current = c.createBuffer(1, g.length, c.sampleRate);
        gongBuf.current.getChannelData(0).set(g);
      }
      const s = c.createBufferSource();
      s.buffer = gongBuf.current;
      s.connect(c.destination);
      // Scheduled on the audio clock, not a timer; kept in ringing so stop()
      // can cut a strike that is still ringing or not yet started.
      ringing.current.set(s, { when, i });
      s.onended = () => ringing.current.delete(s);
      s.start(Math.max(when, c.currentTime));
    } catch {
      /* sound is a nicety, never a failure */
    }
  }, []);

  // Drop the sounds that have not started yet (one already ringing rings out)
  // and hand their events back to the scheduler.
  const cutFuture = useCallback(() => {
    const c = ctx.current;
    const nowA = c ? c.currentTime : Infinity;
    let minCut = Infinity;
    for (const [s, { when, i }] of ringing.current) {
      if (when > nowA + 0.01) {
        try {
          s.stop();
        } catch {
          /* not started */
        }
        ringing.current.delete(s);
        minCut = Math.min(minCut, i);
      }
    }
    const sc = sched.current;
    if (minCut < sc.next) sc.next = minCut;
  }, []);

  // Whose gongs are heard now. A run that ended keeps its place until its end
  // gongs have started.
  const source = useCallback((): { key: string; at: number; gongs: () => number[] } | null => {
    const t = Date.now();
    const r = runRef.current;
    if (r && !r.pausedAt) {
      const at = elapsedOf(r, t);
      if (at < secondsOf(r) + END_GONGS[END_GONGS.length - 1] + 1) {
        // A rest inside the race: the race goes on, and so do its minutes.
        const b = beatRef.current;
        const shift = b && !b.pausedAt ? (b.startedAt + b.pausedTotal - r.startedAt - r.pausedTotal) / 1000 : null;
        return { key: `run ${r.id} ${shift ?? ""}`, at, gongs: () => (shift === null ? gongsOf(r) : withBeat(gongsOf(r), shift)) };
      }
    }
    const b = beatRef.current;
    if (!b || b.pausedAt) return null;
    const at = elapsedOf(b, t);
    if (at >= b.until) return null;
    // Not cut at until: it moves with every round, and the plan stays the same.
    return { key: `beat ${b.startedAt}`, at, gongs: () => Array.from({ length: BEAT_MINUTES }, (_, k) => k * 60) };
  }, []);

  // Keep the next AHEAD seconds of sounds scheduled on the audio clock. Called on start, resume, skip, every tick and on return
  // to the foreground. If the audio clock and the wall clock no longer agree
  // (skip moved the run, a pause, iOS suspended the context while hidden),
  // the future sounds are dropped and scheduled again from here.
  const heldBack = useRef(false); // the audio stood still since the last pump
  const pump = useCallback(() => {
    const c = ctx.current;
    const from = source();
    if (!c || !from) return;
    if (c.state !== "running") {
      heldBack.current = true;
      c.resume().catch(() => {});
      return;
    }
    const e = from.at;
    const anchor = c.currentTime - e;
    // A new list knows nothing of what already rang. Late ones are for audio that
    // was really held, or a gong the owner just heard would sound again.
    const late = sched.current.key !== from.key && !heldBack.current ? 0.3 : LATE;
    heldBack.current = false;
    if (sched.current.key !== from.key) {
      cutFuture();
      sched.current = { key: from.key, events: from.gongs(), anchor: null, next: 0 };
    }
    const sc = sched.current;
    if (sc.anchor === null || Math.abs(anchor - sc.anchor) > 0.15) {
      cutFuture();
      sc.anchor = anchor;
      // Long past is gone (a skip jumped over it, or the phone was away). A
      // little late still sounds, now: iOS took the audio right over the minute.
      // Of several late ones only the last, and never one that just rang.
      let rang = -Infinity;
      for (const { when } of ringing.current.values()) if (when <= c.currentTime + 0.01) rang = Math.max(rang, when - anchor);
      const floor = Math.max(e - late, rang + 0.3);
      while (
        sc.next < sc.events.length &&
        (sc.events[sc.next] < floor || (sc.events[sc.next] < e - 0.3 && sc.events[sc.next + 1] <= e + 0.5))
      ) sc.next += 1;
    }
    const horizon = e + AHEAD;
    while (sc.next < sc.events.length && sc.events[sc.next] < horizon) {
      playAt(sc.anchor + sc.events[sc.next], sc.next);
      sc.next += 1;
    }
  }, [cutFuture, playAt, source]);
  // start() runs before the commit that pump() reads; the resume callbacks
  // call the pump through this ref.
  const pumpRef = useRef(pump);
  useEffect(() => {
    pumpRef.current = pump;
  }, [pump]);

  // ── Is it really heard ───────────────────────────────────────────────────
  // The last sample of both clocks, since when the audio is dead (0 = fine),
  // the last suspend + resume, and the last tap that opened a new context.
  const health = useRef({ audio: 0, wall: 0, deadSince: 0, refreshed: 0, tapped: 0 });
  const [soundLost, setSoundLost] = useState(false);
  const resetHealth = useCallback(() => {
    health.current = { audio: 0, wall: 0, deadSince: 0, refreshed: Date.now(), tapped: 0 };
    setSoundLost(false);
  }, []);

  // suspend + resume brings back a context that is muted or frozen while it
  // still says "running". Never awaited: on iOS either promise can hang.
  const cycle = useCallback(() => {
    const c = ctx.current;
    if (!c) return;
    health.current.refreshed = Date.now();
    health.current.wall = 0; // the pause itself is not a failure
    c.suspend().catch(() => {});
    c.resume()
      .then(() => pumpRef.current())
      .catch(() => {});
  }, []);

  // A context that is allowed to sound. Only from a tap.
  const arm = useCallback(() => {
    try {
      const session = audioSession();
      if (session) session.type = "ambient"; // mixes with Spotify
      ctx.current ??= newContext();
      // A fresh context is still suspended for a task: schedule once it runs, or
      // the start gong would fall behind the first tick and be lost.
      ctx.current
        ?.resume()
        .then(() => pumpRef.current())
        .catch(() => {});
    } catch {
      ctx.current = null;
    }
  }, []);

  // Only from a tap (see the note at the top of the file).
  const rebuild = useCallback(() => {
    cutFuture(); // hands the unplayed events back to the scheduler
    ringing.current.clear();
    ctx.current?.close().catch(() => {});
    ctx.current = null;
    gongBuf.current = null;
    sched.current.anchor = null;
    health.current.wall = 0; // the new context has its own clock
    health.current.refreshed = Date.now();
    arm();
  }, [arm, cutFuture]);

  const checkSound = useCallback(() => {
    if (!source() || document.hidden) return;
    const h = health.current;
    const c = ctx.current;
    const t = Date.now();
    let dead = !c || c.state !== "running";
    if (dead) h.wall = 0; // judge the clock afresh once it runs again
    if (c && !dead) {
      const dt = t - h.wall;
      if (h.wall && dt < 1000 && dt >= 0) return; // too soon to judge
      // A long gap = the page itself was asleep, which proves nothing.
      dead = h.wall > 0 && dt < 5000 && (c.currentTime - h.audio) * 1000 < dt * 0.5;
      // A fresh sample is only a verdict when there was one before it.
      const first = !h.wall;
      h.audio = c.currentTime;
      h.wall = t;
      if (first) return;
    }
    if (!dead) {
      if (h.deadSince) {
        h.deadSince = 0;
        setSoundLost(false);
      }
      return;
    }
    if (!h.deadSince) h.deadSince = t;
    const deadFor = t - h.deadSince;
    if (deadFor >= CYCLE_AFTER && (h.refreshed < h.deadSince || t - h.refreshed >= CYCLE_EVERY)) cycle();
    if (deadFor >= LOST_AFTER) setSoundLost(true);
  }, [cycle, source]);

  // Refresh audio that looks fine but may be muted, only in the quiet between
  // two gongs so nothing is cut.
  const refreshIfQuiet = useCallback(() => {
    const c = ctx.current;
    if (!c || !source()) return;
    if (Date.now() - health.current.refreshed < REFRESH_EVERY) return;
    for (const { when } of ringing.current.values()) if (when < c.currentTime + 2) return;
    cycle();
  }, [cycle, source]);

  // A tap anywhere is the one moment iOS surely allows sound.
  useEffect(() => {
    function onTap(ev: Event) {
      if (!source()) return;
      const h = health.current;
      if (!h.deadSince) {
        // Not on the clock's own buttons: skip sounds a gong right away.
        const t = ev.target;
        if (!(t instanceof Element && t.closest(".tb-clock-acts"))) refreshIfQuiet();
        return;
      }
      // Only slow so far, not dead: leave it to come up by itself.
      if (Date.now() - h.deadSince < CYCLE_AFTER) return;
      // The end of a scroll is not a tap, and a context opened there is locked.
      if (navigator.userActivation?.isActive === false) return;
      // touchend and click of one tap: one new context, both may resume it.
      if (Date.now() - h.tapped < 700) {
        ctx.current?.resume().catch(() => {});
        return;
      }
      h.tapped = Date.now();
      rebuild();
    }
    // Safari says when another app took the audio and when it is back.
    const session = audioSession();
    function onSession() {
      if (session?.state !== "active") return;
      refreshIfQuiet();
    }
    document.addEventListener("touchend", onTap);
    document.addEventListener("click", onTap);
    session?.addEventListener?.("statechange", onSession);
    return () => {
      document.removeEventListener("touchend", onTap);
      document.removeEventListener("click", onTap);
      session?.removeEventListener?.("statechange", onSession);
    };
  }, [rebuild, refreshIfQuiet, source]);

  // ── Wake lock ────────────────────────────────────────────────────────────
  // Who needs the screen on: a run of ours, or a race that is really going on.
  // One that is paused or was left does not.
  const wanted = useCallback(() => {
    const b = beatRef.current;
    return active.current || (!!b && !b.pausedAt && elapsedOf(b, Date.now()) < b.until);
  }, []);
  const releaseWake = useCallback(() => {
    if (wanted()) return;
    wake.current?.release().catch(() => {});
    wake.current = null;
  }, [wanted]);

  const requestWake = useCallback(() => {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (t: "screen") => Promise<WakeLockSentinelLike> };
    };
    nav.wakeLock
      ?.request("screen")
      .then((s) => {
        if (!wanted()) {
          s.release().catch(() => {});
          return;
        }
        wake.current?.release().catch(() => {});
        wake.current = s;
      })
      .catch(() => {});
  }, [wanted]);

  const silence = useCallback(() => {
    for (const s of ringing.current.keys()) {
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
    }
    ringing.current.clear();
    sched.current = { key: "", events: [], anchor: null, next: 0 };
  }, []);

  // ── Controls ─────────────────────────────────────────────────────────────
  const pause = useCallback(() => {
    const r = runRef.current;
    if (!r || r.pausedAt) return;
    commit({ ...r, pausedAt: Date.now() });
    cutFuture();
    sched.current.anchor = null;
  }, [commit, cutFuture]);

  // Pause in the past: the run stands where it was at that moment, also when it
  // has reached its end since. Its sounds are planned again from there.
  const holdAt = useCallback(
    (at: number): RunState | null => {
      const r = runRef.current;
      if (!r || r.pausedAt) return null;
      const held = { ...r, pausedAt: at };
      active.current = true;
      commit(held);
      cutFuture();
      sched.current.key = ""; // planned again from the start of the list
      return held;
    },
    [commit, cutFuture],
  );

  const resume = useCallback(() => {
    const r = runRef.current;
    if (!r || !r.pausedAt) return;
    const t = Date.now();
    const next = { ...r, pausedTotal: r.pausedTotal + (t - r.pausedAt), pausedAt: null };
    commit(next);
    resetHealth();
    setNow(t);
    // A run brought back by restore() has no context yet, and this is a tap.
    if (!ctx.current) rebuild();
    ctx.current?.resume().catch(() => {});
    pump();
  }, [commit, pump, resetHealth, rebuild]);

  const togglePause = useCallback(() => {
    if (runRef.current?.pausedAt) resume();
    else pause();
  }, [pause, resume]);

  const stop = useCallback(() => {
    active.current = false;
    commit(null);
    silence();
    releaseWake();
    // An idle running context can keep the audio session.
    if (!beatRef.current) ctx.current?.suspend().catch(() => {});
  }, [commit, silence, releaseWake]);

  const skip = useCallback(() => {
    const r = runRef.current;
    if (!r) return;
    const t = Date.now();
    const e = elapsedOf(r, t);
    let end = 0;
    let i = -1;
    for (const s of r.steps) {
      end += s.seconds;
      i += 1;
      if (end > e) break;
    }
    if (end <= e) return; // already finished
    // Pull the start back by what is left of this step.
    const next = { ...r, startedAt: r.startedAt - (end - e) * 1000, skipped: [...r.skipped, i] };
    commit(next);
    setNow(t);
    pump();
  }, [commit, pump]);

  const start = useCallback(
    (r: ClockRun): RunState | null => {
      if (r.steps.length === 0) return null;
      silence();
      arm(); // inside the tap: iOS only lets a gesture start sound
      active.current = true;
      resetHealth();
      requestWake();
      lastStep.current = "";
      const t = Date.now();
      setNow(t);
      const run: RunState = { ...r, id: t, startedAt: t, pausedAt: null, pausedTotal: 0, skipped: [] };
      commit(run);
      pump();
      return run;
    },
    [arm, commit, pump, requestWake, resetHealth, silence],
  );

  // A run that a page reload cut off goes on from where the clock would be now.
  // There is no tap here, so no sound either: the health check above sees the
  // missing audio and asks for the tap that opens it.
  const restore = useCallback(
    (r: RunState) => {
      if (runRef.current) return;
      active.current = true;
      resetHealth();
      requestWake();
      lastStep.current = "";
      setNow(Date.now());
      commit(r);
    },
    [commit, requestWake, resetHealth],
  );

  // The minute gongs of a clock that is not a run here. null = it is over.
  const setBeat = useCallback(
    (b: Beat | null) => {
      const fresh = !beatRef.current || !!beatRef.current.pausedAt;
      beatRef.current = b;
      setBeatState(b);
      // Paused or over: what was planned ahead is not played.
      if ((!b || b.pausedAt) && sched.current.key.startsWith("beat")) {
        cutFuture();
        sched.current.anchor = null;
      }
      if (b && !b.pausedAt) {
        if (fresh) {
          if (!active.current) resetHealth();
          requestWake();
        }
        pump();
        return;
      }
      releaseWake();
      if (!b && !source()) ctx.current?.suspend().catch(() => {});
    },
    [cutFuture, pump, releaseWake, requestWake, resetHealth, source],
  );

  // Derived position.
  const total = run ? secondsOf(run) : 0;
  const elapsed = run ? elapsedOf(run, now) : 0;
  let index = 0;
  let stepStart = 0;
  if (run) {
    while (index < run.steps.length && elapsed >= stepStart + run.steps[index].seconds) {
      stepStart += run.steps[index].seconds;
      index += 1;
    }
  }
  const finished = !!run && index >= run.steps.length;
  const step = run && !finished ? run.steps[index] : null;
  const remaining = step ? Math.ceil(stepStart + step.seconds - elapsed) : 0;

  // Tick while running, and until the last gong of the end has sounded.
  useEffect(() => {
    if (!run || run.pausedAt) return;
    const id = window.setInterval(() => {
      if (finished && !source()) return window.clearInterval(id);
      setNow(Date.now());
      pump();
      checkSound();
    }, 250);
    return () => window.clearInterval(id);
  }, [run, finished, pump, checkSound, source]);

  // The same for the race, when no run ticks.
  const running = !!run && !run.pausedAt && !finished;
  const beating = !!beat && !beat.pausedAt && !running;
  useEffect(() => {
    if (!beating) return;
    const id = window.setInterval(() => {
      pump();
      checkSound();
      if (wake.current) releaseWake(); // a race the owner left lets the screen go
    }, 250);
    return () => window.clearInterval(id);
  }, [beating, pump, checkSound, releaseWake]);

  // Vibration on every step change, where the phone has it.
  useEffect(() => {
    if (!run || run.pausedAt) return;
    const key = finished ? "end" : String(index);
    if (key === lastStep.current) return;
    const first = !lastStep.current;
    lastStep.current = key;
    if (finished) {
      active.current = false;
      releaseWake();
    }
    if (!first && typeof navigator.vibrate === "function") navigator.vibrate(finished ? [200, 100, 200] : 150);
  }, [run, index, finished, releaseWake]);

  // Back in the foreground mid run: the wake lock was dropped while hidden, and
  // the gongs are planned again from where the clock is.
  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible" || !wanted()) return;
      ctx.current?.resume().catch(() => {});
      requestWake();
      setNow(Date.now());
      health.current.wall = 0; // no verdict across the time away
      health.current.deadSince = 0;
      setSoundLost(false);
      health.current.refreshed = 0;
      refreshIfQuiet();
      pump();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [requestWake, pump, refreshIfQuiet, wanted]);

  useEffect(
    () => () => {
      active.current = false;
      beatRef.current = null;
      silence();
      releaseWake();
      ctx.current?.close().catch(() => {});
      ctx.current = null;
      gongBuf.current = null;
    },
    [silence, releaseWake],
  );

  return {
    run,
    start,
    restore,
    holdAt,
    stop,
    togglePause,
    skip,
    index,
    step,
    remaining,
    finished,
    paused: !!run?.pausedAt,
    elapsed,
    total,
    arm,
    setBeat,
    soundLost: soundLost && (running || beating),
  };
}

export type WorkoutClockApi = ReturnType<typeof useWorkoutClock>;

export function mmss(s: number): string {
  const v = Math.max(0, Math.round(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
}

// The big number of a run, by what it shows (see ClockRun.display).
export function clockFace({ run, remaining, finished, elapsed, total }: WorkoutClockApi): string {
  const display = run?.display ?? "step";
  if (finished) return display === "up" ? mmss(total) : "0:00";
  if (display === "up") return mmss(Math.floor(elapsed));
  return display === "down" ? mmss(Math.ceil(total - elapsed)) : mmss(remaining);
}

export function ClockBar({ clock, onOpen }: { clock: WorkoutClockApi; onOpen?: () => void }) {
  const { run, step, remaining, finished, paused, index, elapsed, total } = clock;
  if (!run) return null;
  const next = !finished ? run.steps[index + 1] : undefined;
  const frac = total > 0 ? Math.min(1, elapsed / total) : 0;
  const big = clockFace(clock);
  const free = (run.display ?? "step") !== "step";

  return (
    <>
      <div className="bd-bar-space" aria-hidden />
      <div className="bd-clock rx-deep" data-rw="neutral" role="timer" aria-live="polite">
        <div className="bd-clock-top">
          <b className="rx-n">{big}</b>
          <div>
            <p>{finished ? `${run.title} נגמר` : step?.label}</p>
            <small>
              {finished
                ? free
                  ? "הזמן נגמר."
                  : "כל הכבוד. ממשיכים לבלוק הבא."
                : free
                  ? `${step?.sub ?? ""} · עוד ${remaining} שניות לגונג`
                  : [step?.sub, next ? `הבא: ${next.label}` : "שלב אחרון"].filter(Boolean).join(" · ")}
            </small>
          </div>
        </div>
        <div className="bd-clock-line">
          <i style={{ transform: `scaleX(${frac})` }} />
        </div>
        {clock.soundLost && <p role="alert">הצליל נעצר. נגיעה אחת במסך מחזירה את הגונג</p>}
        {/* tb-clock-acts: the sound recovery above looks for this name. */}
        <div className="bd-clock-acts tb-clock-acts">
          {!finished && (
            <button type="button" className="rx-btn" data-main="" onClick={clock.togglePause}>
              {paused ? <Play size={18} fill="currentColor" aria-hidden /> : <Pause size={18} fill="currentColor" aria-hidden />} {paused ? "להמשיך" : "להשהות"}
            </button>
          )}
          {!finished && !free && (
            <button type="button" className="rx-btn" onClick={clock.skip}>
              <SkipForward size={18} strokeWidth={2.4} aria-hidden /> לדלג
            </button>
          )}
          {onOpen && (
            <button type="button" className="rx-btn" onClick={onOpen}>
              למסך האימון
            </button>
          )}
          <button type="button" className="rx-btn" onClick={clock.stop}>
            <X size={18} strokeWidth={2.4} aria-hidden /> {finished ? "לסגור" : "לעצור"}
          </button>
        </div>
      </div>
    </>
  );
}
