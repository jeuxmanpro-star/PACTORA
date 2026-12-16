export type AutomationConditionField = "payload.currency" | "payload.document_type" | "payload.document_number";
export type AutomationConditionOperator = "eq" | "neq" | "contains";
export type AutomationActionType = "create_task" | "in_app_notice";

export function buildAutomationCondition(input: {
  mode: "none" | "match";
  field: AutomationConditionField;
  operator: AutomationConditionOperator;
  value: string;
}) {
  if (input.mode === "none") return { op: "and", children: [] as unknown[] };
  const value = input.value.trim();
  if (!value || value.length > 160) throw new Error("Condition value must contain 1 to 160 characters.");
  return {
    op: "and",
    children: [{ field: input.field, operator: input.operator, value }],
  };
}

export function buildAutomationAction(input: {
  type: AutomationActionType;
  title: string;
  details: string;
  assigneeId?: string;
  priority?: "low" | "normal" | "high" | "urgent";
}) {
  const title = input.title.trim();
  const details = input.details.trim();
  if (title.length < 2 || title.length > 140) throw new Error("Action title must contain 2 to 140 characters.");
  if (input.type === "in_app_notice") {
    if (details.length < 2 || details.length > 500) throw new Error("Notification body must contain 2 to 500 characters.");
    return { type: "in_app_notice", title, body: details, ...(input.assigneeId ? { user_id: input.assigneeId } : {}) };
  }
  if (details.length > 4000) throw new Error("Task description is too long.");
  return {
    type: "create_task",
    title,
    description: details || null,
    ...(input.assigneeId ? { assignee_id: input.assigneeId } : {}),
    priority: input.priority ?? "normal",
  };
}

export function automationRuleStatus(enabled: boolean, publishedAt: string | null) {
  if (enabled && publishedAt) return { label: "Active", tone: "active" as const };
  if (publishedAt) return { label: "En pause", tone: "paused" as const };
  return { label: "Brouillon", tone: "draft" as const };
}
