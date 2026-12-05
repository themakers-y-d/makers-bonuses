import { requireOwner } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatShekels } from "@/lib/expenses";
import { headers } from "next/headers";
import { ApplePaySetup } from "./ApplePaySetup";

// ── /applepay — connect the iOS Wallet automation ───────────────────────────
// Owner gated by the (app) layout and here. Shows whether a capture link is
// active, when it was last used, the last taps that arrived, and the steps.

export const dynamic = "force-dynamic";

function when(ts: string | null): string | null {
  if (!ts) return null;
  return new Intl.DateTimeFormat("he-IL", {
    timeZone: "Asia/Jerusalem",
    day: "numeric",
    month: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export default async function ApplePayPage() {
  await requireOwner();
  const supabase = await createClient();
  const [{ data: key }, { data: last }] = await Promise.all([
    supabase
      .from("expense_capture_keys")
      .select("created_at, last_used_at")
      .is("revoked_at", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("expense_inbox")
      .select("id, captured_at, amount_gross, merchant, status")
      .order("captured_at", { ascending: false })
      .limit(5),
  ]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = host.startsWith("localhost") ? "http" : "https";

  return (
    <ApplePaySetup
      origin={`${proto}://${host}`}
      active={!!key}
      createdAt={when(key?.created_at ?? null)}
      lastUsed={when(key?.last_used_at ?? null)}
      recent={(last ?? []).map((r) => ({
        id: r.id as string,
        when: when(r.captured_at as string)!,
        what: `${(r.merchant as string | null) ?? "Apple Pay"} · ${formatShekels(r.amount_gross as number)}`,
        status: r.status as string,
      }))}
    />
  );
}
