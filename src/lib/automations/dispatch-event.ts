import "server-only";

import { start } from "workflow/api";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateWorkflowDiagram } from "@/lib/workflow-validation";
import { executeOrganizationAutomation } from "@/workflows/organization-automation";

type DispatchInput = {
  organizationId: string;
  eventId: string;
  eventType: string;
  payload: Record<string, unknown>;
};

export async function dispatchOrganizationAutomationEvent(input: DispatchInput) {
  const admin = createSupabaseAdminClient();
  const { data: workflows, error } = await admin.from("organization_workflows")
    .select("id,workflow_data").eq("organization_id", input.organizationId).eq("is_enabled", true);
  if (error) {
    console.error("Automation event lookup failed:", error.code);
    return { started: 0, failed: 0 };
  }

  let startedCount = 0;
  let failedCount = 0;
  for (const workflow of workflows ?? []) {
    if (!validateWorkflowDiagram(workflow.workflow_data)) continue;
    const diagram = workflow.workflow_data as {
      nodes: Array<{ id: string; type: string; data?: Record<string, unknown> }>;
    };
    const trigger = diagram.nodes.find((node) =>
      node.type === "pactora-trigger" && node.data?.event === input.eventType);
    if (!trigger) continue;

    const { data: run, error: insertError } = await admin.from("organization_workflow_runs")
      .insert({
        organization_id: input.organizationId, workflow_id: workflow.id,
        started_by: null, trigger_type: "event", trigger_event_id: input.eventId,
        trigger_event_type: input.eventType, trigger_payload: input.payload, status: "pending",
      }).select("id").maybeSingle();

    if (insertError?.code === "23505") continue;
    if (insertError || !run) {
      failedCount += 1;
      console.error("Automation event run could not be recorded:", insertError?.code);
      continue;
    }
    try {
      const started = await start(executeOrganizationAutomation, [
        run.id, input.organizationId, workflow.id, null, "event",
        input.eventType, input.payload, trigger.id,
      ]);
      const { error: updateError } = await admin.from("organization_workflow_runs")
        .update({ engine_run_id: started.runId }).eq("id", run.id);
      if (updateError) console.error("Automation event run id could not be linked:", updateError.code);
      startedCount += 1;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message.slice(0, 1000) : "Workflow engine unavailable.";
      await admin.from("organization_workflow_runs")
        .update({ status: "failed", error_message: message, finished_at: new Date().toISOString() })
        .eq("id", run.id);
      failedCount += 1;
    }
  }
  return { started: startedCount, failed: failedCount };
}
