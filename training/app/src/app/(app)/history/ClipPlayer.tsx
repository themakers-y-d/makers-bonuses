"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { type Clip } from "@/lib/clips";
import { fmtKg } from "@/lib/training";
import type { ClipActions } from "./clip-upload";
import { useStored } from "./client-hooks";
import { dayMonth } from "./format";

// ── One clip, or two in step ─────────────────────────────────────────────────
// Muted, inline, half speed. One tap starts both from their own first moment.
// Where a rep starts is different in every video, so each side can be moved in
// small jumps, and the phone remembers it per clip. Upright clips stand side by
// side; two that were filmed lying down go one above the other.

const SPEED = 0.5;
const JUMP = 0.2; // seconds of the video

export function clipDose(c: Clip): string {
  return [c.weight_kg ? `${fmtKg(c.weight_kg)} ק״ג` : "", c.reps ? (c.reps === 1 ? "חזרה אחת" : `${c.reps} חזרות`) : ""].filter(Boolean).join(" · ");
}

// `clips` holds the older one first. Keyed by its ids where it is used.
export function ClipPlayer({ clips, today, getUrls }: { clips: Clip[]; today: string; getUrls: ClipActions["urls"] }) {
  const [urls, setUrls] = useState<Record<string, string> | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed" | "playing">("idle");
  const [lying, setLying] = useState<string[]>([]); // filmed with the phone on its side
  const videos = useRef(new Map<string, HTMLVideoElement>());
  const starts = useRef(new Map<string, number>());
  const refreshed = useRef(false);
  const autoplay = useRef(false);
  const ids = clips.map((c) => c.id);
  const both = clips.length > 1;

  const all = () => clips.map((c) => videos.current.get(c.id)).filter((v): v is HTMLVideoElement => !!v);
  const toStart = () => clips.forEach((c) => {
    const v = videos.current.get(c.id);
    if (v) v.currentTime = starts.current.get(c.id) ?? 0;
  });

  // Links live a few minutes. They are asked for on the first tap, and once more
  // if a video that was left open can no longer be read.
  async function load() {
    setState("loading");
    const got = await getUrls(ids).catch(() => null);
    if (!got) return setState("failed");
    autoplay.current = true;
    setUrls(got);
  }

  async function play() {
    const list = all();
    for (const v of list) {
      v.muted = true;
      v.playbackRate = SPEED;
    }
    toStart();
    setState("playing");
    try {
      await Promise.all(list.map((v) => v.play()));
      toStart(); // the two never wake up together, so line them up once more
    } catch {
      list.forEach((v) => v.pause());
      setState((s) => (s === "playing" ? "idle" : s)); // the phone wants its own tap
    }
  }

  function stop() {
    all().forEach((v) => v.pause());
    setState("idle");
  }

  function onReady() {
    if (!autoplay.current || all().length < clips.length || all().some((v) => v.readyState < 2)) return;
    autoplay.current = false;
    void play();
  }

  function onBroken() {
    autoplay.current = false;
    if (refreshed.current) return setState("failed");
    refreshed.current = true;
    void load();
  }

  function onMoved(id: string, at: number) {
    starts.current.set(id, at);
    all().forEach((v) => v.pause());
    setState("idle");
    toStart();
  }

  return (
    <>
      <div className={`cl-stage${both ? " two" : ""}${lying.length === clips.length ? " wide" : ""}`}>
        {clips.map((c) => (
          <Side
            key={c.id}
            clip={c}
            url={urls?.[c.id] ?? null}
            today={today}
            canMove={both}
            hold={(v) => {
              if (v) videos.current.set(c.id, v);
              else videos.current.delete(c.id);
            }}
            onStart={(at) => {
              starts.current.set(c.id, at);
            }}
            onMoved={(at) => onMoved(c.id, at)}
            onReady={onReady}
            onWide={() => setLying((l) => (l.includes(c.id) ? l : [...l, c.id]))}
            onBroken={onBroken}
            onEnded={stop}
          />
        ))}
      </div>
      {state === "failed" ? (
        <div className="rx-alert" role="alert">
          <p>{both ? "הסרטונים לא נפתחו" : "הסרטון לא נפתח"}. הם שמורים. אם זה קורה רק במחשב, כנראה שהדפדפן לא מנגן סרטוני אייפון.</p>
          <button
            type="button"
            className="rx-btn"
            onClick={() => {
              refreshed.current = false;
              void load();
            }}
          >
            לנסות שוב
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="rx-btn" data-main=""
          disabled={state === "loading" && !urls}
          onClick={() => (state === "playing" ? stop() : urls ? void play() : void load())}
        >
          {state === "playing" ? <Pause size={20} /> : <Play size={20} />}
          {state === "playing" ? "לעצור" : state === "loading" && !urls ? "טוען" : both ? "לנגן יחד, בחצי מהירות" : "לנגן, בחצי מהירות"}
        </button>
      )}
    </>
  );
}

function Side({
  clip, url, today, canMove, hold, onStart, onMoved, onReady, onWide, onBroken, onEnded,
}: {
  clip: Clip;
  url: string | null;
  today: string;
  canMove: boolean;
  hold: (v: HTMLVideoElement | null) => void;
  onStart: (at: number) => void;
  onMoved: (at: number) => void;
  onReady: () => void;
  onWide: () => void;
  onBroken: () => void;
  onEnded: () => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [stored, setStored] = useStored(`training-clip-start-${clip.id}`);
  const at = Math.max(0, Number(stored) || 0);
  useEffect(() => {
    onStart(at);
  });

  function move(by: number) {
    const end = ref.current?.duration;
    const next = Math.round(Math.min(Math.max(0, at + by), end && Number.isFinite(end) ? Math.max(0, end - JUMP) : 1e4) * 10) / 10;
    setStored(String(next));
    onMoved(next);
  }

  return (
    <div className="cl-side">
      <div>
        <span className="cl-strong">{dayMonth(clip.clip_date, today)}</span>
        <span className="cl-small">{clipDose(clip) || "בלי משקל וחזרות"}</span>
      </div>
      {url && (
        <video
          ref={(v) => {
            ref.current = v;
            hold(v);
          }}
          src={url}
          muted
          playsInline
          preload="auto"
          aria-label={`${clip.movement}, ${dayMonth(clip.clip_date, today)}`}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (v.videoWidth > v.videoHeight) onWide();
            v.currentTime = at || 0.01; // an iPhone draws no picture before a seek
          }}
          onLoadedData={onReady}
          onError={onBroken}
          onEnded={onEnded}
        />
      )}
      {url && canMove && (
        <div className="cl-move" role="group" aria-label={`נקודת ההתחלה, ${dayMonth(clip.clip_date, today)}`}>
          <button type="button" className="rx-btn" onClick={() => move(-JUMP)} disabled={at === 0}>
            מוקדם יותר
          </button>
          <button type="button" className="rx-btn" onClick={() => move(JUMP)}>מאוחר יותר</button>
        </div>
      )}
    </div>
  );
}
