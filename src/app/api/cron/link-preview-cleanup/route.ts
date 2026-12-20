import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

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
    return NextResponse.json({ error: "Scheduled link preview cleanup is not configured." }, { status: 503 });
  }
  if (!hasValidCronSecret(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let supabase;
  try {
    supabase = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Scheduled link preview cleanup is not configured." }, { status: 503 });
  }

  let cacheRowsDeleted = 0;
  let usageRowsDeleted = 0;
  const maxBatches = 5;
  let batchesRun = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    batchesRun = batch + 1;
    const { data, error } = await supabase.rpc("cleanup_link_preview_data", {
      target_cache_batch_size: 500,
      target_usage_retention_days: 90,
      target_usage_batch_size: 1000,
    });
    if (error) {
      console.error("Link preview retention failed:", error.code);
      return NextResponse.json({ error: "Link preview retention failed." }, { status: 500 });
    }
    const row = Array.isArray(data) ? data[0] : data;
    const deletedCache = Number(row?.cache_rows_deleted ?? 0);
    const deletedUsage = Number(row?.usage_rows_deleted ?? 0);
    if (!Number.isSafeInteger(deletedCache) || !Number.isSafeInteger(deletedUsage) || deletedCache < 0 || deletedUsage < 0) {
      console.error("Link preview retention returned invalid counters.");
      return NextResponse.json({ error: "Link preview retention returned invalid counters." }, { status: 500 });
    }
    cacheRowsDeleted += deletedCache;
    usageRowsDeleted += deletedUsage;
    if (deletedCache === 0 && deletedUsage === 0) break;
  }

  return NextResponse.json({
    ok: true,
    cacheRowsDeleted,
    usageRowsDeleted,
    batches: batchesRun,
  });
}
