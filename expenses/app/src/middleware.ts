import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  // Dev-only visual harness: /preview renders the board with fabricated data
  // (the page itself 404s in production — this bypass is dead code there too,
  // since NODE_ENV is "production" in every deployed build).
  if (process.env.NODE_ENV === "development" && (request.nextUrl.pathname === "/preview" || request.nextUrl.pathname.startsWith("/preview/"))) {
    return NextResponse.next({ request });
  }
  return await updateSession(request);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff2)$).*)",
  ],
};
