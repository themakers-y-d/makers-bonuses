"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// ── A screen that failed to load or broke ───────────────────────────────────
// Usually no signal. Nothing was lost: whatever was saved is saved, and the
// app keeps a sheet's draft. One big button tries again.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    console.error(error);
  }, [error]);
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  return (
    <div className="xp-page">
      <section className="xp-card xp-errcard" role="alert">
        <h1 className="xp-h2">{offline ? "אין חיבור לאינטרנט" : "המסך לא נטען"}</h1>
        <p>{offline ? "כשהחיבור יחזור, לוחצים כאן והכל חוזר." : "כנראה החיבור נפל לרגע. מה שכבר נשמר, שמור."}</p>
        <button
          type="button"
          className="xp-act primary"
          onClick={() => {
            router.refresh();
            reset();
          }}
        >
          לנסות שוב
        </button>
      </section>
    </div>
  );
}
