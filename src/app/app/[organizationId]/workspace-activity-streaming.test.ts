import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dashboard = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const activitySection = readFileSync(new URL("./workspace-activity-section.tsx", import.meta.url), "utf8");

describe("workspace dashboard activity streaming", () => {
  it("does not wait for the monthly aggregate before rendering the main dashboard", () => {
    expect(dashboard).toContain('import { Suspense } from "react"');
    expect(dashboard).toContain('import { WorkspaceActivitySection } from "./workspace-activity-section"');
    expect(dashboard).toContain("<WorkspaceActivitySection");
    expect(dashboard).toContain('aria-busy="true"');
    expect(dashboard).not.toContain("get_organization_monthly_document_activity");
    expect(dashboard).not.toContain("monthlyActivityResults");
    expect(dashboard).not.toContain("activityTotal");
  });

  it("keeps the monthly query, localization and chart total inside the streamed section", () => {
    expect(activitySection).toContain('supabase.rpc("get_organization_monthly_document_activity"');
    expect(activitySection).toContain("organizationId");
    expect(activitySection).toContain("toLocaleDateString(locale");
    expect(activitySection).toContain("ActivitySignatureChart months={monthlyActivity} total={activityTotal}");
    expect(activitySection).toContain('role="status"');
  });

  it("retains a useful dashboard shortcut while the chart loads independently", () => {
    expect(dashboard).toContain('href="#pactora-pulse-title"');
    expect(dashboard).toContain("<strong>6 mois</strong>");
    expect(dashboard).toContain("Consulter la tendance des documents");
  });
});
