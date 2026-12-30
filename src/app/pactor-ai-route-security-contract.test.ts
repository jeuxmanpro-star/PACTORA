import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const assistantRoute = readFileSync(
  new URL("./api/organizations/[organizationId]/assistant/route.ts", import.meta.url),
  "utf8",
);
const consentRoute = readFileSync(
  new URL("./api/organizations/[organizationId]/assistant/consent/route.ts", import.meta.url),
  "utf8",
);
const consentMigration = readFileSync(
  new URL("../../supabase/migrations/20261229203000_pactor_ai_consent_and_rate_limits.sql", import.meta.url),
  "utf8",
);

describe("PACTOR-AI API security and cost guardrails", () => {
  it("authenticates an active organization member before reading the request body", () => {
    const membershipCheck = assistantRoute.indexOf('context.membership?.status !== "active"');
    const bodyRead = assistantRoute.indexOf("const body = await readJson(request)");

    expect(membershipCheck).toBeGreaterThanOrEqual(0);
    expect(bodyRead).toBeGreaterThan(membershipCheck);
  });

  it("requires current organization consent before consuming quota or accessing workspace data", () => {
    const consentCheck = assistantRoute.indexOf("settings?.provider_enabled !== true");
    const quotaCheck = assistantRoute.indexOf('admin.rpc("consume_organization_ai_request_quota"');
    const documentLookup = assistantRoute.indexOf('.from("document_versions")');
    const snapshotLookup = assistantRoute.indexOf('"get_pactor_ai_workspace_snapshot"');

    expect(consentCheck).toBeGreaterThanOrEqual(0);
    expect(quotaCheck).toBeGreaterThan(consentCheck);
    expect(documentLookup).toBeGreaterThan(quotaCheck);
    expect(snapshotLookup).toBeGreaterThan(quotaCheck);
  });

  it("rejects exhausted quotas before document downloads, snapshot aggregation and inference", () => {
    const quotaDenied = assistantRoute.indexOf("if (quota.allowed !== true)");
    const documentDownload = assistantRoute.indexOf(".download(version.storage_path)");
    const snapshotLookup = assistantRoute.indexOf('"get_pactor_ai_workspace_snapshot"');
    const providerFetch = assistantRoute.indexOf('fetch(config.baseUrl + "/chat/completions"');

    expect(quotaDenied).toBeGreaterThanOrEqual(0);
    expect(documentDownload).toBeGreaterThan(quotaDenied);
    expect(snapshotLookup).toBeGreaterThan(quotaDenied);
    expect(providerFetch).toBeGreaterThan(quotaDenied);
  });

  it("accepts only the exact JSON media type on both assistant endpoints", () => {
    expect(assistantRoute).toContain('split(";", 1)[0].trim().toLowerCase()');
    expect(assistantRoute).toContain('if (mediaType !== "application/json") return { kind: "unsupported" }');
    expect(consentRoute).toContain('split(";", 1)[0].trim().toLowerCase()');
    expect(consentRoute).toContain('if (mediaType !== "application/json") return null');
  });

  it("keeps provider payload parsing bounded and API responses out of shared caches", () => {
    expect(assistantRoute).toContain("readPactorAIProviderPayload(response)");
    expect(assistantRoute).toContain('"Cache-Control": "private, no-store"');
    expect(assistantRoute).toContain("createPactorAIUpstreamSignal(request.signal)");
  });

  it("restricts consent changes to active owners and administrators", () => {
    const roleCheck = consentRoute.indexOf('["owner", "admin"].includes(context.membership.role)');
    const consentMutation = consentRoute.indexOf('"set_organization_ai_consent"');

    expect(roleCheck).toBeGreaterThanOrEqual(0);
    expect(consentMutation).toBeGreaterThan(roleCheck);
  });

  it("keeps AI disabled by default and the quota mutation RPC service-role-only", () => {
    expect(consentMigration).toContain("provider_enabled boolean not null default false");
    expect(consentMigration).toContain(
      "grant execute on function public.consume_organization_ai_request_quota(uuid, uuid) to service_role",
    );
    expect(consentMigration).not.toContain(
      "grant execute on function public.consume_organization_ai_request_quota(uuid, uuid) to authenticated",
    );
  });
});
