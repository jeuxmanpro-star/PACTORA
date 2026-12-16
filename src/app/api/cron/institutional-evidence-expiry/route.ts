import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hasValidCronSecret(request: Request, secret: string): boolean {
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "Expiry service is not configured." }, { status: 503 });
  }
  if (!hasValidCronSecret(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Expiry service is not configured." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let processed = 0;
  let batches = 0;
  let hasMore = false;

  for (; batches < 5; batches += 1) {
    const { data, error } = await supabase.rpc("process_institutional_evidence_expirations", {
      target_today: null,
      target_batch_size: 200,
    });
    if (error) {
      console.error("Institutional evidence expiry failed:", error.code);
      return NextResponse.json({ error: "Expiry processing failed." }, { status: 500 });
    }
    const result = data as { processed?: number; has_more?: boolean } | null;
    processed += Number(result?.processed ?? 0);
    hasMore = Boolean(result?.has_more);
    if (!hasMore || !result?.processed) break;
  }

  return NextResponse.json({ ok: true, processed, batches: Math.min(batches + 1, 5), has_more: hasMore });
}
