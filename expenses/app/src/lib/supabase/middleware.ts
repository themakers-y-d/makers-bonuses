import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Single-user finance console. Two-layer auth at the edge:
//   1. Must be authenticated (JWT verified locally via getClaims).
//   2. The authenticated identity MUST be the owner — email == ALLOWED_EMAIL
//      (and uid == ALLOWED_USER_ID when that env is set). Any other valid
//      Supabase account is force-signed-out and bounced to /login.
// This is in ADDITION to requireOwner() in every server action and admin route
// (defense in depth) and to RLS keyed on auth.uid().
export async function updateSession(request: NextRequest) {
  // Apple Pay capture (iOS Wallet automation, no browser session). Exactly the
  // shape /api/capture/<key> with a POST; the route's key check, done in the
  // database by expense_capture(), is the real gate and it writes only to the
  // inbox. Anything else under /api/capture still needs the owner session.
  if (
    request.method === "POST" &&
    /^\/api\/capture\/[A-Za-z0-9_-]{32,64}$/.test(request.nextUrl.pathname)
  ) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // getUser() validates the session against the Auth server AND — crucially —
  // refreshes an expired access token, writing the rotated tokens back to the
  // response cookies via setAll above. This is what keeps the owner signed in:
  // the short-lived (1h) access token silently renews from the long-lived
  // refresh token on every navigation, so a returning browser stays logged in
  // indefinitely instead of being bounced to /login the moment the hour lapsed.
  // (Previously the edge only did a local getClaims() verify with NO refresh,
  // so the session effectively died every hour.) Single-user console — the
  // per-navigation round-trip is an acceptable cost for a durable session.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isAuthPage =
    request.nextUrl.pathname.startsWith("/login") ||
    request.nextUrl.pathname.startsWith("/auth");

  // Owner check at the edge. The immutable account uid is the floor (this app
  // needs no email config); the email must also match when ALLOWED_EMAIL is set.
  const allowedEmail = process.env.ALLOWED_EMAIL?.toLowerCase() ?? "";
  const allowedUserId = process.env.ALLOWED_USER_ID ?? "";
  const userEmail = user?.email?.toLowerCase() ?? "";
  const userId = user?.id ?? "";
  const isOwner =
    !!user &&
    !!allowedUserId &&
    userId === allowedUserId &&
    (!allowedEmail || userEmail === allowedEmail);

  // Authenticated but NOT the owner → kill the session and send to /login.
  // (e.g. someone signed in with a different Supabase account.)
  if (user && !isOwner && !isAuthPage) {
    await supabase.auth.signOut();
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("error", "forbidden");
    return NextResponse.redirect(url);
  }

  // Unauthenticated → /login.
  if (!user && !isAuthPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Owner already signed in but sitting on /login → send home.
  if (isOwner && isAuthPage && !request.nextUrl.pathname.startsWith("/auth")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
