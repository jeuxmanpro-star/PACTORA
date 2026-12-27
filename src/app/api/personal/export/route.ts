import { Buffer } from "node:buffer";
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  createPersonalVaultZip,
  safeArchiveFilename,
  sha256ArchiveEntry,
  type PersonalVaultArchiveEntry,
} from "@/lib/personal-vault-archive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_DOCUMENTS = 200;
const MAX_VERSIONS = 500;
const MAX_EVENTS = 5_000;
const MAX_REMINDERS = 1_000;
const MAX_EXPORT_BYTES = 100 * 1024 * 1024;
const BUCKET = "pactora-personal-documents";

function failure(message: string, status: number) {
  return NextResponse.json({ error: message }, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" },
  });
}

export async function GET() {
  let session;
  try {
    session = await createSupabaseServerClient();
  } catch {
    return failure("Le coffre personnel est temporairement indisponible.", 503);
  }

  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) return failure("Reconnectez-vous pour exporter votre coffre.", 401);

  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return failure("Le service d’export sécurisé n’est pas configuré.", 503);
  }

  const ownerId = auth.user.id;
  const { data: documents, error: documentsError } = await admin
    .from("personal_documents")
    .select("id,title,category,description,status,expires_on,created_at,updated_at,archived_at")
    .eq("owner_user_id", ownerId)
    .order("created_at", { ascending: true })
    .limit(MAX_DOCUMENTS + 1);
  if (documentsError) return failure("Impossible de lire les documents du coffre.", 500);
  if ((documents ?? []).length > MAX_DOCUMENTS) {
    return failure("Votre coffre dépasse la limite de 200 dossiers par export. Contactez le support pour un export assisté.", 413);
  }

  const documentRows = documents ?? [];
  const documentIds = documentRows.map((document) => document.id);
  const [versionsResult, eventsResult, remindersResult] = documentIds.length ? await Promise.all([
    admin.from("personal_document_versions")
      .select("id,document_id,owner_user_id,version_number,storage_path,original_filename,mime_type,byte_size,checksum_sha256,created_at")
      .eq("owner_user_id", ownerId).in("document_id", documentIds)
      .order("document_id", { ascending: true }).order("version_number", { ascending: true })
      .limit(MAX_VERSIONS + 1),
    admin.from("personal_document_events")
      .select("id,document_id,owner_user_id,event_type,metadata,created_at")
      .eq("owner_user_id", ownerId).in("document_id", documentIds)
      .order("created_at", { ascending: true }).limit(MAX_EVENTS + 1),
    admin.from("personal_document_reminders")
      .select("id,document_id,owner_user_id,expires_on,checkpoint,title,body,created_at,read_at,superseded_at")
      .eq("owner_user_id", ownerId).in("document_id", documentIds)
      .order("created_at", { ascending: true }).limit(MAX_REMINDERS + 1),
  ]) : [
    { data: [], error: null }, { data: [], error: null }, { data: [], error: null },
  ];

  if (versionsResult.error || eventsResult.error || remindersResult.error) {
    return failure("Impossible de lire l’historique complet du coffre.", 500);
  }
  const versions = versionsResult.data ?? [];
  const events = eventsResult.data ?? [];
  const reminders = remindersResult.data ?? [];
  if (versions.length > MAX_VERSIONS || events.length > MAX_EVENTS || reminders.length > MAX_REMINDERS) {
    return failure("Le coffre dépasse les limites de volume de cet export (500 versions, 5 000 événements ou 1 000 rappels).", 413);
  }

  const documentsById = new Map(documentRows.map((document) => [document.id, document] as const));
  let expectedBytes = 0;
  for (const version of versions) {
    if (version.owner_user_id !== ownerId || !documentsById.has(version.document_id) ||
        !Number.isSafeInteger(version.byte_size) || version.byte_size <= 0 || version.byte_size > 50 * 1024 * 1024) {
      return failure("Une version du coffre présente des métadonnées incohérentes. Export interrompu.", 409);
    }
    const segments = version.storage_path.split("/");
    if (segments.length !== 4 || segments[0] !== ownerId ||
        segments[1] !== version.document_id || segments[2] !== version.id || segments[3] !== version.original_filename ||
        segments.some((segment: string) => !segment || segment === "." || segment === "..")) {
      return failure("Un chemin de stockage ne correspond pas à son propriétaire ou à sa version. Export interrompu.", 409);
    }
    expectedBytes += version.byte_size;
    if (expectedBytes > MAX_EXPORT_BYTES) {
      return failure("L’export dépasse la limite de 100 Mio. Réduisez le nombre de versions ou contactez le support.", 413);
    }
  }
  if (events.some((event) => event.owner_user_id !== ownerId || !documentsById.has(event.document_id)) ||
      reminders.some((reminder) => reminder.owner_user_id !== ownerId || !documentsById.has(reminder.document_id))) {
    return failure("Une entrée d’historique ne correspond pas au propriétaire du coffre.", 409);
  }

  const archiveEntries: PersonalVaultArchiveEntry[] = [];
  const exportedVersions: Array<Record<string, unknown>> = [];
  for (const version of versions) {
    const { data: blob, error: downloadError } = await admin.storage
      .from(BUCKET).download(version.storage_path);
    if (downloadError || !blob) return failure("Un fichier source est introuvable dans le stockage privé. Aucun export partiel n’a été produit.", 409);
    if (blob.size !== version.byte_size) return failure("La taille d’un fichier ne correspond pas à son registre de version.", 409);

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const checksum = sha256ArchiveEntry(bytes);
    if (checksum !== version.checksum_sha256) {
      return failure("L’empreinte SHA-256 d’un fichier ne correspond pas au registre immuable. Export interrompu.", 409);
    }

    const document = documentsById.get(version.document_id)!;
    const filename = safeArchiveFilename(version.original_filename);
    const archivePath = `documents/${document.id}/versions/${String(version.version_number).padStart(4, "0")}-${version.id}-${filename}`;
    archiveEntries.push({ path: archivePath, bytes });
    exportedVersions.push({
      document_id: version.document_id,
      version_id: version.id,
      version_number: version.version_number,
      original_filename: version.original_filename,
      mime_type: version.mime_type,
      byte_size: version.byte_size,
      checksum_sha256: checksum,
      created_at: version.created_at,
      archive_path: archivePath,
    });
  }

  const manifest = {
    format: "PACTORA_PERSONAL_VAULT_EXPORT",
    format_version: 1,
    exported_at: new Date().toISOString(),
    integrity: {
      algorithm: "SHA-256",
      description: "Each archived document version is hashed again before inclusion. manifest.sha256 contains the digest of the exact manifest.json bytes.",
      verified_version_count: exportedVersions.length,
    },
    limits: { max_uncompressed_file_bytes: MAX_EXPORT_BYTES, max_documents: MAX_DOCUMENTS, max_versions: MAX_VERSIONS },
    documents: documentRows,
    versions: exportedVersions,
    events,
    reminders,
    excluded_secrets: ["No share bearer tokens, token digests, credentials or storage access tokens are exported."],
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest, null, 2) + "\n");
  const manifestHash = sha256ArchiveEntry(manifestBytes);
  archiveEntries.push({ path: "manifest.json", bytes: manifestBytes });
  archiveEntries.push({
    path: "manifest.sha256",
    bytes: new TextEncoder().encode(`${manifestHash}  manifest.json\n`),
  });

  let zip: Uint8Array;
  try {
    zip = createPersonalVaultZip(archiveEntries);
  } catch {
    return failure("Impossible de construire une archive sûre dans les limites autorisées.", 413);
  }

  const date = new Date().toISOString().slice(0, 10);
  return new Response(Buffer.from(zip), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="pactora-coffre-personnel-${date}.zip"`,
      "Content-Length": String(zip.byteLength),
      "Cache-Control": "private, no-store, max-age=0",
      "Pragma": "no-cache",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}
