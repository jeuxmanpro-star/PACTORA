import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./[organizationId]/workspace-pulse-section.tsx", import.meta.url), "utf8");

describe("workspace Pulse contract signal reads", () => {
  it("uses bounded sentinel reads rather than exact-count scans", () => {
    expect(source).toContain('.order("due_date", { ascending: true }).limit(501)');
    expect(source).toContain('.eq("organization_id", organizationId).eq("status", "active").limit(501)');
    expect(source).not.toContain('count: "exact"');
    expect(source).toContain("(obligations?.length ?? 0) > 500");
    expect(source).toContain("(contracts?.length ?? 0) > 500");
  });

  it("keeps the two contract sources scoped to the active organization", () => {
    const obligationsQuery = source.slice(source.indexOf('from("contract_obligations")'), source.indexOf('from("contracts")'));
    const contractsQuery = source.slice(source.indexOf('from("contracts")'), source.indexOf("]);"));
    expect(obligationsQuery).toContain('.eq("organization_id", organizationId)');
    expect(contractsQuery).toContain('.eq("organization_id", organizationId)');
  });

  it("does not pass sentinel rows into the signal engine", () => {
    expect(source).toContain("obligations: (obligations ?? []).slice(0, 500)");
    expect(source).toContain("contracts: (contracts ?? []).slice(0, 500)");
  });
});
