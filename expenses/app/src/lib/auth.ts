import { cache } from "react";
import { createClient } from "./supabase/server";
import { redirect } from "next/navigation";

// ── Single-user authorization ──────────────────────────────────────────────
// requireOwner() is the ONE gate every server action and every server
// route MUST call before touching data. It asserts the live
// session belongs to the owner (email == ALLOWED_EMAIL, and uid ==
// ALLOWED_USER_ID when that env is set). Throws 'forbidden' / 'unauthorized'
// otherwise. This complements — does not replace — the middleware edge gate
// and the auth.uid()-keyed RLS policies. Defense in depth, three layers.

export type OwnerSession = { id: string; email: string };

// React cache(): dedupes the getClaims() call within a single render/action.
export const getSessionUser = cache(
  async (): Promise<{ id: string; email: string | null } | null> => {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims;
    if (error || !claims?.sub) return null;
    return { id: claims.sub, email: (claims.email as string | undefined) ?? null };
  },
);

function assertOwner(user: { id: string; email: string | null } | null): OwnerSession {
  if (!user) throw new Error("unauthorized");

  const allowedEmail = process.env.ALLOWED_EMAIL?.toLowerCase();
  const allowedUserId = process.env.ALLOWED_USER_ID;

  // ALLOWED_USER_ID is mandatory config: fail closed if it is missing. It pins
  // authorization to the immutable account id (the same uid as
  // app_config.owner_uid, which RLS checks too).
  if (!allowedUserId) throw new Error("forbidden");
  if (user.id !== allowedUserId) throw new Error("forbidden");

  const email = user.email?.toLowerCase() ?? "";
  if (allowedEmail && email !== allowedEmail) throw new Error("forbidden");

  return { id: user.id, email };
}

// For server actions and server routes. Throws on any mismatch —
// callers must not swallow this. Returns the verified owner identity.
export async function requireOwner(): Promise<OwnerSession> {
  const user = await getSessionUser();
  return assertOwner(user);
}

// For render-path guards (layouts/pages). Same assertion, but redirects to
// /login instead of throwing, for a clean UX.
export async function requireOwnerOrRedirect(): Promise<OwnerSession> {
  const user = await getSessionUser();
  try {
    return assertOwner(user);
  } catch {
    redirect("/login");
  }
}
