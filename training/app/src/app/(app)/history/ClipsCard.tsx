"use client";

import "../../rooms.css";
import "../../clips.css";
import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { type Clip, FILM_EVERY_DAYS, clipBefore, filmOptions, liftsOn, newestFirst } from "@/lib/clips";
import { type TrainingDay, type TrainingExercise, type TrainingSession, addDays } from "@/lib/training";
import type { SetRow } from "@/lib/progress";
import type { ClipActions } from "./clip-upload";
import { ClipForm } from "./ClipForm";
import { ClipPlayer, clipDose } from "./ClipPlayer";
import type { Look } from "@/lib/kinds";
import { Glyph, Words } from "../rooms";
import { dayMonth } from "./format";

// ── Technique clips ──────────────────────────────────────────────────────────
// The newest clip of a movement beside the one from about two months before.

export function ClipsCard({
  look,
  clips: loaded,
  days,
  exercises,
  sessions,
  sets,
  today,
  actions,
}: {
  look: (name: string) => Look;
  clips: Clip[] | null; // null = could not be read
  days: TrainingDay[];
  exercises: TrainingExercise[];
  sessions: TrainingSession[];
  sets: SetRow[];
  today: string;
  actions: ClipActions;
}) {
  // What was added or deleted here, over what the page loaded.
  const [added, setAdded] = useState<Clip[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const clips = useMemo(() => {
    const byId = new Map([...(loaded ?? []), ...added].map((c) => [c.id, c]));
    return newestFirst([...byId.values()].filter((c) => !gone.includes(c.id)));
  }, [loaded, added, gone]);

  const options = useMemo(() => filmOptions(days, exercises), [days, exercises]);
  const movements = [...new Set(clips.map((c) => c.movement))];
  const [picked, setPicked] = useState<string | null>(null);
  const movement = picked && movements.includes(picked) ? picked : (movements[0] ?? null);
  const mine = clips.filter((c) => c.movement === movement);
  const newest = mine[0] ?? null;
  const [beforeId, setBeforeId] = useState<string | null>(null);
  const before = newest ? (mine.find((c) => c.id === beforeId && c.id !== newest.id) ?? clipBefore(newest, mine)) : null;

  return (
    <section className="cl rx-deep" data-rw={movement ? look(movement).world : "neutral"} id="clips" aria-labelledby="clips-title">
      <h2 className="cl-h rx-cas" id="clips-title">הטכניקה שלי</h2>
      {loaded === null ? (
        <div className="rx-alert" role="alert">
          <p>לא הצלחתי לקרוא את הסרטונים. מה ששמרת לא נפגע.</p>
          <button type="button" className="rx-btn" onClick={() => window.location.reload()}>לנסות שוב</button>
        </div>
      ) : (
        <>
          {movements.length > 1 && (
            <div className="rx-chips" role="group" aria-label="בחירת תרגיל">
              {movements.map((m) => (
                <button key={m} type="button" className="rx-chip" aria-pressed={m === movement} onClick={() => { setPicked(m); setBeforeId(null); }}>
                  <Glyph kind={look(m).kind} kg={null} />
                  {m}
                </button>
              ))}
            </div>
          )}
          {!newest && (
            <p className="cl-text">פעם בחודש מצלמים סט אחד של תרגיל מרכזי. מהסרטון השני אפשר לראות את שניהם זה ליד זה, בחצי מהירות.</p>
          )}
          {newest && (
            <>
              {movements.length === 1 && <p className="cl-name rx-cas"><Words>{movement!}</Words></p>}
              <ClipPlayer
                key={`${before?.id ?? ""}-${newest.id}`}
                clips={before ? [before, newest] : [newest]}
                today={today}
                getUrls={actions.urls}
              />
              {!before && <p className="cl-text">{whenCompare(newest, today)}</p>}
              <div className="cl-list">
                {mine.map((c) => (
                  <ClipRow
                    key={c.id}
                    clip={c}
                    today={today}
                    role={c === newest ? "החדש" : c === before ? "בהשוואה" : null}
                    onPick={c !== newest && c !== before ? () => setBeforeId(c.id) : null}
                    remove={actions.remove}
                    onRemoved={() => setGone((g) => [...g, c.id])}
                  />
                ))}
              </div>
            </>
          )}
          <ClipForm
            options={options}
            liftsOn={(date) => liftsOn(date, sessions, sets, exercises)}
            movement={movement}
            today={today}
            actions={actions}
            onSaved={(c) => {
              setAdded((a) => [...a, c]);
              setPicked(c.movement);
              setBeforeId(null);
            }}
          />
        </>
      )}
    </section>
  );
}

function whenCompare(only: Clip, today: string): string {
  const next = addDays(only.clip_date, FILM_EVERY_DAYS);
  const when = next > today ? `הזמן הטוב לצלם אותו הוא סביב ${dayMonth(next, today)}.` : "עבר חודש, אז זה זמן טוב לצלם אותו.";
  return `ההשוואה תופיע כאן אחרי הסרטון השני. ${when}`;
}

function ClipRow({
  clip, today, role, onPick, remove, onRemoved,
}: {
  clip: Clip;
  today: string;
  role: string | null;
  onPick: (() => void) | null;
  remove: ClipActions["remove"];
  onRemoved: () => void;
}) {
  const [state, setState] = useState<"idle" | "asking" | "deleting" | "failed">("idle");

  async function doRemove() {
    setState("deleting");
    const ok = await remove(clip.id).catch(() => false);
    if (ok) onRemoved();
    else setState("failed");
  }

  if (state !== "idle") {
    return (
      <div className="rx-alert" role={state === "failed" ? "alert" : "group"} aria-label="מחיקת סרטון">
        <p>
          {state === "failed"
            ? "המחיקה לא הושלמה. אפשר לנסות שוב."
            : `למחוק את הסרטון מ-${dayMonth(clip.clip_date, today)}? אי אפשר לשחזר אותו מכאן.`}
        </p>
        <div className="cl-row">
          <button type="button" className="rx-btn" data-danger="" disabled={state === "deleting"} onClick={doRemove}>
            {state === "deleting" ? "מוחק" : "למחוק"}
          </button>
          <button type="button" className="rx-btn" disabled={state === "deleting"} onClick={() => setState("idle")}>להשאיר</button>
        </div>
      </div>
    );
  }
  const text = (
    <>
      <span className="cl-strong">{dayMonth(clip.clip_date, today)}</span>
      <span className="cl-small">{[clipDose(clip), clip.note, role].filter(Boolean).join(" · ")}</span>
    </>
  );
  return (
    <div className="cl-item">
      {onPick ? (
        <button type="button" className="cl-pick" onClick={onPick}>
          {text}
          <span className="cl-small">להשוות אליו</span>
        </button>
      ) : (
        <div className="cl-pick">{text}</div>
      )}
      <button type="button" className="cl-icon" aria-label={`למחוק את הסרטון מ-${dayMonth(clip.clip_date, today)}`} onClick={() => setState("asking")}>
        <Trash2 size={20} />
      </button>
    </div>
  );
}
