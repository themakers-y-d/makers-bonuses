import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "./supabase/server";

// ── One owner ────────────────────────────────────────────────────────────────
// requireOwner() is the gate every server action and every server read calls
// before touching data: the signed in email must be ALLOWED_EMAIL, and without
// that setting nobody gets in. The second lock is in the database: RLS lets only
// the uid in training_config read or write (supabase/migrations). There is no
// service key in this app, so nothing goes around it.

export type OwnerSession = { id: string; email: string };

// React cache(): dedupes the getClaims() call within a single render/action.
const getSessionUser = cache(async (): Promise<{ id: string; email: string | null } | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { id: claims.sub, email: (claims.email as string | undefined) ?? null };
});

function assertOwner(user: { id: string; email: string | null } | null): OwnerSession {
  if (!user) throw new Error("unauthorized");
  const allowedEmail = process.env.ALLOWED_EMAIL?.trim().toLowerCase();
  const email = user.email?.toLowerCase() ?? "";
  if (!allowedEmail || email !== allowedEmail) throw new Error("forbidden");
  return { id: user.id, email };
}

// For server actions and server reads. Throws on any mismatch: callers must not
// swallow this.
export async function requireOwner(): Promise<OwnerSession> {
  return assertOwner(await getSessionUser());
}

// For layouts and pages: the same check, and /login instead of an error.
export async function requireOwnerOrRedirect(): Promise<OwnerSession> {
  const user = await getSessionUser();
  try {
    return assertOwner(user);
  } catch {
    redirect("/login");
  }
}
