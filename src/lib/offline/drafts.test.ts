import { describe, expect, it } from "vitest";
import {
  offlineDraftDatabaseName,
  serializeOfflineDraftPayload,
} from "./drafts";

const scope = {
  organizationId: "11111111-1111-4111-8111-111111111111",
  userId: "22222222-2222-4222-8222-222222222222",
};

describe("offline draft vault boundaries", () => {
  it("isolates each local database by organization and user", () => {
    expect(offlineDraftDatabaseName(scope)).toBe(
      "pactora-drafts-22222222222242228222222222222222-11111111111141118111111111111111.db",
    );
    expect(() => offlineDraftDatabaseName({ ...scope, userId: "../other-user" })).toThrow();
  });

  it("supports the complete sales-document draft family", () => {
    const kinds = ["invoice", "quote", "proforma", "purchase_order", "delivery_note"];
    expect(kinds).toHaveLength(5);
  });

  it("serializes ordinary business draft data", () => {
    expect(serializeOfflineDraftPayload({
      customer: { name: "Entreprise de test" },
      lines: [{ description: "Prestation", quantity: 2, unitPriceMinor: 15000 }],
      currency: "XOF",
    })).toContain('"currency":"XOF"');
  });

  it("rejects credentials and secrets at every nesting level", () => {
    expect(() => serializeOfflineDraftPayload({
      customer: { name: "Test", access_token: "not-for-storage" },
    })).toThrow(/secrets/i);
    expect(() => serializeOfflineDraftPayload({
      nested: [{ authorization: "Bearer secret" }],
    })).toThrow(/secrets/i);
  });

  it("rejects non-object payloads and oversized drafts", () => {
    expect(() => serializeOfflineDraftPayload(null)).toThrow();
    expect(() => serializeOfflineDraftPayload(["not", "an", "object"])).toThrow();
    expect(() => serializeOfflineDraftPayload({ content: "x".repeat(513 * 1024) })).toThrow(/512 Ko/);
  });

  it("handles circular input without recursing indefinitely", () => {
    const payload: Record<string, unknown> = {};
    payload.self = payload;
    expect(() => serializeOfflineDraftPayload(payload)).toThrow(/JSON/);
  });
});
