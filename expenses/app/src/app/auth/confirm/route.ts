import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

// One-click login from a link we build out of the Supabase email's token hash:
//   /auth/confirm?token_hash=...&type=magiclink
// Verifies server-side and writes the session cookies, so it needs no redirect
// allowlist in Supabase. The owner gate (middleware + layout + RLS) still
// decides who gets in; a non-owner session is signed out on the next request.
// The destination is fixed (never taken from the URL), so no open redirect.
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const token_hash = searchParams.get("token_hash") ?? "";
  const t = searchParams.get("type");
  const type = t === "email" || t === "recovery" ? t : "magiclink";
  if (/^[A-Za-z0-9_-]{10,}$/.test(token_hash)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash, type });
    if (!error) return NextResponse.redirect(`${origin}/password`);
  }
  return NextResponse.redirect(`${origin}/login?error=auth_failed`);
}
