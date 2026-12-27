"use client";

import { Check, CloudOff } from "lucide-react";
import type { AnswerStatus, BodyCheckApi } from "./useBodyCheck";

// ── Four questions ───────────────────────────────────────────────────────────
// Used twice: on the board, and as the first screen of a workout. One tap an
// answer, and the row fills up to it like everything else here. No button is
// ever disabled.

export function BodyQuestions({ body }: { body: BodyCheckApi }) {
  return (
    <div className="bc">
      {body.answers.map((a) => (
        <div key={a.key} className="bc-row" role="group" aria-label={a.label}>
          <div className="bc-ask">
            <span className="rx-cas">{a.label}</span>
            {a.value === null ? <small>{a.hint}</small> : <Status status={a.status} />}
          </div>
          <div className="bc-scale">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                data-in={a.value !== null && n <= a.value ? "" : undefined}
                aria-pressed={a.value === n}
                aria-label={`${a.label} ${n}`}
                onClick={() => body.answer(a.key, n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}
      {body.needsLogin && (
        <button type="button" className="rx-btn" onClick={() => window.location.assign("/login")}>
          צריך להתחבר מחדש כדי לשמור
        </button>
      )}
    </div>
  );
}

function Status({ status }: { status: AnswerStatus }) {
  if (status === "saved") {
    return (
      <small>
        <Check size={15} strokeWidth={3} aria-hidden /> נשמר
      </small>
    );
  }
  return (
    <small>
      {status === "waiting" && <CloudOff size={15} aria-hidden />}
      {status === "waiting" ? "ממתין לקליטה" : "שומר"}
    </small>
  );
}

// ── A lighter day, one tap, today only ───────────────────────────────────────
export function LighterDay({ body }: { body: BodyCheckApi }) {
  if (body.lighter) {
    return (
      <div className="bc-offer" role="status">
        <p>
          <b>היום סט אחד פחות בכל תרגיל.</b> הסט האחרון נשאר ברשות. תרגיל היעד, אם יש, ומה שעושים על זמן נשארים מלאים.
        </p>
        <button type="button" className="rx-btn" onClick={() => body.setLighter(false)}>
          בחזרה לאימון מלא
        </button>
      </div>
    );
  }
  if (!body.low) return null;
  return (
    <div className="bc-offer">
      <p>
        <b>הגוף נמוך היום.</b> אפשר להוריד סט אחד מכל תרגיל, רק להיום. לא מבטלים את האימון.
      </p>
      <button type="button" className="rx-btn" data-main="" onClick={() => body.setLighter(true)}>
        סט אחד פחות היום
      </button>
    </div>
  );
}
