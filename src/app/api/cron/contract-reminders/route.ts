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
    return NextResponse.json({ error: "Scheduled reminder service is not configured." }, { status: 503 });
  }
  if (!hasValidCronSecret(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return NextResponse.json({ error: "Scheduled reminder service is not configured." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: contractReminders, error: contractError } = await supabase.rpc("process_contract_obligation_reminders", {
    target_today: null,
  });
  if (contractError) {
    console.error("Contract reminder processing failed:", contractError.code);
    return NextResponse.json({ error: "Reminder processing failed." }, { status: 500 });
  }

  // Personal documents are not organization-owned; the processor creates owner-only
  // reminders in their own RLS-protected ledger. Both processors are idempotent, so a
  // partial run can safely be retried by the next scheduled invocation.
  const { data: personalReminders, error: personalError } = await supabase.rpc(
    "process_personal_document_expiry_reminders",
    { target_today: null },
  );
  if (personalError) {
    console.error("Personal document reminder processing failed:", personalError.code);
    return NextResponse.json({ error: "Personal reminder processing failed." }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    contract: contractReminders,
    personal: personalReminders,
  });
}
