import type { PowerSyncDatabase } from "@powersync/web";
import { decryptOfflineDraftText, encryptOfflineDraftText, getOfflineDraftEncryptionKey } from "./crypto";

export type OfflineDraftKind = "invoice" | "quote" | "proforma" | "purchase_order" | "delivery_note" | "expense" | "contract";

export type OfflineDraftScope = {
  organizationId: string;
  userId: string;
};

export type OfflineDraft<TPayload extends Record<string, unknown> = Record<string, unknown>> = {
  id: string;
  organization_id: string;
  user_id: string;
  draft_type: OfflineDraftKind;
  title: string;
  payload: TPayload;
  local_revision: number;
  cloud_revision: number;
  created_at: string;
  updated_at: string;
};

type OfflineDraftRow = Omit<OfflineDraft, "payload"> & { payload_json: string };
type PowerSyncDatabaseInstance = PowerSyncDatabase;

const databases = new Map<string, Promise<PowerSyncDatabaseInstance>>();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SENSITIVE_FIELD = /^(?:password|passphrase|token|access[_-]?token|refresh[_-]?token|id[_-]?token|bearer[_-]?token|session[_-]?token|secret|client[_-]?secret|webhook[_-]?secret|authorization|api[_-]?key|supabase[_-]?key|service[_-]?role(?:[_-]?key)?|private[_-]?key|certificate(?:[_-]?pem)?|credentials?)$/i;
const MAX_PAYLOAD_BYTES = 512 * 1024;

const OFFLINE_METADATA_KEY = "__pactora_offline_draft_metadata_v2";
const PROTECTED_ROW_TITLE = "Brouillon protégé";
const PROTECTED_ROW_KIND: OfflineDraftKind = "invoice";
const ALLOWED_DRAFT_KINDS: OfflineDraftKind[] = ["invoice", "quote", "proforma", "purchase_order", "delivery_note", "expense", "contract"];

type OfflineDraftEnvelope = {
  metadata: { title: string; draft_type: OfflineDraftKind };
  payload: Record<string, unknown>;
};

export function createOfflineDraftEnvelope(
  metadata: { title: string; draft_type: OfflineDraftKind },
  payload: Record<string, unknown>,
): string {
  const title = metadata.title.trim();
  if (!title || title.length > 180 || !ALLOWED_DRAFT_KINDS.includes(metadata.draft_type)) {
    throw new Error("Les métadonnées du brouillon local sont invalides.");
  }
  return JSON.stringify({
    [OFFLINE_METADATA_KEY]: { title, draft_type: metadata.draft_type },
    payload,
  });
}

export function parseOfflineDraftEnvelope(value: unknown): OfflineDraftEnvelope | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!(OFFLINE_METADATA_KEY in record)) return null;
  const metadata = record[OFFLINE_METADATA_KEY];
  const payload = record.payload;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) ||
      !payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Le contenu chiffré du brouillon est invalide.");
  }
  const candidate = metadata as Record<string, unknown>;
  if (typeof candidate.title !== "string" || !candidate.title.trim() || candidate.title.length > 180 ||
      typeof candidate.draft_type !== "string" || !ALLOWED_DRAFT_KINDS.includes(candidate.draft_type as OfflineDraftKind)) {
    throw new Error("Les métadonnées chiffrées du brouillon sont invalides.");
  }
  return {
    metadata: { title: candidate.title, draft_type: candidate.draft_type as OfflineDraftKind },
    payload: payload as Record<string, unknown>,
  };
}

export class OfflineDraftConflictError extends Error {
  constructor() {
    super("Ce brouillon a été modifié dans un autre onglet. Rechargez-le avant de réessayer.");
    this.name = "OfflineDraftConflictError";
  }
}

export function offlineDraftDatabaseName(scope: OfflineDraftScope): string {
  if (!UUID_PATTERN.test(scope.organizationId) || !UUID_PATTERN.test(scope.userId)) {
    throw new Error("Un identifiant utilisateur et organisation valide est requis.");
  }
  return `pactora-drafts-${scope.userId.replaceAll("-", "")}-${scope.organizationId.replaceAll("-", "")}.db`;
}

export function serializeOfflineDraftPayload(payload: unknown): string {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Le contenu du brouillon doit être un objet JSON.");
  }

  const visited = new WeakSet<object>();
  const inspect = (value: unknown): void => {
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    if (Array.isArray(value)) {
      value.forEach(inspect);
      return;
    }
    for (const [key, child] of Object.entries(value)) {
      if (SENSITIVE_FIELD.test(key)) {
        throw new Error("Les identifiants et secrets ne doivent jamais être enregistrés dans un brouillon hors ligne.");
      }
      inspect(child);
    }
  };
  inspect(payload);

  let serialized: string;
  try {
    serialized = JSON.stringify(payload);
  } catch {
    throw new Error("Le contenu du brouillon ne peut pas être converti en JSON.");
  }
  if (new TextEncoder().encode(serialized).byteLength > MAX_PAYLOAD_BYTES) {
    throw new Error("Le brouillon dépasse la limite locale de 512 Ko.");
  }
  return serialized;
}

async function getDatabase(scope: OfflineDraftScope): Promise<PowerSyncDatabaseInstance> {
  if (typeof window === "undefined") {
    throw new Error("Le coffre de brouillons hors ligne est disponible uniquement dans le navigateur.");
  }

  const dbFilename = offlineDraftDatabaseName(scope);
  const existing = databases.get(dbFilename);
  if (existing) return existing;

  const pending = (async () => {
    const { column, PowerSyncDatabase: Database, Schema, Table } = await import("@powersync/web");
    const offlineDrafts = new Table(
      {
        organization_id: column.text,
        user_id: column.text,
        draft_type: column.text,
        title: column.text,
        payload_json: column.text,
        local_revision: column.integer,
        cloud_revision: column.integer,
        created_at: column.text,
        updated_at: column.text,
      },
      { localOnly: true, indexes: { owner_scope: ["organization_id", "user_id"] } },
    );
    const schema = new Schema({ offline_drafts: offlineDrafts });
    return new Database({
      schema,
      database: {
        dbFilename,
        vfs: "auto",
        enableMultiTabs: true,
      },
    });
  })();

  databases.set(dbFilename, pending);
  try {
    return await pending;
  } catch (error) {
    databases.delete(dbFilename);
    throw error;
  }
}

async function hydrateDraft<TPayload extends Record<string, unknown>>(row: OfflineDraftRow, db: PowerSyncDatabaseInstance): Promise<OfflineDraft<TPayload>> {
  const scope = { organizationId: row.organization_id, userId: row.user_id };
  const encryptionKey = await getOfflineDraftEncryptionKey(scope);
  const wasEncrypted = row.payload_json.startsWith("pactora:enc:v1:");
  const plaintext = wasEncrypted
    ? await decryptOfflineDraftText(row.payload_json, encryptionKey)
    : row.payload_json;
  const parsed: unknown = JSON.parse(plaintext);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Le contenu local du brouillon est invalide.");
  }

  let envelope = parseOfflineDraftEnvelope(parsed);
  if (!envelope) {
    // Migrate old plaintext rows and v1 encrypted rows whose title/type were still cleartext.
    if (!ALLOWED_DRAFT_KINDS.includes(row.draft_type as OfflineDraftKind) || !row.title || row.title.length > 180) {
      throw new Error("Les métadonnées du brouillon local sont invalides.");
    }
    const legacyPayload = JSON.parse(serializeOfflineDraftPayload(parsed)) as Record<string, unknown>;
    const wrapped = createOfflineDraftEnvelope(
      { title: row.title, draft_type: row.draft_type as OfflineDraftKind },
      legacyPayload,
    );
    const encrypted = await encryptOfflineDraftText(wrapped, encryptionKey);
    const migrated = await db.execute(
      `UPDATE offline_drafts
       SET title = ?, draft_type = ?, payload_json = ?
       WHERE id = ? AND organization_id = ? AND user_id = ? AND local_revision = ? AND payload_json = ?
       RETURNING id`,
      [PROTECTED_ROW_TITLE, PROTECTED_ROW_KIND, encrypted, row.id, row.organization_id, row.user_id, row.local_revision, row.payload_json],
    );
    if ((migrated.rows?.length ?? 0) === 0) {
      const latest = await db.getOptional<OfflineDraftRow>(
        "SELECT * FROM offline_drafts WHERE id = ? AND organization_id = ? AND user_id = ?",
        [row.id, row.organization_id, row.user_id],
      );
      if (!latest) throw new Error("Ce brouillon a été supprimé pendant sa migration.");
      return hydrateDraft<TPayload>(latest, db);
    }
    envelope = {
      metadata: { title: row.title, draft_type: row.draft_type as OfflineDraftKind },
      payload: legacyPayload,
    };
  }

  const payload = JSON.parse(serializeOfflineDraftPayload(envelope.payload)) as TPayload;
  return {
    id: row.id,
    organization_id: row.organization_id,
    user_id: row.user_id,
    draft_type: envelope.metadata.draft_type,
    title: envelope.metadata.title,
    payload,
    local_revision: row.local_revision,
    cloud_revision: row.cloud_revision ?? 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
export async function saveOfflineDraft<TPayload extends Record<string, unknown>>(input: {
  scope: OfflineDraftScope;
  id?: string;
  kind: OfflineDraftKind;
  title: string;
  payload: TPayload;
  expectedRevision?: number;
}): Promise<OfflineDraft<TPayload>> {
  const title = input.title.trim();
  if (!title || title.length > 180) throw new Error("Le titre doit contenir entre 1 et 180 caractères.");
  const serializedPayload = serializeOfflineDraftPayload(input.payload);
  const encryptionKey = await getOfflineDraftEncryptionKey(input.scope);
  const payloadJson = await encryptOfflineDraftText(
    createOfflineDraftEnvelope(
      { title, draft_type: input.kind },
      JSON.parse(serializedPayload) as Record<string, unknown>,
    ),
    encryptionKey,
  );
  const db = await getDatabase(input.scope);
  const id = input.id ?? crypto.randomUUID();
  if (!UUID_PATTERN.test(id)) throw new Error("Identifiant de brouillon invalide.");
  const now = new Date().toISOString();
  const current = await db.getOptional<OfflineDraftRow>(
    "SELECT * FROM offline_drafts WHERE id = ? AND organization_id = ? AND user_id = ?",
    [id, input.scope.organizationId, input.scope.userId],
  );

  if (current) {
    if (input.expectedRevision !== undefined && input.expectedRevision !== current.local_revision) {
      throw new OfflineDraftConflictError();
    }
    const result = await db.execute(
      `UPDATE offline_drafts
       SET draft_type = ?, title = ?, payload_json = ?, local_revision = local_revision + 1, updated_at = ?
       WHERE id = ? AND organization_id = ? AND user_id = ? AND local_revision = ?
       RETURNING id`,
      [PROTECTED_ROW_KIND, PROTECTED_ROW_TITLE, payloadJson, now, id, input.scope.organizationId, input.scope.userId, current.local_revision],
    );
    if ((result.rows?.length ?? 0) === 0) throw new OfflineDraftConflictError();
  } else {
    if (input.expectedRevision !== undefined && input.expectedRevision !== 0) {
      throw new OfflineDraftConflictError();
    }
    await db.execute(
      `INSERT INTO offline_drafts
       (id, organization_id, user_id, draft_type, title, payload_json, local_revision, cloud_revision, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
      [id, input.scope.organizationId, input.scope.userId, PROTECTED_ROW_KIND, PROTECTED_ROW_TITLE, payloadJson, now, now],
    );
  }

  const saved = await db.getOptional<OfflineDraftRow>(
    "SELECT * FROM offline_drafts WHERE id = ? AND organization_id = ? AND user_id = ?",
    [id, input.scope.organizationId, input.scope.userId],
  );
  if (!saved) throw new Error("Le brouillon n’a pas pu être relu après son enregistrement.");
  return hydrateDraft<TPayload>(saved, db);
}

export async function listOfflineDrafts(scope: OfflineDraftScope, limit = 50): Promise<OfflineDraft[]> {
  const db = await getDatabase(scope);
  const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
  const rows = await db.getAll<OfflineDraftRow>(
    `SELECT * FROM offline_drafts
     WHERE organization_id = ? AND user_id = ?
     ORDER BY updated_at DESC LIMIT ?`,
    [scope.organizationId, scope.userId, safeLimit],
  );
  return Promise.all(rows.map((row) => hydrateDraft(row, db)));
}

export async function getOfflineDraft<TPayload extends Record<string, unknown>>(
  scope: OfflineDraftScope,
  id: string,
): Promise<OfflineDraft<TPayload> | null> {
  if (!UUID_PATTERN.test(id)) return null;
  const db = await getDatabase(scope);
  const row = await db.getOptional<OfflineDraftRow>(
    "SELECT * FROM offline_drafts WHERE id = ? AND organization_id = ? AND user_id = ?",
    [id, scope.organizationId, scope.userId],
  );
  return row ? hydrateDraft<TPayload>(row, db) : null;
}

export async function deleteOfflineDraft(scope: OfflineDraftScope, id: string): Promise<boolean> {
  if (!UUID_PATTERN.test(id)) return false;
  const db = await getDatabase(scope);
  const result = await db.execute(
    "DELETE FROM offline_drafts WHERE id = ? AND organization_id = ? AND user_id = ? RETURNING id",
    [id, scope.organizationId, scope.userId],
  );
  return (result.rows?.length ?? 0) > 0;
}

export async function clearOfflineDrafts(scope: OfflineDraftScope): Promise<void> {
  const db = await getDatabase(scope);
  await db.execute(
    "DELETE FROM offline_drafts WHERE organization_id = ? AND user_id = ?",
    [scope.organizationId, scope.userId],
  );
}


/** Store the server revision only if the local draft has not changed during upload. */
export async function setOfflineDraftCloudRevision(input: {
  scope: OfflineDraftScope;
  id: string;
  expectedLocalRevision: number;
  cloudRevision: number;
}): Promise<boolean> {
  if (!UUID_PATTERN.test(input.id) || !Number.isInteger(input.cloudRevision) || input.cloudRevision < 1) return false;
  const db = await getDatabase(input.scope);
  const result = await db.execute(
    `UPDATE offline_drafts SET cloud_revision = ?
     WHERE id = ? AND organization_id = ? AND user_id = ? AND local_revision = ?
     RETURNING id`,
    [input.cloudRevision, input.id, input.scope.organizationId, input.scope.userId, input.expectedLocalRevision],
  );
  return (result.rows?.length ?? 0) > 0;
}
