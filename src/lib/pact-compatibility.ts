import type { PactManifest } from "@/lib/pact-package";
import { PACT_FORMAT_VERSION } from "@/lib/pact-format";
import { inspectPactManifest } from "@/lib/pact-validation";

export type PactCompatibilityStatus = "supported" | "migration-required" | "newer-version" | "invalid";

export type PactCompatibilityReport = {
  status: PactCompatibilityStatus;
  detectedVersion: number | null;
  currentVersion: number;
  canOpen: boolean;
  canMigrate: boolean;
  message: string;
};

export class PactCompatibilityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PactCompatibilityError";
  }
}

/**
 * Reports format compatibility without modifying the source manifest.
 * A version is only migratable when an explicit migration is registered.
 */
export function inspectPactCompatibility(input: unknown): PactCompatibilityReport {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { status: "invalid", detectedVersion: null, currentVersion: PACT_FORMAT_VERSION, canOpen: false, canMigrate: false, message: "Le manifeste .PACT est illisible." };
  }

  const value = input as Record<string, unknown>;
  if (value.format !== "pactora.document" || !Number.isInteger(value.formatVersion) || (value.formatVersion as number) < 1) {
    return { status: "invalid", detectedVersion: null, currentVersion: PACT_FORMAT_VERSION, canOpen: false, canMigrate: false, message: "L’identifiant ou le numéro de version du format .PACT est invalide." };
  }

  const version = value.formatVersion as number;
  if (version > PACT_FORMAT_VERSION) {
    return { status: "newer-version", detectedVersion: version, currentVersion: PACT_FORMAT_VERSION, canOpen: false, canMigrate: false, message: "Ce document utilise une version .PACT plus récente. Mettez PACTORA à jour pour l’ouvrir sans risque." };
  }
  if (version < PACT_FORMAT_VERSION) {
    return { status: "migration-required", detectedVersion: version, currentVersion: PACT_FORMAT_VERSION, canOpen: false, canMigrate: false, message: "Ce document utilise une ancienne version .PACT. Aucune migration automatique n’est enregistrée pour cette version." };
  }
  return { status: "supported", detectedVersion: version, currentVersion: PACT_FORMAT_VERSION, canOpen: true, canMigrate: false, message: "Cette version du format .PACT est prise en charge." };
}

/**
 * Returns a validated v1 manifest only when its version is already current.
 * Older formats are never silently reinterpreted; add a reviewed migration
 * function here when a real historical schema exists.
 */
export function migratePactManifestToCurrent(input: unknown): PactManifest {
  const report = inspectPactCompatibility(input);
  if (report.status === "newer-version") throw new PactCompatibilityError(report.message);
  if (report.status === "invalid") throw new PactCompatibilityError(report.message);
  if (report.status === "migration-required") throw new PactCompatibilityError(report.message);
  const validation = inspectPactManifest(input);
  if (!validation.valid) {
    const firstIssue = validation.issues.find((issue) => issue.severity === "error");
    throw new PactCompatibilityError(firstIssue ? `${firstIssue.path} : ${firstIssue.message}` : "Le manifeste .PACT est invalide.");
  }
  return structuredClone(input) as PactManifest;
}
