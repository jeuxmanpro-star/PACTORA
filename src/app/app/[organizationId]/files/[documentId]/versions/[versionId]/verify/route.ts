import { NextResponse, type NextRequest } from "next/server";
import { sha256Hex } from "@/lib/document-checksum";
import { documentIntegrityMatches } from "@/lib/document-integrity";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseServiceClient } from "@/lib/supabase/service";

export async function POST(_request: NextRequest, { params }: {
  params: Promise<{ organizationId: string; documentId: string; versionId: string }>;
}) {
  const { organizationId, documentId, versionId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); }
  catch { return NextResponse.json({ error: "Service indisponible." }, { status: 503 }); }

  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active") return NextResponse.json({ error: "Accès refusé." }, { status: 403 });

  const { data: version, error: versionError } = await supabase.from("document_versions")
    .select("storage_path, checksum_sha256, mime_type, byte_size")
    .eq("id", versionId).eq("document_id", documentId).eq("organization_id", organizationId).maybeSingle();
  if (versionError || !version) return NextResponse.json({ error: "Version introuvable." }, { status: 404 });
  if (!version.checksum_sha256) {
    return NextResponse.json({ status: "unverifiable", message: "Aucune empreinte de référence n’est enregistrée pour cette ancienne version." }, { status: 409 });
  }

  const { data: file, error: downloadError } = await supabase.storage
    .from("pactora-private-documents").download(version.storage_path);
  if (downloadError || !file) return NextResponse.json({ error: "Fichier privé indisponible." }, { status: 403 });

  const actual = sha256Hex(new Uint8Array(await file.arrayBuffer()));
  const matches = documentIntegrityMatches(actual, version.checksum_sha256);
  let auditError: { message: string } | null = null;
  try {
    const privileged = createSupabaseServiceClient();
    const { error } = await privileged.rpc("record_document_version_integrity_check", {
      target_organization_id: organizationId,
      target_document_id: documentId,
      target_version_id: versionId,
      target_actor_user_id: auth.user.id,
      target_matches: matches,
    });
    auditError = error;
  } catch {
    auditError = { message: "Privileged audit writer unavailable" };
  }
  if (auditError) return NextResponse.json({ error: "Vérification effectuée, mais son journal n’a pas pu être enregistré." }, { status: 503 });

  return NextResponse.json({
    status: matches ? "verified" : "mismatch",
    message: matches
      ? "L’empreinte SHA-256 correspond exactement à celle enregistrée lors du dépôt."
      : "ALERTE : le contenu téléchargé ne correspond plus à l’empreinte SHA-256 de référence.",
    algorithm: "SHA-256",
    checkedAt: new Date().toISOString(),
  }, { status: matches ? 200 : 409 });
}
