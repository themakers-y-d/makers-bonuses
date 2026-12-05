"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient as createPlainClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

// The email link may be opened in a different browser than the home-screen app
// (or land on a wrong address if URL Configuration in Supabase is not set), so
// the email is sent in the implicit flow (no PKCE verifier tied to one browser)
// and the owner can also paste the link here. We take only its token hash and verify it
// with the cookie-writing client, so it works inside the home-screen app too.
// Who may get in is still decided by middleware + RLS (ALLOWED_USER_ID).
const SENT_KEY = "xp-otp-sent";
const OTP_TYPES = ["magiclink", "email"] as const;
function tokenFromLink(raw: string): { token_hash: string; type: "magiclink" | "email" } | null {
  let s = raw.trim();
  for (let i = 0; i < 3; i++) {
    try {
      const d = decodeURIComponent(s);
      if (d === s) break;
      s = d;
    } catch {
      break;
    }
  }
  const t = s.match(/[?&](?:token|token_hash)=([A-Za-z0-9_-]{10,})/);
  if (!t) return null;
  const ty = s.match(/[?&]type=([a-z_]+)/)?.[1];
  const type = OTP_TYPES.includes(ty as (typeof OTP_TYPES)[number]) ? (ty as "magiclink" | "email") : "magiclink";
  return { token_hash: t[1], type };
}

// Single-user console. PASSWORD is the primary login (magic links are flaky on
// mobile / across devices — a lesson from earlier apps). Magic link
// stays as a secondary fallback. Authorization (uid == ALLOWED_USER_ID) is
// enforced by middleware + every server action + RLS regardless of HOW the
// session was started — password vs link only changes how the session begins,
// never who is allowed in.
export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [magicSent, setMagicSent] = useState(false);
  const [pasted, setPasted] = useState("");
  // After a one-time email login: let the owner set a new password right away.
  // updateUser runs on his own fresh session; no admin key involved. It is the
  // same Supabase user as the finance back office, so the new password works there too.
  const [setPw, setSetPw] = useState(false);
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");

  // iOS often reloads a home-screen app after a trip to the mail app. Remember
  // for an hour that a link was sent, so the paste box is still there.
  useEffect(() => {
    const at = Number(localStorage.getItem(SENT_KEY) ?? 0);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (at && Date.now() - at < 60 * 60 * 1000) setMagicSent(true);
  }, []);

  // If middleware bounced a non-owner here, surface why.
  useEffect(() => {
    if (params.get("error") === "forbidden") {
      toast.error("הגישה נדחתה", {
        description: "החשבון הזה אינו מורשה. זו אפליקציה אישית, לבעלים בלבד.",
      });
    } else if (params.get("error") === "auth_failed") {
      toast.error("האימות נכשל", { description: "נסה שוב." });
    }
  }, [params]);

  // Handle the implicit-flow hash (#access_token=...) some magic links use.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!window.location.hash.includes("access_token")) return;
    const supabase = createClient();
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    if (access_token && refresh_token) {
      supabase.auth
        .setSession({ access_token, refresh_token })
        .then(({ error }) => {
          if (error) {
            toast.error("שגיאת אימות", { description: error.message });
            return;
          }
          window.history.replaceState({}, "", window.location.pathname);
          router.push("/");
          router.refresh();
        });
    }
  }, [router]);

  async function handlePassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) {
      toast.error("התחברות נכשלה", { description: error.message });
      return;
    }
    router.push("/");
    router.refresh();
  }

  async function handleMagic(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const sender = createPlainClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false } },
    );
    const { error } = await sender.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    setLoading(false);
    if (error) {
      toast.error("לא הצלחנו לשלוח את המייל", { description: "אם ביקשת קישור לפני רגע, חכה דקה ונסה שוב." });
      return;
    }
    localStorage.setItem(SENT_KEY, String(Date.now()));
    setMagicSent(true);
  }

  async function handlePasted(e: React.FormEvent) {
    e.preventDefault();
    const parsed = tokenFromLink(pasted);
    if (!parsed) {
      toast.error("זה לא נראה כמו הקישור מהמייל");
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp(parsed);
    setLoading(false);
    if (error) {
      toast.error("הקישור לא עבד", { description: "אולי הוא כבר נוצל או פג. שלח קישור חדש." });
      return;
    }
    localStorage.removeItem(SENT_KEY);
    setMagicSent(false);
    setSetPw(true);
  }

  async function handleNewPassword(e: React.FormEvent) {
    e.preventDefault();
    if (pw1.length < 8) {
      toast.error("לפחות 8 תווים");
      return;
    }
    if (pw1 !== pw2) {
      toast.error("שתי הסיסמאות לא זהות");
      return;
    }
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.updateUser({ password: pw1 });
    setLoading(false);
    if (error) {
      toast.error("הסיסמה לא נשמרה", { description: error.message });
      return;
    }
    toast.success("הסיסמה החדשה נשמרה");
    router.push("/");
    router.refresh();
  }

  if (setPw) {
    return (
      <div className="space-y-4">
        <div className="text-center">
          <h2 className="text-xl text-[var(--vast)]">נכנסת. רוצה סיסמה חדשה?</h2>
        </div>
        <form onSubmit={handleNewPassword} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="pw1">סיסמה חדשה</Label>
            <Input
              id="pw1"
              type="password"
              required
              dir="ltr"
              autoComplete="new-password"
              value={pw1}
              onChange={(e) => setPw1(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pw2">שוב, לאימות</Label>
            <Input
              id="pw2"
              type="password"
              required
              dir="ltr"
              autoComplete="new-password"
              value={pw2}
              onChange={(e) => setPw2(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "שומר..." : "שמור סיסמה"}
          </Button>
        </form>
        <button
          type="button"
          onClick={() => {
            router.push("/");
            router.refresh();
          }}
          className="w-full text-center text-xs text-[var(--text-faint)] underline-offset-2 hover:underline"
        >
          דלג, אכנס במייל גם בפעם הבאה
        </button>
      </div>
    );
  }

  if (magicSent) {
    return (
      <div className="space-y-4">
        <div className="text-center">
          <h2 className="text-xl text-[var(--vast)]">שלחנו לך מייל</h2>
          <p className="mt-1 text-sm text-[var(--grey-700)]">
            אל תלחץ על הקישור במייל. לחיצה ארוכה עליו, העתק קישור, והדבק כאן.
          </p>
        </div>
        <form onSubmit={handlePasted} className="space-y-3">
          <Input
            dir="ltr"
            required
            placeholder="הדבק כאן את הקישור"
            aria-label="הקישור מהמייל"
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
          />
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "נכנס..." : "כניסה"}
          </Button>
        </form>
        <Button
          variant="outline"
          onClick={() => {
            localStorage.removeItem(SENT_KEY);
            setMagicSent(false);
            setMode("password");
          }}
          className="w-full"
        >
          חזרה
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="text-center">
        <h2 className="serif text-xl text-[var(--text)]">ברוך הבא</h2>
        <p className="mt-1 text-sm text-[var(--text-soft)]">
          {mode === "password"
            ? "הכנס מייל וסיסמה"
            : "הכנס את המייל שלך ונשלח קישור כניסה חד פעמי"}
        </p>
      </div>

      {mode === "password" ? (
        <form onSubmit={handlePassword} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="email">מייל</Label>
            <Input
              id="email"
              type="email"
              required
              dir="ltr"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">סיסמה</Label>
            <Input
              id="password"
              type="password"
              required
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "מתחבר..." : "התחבר"}
          </Button>
          <button
            type="button"
            onClick={() => setMode("magic")}
            className="w-full text-center text-xs text-[var(--text-faint)] underline-offset-2 hover:underline"
          >
            כניסה חד פעמית דרך המייל, בלי סיסמה
          </button>
        </form>
      ) : (
        <form onSubmit={handleMagic} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="email-magic">מייל</Label>
            <Input
              id="email-magic"
              type="email"
              required
              dir="ltr"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={loading} className="w-full">
            {loading ? "שולח..." : "שלח לי קישור"}
          </Button>
          <button
            type="button"
            onClick={() => setMagicSent(true)}
            className="w-full text-center text-xs text-[var(--text-faint)] underline-offset-2 hover:underline"
          >
            כבר יש לי קישור במייל, להדביק אותו
          </button>
          <button
            type="button"
            onClick={() => setMode("password")}
            className="w-full text-center text-xs text-[var(--text-faint)] underline-offset-2 hover:underline"
          >
            התחברות עם סיסמה
          </button>
        </form>
      )}
    </div>
  );
}
