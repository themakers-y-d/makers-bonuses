"use client";

import { useEffect, useRef, useState } from "react";
import { Video } from "lucide-react";
import { CLIP_MAX_BYTES, type Clip, type FilmOption, type LoggedLift, clipMime } from "@/lib/clips";
import { localDateKey } from "@/lib/training";
import { type ClipActions, type UploadFailure, uploadClip } from "./clip-upload";

// ── Adding a clip ────────────────────────────────────────────────────────────
// Pick or film, check it before a byte goes out, fill from the log, send.

const FAILED: Record<Exclude<UploadFailure, "cancelled">, string> = {
  sign: "לא הצלחתי להתחיל את ההעלאה. לא נשמר כלום. כדאי לבדוק שיש קליטה ולנסות שוב.",
  send: "ההעלאה נקטעה באמצע, ולא נשמר כלום. הסרטון עדיין אצלך בטלפון, אפשר לנסות שוב.",
  save: "הסרטון עלה אבל הפרטים לא נשמרו, אז הוא לא ברשימה. אפשר לנסות שוב.",
  unsure: "הקליטה נפלה ממש בסוף, ואני לא יודע אם הסרטון נשמר. כדאי לרענן את הדף ולבדוק ברשימה לפני שמנסים שוב.",
};
const mb = (bytes: number) => Math.ceil(bytes / 1024 / 1024);

export function ClipForm({
  options,
  liftsOn,
  movement,
  today,
  actions,
  onSaved,
}: {
  options: FilmOption[];
  liftsOn: (date: string) => LoggedLift[];
  movement: string | null; // the movement on screen, the first guess
  today: string;
  actions: ClipActions;
  onSaved: (clip: Clip) => void;
}) {
  const [file, setFile] = useState<{ file: File; url: string } | null>(null);
  const [refused, setRefused] = useState<{ big: number } | "type" | null>(null);
  const [failure, setFailure] = useState<Exclude<UploadFailure, "cancelled"> | null>(null);
  const [part, setPart] = useState<number | null>(null); // null = not sending
  const [date, setDate] = useState(today);
  const [picked, setPicked] = useState<string | null>(null);
  // null = untouched, so it follows the log of the chosen day and movement
  const [reps, setReps] = useState<string | null>(null);
  const [kg, setKg] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const abort = useRef<AbortController | null>(null);

  const url = file?.url;
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  const logged = liftsOn(date);
  const names = [...new Set([...logged.map((l) => l.movement), ...options.map((o) => o.movement)])];
  const main = new Set(options.filter((o) => o.main).map((o) => o.movement));
  // The day's log decides, with the movement on screen first and loaded lifts
  // before the rest.
  const guess =
    logged.find((l) => l.movement === movement) ?? logged.find((l) => l.movement === options[0]?.movement) ??
    logged.find((l) => main.has(l.movement)) ?? logged[0];
  const chosen = picked && names.includes(picked) ? picked : (guess?.movement ?? movement ?? names[0] ?? "");
  const lift = logged.find((l) => l.movement === chosen) ?? null;
  const exerciseId = lift?.exerciseId ?? options.find((o) => o.movement === chosen)?.exerciseId ?? null;
  const repsText = reps ?? (lift?.reps ? String(lift.reps) : "");
  const kgText = kg ?? (lift?.kg ? String(lift.kg) : "");
  const repsNo = repsText === "" ? null : Number(repsText);
  const kgNo = kgText.trim() === "" ? null : Number(kgText.replace(",", "."));
  const valid =
    exerciseId !== null && /^\d{4}-\d{2}-\d{2}$/.test(date) && date <= today &&
    (repsNo === null || (Number.isInteger(repsNo) && repsNo >= 0 && repsNo <= 500)) &&
    (kgNo === null || (Number.isFinite(kgNo) && kgNo >= 0 && kgNo <= 500));

  function follow() {
    setReps(null);
    setKg(null);
  }

  function choose(f: File) {
    setFailure(null);
    setRefused(null);
    if (!clipMime(f)) return setRefused("type");
    if (f.size > CLIP_MAX_BYTES) return setRefused({ big: f.size });
    const filmed = localDateKey(new Date(f.lastModified));
    if (filmed <= today) setDate(filmed);
    setPicked(null);
    follow();
    setFile({ file: f, url: URL.createObjectURL(f) });
  }

  async function send() {
    if (!file || !exerciseId || !valid) return;
    setFailure(null);
    setPart(0);
    const control = new AbortController();
    abort.current = control;
    const result = await uploadClip(
      actions, file.file,
      { exerciseId, date, reps: repsNo, weightKg: kgNo, note: note.trim() || null },
      setPart, control.signal,
    );
    setPart(null);
    if (result === "cancelled") return;
    if (typeof result === "string") return setFailure(result);
    setFile(null);
    setNote("");
    follow();
    onSaved(result);
  }

  if (!file) {
    return (
      <>
        <div className="cl-file">
          <span className="rx-btn" data-main="" aria-hidden="true">
            <Video size={22} />
            לצלם סט או לבחור סרטון
          </span>
          <input
            type="file"
            accept="video/*"
            aria-label="לצלם סט או לבחור סרטון"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ""; // the same file can be picked again
              if (f) choose(f);
            }}
          />
        </div>
        {refused === "type" && (
          <div className="rx-alert" role="alert">
            <p>זה לא סוג סרטון שאפשר לשמור כאן. סרטון רגיל מהמצלמה של הטלפון יעבוד.</p>
          </div>
        )}
        {refused !== null && typeof refused === "object" && (
          <div className="rx-alert" role="alert">
            <p>
              <strong>הסרטון שוקל {mb(refused.big)} מגה, ויש מקום ל-{mb(CLIP_MAX_BYTES)}.</strong> לא העליתי אותו.
            </p>
            <p>הכי קל: לפתוח אותו בתמונות, עריכה, לקצר לסט אחד של עד חצי דקה ולשמור.</p>
            <p>לפעם הבאה: הגדרות, מצלמה, הקלטת וידאו, ולבחור 1080p ב-30.</p>
          </div>
        )}
      </>
    );
  }

  const sending = part !== null;
  return (
    <form
      className="cl-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <video className="all" src={file.url} muted playsInline controls preload="metadata" aria-label="הסרטון שבחרת" />
      <label className="rx-label all">
        תרגיל
        <select className="rx-input" value={chosen} disabled={sending} onChange={(e) => { setPicked(e.target.value); follow(); }}>
          {names.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </label>
      <label className="rx-label all">
        תאריך
        <input className="rx-input" type="date" value={date} max={today} disabled={sending} onChange={(e) => { setDate(e.target.value); setPicked(null); follow(); }} />
      </label>
      <label className="rx-label">
        חזרות
        <input className="rx-input" inputMode="numeric" value={repsText} disabled={sending} onChange={(e) => setReps(e.target.value.trim())} />
      </label>
      <label className="rx-label">
        ק״ג
        <input className="rx-input" inputMode="decimal" value={kgText} disabled={sending} onChange={(e) => setKg(e.target.value)} />
      </label>
      <p className="cl-small all">
        {lift ? "מולא מהסט הכבד של אותו יום." : "ביום הזה לא סומן סט של התרגיל, אז אפשר למלא ביד או להשאיר ריק."}
      </p>
      <label className="rx-label all">
        הערה, לא חובה
        <input className="rx-input" value={note} maxLength={500} disabled={sending} onChange={(e) => setNote(e.target.value)} />
      </label>
      {failure && <div className="rx-alert all" role="alert"><p>{FAILED[failure]}</p></div>}
      {sending ? (
        <>
          <div className="all">
            <div className="cl-bar" role="progressbar" aria-label="העלאה" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
              <span style={{ transform: `scaleX(${part})` }} />
            </div>
            <p className="cl-small" style={{ marginTop: 6 }}>
              {part < 1 ? `עלו ${Math.round(part * 100)} אחוז. להשאיר את המסך פתוח.` : "עלה. שומר את הפרטים."}
            </p>
          </div>
          {part < 1 && (
            <button type="button" className="rx-btn all" onClick={() => abort.current?.abort()}>
              לבטל
            </button>
          )}
        </>
      ) : (
        <>
          <button type="submit" className="rx-btn" data-main="" disabled={!valid}>{failure ? "לנסות שוב" : "לשמור"}</button>
          <button type="button" className="rx-btn" onClick={() => { setFile(null); setFailure(null); }}>לא עכשיו</button>
        </>
      )}
    </form>
  );
}
