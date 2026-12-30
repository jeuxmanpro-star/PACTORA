import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { importPactPackage, PACT_LIMITS, PactFormatError } from "@/lib/pact-package";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { inspectPactManifest } from "@/lib/pact-validation";

export const runtime = "nodejs";

const MIME_TYPE = "application/vnd.pactora.document";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ organizationId: string }> },
) {
  const { organizationId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) {
    return NextResponse.json({ error: "Référence d’organisation invalide." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager", "member"].includes(membership.role)) {
    return NextResponse.json({ error: "Vous ne pouvez pas importer de document dans cette organisation." }, { status: 403 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > PACT_LIMITS.compressedBytes + 1024 * 1024) {
    return NextResponse.json({ error: "Le fichier dépasse la limite de 50 Mio." }, { status: 413 });
  }

  let form: FormData;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ error: "Formulaire d’import invalide." }, { status: 400 }); }

  const file = form.get("file");
  if (!(file instanceof File) || file.size < 22 || file.size > PACT_LIMITS.compressedBytes) {
    return NextResponse.json({ error: "Sélectionnez un fichier .pact valide de 50 Mio maximum." }, { status: 400 });
  }
  if (!file.name.toLowerCase().endsWith(".pact")) {
    return NextResponse.json({ error: "Seuls les fichiers .pact sont acceptés." }, { status: 415 });
  }

  let manifest;
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    manifest = importPactPackage(bytes).manifest;
    const validation = inspectPactManifest(manifest);
    if (!validation.valid) {
      return NextResponse.json({ error: "Le manifeste .pact contient des anomalies.", diagnostics: validation.issues }, { status: 422 });
    }
  } catch (error) {
    const message = error instanceof PactFormatError ? error.message : "Impossible de lire ce fichier .pact.";
    return NextResponse.json({ error: message }, { status: 422 });
  }

  const title = manifest.document.title.slice(0, 200).trim();
  const { data: document, error: documentError } = await supabase.from("documents").insert({
    organization_id: organizationId,
    title,
    document_type: "other",
    description: `Document natif PACTORA · ${manifest.document.kind} · format .pact v${manifest.formatVersion}`,
    created_by: auth.user.id,
  }).select("id").single();

  if (documentError || !document) {
    return NextResponse.json({ error: "Impossible de créer le document dans le coffre privé." }, { status: 500 });
  }

  const versionId = randomUUID();
  const storagePath = `${organizationId}/${document.id}/${versionId}/document.pact`;
  const checksum = createHash("sha256").update(bytes).digest("hex");

  const { error: versionError } = await supabase.from("document_versions").insert({
    id: versionId,
    document_id: document.id,
    organization_id: organizationId,
    version_number: 1,
    storage_path: storagePath,
    original_filename: file.name.slice(0, 255),
    mime_type: MIME_TYPE,
    byte_size: bytes.byteLength,
    checksum_sha256: checksum,
    created_by: auth.user.id,
  });
  if (versionError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id).eq("organization_id", organizationId);
    return NextResponse.json({ error: "Le document a été préparé mais son enregistrement de version a échoué." }, { status: 500 });
  }

  const { error: uploadError } = await supabase.storage.from("pactora-private-documents")
    .upload(storagePath, new Blob([bytes.buffer as ArrayBuffer], { type: MIME_TYPE }), { contentType: MIME_TYPE, upsert: false });
  if (uploadError) {
    await supabase.from("documents").update({ status: "archived", archived_at: new Date().toISOString() })
      .eq("id", document.id).eq("organization_id", organizationId);
    return NextResponse.json({ error: "Le transfert sécurisé a échoué. Le dossier incomplet a été archivé." }, { status: 500 });
  }

  return NextResponse.json({
    success: true,
    documentId: document.id,
    title,
    message: "Le fichier .pact a été importé dans le coffre privé. Son contenu natif est conservé sans conversion.",
  }, {
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
