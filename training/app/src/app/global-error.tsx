"use client";

// The last net: the root layout itself broke. Plain HTML, no app styles.
export default function GlobalError() {
  return (
    <html lang="he" dir="rtl">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: 24, background: "#fffbf1", color: "#1a1a1a" }}>
        <h1 style={{ fontSize: 22 }}>האימונים לא נטענו</h1>
        <p>בדרך כלל זה חיבור שנפל לרגע. מה שכבר נשמר, שמור.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 44, padding: "0 20px", fontSize: 16, borderRadius: 10, border: "2px solid #1a1a1a", background: "#fff" }}>
          לנסות שוב
        </button>
      </body>
    </html>
  );
}
