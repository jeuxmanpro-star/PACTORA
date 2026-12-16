import { describe, expect, it } from "vitest";
import {
  buildNotificationHref,
  getNotificationTypes,
  parseNotificationFilters,
} from "./notification-inbox";

describe("notification inbox filters", () => {
  it("defaults invalid or missing query values safely", () => {
    expect(parseNotificationFilters({})).toEqual({ status: "all", category: "all", page: 1 });
    expect(parseNotificationFilters({ status: "admin", category: "unknown", page: "-4" }))
      .toEqual({ status: "all", category: "all", page: 1 });
  });

  it("accepts supported filters and bounds the page number", () => {
    expect(parseNotificationFilters({ status: "unread", category: "tasks", page: "4" }))
      .toEqual({ status: "unread", category: "tasks", page: 4 });
    expect(parseNotificationFilters({ page: "999999" }).page).toBe(10000);
    expect(parseNotificationFilters({ page: "not-a-number" }).page).toBe(1);
  });

  it("maps categories only to known notification types", () => {
    expect(getNotificationTypes("tasks")).toEqual([
      "task_assigned", "task_updated", "task_due_soon", "task_overdue",
    ]);
    expect(getNotificationTypes("contracts")).toEqual(["contract_approval"]);
    expect(getNotificationTypes("obligations")).toEqual(["obligation_reminder", "obligation_escalation"]);
    expect(getNotificationTypes("all")).toBeNull();
  });

  it("builds safe pagination and filter links without losing active filters", () => {
    const current = { status: "unread" as const, category: "tasks" as const, page: 2 };
    expect(buildNotificationHref("org-123", current, { page: 3 }))
      .toBe("/app/org-123/notifications?status=unread&category=tasks&page=3");
    expect(buildNotificationHref("org-123", current, { status: "all", page: 1 }))
      .toBe("/app/org-123/notifications?category=tasks");
  });
});
