export const organizationTaskStatuses = ["open","in_progress","blocked","completed","cancelled"] as const;
export type OrganizationTaskStatus = typeof organizationTaskStatuses[number];
export type TaskStatusChoice = { value: OrganizationTaskStatus; label: string };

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

export function isOrganizationTaskOverdue(dueAt: string | null, status: OrganizationTaskStatus, now = Date.now()): boolean {
  if (!dueAt || status === "completed" || status === "cancelled") return false;
  const timestamp = new Date(dueAt).getTime();
  return Number.isFinite(timestamp) && timestamp < now;
}
