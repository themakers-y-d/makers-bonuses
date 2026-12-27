"use client";

import { useState } from "react";
import { ClipboardCopy } from "lucide-react";
import { toast } from "sonner";

// ── "For Tamir": the last weeks as text, to paste in the chat with the coach ─
// `text` is built only when it is asked for. A phone can refuse the clipboard,
// and then the text itself is here, selected, to copy by hand.
export function CoachExport({ text }: { text: () => string }) {
  const [shown, setShown] = useState<string | null>(null);

  async function copy() {
    const report = text();
    try {
      await navigator.clipboard.writeText(report);
      setShown(null);
      toast.success("הועתק. עכשיו מדביקים בשיחה עם תמיר.");
    } catch {
      setShown(report);
    }
  }

  return (
    <section className="hx-sec hx-coach" aria-labelledby="coach-title">
      <h2 className="hx-h rx-cas" id="coach-title">לתמיר</h2>
      <p className="hx-text">תמיר לא רואה את האימונים מעצמו. מעתיקים לו סיכום של שמונת השבועות האחרונים, מדביקים בשיחה איתו, והוא מתאים את התוכנית.</p>
      <button type="button" className="rx-btn" data-main="" onClick={() => void copy()}>
        <ClipboardCopy size={20} strokeWidth={2.4} aria-hidden /> העתק סיכום לתמיר
      </button>
      {shown !== null && (
        <label className="hx-coach-box">
          <span className="hx-text">הטלפון לא נתן להעתיק לבד. לוחצים לחיצה ארוכה על הטקסט, בוחרים הכל ומעתיקים.</span>
          <textarea
            className="rx-input"
            readOnly
            rows={10}
            value={shown}
            ref={(el) => el?.focus()}
            onFocus={(e) => e.currentTarget.setSelectionRange(0, shown.length)}
          />
        </label>
      )}
    </section>
  );
}
