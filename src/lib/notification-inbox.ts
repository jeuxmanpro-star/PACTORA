export type NotificationStatusFilter = "all" | "unread" | "read";
export type NotificationCategoryFilter = "all" | "tasks" | "contracts" | "obligations";

export type NotificationFilters = {
  status: NotificationStatusFilter;
  category: NotificationCategoryFilter;
  page: number;
};

export const NOTIFICATION_PAGE_SIZE = 50;

const taskTypes = ["task_assigned", "task_updated", "task_due_soon", "task_overdue"];
const contractTypes = ["contract_approval"];
const obligationTypes = ["obligation_reminder", "obligation_escalation"];

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function parseNotificationFilters(
  params: Record<string, string | string[] | undefined>,
): NotificationFilters {
  const statusValue = first(params.status);
  const categoryValue = first(params.category);
  const pageValue = Number.parseInt(first(params.page) ?? "1", 10);
  return {
    status: statusValue === "unread" || statusValue === "read" ? statusValue : "all",
    category: categoryValue === "tasks" || categoryValue === "contracts" || categoryValue === "obligations"
      ? categoryValue
      : "all",
    page: Number.isFinite(pageValue) ? Math.min(10000, Math.max(1, pageValue)) : 1,
  };
}

export function getNotificationTypes(category: NotificationCategoryFilter): string[] | null {
  if (category === "tasks") return taskTypes;
  if (category === "contracts") return contractTypes;
  if (category === "obligations") return obligationTypes;
  return null;
}

export function buildNotificationHref(
  organizationId: string,
  current: NotificationFilters,
  patch: Partial<NotificationFilters> = {},
): string {
  const next = { ...current, ...patch };
  const params = new URLSearchParams();
  if (next.status !== "all") params.set("status", next.status);
  if (next.category !== "all") params.set("category", next.category);
  if (next.page > 1) params.set("page", String(next.page));
  const query = params.toString();
  return `/app/${organizationId}/notifications${query ? `?${query}` : ""}`;
}
