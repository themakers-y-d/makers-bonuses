import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { CAPTURE_KEY_RE, bodyToObject, parseCapture } from "@/lib/capture";

// ── POST /api/capture/<key> — Apple Pay tap → inbox ─────────────────────────
// Called by the owner's iOS Wallet automation, with no browser session. The key in
// the path is the gate: the anon client calls the SECURITY DEFINER function
// expense_capture(), which matches the key's sha256 against an active row in
// expense_capture_keys and writes ONLY to expense_inbox. Nothing reaches the
// money table until the owner taps personal/business in the app.
// No service_role here. The middleware lets exactly this path shape through.

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, { status: number; text: string }> = {
  ok: { status: 200, text: "נרשם. מחכה לאישור שלך באפליקציה" },
  duplicate: { status: 200, text: "כבר נרשם" },
  bad_key: { status: 401, text: "הקישור לא פעיל. צור קישור חדש באפליקציה" },
  bad_amount: { status: 422, text: "לא הגיע סכום" },
  rate_limited: { status: 429, text: "יותר מדי בשעה האחרונה" },
};

export async function POST(request: NextRequest, ctx: { params: Promise<{ key: string }> }) {
  const { key } = await ctx.params;
  if (!CAPTURE_KEY_RE.test(key)) return new NextResponse(MESSAGES.bad_key.text, { status: 401 });

  const text = await request.text().catch(() => "");
  const body = bodyToObject(request.headers.get("content-type") ?? "", text);
  const c = parseCapture(body);
  if (c.foreign) {
    // Not recorded: the shekel amount arrives with the card charge.
    return new NextResponse("מטבע זר, לא נרשם. החיוב בשקלים יגיע מהכרטיס", { status: 200 });
  }
  if (c.amount === null) return new NextResponse(MESSAGES.bad_amount.text, { status: 422 });

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await supabase.rpc("expense_capture", {
    p_key: key,
    p_amount: c.amount,
    p_merchant: c.merchant,
    p_card: c.card,
    // Keep the raw text only when the structured fields were missing, so the
    // inbox shows what arrived and we can fix the parser from real input.
    p_raw: c.merchant ? null : c.raw,
  });
  if (error) return new NextResponse("שגיאה זמנית", { status: 503 });
  const m = MESSAGES[String(data)] ?? { status: 500, text: "שגיאה" };
  return new NextResponse(m.text, { status: m.status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export function GET() {
  return new NextResponse("POST only", { status: 405 });
}
