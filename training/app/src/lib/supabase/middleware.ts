import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// The gate at the edge: signed in, and as ALLOWED_EMAIL. Anyone else is signed
// out and sent to /login. This comes on top of requireOwner() in every server
// action and page, and of RLS in the database.
export async function updateSession(request: NextRequest) {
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
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options));
        },
      },
    },
  );

  // getUser() checks the session with the Auth server and refreshes an expired
  // access token, writing the new cookies through setAll above. That is what
  // keeps the owner signed in on the phone.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isAuthPage = pathname.startsWith("/login") || pathname.startsWith("/auth");
  const allowedEmail = process.env.ALLOWED_EMAIL?.trim().toLowerCase() ?? "";
  const isOwner = !!user && !!allowedEmail && user.email?.toLowerCase() === allowedEmail;

  // The refreshed (or removed) cookies must travel on a redirect too.
  const go = (path: string, error?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = error ? `?error=${error}` : "";
    const response = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((c) => response.cookies.set(c));
    return response;
  };

  if (user && !isOwner && !isAuthPage) {
    await supabase.auth.signOut();
    return go("/login", "forbidden");
  }
  if (!user && !isAuthPage) return go("/login");
  if (isOwner && pathname.startsWith("/login")) return go("/");
  return supabaseResponse;
}
