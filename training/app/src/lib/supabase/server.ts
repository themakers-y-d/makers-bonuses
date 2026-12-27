import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

// SSR client bound to the request cookies. Subject to RLS (anon key + the
// user's JWT). Use for ALL reads on the render path.
export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // Next answers two identical reads in one render from memory, and plan-sync
      // reads again right after it wrote. A signal on the request opts out of that.
      global: { fetch: (url, init) => fetch(url, { ...init, signal: init?.signal ?? new AbortController().signal }) },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // setAll called from a Server Component — middleware handles refresh
          }
        },
      },
    },
  );
}

// No service_role client in this app on purpose: every read and write runs
// under the owner's session and the training_is_owner() rule in the database.
