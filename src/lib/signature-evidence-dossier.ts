import { createHash } from "node:crypto";

export type EvidenceSignerStatus = "pending" | "viewed" | "signed" | "declined" | "revoked";
export type EvidenceEventType =
  | "invited"
  | "viewed"
  | "consent_accepted"
  | "signed"
  | "declined"
  | "request_created"
  | "request_completed"
  | "request_declined";

export interface EvidenceDossierInput {
  documentVersionId: string;
  documentName: string;
  documentSha256: string;
  documentByteSize?: number;
  documentMimeType?: string;
  createdAt: string;
  generatedAt?: string;
  requestId?: string;
  requestStatus?: "pending" | "partially_signed" | "completed" | "declined" | "cancelled" | "expired";
  requestExpiresAt?: string | null;
  requestCompletedAt?: string | null;
  signers: Array<{
    signerId: string;
    displayName: string;
    email: string;
    status: EvidenceSignerStatus;
    signedAt?: string | null;
    consentedAt?: string | null;
    consentVersion?: string | null;
    typedSignatureName?: string | null;
    declinedAt?: string | null;
    signingOrder?: number;
  }>;
  events: Array<{
    eventId: string;
    signerId: string | null;
    type: EvidenceEventType;
    occurredAt: string;
    documentSha256: string;
    metadata?: Record<string, unknown>;
  }>;
}

export type EvidenceDossier = {
  schema: "pactora-sign-evidence-v1";
  assurance: "workflow-evidence-not-qualified-signature";
  generatedAt: string;
  document: {
    versionId: string;
    filename: string;
    sha256: string;
    byteSize?: number;
    mimeType?: string;
  };
  request: { id?: string; status?: EvidenceDossierInput["requestStatus"]; createdAt: string; expiresAt?: string | null; completedAt?: string | null };
  signers: EvidenceDossierInput["signers"];
  events: EvidenceDossierInput["events"];
  integrity: { eventCount: number; dossierSha256: string };
};

function assertIsoTimestamp(value: string, field: string): void {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || Number.isNaN(Date.parse(value)) || new Date(value).toISOString() !== value) {
    throw new Error(`${field} must be a canonical ISO-8601 UTC timestamp.`);
  }
}

function assertDigest(value: string, field: string): void {
  if (!/^[a-f0-9]{64}$/.test(value)) throw new Error(`${field} must be a valid SHA-256 digest.`);
}

export function createEvidenceDossier(input: EvidenceDossierInput): EvidenceDossier {
  assertDigest(input.documentSha256, "Document SHA-256");
  assertIsoTimestamp(input.createdAt, "Dossier creation timestamp");
  if (input.documentByteSize !== undefined && (!Number.isSafeInteger(input.documentByteSize) || input.documentByteSize <= 0)) {
    throw new Error("Document byte size must be a positive safe integer.");
  }
  if (input.documentMimeType !== undefined && !input.documentMimeType.trim()) {
    throw new Error("Document MIME type cannot be empty.");
  }
  if (!input.documentVersionId.trim() || !input.documentName.trim()) {
    throw new Error("Document version and filename are required.");
  }

  const signerIds = new Set<string>();
  const signers = [...input.signers].map((signer) => {
    if (!signer.signerId.trim() || signerIds.has(signer.signerId)) {
      throw new Error("Evidence signer identifiers must be unique.");
    }
    signerIds.add(signer.signerId);
    if (!signer.displayName.trim() || !signer.email.trim()) {
      throw new Error("Evidence signer name and email are required.");
    }
    if (signer.signedAt) assertIsoTimestamp(signer.signedAt, "Signer signedAt");
    if (signer.consentedAt) assertIsoTimestamp(signer.consentedAt, "Signer consentedAt");
    if (signer.declinedAt) assertIsoTimestamp(signer.declinedAt, "Signer declinedAt");
    return { ...signer };
  }).sort((a, b) => (a.signingOrder ?? 0) - (b.signingOrder ?? 0) || a.signerId.localeCompare(b.signerId));

  const eventIds = new Set<string>();
  const events = [...input.events].map((event) => {
    if (!event.eventId.trim() || eventIds.has(event.eventId)) {
      throw new Error("Evidence event identifiers must be unique.");
    }
    eventIds.add(event.eventId);
    assertIsoTimestamp(event.occurredAt, "Event timestamp");
    assertDigest(event.documentSha256, "Event document SHA-256");
    if (event.documentSha256 !== input.documentSha256) {
      throw new Error("Evidence event document digest does not match the requested document version.");
    }
    if (event.signerId !== null && !signerIds.has(event.signerId)) {
      throw new Error("Evidence event references an unknown signer.");
    }
    if (event.occurredAt < input.createdAt) {
      throw new Error("Evidence events cannot precede dossier creation.");
    }
    return { ...event };
  }).sort((a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.eventId.localeCompare(b.eventId));

  for (const signer of signers) {
    const signerEvents = events.filter((event) => event.signerId === signer.signerId);
    if (!signerEvents.some((event) => event.type === "invited")) {
      throw new Error(`Signer ${signer.signerId} has no invitation event.`);
    }
    if (signer.status === "signed" && !signerEvents.some((event) => event.type === "signed")) {
      throw new Error(`Signer ${signer.signerId} is signed without a signed event.`);
    }
    if (signer.status === "declined" && !signerEvents.some((event) => event.type === "declined")) {
      throw new Error(`Signer ${signer.signerId} is declined without a declined event.`);
    }
  }

  const generatedAt = input.generatedAt ?? input.createdAt;
  assertIsoTimestamp(generatedAt, "Dossier generatedAt");
  if (input.requestExpiresAt) assertIsoTimestamp(input.requestExpiresAt, "Request expiresAt");
  if (input.requestCompletedAt) assertIsoTimestamp(input.requestCompletedAt, "Request completedAt");
  const unsigned = {
    schema: "pactora-sign-evidence-v1" as const,
    assurance: "workflow-evidence-not-qualified-signature" as const,
    generatedAt,
    document: {
      versionId: input.documentVersionId,
      filename: input.documentName,
      sha256: input.documentSha256,
      ...(input.documentByteSize !== undefined ? { byteSize: input.documentByteSize } : {}),
      ...(input.documentMimeType ? { mimeType: input.documentMimeType } : {}),
    },
    request: {
      ...(input.requestId ? { id: input.requestId } : {}),
      ...(input.requestStatus ? { status: input.requestStatus } : {}),
      createdAt: input.createdAt,
      ...(input.requestExpiresAt !== undefined ? { expiresAt: input.requestExpiresAt } : {}),
      ...(input.requestCompletedAt !== undefined ? { completedAt: input.requestCompletedAt } : {}),
    },
    signers,
    events,
    integrity: { eventCount: events.length },
  };
  const dossierSha256 = createHash("sha256").update(JSON.stringify(unsigned)).digest("hex");
  return { ...unsigned, integrity: { ...unsigned.integrity, dossierSha256 } };
}

export function serializeEvidenceDossier(input: EvidenceDossierInput): string {
  return `${JSON.stringify(createEvidenceDossier(input), null, 2)}\n`;
}
