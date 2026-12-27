import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // /preview shows the owner's plan with made up history and no account, on
  // their own computer only. A deployed build is "production", and there the
  // page does not exist: 404 from here, and from the page itself.
  const { pathname } = request.nextUrl;
  if (pathname === "/preview" || pathname.startsWith("/preview/")) {
    return process.env.NODE_ENV === "development" ? NextResponse.next({ request }) : new NextResponse(null, { status: 404 });
  }
  return await updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff2)$).*)"],
};
