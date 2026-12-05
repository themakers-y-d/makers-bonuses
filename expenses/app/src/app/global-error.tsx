"use client";

// The last net: the root layout itself broke. Plain HTML, no app styles.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="he" dir="rtl">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 24, background: "#fffbf1", color: "#1a1a1a" }}>
        <h1 style={{ fontSize: 22 }}>האפליקציה לא נטענה</h1>
        <p>כנראה החיבור נפל לרגע. מה שכבר נשמר, שמור.</p>
        <button type="button" onClick={() => reset()} style={{ minHeight: 48, padding: "0 20px", fontSize: 17, borderRadius: 10, border: "2px solid #1a1a1a", background: "#fff" }}>
          לנסות שוב
        </button>
      </body>
    </html>
  );
}
