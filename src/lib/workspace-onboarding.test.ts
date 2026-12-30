import { describe, expect, it } from "vitest";
import { buildWorkspaceSetupTasks } from "./workspace-onboarding";

describe("buildWorkspaceSetupTasks", () => {
  it("guides an operations manager through the three essential setup steps", () => {
    const tasks = buildWorkspaceSetupTasks({
      organizationId: "org-1",
      canEditOperations: true,
      canManageOperations: true,
      contactsCount: 0,
      hasDocuments: false,
      hasCashAccount: false,
    });

    expect(tasks.map((task) => task.id)).toEqual(["contact", "document", "cash"]);
    expect(tasks.every((task) => !task.done)).toBe(true);
    expect(tasks[2]?.href).toBe("/app/org-1/cash");
  });

  it("marks existing setup work as complete", () => {
    const tasks = buildWorkspaceSetupTasks({
      organizationId: "org-1",
      canEditOperations: true,
      canManageOperations: true,
      contactsCount: 4,
      hasDocuments: true,
      hasCashAccount: true,
    });

    expect(tasks.every((task) => task.done)).toBe(true);
  });

  it("does not expose setup actions to a read-only member", () => {
    const tasks = buildWorkspaceSetupTasks({
      organizationId: "org-1",
      canEditOperations: false,
      canManageOperations: false,
      contactsCount: 0,
      hasDocuments: false,
      hasCashAccount: false,
    });

    expect(tasks).toEqual([]);
  });

  it("keeps finance setup visible to managers without document-edit permission", () => {
    const tasks = buildWorkspaceSetupTasks({
      organizationId: "org-1",
      canEditOperations: false,
      canManageOperations: true,
      contactsCount: 0,
      hasDocuments: false,
      hasCashAccount: false,
    });

    expect(tasks.map((task) => task.id)).toEqual(["cash"]);
  });
});
