import { Suspense } from "react";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--lumen)]">
      <div className="w-full max-w-md space-y-8">
        <div className="text-center">
          <h1 style={{ fontWeight: 700, fontSize: 30, lineHeight: 1.1, color: "var(--umbra)" }}>האימונים שלי</h1>
        </div>
        <div
          className="p-8"
          style={{
            background: "var(--white)",
            border: "var(--border-ink)",
            borderRadius: "var(--r-card-xl)",
          }}
        >
          {/* useSearchParams() in LoginForm needs a Suspense boundary for the
              static prerender of /login. */}
          <Suspense fallback={null}>
            <LoginForm />
          </Suspense>
        </div>
        <p className="text-center text-[11px] text-[var(--grey-500)]">
          גישה אישית בלבד
        </p>
      </div>
    </div>
  );
}
