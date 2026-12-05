"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

// Set a new password on the owner's own session (the (app) layout already
// enforced the owner). Same Supabase user as the finance back office.
export default function PasswordPage() {
  const router = useRouter();
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [loading, setLoading] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pw1.length < 8) return void toast.error("לפחות 8 תווים");
    if (pw1 !== pw2) return void toast.error("שתי הסיסמאות לא זהות");
    setLoading(true);
    const { error } = await createClient().auth.updateUser({ password: pw1 });
    setLoading(false);
    if (error) return void toast.error("הסיסמה לא נשמרה", { description: error.message });
    toast.success("הסיסמה החדשה נשמרה");
    router.push("/");
  }

  return (
    <div className="mx-auto max-w-md space-y-4 p-6">
      <div className="text-center">
        <h2 className="text-xl">נכנסת. רוצה סיסמה חדשה?</h2>
      </div>
      <form onSubmit={save} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="pw1">סיסמה חדשה</Label>
          <Input id="pw1" type="password" required dir="ltr" autoComplete="new-password" value={pw1} onChange={(e) => setPw1(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="pw2">שוב, לאימות</Label>
          <Input id="pw2" type="password" required dir="ltr" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
        </div>
        <Button type="submit" disabled={loading} className="w-full">
          {loading ? "שומר..." : "שמור סיסמה"}
        </Button>
      </form>
      <button type="button" onClick={() => router.push("/")} className="w-full text-center text-xs text-[var(--text-faint)] hover:underline">
        דלג, ישר להוצאות
      </button>
    </div>
  );
}
