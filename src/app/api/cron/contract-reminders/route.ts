import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { start } from "workflow/api";
import { executeOrganizationAutomation } from "@/workflows/organization-automation";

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
  const [
    { data: contracts, error: contractError },
    { data: tasks, error: taskError },
    { data: personalReminders, error: personalReminderError },
  ] = await Promise.all([
    supabase.rpc("process_contract_obligation_reminders", { target_today: null }),
    supabase.rpc("process_organization_task_reminders", { target_today: null }),
    supabase.rpc("process_personal_document_expiry_reminders", { target_today: null }),
  ]);
  if (contractError || taskError || personalReminderError) {
    console.error("Scheduled reminder processing failed:", {
      contracts: contractError?.code ?? null,
      tasks: taskError?.code ?? null,
      personal: personalReminderError?.code ?? null,
    });
    return NextResponse.json({ error: "Reminder processing failed." }, { status: 500 });
  }

  const { data: dueRuns, error: scheduleError } = await supabase.rpc("claim_due_organization_workflows", { target_now: null });
  if (scheduleError) {
    console.error("Scheduled workflow claim failed:", scheduleError.code);
    return NextResponse.json({ error: "Scheduled workflow processing failed." }, { status: 500 });
  }
  let scheduledStarted = 0;
  let scheduledFailed = 0;
  for (const run of dueRuns ?? []) {
    try {
      const started = await start(executeOrganizationAutomation, [
        run.run_id, run.organization_id, run.workflow_id, null,
        "schedule", run.schedule_type, run.trigger_payload, run.trigger_node_id,
      ]);
      const { error: linkError } = await supabase.from("organization_workflow_runs")
        .update({ engine_run_id: started.runId }).eq("id", run.run_id);
      if (linkError) console.error("Scheduled workflow engine id could not be linked:", linkError.code);
      scheduledStarted += 1;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message.slice(0, 1000) : "Scheduled workflow engine unavailable.";
      await supabase.from("organization_workflow_runs")
        .update({ status: "failed", error_message: message, finished_at: new Date().toISOString() })
        .eq("id", run.run_id);
      scheduledFailed += 1;
    }
  }
  return NextResponse.json({ ok: true, contracts, tasks, personal: personalReminders, scheduled: { claimed: dueRuns?.length ?? 0, started: scheduledStarted, failed: scheduledFailed } });
}
