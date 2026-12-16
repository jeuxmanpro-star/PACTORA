export const organizationTaskStatuses = ["open","in_progress","blocked","completed","cancelled"] as const;
export type OrganizationTaskStatus = typeof organizationTaskStatuses[number];
export type TaskStatusChoice = { value: OrganizationTaskStatus; label: string };
export type OrganizationTaskReminderCheckpoint = "due_1d" | "due_today" | "overdue_1d" | "overdue_7d" | "overdue_30d";

const statusChoices: Record<OrganizationTaskStatus, TaskStatusChoice[]> = {
  open: [
    { value:"in_progress",label:"En cours" },
    { value:"blocked",label:"Bloquée" },
    { value:"completed",label:"Terminer" },
    { value:"cancelled",label:"Annuler" },
  ],
  in_progress: [
    { value:"open",label:"À faire" },
    { value:"blocked",label:"Bloquée" },
    { value:"completed",label:"Terminer" },
    { value:"cancelled",label:"Annuler" },
  ],
  blocked: [
    { value:"open",label:"À faire" },
    { value:"in_progress",label:"En cours" },
    { value:"completed",label:"Terminer" },
    { value:"cancelled",label:"Annuler" },
  ],
  completed: [{ value:"open",label:"Rouvrir" }],
  cancelled: [],
};

export function getTaskStatusChoices(status: OrganizationTaskStatus, canReopen: boolean): TaskStatusChoice[] {
  if (status === "completed" && !canReopen) return [];
  return statusChoices[status];
}

export function getOrganizationTaskReminderCheckpoint(daysUntilDue: number): OrganizationTaskReminderCheckpoint | null {
  if (daysUntilDue >= 1 && daysUntilDue <= 2) return "due_1d";
  if (daysUntilDue === 0) return "due_today";
  if (daysUntilDue >= -2 && daysUntilDue <= -1) return "overdue_1d";
  if (daysUntilDue >= -8 && daysUntilDue <= -7) return "overdue_7d";
  if (daysUntilDue >= -31 && daysUntilDue <= -30) return "overdue_30d";
  return null;
}

export function isOrganizationTaskOverdue(dueAt: string | null, status: OrganizationTaskStatus, now = Date.now()): boolean {
  if (!dueAt || status === "completed" || status === "cancelled") return false;
  const timestamp = new Date(dueAt).getTime();
  return Number.isFinite(timestamp) && timestamp < now;
}
