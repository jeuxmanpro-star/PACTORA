import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PASSES = 5;
const WORKER_BATCH_SIZE = 100;

function hasValidCronSecret(request: Request, secret: string): boolean {
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const suppliedBytes = Buffer.from(supplied);
  const expectedBytes = Buffer.from(expected);
  return suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
}

function readCounter(value: unknown, key: string): number | null {
  const row = Array.isArray(value) ? value[0] : value;
  const candidate = typeof row === "object" && row !== null
    ? (row as Record<string, unknown>)[key]
    : value;
  const parsed = Number(candidate ?? 0);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    return NextResponse.json({ error: "Automation worker is not configured." }, { status: 503 });
  }
  if (!hasValidCronSecret(request, cronSecret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let supabase;
  try {
    supabase = createSupabaseAdminClient();
  } catch {
    return NextResponse.json({ error: "Automation worker is not configured." }, { status: 503 });
  }

  const recovered = await supabase.rpc("recover_automation_outbox_leases");
  if (recovered.error) {
    console.error("Automation lease recovery failed:", recovered.error.code);
    return NextResponse.json({ error: "Automation lease recovery failed." }, { status: 500 });
  }
  const recoveredCount = readCounter(recovered.data, "recovered");
  if (recoveredCount === null) {
    console.error("Automation lease recovery returned an invalid counter.");
    return NextResponse.json({ error: "Automation worker returned invalid counters." }, { status: 500 });
  }

  const taskDeadlines = await supabase.rpc("process_automation_task_deadline_events", {
    target_limit: WORKER_BATCH_SIZE,
  });
  if (taskDeadlines.error) {
    console.error("Automation task deadline processing failed:", taskDeadlines.error.code);
    return NextResponse.json({ error: "Automation task deadline processing failed." }, { status: 500 });
  }
  const taskDeadlineEventsCreated = readCounter(taskDeadlines.data, "automation_events_created");
  if (taskDeadlineEventsCreated === null) {
    console.error("Automation task deadline processing returned an invalid counter.");
    return NextResponse.json({ error: "Automation worker returned invalid counters." }, { status: 500 });
  }

  const expired = await supabase.rpc("expire_automation_approvals", {
    batch_limit: WORKER_BATCH_SIZE,
  });
  if (expired.error) {
    console.error("Automation approval expiry failed:", expired.error.code);
    return NextResponse.json({ error: "Automation approval expiry failed." }, { status: 500 });
  }
  const expiredCount = readCounter(expired.data, "expired");
  if (expiredCount === null) {
    console.error("Automation approval expiry returned an invalid counter.");
    return NextResponse.json({ error: "Automation worker returned invalid counters." }, { status: 500 });
  }

  const totals = {
    eventsProcessed: 0,
    executionsPlanned: 0,
    executionsProcessed: 0,
    executionsSucceeded: 0,
  };
  let passesRun = 0;

  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    passesRun = pass + 1;
    const dispatched = await supabase.rpc("dispatch_automation_outbox", {
      batch_limit: WORKER_BATCH_SIZE,
    });
    if (dispatched.error) {
      console.error("Automation event dispatch failed:", dispatched.error.code);
      return NextResponse.json({ error: "Automation event dispatch failed." }, { status: 500 });
    }

    const eventsProcessed = readCounter(dispatched.data, "events_processed");
    const executionsPlanned = readCounter(dispatched.data, "executions_planned");
    if (eventsProcessed === null || executionsPlanned === null) {
      console.error("Automation event dispatch returned invalid counters.");
      return NextResponse.json({ error: "Automation worker returned invalid counters." }, { status: 500 });
    }

    const executed = await supabase.rpc("execute_automation_actions", {
      batch_limit: WORKER_BATCH_SIZE,
    });
    if (executed.error) {
      console.error("Automation action execution failed:", executed.error.code);
      return NextResponse.json({ error: "Automation action execution failed." }, { status: 500 });
    }

    const executionsProcessed = readCounter(executed.data, "executions_processed");
    const executionsSucceeded = readCounter(executed.data, "executions_succeeded");
    if (executionsProcessed === null || executionsSucceeded === null) {
      console.error("Automation action execution returned invalid counters.");
      return NextResponse.json({ error: "Automation worker returned invalid counters." }, { status: 500 });
    }

    totals.eventsProcessed += eventsProcessed;
    totals.executionsPlanned += executionsPlanned;
    totals.executionsProcessed += executionsProcessed;
    totals.executionsSucceeded += executionsSucceeded;

    if (eventsProcessed === 0 && executionsProcessed === 0) break;
  }

  return NextResponse.json({
    ok: true,
    recoveredLeases: recoveredCount,
    expiredApprovals: expiredCount,
    taskDeadlineEventsCreated,
    ...totals,
    passes: passesRun,
    maxPasses: MAX_PASSES,
    batchSize: WORKER_BATCH_SIZE,
  });
}
