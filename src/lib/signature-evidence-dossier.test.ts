import { describe, expect, it } from "vitest";
import {
  createEvidenceDossier,
  serializeEvidenceDossier,
  type EvidenceDossierInput,
} from "./signature-evidence-dossier";

const digest = "a".repeat(64);
const input = (overrides: Partial<EvidenceDossierInput> = {}): EvidenceDossierInput => ({
  documentVersionId: "doc-version-1",
  documentName: "Contrat de prestation.pdf",
  documentSha256: digest,
  createdAt: "2026-12-15T10:00:00.000Z",
  signers: [
    { signerId: "signer-b", displayName: "Awa", email: "awa@example.test", status: "signed" },
    { signerId: "signer-a", displayName: "Issa", email: "issa@example.test", status: "viewed" },
  ],
  events: [
    { eventId: "event-2", signerId: "signer-b", type: "signed", occurredAt: "2026-12-15T10:05:00.000Z", documentSha256: digest },
    { eventId: "event-1", signerId: "signer-b", type: "invited", occurredAt: "2026-12-15T10:01:00.000Z", documentSha256: digest },
    { eventId: "event-3", signerId: "signer-a", type: "invited", occurredAt: "2026-12-15T10:02:00.000Z", documentSha256: digest },
    { eventId: "event-4", signerId: "signer-a", type: "viewed", occurredAt: "2026-12-15T10:03:00.000Z", documentSha256: digest },
  ],
  ...overrides,
});

describe("signature evidence dossier", () => {
  it("creates a versioned dossier bound to the exact source digest", () => {
    const dossier = createEvidenceDossier(input());
    expect(dossier.schema).toBe("pactora-sign-evidence-v1");
    expect(dossier.assurance).toBe("workflow-evidence-not-qualified-signature");
    expect(dossier.document.sha256).toBe(digest);
  });

  it("sorts signers and events deterministically", () => {
    const first = serializeEvidenceDossier(input());
    const second = serializeEvidenceDossier(input({
      signers: [...input().signers].reverse(),
      events: [...input().events].reverse(),
    }));
    expect(first).toBe(second);
  });

  it("rejects malformed digests and non-canonical timestamps", () => {
    expect(() => createEvidenceDossier(input({ documentSha256: "xyz" }))).toThrow(/SHA-256/);
    expect(() => createEvidenceDossier(input({ createdAt: "yesterday" }))).toThrow(/ISO-8601/);
  });

  it("rejects duplicate signer and event identifiers", () => {
    const base = input();
    expect(() => createEvidenceDossier(input({ signers: [...base.signers, base.signers[0]] })))
      .toThrow(/signer identifiers must be unique/);
    expect(() => createEvidenceDossier(input({ events: [...base.events, base.events[0]] })))
      .toThrow(/event identifiers must be unique/);
  });

  it("rejects events whose digest differs from the document version", () => {
    const base = input();
    const events = base.events.map((event, index) => index === 0
      ? { ...event, documentSha256: "b".repeat(64) }
      : event);
    expect(() => createEvidenceDossier(input({ events }))).toThrow(/does not match/);
  });

  it("rejects unknown signers and events before dossier creation", () => {
    const base = input();
    const unknown = { ...base.events[0], eventId: "unknown", signerId: "outside" };
    expect(() => createEvidenceDossier(input({ events: [...base.events, unknown] })))
      .toThrow(/unknown signer/);
    const early = { ...base.events[0], occurredAt: "2026-12-15T09:59:00.000Z" };
    expect(() => createEvidenceDossier(input({ events: [early, ...base.events.slice(1)] })))
      .toThrow(/precede dossier creation/);
  });

  it("requires signed and declined states to have matching events", () => {
    const base = input();
    expect(() => createEvidenceDossier(input({
      events: base.events.filter((event) => event.type !== "signed"),
    }))).toThrow(/without a signed event/);
    expect(() => createEvidenceDossier(input({
      signers: base.signers.map((signer) => signer.signerId === "signer-a"
        ? { ...signer, status: "declined" as const }
        : signer),
    }))).toThrow(/without a declined event/);
  });

  it("requires invitation evidence for every signer", () => {
    const base = input();
    expect(() => createEvidenceDossier(input({
      events: base.events.filter((event) => event.signerId !== "signer-a"),
    }))).toThrow(/has no invitation event/);
  });
});
