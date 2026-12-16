import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "pactora-personal-documents";
const MAX_EXPORT_BYTES = 200 * 1024 * 1024;
const encoder = new TextEncoder();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

function zipStore(entries: Array<{ name: string; bytes: Uint8Array; modifiedAt: Date }>): Uint8Array {
  if (entries.length > 65535) throw new Error("Too many files for this ZIP format.");
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const checksum = crc32(entry.bytes);
    const stamp = dosDateTime(entry.modifiedAt);
    const header = new Uint8Array(30 + name.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0x0800, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, stamp.time, true);
    view.setUint16(12, stamp.date, true);
    view.setUint32(14, checksum, true);
    view.setUint32(18, entry.bytes.length, true);
    view.setUint32(22, entry.bytes.length, true);
    view.setUint16(26, name.length, true);
    view.setUint16(28, 0, true);
    header.set(name, 30);
    local.push(header, entry.bytes);

    const directory = new Uint8Array(46 + name.length);
    const directoryView = new DataView(directory.buffer);
    directoryView.setUint32(0, 0x02014b50, true);
    directoryView.setUint16(4, 20, true);
    directoryView.setUint16(6, 20, true);
    directoryView.setUint16(8, 0x0800, true);
    directoryView.setUint16(10, 0, true);
    directoryView.setUint16(12, stamp.time, true);
    directoryView.setUint16(14, stamp.date, true);
    directoryView.setUint32(16, checksum, true);
    directoryView.setUint32(20, entry.bytes.length, true);
    directoryView.setUint32(24, entry.bytes.length, true);
    directoryView.setUint16(28, name.length, true);
    directoryView.setUint16(30, 0, true);
    directoryView.setUint16(32, 0, true);
    directoryView.setUint16(34, 0, true);
    directoryView.setUint16(36, 0, true);
    directoryView.setUint32(38, 0, true);
    directoryView.setUint32(42, offset, true);
    directory.set(name, 46);
    central.push(directory);
    offset += header.length + entry.bytes.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const total = offset + centralSize + end.length;
  const result = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...local, ...central, end]) {
    result.set(part, cursor);
    cursor += part.length;
  }
  return result;
}

function safeFilename(value: string) {
  return value.normalize("NFKD").replace(/[^\w.-]+/g, "_").replace(/^\.+/, "").slice(0, 120) || "document";
}

function jsonBytes(value: unknown) {
  return encoder.encode(JSON.stringify(value, null, 2));
}

export async function GET(_request: NextRequest) {
  let session;
  try {
    session = await createSupabaseServerClient();
  } catch {
    return NextResponse.json({ error: "Service documentaire indisponible." }, { status: 503 });
  }
  const { data: auth, error: authError } = await session.auth.getUser();
  if (authError || !auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  try {
    const admin = createSupabaseAdminClient();
    const ownerId = auth.user.id;
    const [documentsResult, versionsResult, eventsResult, remindersResult, sharesResult, shareEventsResult] = await Promise.all([
      admin.from("personal_documents").select("id,title,category,description,status,expires_on,created_at,updated_at,archived_at").eq("owner_user_id", ownerId).order("created_at"),
      admin.from("personal_document_versions").select("id,document_id,version_number,original_filename,mime_type,byte_size,checksum_sha256,storage_path,created_at").eq("owner_user_id", ownerId).order("created_at"),
      admin.from("personal_document_events").select("id,document_id,event_type,metadata,created_at").eq("owner_user_id", ownerId).order("created_at"),
      admin.from("personal_document_reminders").select("id,document_id,expires_on,checkpoint,title,body,created_at,read_at,superseded_at").eq("owner_user_id", ownerId).order("scheduled_for"),
      admin.from("personal_document_shares").select("id,document_id,version_id,permission,expires_at,max_access_count,access_count,created_at,last_accessed_at,revoked_at").eq("owner_user_id", ownerId).order("created_at"),
      admin.from("personal_document_share_events").select("id,share_id,document_id,event_type,occurred_at,metadata").eq("owner_user_id", ownerId).order("occurred_at"),
    ]);
    const errors = [documentsResult.error, versionsResult.error, eventsResult.error, remindersResult.error, sharesResult.error, shareEventsResult.error];
    if (errors.some(Boolean)) throw new Error("Impossible de lire toutes les données du coffre.");

    const documents = documentsResult.data ?? [];
    const versions = versionsResult.data ?? [];
    const entries: Array<{ name: string; bytes: Uint8Array; modifiedAt: Date }> = [];
    let totalBytes = 0;
    const manifestVersions = [];

    for (const version of versions) {
      const expectedPrefix = `${ownerId}/${version.document_id}/${version.id}/`;
      if (!version.storage_path.startsWith(expectedPrefix) || version.storage_path.includes("..")) {
        throw new Error("Chemin de fichier incohérent : export interrompu par sécurité.");
      }
      const { data: file, error } = await admin.storage.from(BUCKET).download(version.storage_path);
      if (error || !file) throw new Error("Un fichier du coffre est temporairement inaccessible.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.byteLength !== version.byte_size) throw new Error("La taille d'une version ne correspond pas à son registre.");
      const digest = createHash("sha256").update(bytes).digest("hex");
      if (digest !== version.checksum_sha256) throw new Error("Une version ne correspond plus à son empreinte SHA-256.");
      totalBytes += bytes.byteLength;
      if (totalBytes > MAX_EXPORT_BYTES) {
        return NextResponse.json({ error: "Votre coffre dépasse la limite d'export de 200 Mio. Contactez le support pour un export assisté." }, { status: 413 });
      }
      const document = documents.find((item) => item.id === version.document_id);
      const folder = `${safeFilename(document?.title ?? version.document_id)}-${version.document_id.slice(0, 8)}`;
      const filename = safeFilename(version.original_filename);
      entries.push({
        name: `fichiers/${folder}/version-${version.version_number}-${filename}`,
        bytes,
        modifiedAt: new Date(version.created_at),
      });
      manifestVersions.push({ ...version, storage_path: undefined, archive_path: `fichiers/${folder}/version-${version.version_number}-${filename}` });
    }

    const manifest = {
      format: "PACTORA_PERSONAL_VAULT_EXPORT",
      schema_version: 1,
      exported_at: new Date().toISOString(),
      owner_user_id: ownerId,
      documents,
      versions: manifestVersions,
      document_events: eventsResult.data ?? [],
      reminders: remindersResult.data ?? [],
      shares: sharesResult.data ?? [],
      share_events: shareEventsResult.data ?? [],
      integrity: {
        algorithm: "SHA-256",
        note: "Chaque version conserve son empreinte checksum_sha256 dans le manifeste. Vérifiez les fichiers exportés avec ces empreintes après extraction.",
      },
    };
    entries.push({ name: "PACTORA-manifest.json", bytes: jsonBytes(manifest), modifiedAt: new Date() });
    entries.push({ name: "LISEZ-MOI.txt", bytes: encoder.encode("Export du coffre personnel PACTORA.\n\nLes fichiers sont dans le dossier fichiers/. Le manifeste PACTORA-manifest.json contient les métadonnées, l'historique, les rappels, les partages et les empreintes SHA-256 des versions.\n\nConservez cette archive dans un emplacement sûr : elle peut contenir des documents personnels sensibles.\n"), modifiedAt: new Date() });

    const archive = zipStore(entries);
    const responseBody = new ArrayBuffer(archive.byteLength);
    new Uint8Array(responseBody).set(archive);
    return new NextResponse(responseBody, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="pactora-coffre-personnel.zip"',
        "Content-Length": String(archive.byteLength),
        "Cache-Control": "private, no-store, max-age=0",
        "Pragma": "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "L’export n’a pas pu être généré intégralement. Aucun export partiel n’a été remis." }, { status: 500 });
  }
}
