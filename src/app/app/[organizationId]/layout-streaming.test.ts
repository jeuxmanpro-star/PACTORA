import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const gate = readFileSync(new URL("./organization-access-gate.tsx", import.meta.url), "utf8");
const fallback = readFileSync(new URL("./loading.tsx", import.meta.url), "utf8");

describe("organization workspace streaming boundary", () => {
  it("shows the branded workspace fallback while authorization resolves", () => {
    expect(layout).toContain("<Suspense fallback={<OrganizationDashboardLoading />}>");
    expect(layout).toContain("<OrganizationAccessGate organizationId={organizationId}>");
    expect(fallback).toContain("WorkspaceLoading");
  });

  it("retains strict UUID validation before any tenant lookup", () => {
    expect(layout).toContain("if (!/^[0-9a-f]{8}-");
    expect(layout).toContain("notFound()");
  });

  it("keeps authentication and active-membership checks inside the server gate", () => {
    expect(gate).toContain("getOrganizationContext(organizationId)");
    expect(gate).toContain('redirect("/auth/sign-in")');
    expect(gate).toContain('notFound()');
    expect(gate).toContain('context.membership?.status !== "active"');
  });

  it("does not move tenant authorization into a client component", () => {
    expect(gate).not.toContain('"use client"');
    expect(gate).toContain("OrganizationAccessGate");
  });
});
