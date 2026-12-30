import { FatalError, sleep } from "workflow";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isValidIsoDate, validateWorkflowDiagram } from "@/lib/workflow-validation";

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

async function createOrganizationTask(
  runId: string, organizationId: string, workflowId: string, nodeId: string,
  createdBy: string | null, title: string, description: string,
  priority: "low" | "normal" | "high", dueInDays: number | null,
) {
  "use step";
  const admin = createSupabaseAdminClient();
  const dueAt = dueInDays === null ? null : new Date(Date.now() + dueInDays * 86_400_000).toISOString();
  const row = {
    organization_id: organizationId, title: title.slice(0, 180),
    description: description.slice(0, 2000) || null, priority, due_at: dueAt,
    created_by: createdBy, source_workflow_id: workflowId,
    source_workflow_run_id: runId, source_workflow_node_id: nodeId,
  };
  const { data, error } = await admin.from("organization_tasks")
    .upsert(row, { onConflict: "source_workflow_run_id,source_workflow_node_id", ignoreDuplicates: true })
    .select("id").maybeSingle();
  if (error) throw new Error("Impossible de créer la tâche : " + error.message);
  if (data?.id) return data.id as string;
  const { data: existing, error: lookupError } = await admin.from("organization_tasks")
    .select("id").eq("source_workflow_run_id", runId)
    .eq("source_workflow_node_id", nodeId).maybeSingle();
  if (lookupError || !existing) throw new Error("La tâche du scénario est introuvable après création.");
  return existing.id as string;
}

async function createSalesDocument(
  organizationId: string, workflowId: string, runId: string, nodeId: string,
  documentType: "quote" | "invoice" | "proforma", contactId: string | null,
  currency: string, issueDate: string, dueDate: string | null, notes: string,
  lines: Array<{ description: string; quantity: number; unit_price_minor: number; tax_rate: number }>,
) {
  "use step";
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc("create_sales_document_from_automation", {
    p_organization_id: organizationId, p_workflow_id: workflowId, p_run_id: runId,
    p_node_id: nodeId, p_document_type: documentType, p_contact_id: contactId,
    p_currency: currency, p_issue_date: issueDate, p_due_date: dueDate,
    p_notes: notes || null, p_lines: lines,
  });
  if (error || !Array.isArray(data) || !data[0]?.document_id) {
    throw new Error("Impossible de créer le document commercial : " + (error?.message ?? "réponse invalide"));
  }
  return { id: data[0].document_id as string, number: data[0].document_number as string, created: data[0].was_created === true };
}

async function loadRecordedPaymentContext(organizationId: string, paymentId: string) {
  "use step";
  const admin = createSupabaseAdminClient();
  const { data: payment, error: paymentError } = await admin.from("sales_payments")
    .select("id,sales_document_id,amount_minor,currency,payment_date,method,reference")
    .eq("id", paymentId).eq("organization_id", organizationId).maybeSingle();
  if (paymentError || !payment) throw new FatalError("Le paiement source de l’automatisation est introuvable.");
  const { data: receipt, error: receiptError } = await admin.from("payment_receipts")
    .select("id,receipt_number,issue_date,amount_minor,currency,document_number")
    .eq("sales_payment_id", paymentId).eq("organization_id", organizationId).maybeSingle();
  if (receiptError || !receipt) throw new FatalError("Le reçu comptable du paiement n’est pas disponible. L’automatisation est interrompue.");
  if (receipt.currency !== payment.currency || String(receipt.amount_minor) !== String(payment.amount_minor)) {
    throw new FatalError("Le reçu ne correspond pas au paiement source.");
  }
  return {
    payment: { id: payment.id, documentId: payment.sales_document_id, amountMinor: String(payment.amount_minor),
      currency: payment.currency, paymentDate: payment.payment_date, method: payment.method, reference: payment.reference ?? "" },
    receipt: { id: receipt.id, number: receipt.receipt_number, issueDate: receipt.issue_date,
      amountMinor: String(receipt.amount_minor), currency: receipt.currency,
      documentNumber: receipt.document_number, href: "/app/" + organizationId + "/receipts/" + receipt.id },
    document: { id: payment.sales_document_id, number: receipt.document_number, type: "invoice" },
  };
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
  triggerType: "manual" | "event" | "schedule" | "webhook" = "manual", triggerEventType?: string,
  triggerPayload?: Record<string, unknown>, triggerNodeId?: string,
) {
  "use workflow";
  try {
    const diagram = await loadAutomation(organizationId, workflowId);
    const trigger = diagram.nodes.find((node) => node.id === triggerNodeId)
      ?? diagram.nodes.find((node) => triggerType === "event"
        ? node.type === "pactora-trigger" && node.data?.event === triggerEventType
        : triggerType === "schedule"
          ? node.type === "pactora-schedule" && (node.data?.schedule ?? "daily") === triggerEventType
          : triggerType === "webhook"
            ? node.type === "pactora-webhook-trigger"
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
    if (triggerType === "event" && triggerEventType === "payment.recorded") {
      const paymentId = typeof triggerPayload?.paymentId === "string" ? triggerPayload.paymentId : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(paymentId)) {
        throw new FatalError("L’événement de paiement ne contient pas d’identifiant valide.");
      }
      const recordedPayment = await loadRecordedPaymentContext(organizationId, paymentId);
      context.payment = recordedPayment.payment;
      context.receipt = recordedPayment.receipt;
      context.document = recordedPayment.document;
    }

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
      if (node.type === "pactora-manual-trigger" || node.type === "pactora-trigger" || node.type === "pactora-schedule" || node.type === "pactora-webhook-trigger") {
        await logWorkflowStep(runId, node.id, label, "succeeded",
          triggerType === "event" ? "Événement reçu : " + (triggerEventType ?? "inconnu") : triggerType === "schedule" ? "Exécution planifiée : " + (triggerEventType ?? "fréquence inconnue") : triggerType === "webhook" ? "Webhook signé reçu." : "Déclenchement manuel autorisé.");
      } else if (node.type === "pactora-notification") {
        const message = interpolate(typeof data.message === "string" ? data.message : "", context);
        const title = interpolate(label, context);
        const recipients = await sendOrganizationNotification(runId, organizationId, workflowId, node.id, title, message);
        await logWorkflowStep(runId, node.id, label, "succeeded", recipients + " notification(s) créée(s).");
      } else if (node.type === "pactora-document-action") {
        const documentType = data.documentType;
        const currency = interpolate(typeof data.currency === "string" ? data.currency : "XOF", context).trim().toUpperCase();
        const issueDate = interpolate(typeof data.issueDate === "string" ? data.issueDate : "", context).trim() || new Date().toISOString().slice(0, 10);
        const dueDateValue = interpolate(typeof data.dueDate === "string" ? data.dueDate : "", context).trim();
        const contactValue = interpolate(typeof data.contactId === "string" ? data.contactId : "", context).trim();
        const notes = interpolate(typeof data.notes === "string" ? data.notes : "", context).trim();
        const rawLines = typeof data.linesJson === "string" ? data.linesJson.trim() : "";
        let lines: unknown;
        try { lines = JSON.parse(rawLines); } catch { throw new FatalError("Les lignes du document doivent être un tableau JSON valide."); }
        if (!["quote", "invoice", "proforma"].includes(String(documentType))
          || !/^[A-Z]{3}$/.test(currency) || !isValidIsoDate(issueDate)
          || (dueDateValue && (!isValidIsoDate(dueDateValue) || dueDateValue < issueDate))
          || (contactValue && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(contactValue))
          || !Array.isArray(lines) || lines.length < 1 || lines.length > 100) {
          throw new FatalError("Paramètres de création du document invalides.");
        }
        const normalizedLines = lines.map((line) => {
          if (!line || typeof line !== "object" || Array.isArray(line)) throw new FatalError("Ligne de document invalide.");
          const item = line as Record<string, unknown>;
          return { description: typeof item.description === "string" ? interpolate(item.description, context).trim() : "",
            quantity: Number(interpolate(String(item.quantity ?? ""), context)),
            unit_price_minor: Number(interpolate(String(item.unit_price_minor ?? ""), context)),
            tax_rate: Number(interpolate(String(item.tax_rate ?? 0), context)) };
        });
        if (normalizedLines.some((line) => !line.description || line.description.length > 500
          || !Number.isFinite(line.quantity) || line.quantity <= 0 || line.quantity > 1_000_000
          || !Number.isInteger(line.quantity * 1000) || !Number.isSafeInteger(line.unit_price_minor)
          || line.unit_price_minor < 0 || !Number.isFinite(line.tax_rate) || line.tax_rate < 0 || line.tax_rate > 100)) {
          throw new FatalError("Une ligne du document contient des valeurs invalides.");
        }
        const result = await createSalesDocument(organizationId, workflowId, runId, node.id,
          documentType as "quote" | "invoice" | "proforma", contactValue || null, currency,
          issueDate, dueDateValue || null, notes, normalizedLines);
        context.document = { id: result.id, number: result.number, type: documentType, created: result.created };
        await logWorkflowStep(runId, node.id, label, "succeeded",
          (result.created ? "Document créé : " : "Document déjà créé : ") + result.number + " (" + result.id + ").");
      } else if (node.type === "pactora-task-action") {
        const rawTitle = typeof data.title === "string" ? data.title : "";
        const title = interpolate(rawTitle, context).trim();
        const description = interpolate(typeof data.details === "string" ? data.details : "", context).trim();
        const priority = data.priority;
        const dueInDays = data.dueInDays === undefined || data.dueInDays === null || data.dueInDays === ""
          ? null : Number(data.dueInDays);
        if (title.length < 2 || !["low", "normal", "high"].includes(String(priority))
          || (dueInDays !== null && (!Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > 365))) {
          throw new FatalError("Paramètres de création de tâche invalides.");
        }
        const taskId = await createOrganizationTask(
          runId, organizationId, workflowId, node.id, startedBy,
          title, description, priority as "low" | "normal" | "high", dueInDays,
        );
        await logWorkflowStep(runId, node.id, label, "succeeded", "Tâche créée : " + taskId);
      } else if (node.type === "pactora-delay") {
        const duration = Number(data.duration);
        const unit = data.unit;
        const multipliers: Record<string, number> = { minutes: 60, hours: 3600, days: 86400 };
        if (!Number.isInteger(duration) || duration < 1 || duration > 365 || typeof unit !== "string" || !multipliers[unit]) {
          throw new FatalError("Durée d’attente invalide.");
        }
        await sleep(duration * multipliers[unit] * 1000);
        await logWorkflowStep(runId, node.id, label, "succeeded", "Attente terminée.");
      } else if (node.type === "pactora-condition") {
        const result = conditionResult(node, context);
        branch = result ? "true" : "false";
        await logWorkflowStep(runId, node.id, label, "succeeded", result ? "Condition vraie." : "Condition fausse.");
      } else {
        throw new FatalError("Étape non prise en charge par le moteur : " + node.type + ".");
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
