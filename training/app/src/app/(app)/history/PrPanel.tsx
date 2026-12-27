"use client";

import { useState, useTransition } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { type TrainingPr, fmtKg } from "@/lib/training";
import { PREVIEW_ONLY, isPreview } from "@/lib/preview-mode";
import { addPr, deletePr } from "../training-actions";
import { dayMonth } from "./format";

// ── Manual records: the form and the typed ones, behind one button ───────────
// PRs are free text lift names on purpose: a record has to survive a program
// rewrite, so it is not tied to a row in training_exercises. The name list only
// suggests, and a name that matches a logged lift joins its graph and record.
export function PrPanel({ prs, names, today }: { prs: TrainingPr[]; names: string[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [lift, setLift] = useState("");
  const [weight, setWeight] = useState("");
  const [reps, setReps] = useState("1");
  const [date, setDate] = useState("");
  const [confirmId, setConfirmId] = useState<string | null>(null);

  function submit() {
    const name = lift.trim();
    const kg = Number(weight);
    if (!name) return void toast.error("צריך שם לתרגיל.");
    if (!weight || !Number.isFinite(kg) || kg <= 0) return void toast.error("צריך משקל.");
    if (date > today) return void toast.error("התאריך עוד לא הגיע.");
    if (isPreview()) return void toast(PREVIEW_ONLY);
    startTransition(async () => {
      try {
        await addPr(name, kg, Number(reps || 1), date || today);
        setLift("");
        setWeight("");
        setReps("1");
        setDate("");
        toast.success("השיא נרשם.");
      } catch {
        toast.error("לא הצלחתי לרשום את השיא.");
      }
    });
  }

  function remove(id: string) {
    startTransition(async () => {
      try {
        await deletePr(id);
        toast.success("השיא נמחק.");
      } catch {
        toast.error("לא הצלחתי למחוק.");
      }
    });
  }

  if (!open) {
    return (
      <button type="button" className="rx-btn" onClick={() => setOpen(true)}>
        <Plus size={18} /> שיא מחוץ לאפליקציה
      </button>
    );
  }

  return (
    <div className="hx-sec hx-form rx-deep" data-rw="neutral">
      <label className="rx-label wide">
        תרגיל
        <input className="rx-input" value={lift} onChange={(e) => setLift(e.target.value)} list="hx-lift-names" maxLength={80} autoComplete="off" />
        <datalist id="hx-lift-names">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </label>
      <label className="rx-label">
        ק״ג
        <input className="rx-input" value={weight} onChange={(e) => setWeight(e.target.value.replace(",", ".").replace(/[^\d.]/g, ""))} inputMode="decimal" />
      </label>
      <label className="rx-label">
        חזרות
        <input className="rx-input" value={reps} onChange={(e) => setReps(e.target.value.replace(/[^\d]/g, ""))} inputMode="numeric" />
      </label>
      <label className="rx-label wide">
        תאריך
        <input className="rx-input" type="date" value={date || today} max={today} onChange={(e) => setDate(e.target.value)} />
      </label>
      <button type="button" className="rx-btn" data-main="" onClick={submit} disabled={pending}>
        לרשום
      </button>
      <button type="button" className="rx-btn" onClick={() => setOpen(false)}>
        לסגור
      </button>
      {prs.length > 0 && (
        <div className="wide">
          <h3 className="hx-kicker">נרשמו ידנית</h3>
          {prs.map((p) => (
            <div key={p.id} className="hx-item">
              <span className="hx-grow">
                <span className="hx-strong">{p.lift}</span>
                <span className="hx-small">
                  {fmtKg(Number(p.weight_kg))} ק״ג × {p.reps} · {dayMonth(p.pr_date, today)}
                  {p.notes ? ` · ${p.notes}` : ""}
                </span>
              </span>
              {confirmId === p.id ? (
                <button type="button" className="rx-btn" data-danger="" onClick={() => remove(p.id)} disabled={pending}>
                  למחוק?
                </button>
              ) : (
                <button type="button" className="hx-icon" aria-label={`מחיקת השיא של ${p.lift}`} onClick={() => setConfirmId(p.id)} disabled={pending}>
                  <Trash2 size={18} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
