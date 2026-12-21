import { NextResponse } from "next/server";
import { importPactPackage, PACT_LIMITS, PactFormatError } from "@/lib/pact-package";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { inspectPactManifest } from "@/lib/pact-validation";

export const runtime = "nodejs";

const MAX_UPLOAD_BYTES = PACT_LIMITS.compressedBytes;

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
  if (!auth.user) {
    return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  }

  const { data: membership } = await supabase.from("organization_memberships")
    .select("status")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active") {
    return NextResponse.json({ error: "Accès à cette organisation refusé." }, { status: 403 });
  }

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_UPLOAD_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: "Le fichier dépasse la limite de 50 Mio." }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Formulaire d’import invalide." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File) || file.size < 22) {
    return NextResponse.json({ error: "Sélectionnez un fichier .pact valide." }, { status: 400 });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: "Le fichier dépasse la limite de 50 Mio." }, { status: 413 });
  }
  if (!file.name.toLowerCase().endsWith(".pact")) {
    return NextResponse.json({ error: "Seuls les fichiers .pact sont acceptés." }, { status: 415 });
  }

  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = importPactPackage(bytes);
    const validation = inspectPactManifest(result.manifest);
    if (!validation.valid) {
      return NextResponse.json({ error: "Le manifeste .pact contient des anomalies.", diagnostics: validation.issues }, { status: 422 });
    }
    return NextResponse.json({
      preview: {
        title: result.manifest.document.title,
        kind: result.manifest.document.kind,
        locale: result.manifest.document.locale,
        currency: result.manifest.document.currency ?? null,
        createdAt: result.manifest.createdAt,
        pageCount: result.manifest.document.pages.length,
        elementCount: result.manifest.document.elements.length,
        assetCount: result.assets.size,
        warnings: result.warnings,
        formatVersion: result.manifest.formatVersion,
        diagnostics: validation.issues,
      },
      saved: false,
      message: "Fichier validé. Cet aperçu n’enregistre encore aucun document.",
    }, {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    const message = error instanceof PactFormatError
      ? error.message
      : "Impossible de lire ce fichier .pact.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}
