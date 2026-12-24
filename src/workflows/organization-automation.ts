import { FatalError, sleep } from "workflow";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { validateWorkflowDiagram } from "@/lib/workflow-validation";

type DiagramNode = {
  id: string;
  type: string;
  data?: Record<string, unknown>;
};
type DiagramEdge = { source: string; target: string; sourceHandle?: string | null };
type WorkflowDiagram = {
  name: string;
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  globalVariables?: Record<string, unknown>;
};

async function loadAutomation(organizationId: string, workflowId: string) {
  "use step";
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("organization_workflows")
    .select("id,name,workflow_data").eq("id", workflowId)
    .eq("organization_id", organizationId).maybeSingle();
  if (error || !data || !validateWorkflowDiagram(data.workflow_data)) {
    throw new FatalError("Le scénario est introuvable ou sa structure est invalide.");
  }
  return data.workflow_data as WorkflowDiagram;
}

async function setRunStatus(runId: string, status: "running" | "succeeded" | "failed", errorMessage?: string) {
  "use step";
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();
  const update: Record<string, unknown> = { status };
  if (status === "running") update.started_at = now;
  if (status === "succeeded" || status === "failed") update.finished_at = now;
  if (errorMessage) update.error_message = errorMessage.slice(0, 1000);
  const { error } = await admin.from("organization_workflow_runs").update(update).eq("id", runId);
  if (error) throw new Error("Impossible de mettre à jour l’état de l’exécution.");
}

async function logWorkflowStep(runId: string, nodeId: string, nodeLabel: string, status: string, detail?: string) {
  "use step";
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc("append_organization_workflow_run_log", {
    p_run_id: runId,
    p_entry: {
      nodeId,
      label: nodeLabel.slice(0, 120),
      status,
      detail: (detail || "").slice(0, 500),
      at: new Date().toISOString(),
    },
  });
  if (error) throw new Error("Impossible d’enregistrer le journal du scénario.");
}

function interpolate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]{1,120})\s*\}\}/g, (_match, path: string) => {
    const value = path.split(".").reduce<unknown>((current, key) => {
      if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
      return (current as Record<string, unknown>)[key];
    }, context);
    if (value === null || value === undefined) return "";
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
    return JSON.stringify(value).slice(0, 500);
  }).slice(0, 500);
}

async function sendOrganizationNotification(
  runId: string, organizationId: string, workflowId: string,
  nodeId: string, title: string, body: string,
) {
  "use step";
  const admin = createSupabaseAdminClient();
  const dedupeKey = ("automation:" + runId + ":" + nodeId).slice(0, 240);
  let offset = 0;
  let created = 0;
  while (true) {
    const { data: members, error: memberError } = await admin.from("organization_memberships")
      .select("user_id").eq("organization_id", organizationId).eq("status", "active")
      .order("user_id", { ascending: true }).range(offset, offset + 499);
    if (memberError) throw new Error("Impossible de charger les destinataires de la notification.");
    if (!members?.length) break;
    const rows = members.map((member) => ({
      organization_id: organizationId,
      user_id: member.user_id,
      notification_type: "automation",
      title: title.trim().slice(0, 140) || "Automatisation Pactora",
      body: body.trim().slice(0, 500) || "Une automatisation vient de s’exécuter.",
      href: "/app/" + organizationId + "/automations/" + workflowId,
      dedupe_key: dedupeKey,
      metadata: { workflow_id: workflowId, run_id: runId, node_id: nodeId },
    }));
    const { data, error } = await admin.from("user_notifications")
      .upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true }).select("id");
    if (error) throw new Error("Impossible de créer les notifications.");
    created += data?.length ?? 0;
    offset += members.length;
    if (members.length < 500) break;
  }
  return created;
}

function conditionResult(node: DiagramNode, context: Record<string, unknown>): boolean {
  const data = node.data ?? {};
  const field = typeof data.field === "string" ? data.field : "";
  const actual = field.split(".").reduce<unknown>((current, key) => {
    if (!current || typeof current !== "object" || Array.isArray(current)) return undefined;
    return (current as Record<string, unknown>)[key];
  }, context);
  const expected = data.value === undefined ? "" : String(data.value);
  const operator = data.operator;
  if (operator === "equals") return String(actual ?? "") === expected;
  if (operator === "not_equals") return String(actual ?? "") !== expected;
  if (operator === "gt") return Number(actual) > Number(expected);
  if (operator === "gte") return Number(actual) >= Number(expected);
  if (operator === "lt") return Number(actual) < Number(expected);
  if (operator === "contains") return Array.isArray(actual)
    ? actual.some((item) => String(item) === expected)
    : String(actual ?? "").includes(expected);
  return false;
}

export async function executeOrganizationAutomation(
  runId: string, organizationId: string, workflowId: string, startedBy: string | null,
  triggerType: "manual" | "event" = "manual", triggerEventType?: string,
  triggerPayload?: Record<string, unknown>, triggerNodeId?: string,
) {
  "use workflow";
  try {
    const diagram = await loadAutomation(organizationId, workflowId);
    const trigger = diagram.nodes.find((node) => node.id === triggerNodeId)
      ?? diagram.nodes.find((node) => triggerType === "event"
        ? node.type === "pactora-trigger" && node.data?.event === triggerEventType
        : node.type === "pactora-manual-trigger");
    if (!trigger) throw new FatalError("Le déclencheur demandé est introuvable ou ne correspond pas à l’événement.");
    await setRunStatus(runId, "running");
    const context: Record<string, unknown> = {
      ...(diagram.globalVariables ?? {}),
      trigger: {
        type: triggerType, userId: startedBy, organizationId, workflowId,
        event: triggerEventType ?? null, payload: triggerPayload ?? {},
      },
      organization: { id: organizationId },
    };
    let currentId: string | undefined = trigger.id;
    const visited = new Set<string>();
    let executed = 0;

    while (currentId) {
      if (visited.has(currentId)) throw new FatalError("Boucle détectée : le scénario doit être un graphe sans cycle.");
      visited.add(currentId);
      executed += 1;
      if (executed > 100) throw new FatalError("Limite de 100 étapes dépassée.");
      const node = diagram.nodes.find((item) => item.id === currentId);
      if (!node) throw new FatalError("Une étape connectée est introuvable.");
      const data = node.data ?? {};
      const label = typeof data.label === "string" ? data.label : node.type;
      await logWorkflowStep(runId, node.id, label, "started");

      let branch: "true" | "false" | undefined;
      if (node.type === "pactora-manual-trigger" || node.type === "pactora-trigger") {
        await logWorkflowStep(runId, node.id, label, "succeeded",
          triggerType === "event" ? "Événement reçu : " + (triggerEventType ?? "inconnu") : "Déclenchement manuel autorisé.");
      } else if (node.type === "pactora-notification") {
        const message = interpolate(typeof data.message === "string" ? data.message : "", context);
        const title = interpolate(label, context);
        const recipients = await sendOrganizationNotification(runId, organizationId, workflowId, node.id, title, message);
        await logWorkflowStep(runId, node.id, label, "succeeded", recipients + " notification(s) créée(s).");
      } else if (node.type === "pactora-delay") {
        const duration = Number(data.duration);
        const unit = data.unit;
        const multipliers: Record<string, number> = { minutes: 60, hours: 3600, days: 86400 };
        if (!Number.isInteger(duration) || duration < 1 || duration > 365 || typeof unit !== "string" || !multipliers[unit]) {
          throw new FatalError("Durée d’attente invalide.");
        }
        await sleep(`${duration} ${unit}`);
        await logWorkflowStep(runId, node.id, label, "succeeded", "Attente terminée.");
      } else if (node.type === "pactora-condition") {
        const result = conditionResult(node, context);
        branch = result ? "true" : "false";
        await logWorkflowStep(runId, node.id, label, "succeeded", result ? "Condition vraie." : "Condition fausse.");
      } else {
        throw new FatalError("Étape non prise en charge par le moteur : " + node.type + ". Les actions document et tâche seront raccordées dans un prochain bloc.");
      }

      const outgoing = diagram.edges.filter((edge) => edge.source === node.id);
      if (!outgoing.length) break;
      if (branch) {
        const selected = outgoing.find((edge) => {
          const handle = String(edge.sourceHandle ?? "").toLowerCase();
          return branch === "true" ? ["true", "yes", "oui", "1"].includes(handle) : ["false", "no", "non", "0"].includes(handle);
        });
        if (!selected) throw new FatalError("La condition doit avoir une sortie vraie et une sortie fausse correctement reliées.");
        currentId = selected.target;
      } else {
        if (outgoing.length > 1) throw new FatalError("Plusieurs sorties détectées : ajoutez une étape Condition pour choisir une branche.");
        currentId = outgoing[0].target;
      }
    }
    await setRunStatus(runId, "succeeded");
    return { status: "succeeded", executed };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Échec de l’automatisation.";
    await setRunStatus(runId, "failed", message);
    throw new FatalError(message);
  }
}
