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
  const [reminders, automationEvents] = await Promise.all([
    supabase.rpc("process_contract_obligation_reminders", { target_today: null }),
    supabase.rpc("process_automation_obligation_events", { target_today: null, target_limit: 500 }),
  ]);
  if (reminders.error || automationEvents.error) {
    console.error("Contract reminder/automation processing failed:", reminders.error?.code ?? automationEvents.error?.code);
    return NextResponse.json({ error: "Scheduled obligation processing failed." }, { status: 500 });
  }
  return NextResponse.json({
    ok: true,
    ...reminders.data,
    automation_events: automationEvents.data,
  });
}
