"use client";

import "../rooms.css";
import { startTransition, useEffect } from "react";
import { useRouter } from "next/navigation";

// ── A screen that failed to load or broke ───────────────────────────────────
// Usually the connection dropped for a moment. The layout stays; only this
// screen is replaced. Nothing saved is lost. One button tries again.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    console.error(error);
  }, [error]);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const title = offline ? "אין חיבור לאינטרנט" : "המסך לא נטען";
  const body = offline ? "כשהחיבור יחזור, לוחצים כאן והכל חוזר." : "בדרך כלל זה חיבור שנפל לרגע. מה שכבר נשמר, שמור.";
  // Same transition, so the screen comes back only with fresh data.
  const retry = () =>
    startTransition(() => {
      router.refresh();
      reset();
    });
  return (
    <div className="content">
      <div className="bd rx-page">
        <div className="bd-error rx-alert" role="alert">
          <h2 className="rx-cas">{title}</h2>
          <p>{body}</p>
          <button type="button" className="rx-btn" data-main="" onClick={retry}>
            לנסות שוב
          </button>
          {error.digest && <p>קוד לבדיקה: {error.digest}</p>}
        </div>
      </div>
    </div>
  );
}
