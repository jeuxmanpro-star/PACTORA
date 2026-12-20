import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { importPactPackage, PACT_LIMITS, PactFormatError } from "@/lib/pact-package";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const BUCKET = "pactora-marketplace-pacts";
function clean(value: FormDataEntryValue | null, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function semver(value: string): number[] | null {
  if (!/^(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)(?:[-+][0-9A-Za-z.-]+)?$/.test(value)) return null;
  const parts = value.split(/[+-]/, 1)[0].split(".").map(Number);
  return parts.every(Number.isSafeInteger) ? parts : null;
}
function isNewer(next: string, current: string) {
  const a = semver(next), b = semver(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string; packageId: string }> }) {
  const { organizationId, packageId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId) || !/^[0-9a-f-]{36}$/i.test(packageId)) {
    return NextResponse.json({ error: "Référence invalide." }, { status: 400 });
  }
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "Publication réservée aux responsables." }, { status: 403 });
  }
  const { data: listing } = await supabase.from("marketplace_pact_packages")
    .select("id,version,publisher_organization_id").eq("id", packageId)
    .eq("publisher_organization_id", organizationId).maybeSingle();
  if (!listing) return NextResponse.json({ error: "Ressource introuvable dans cette organisation." }, { status: 404 });

  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > PACT_LIMITS.compressedBytes + 1024 * 1024) {
    return NextResponse.json({ error: "Le fichier dépasse 50 Mio." }, { status: 413 });
  }
  let form: FormData;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ error: "Formulaire invalide." }, { status: 400 }); }
  const file = form.get("file");
  const version = clean(form.get("version"), 40);
  const releaseNotes = clean(form.get("releaseNotes"), 2000);
  if (!(file instanceof File) || file.size < 22 || file.size > PACT_LIMITS.compressedBytes || !file.name.toLowerCase().endsWith(".pact")) {
    return NextResponse.json({ error: "Choisissez un fichier .pact valide de 50 Mio maximum." }, { status: 400 });
  }
  if (!isNewer(version, listing.version)) {
    return NextResponse.json({ error: "La nouvelle version doit augmenter le numéro majeur, mineur ou correctif." }, { status: 400 });
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  try { importPactPackage(bytes); }
  catch (error) {
    return NextResponse.json({ error: error instanceof PactFormatError ? error.message : "Paquet .pact invalide." }, { status: 422 });
  }
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const storagePath = `${organizationId}/${packageId}/${version}.pact`;
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(
    storagePath, new Blob([bytes.buffer as ArrayBuffer], { type: "application/vnd.pactora.document" }),
    { contentType: "application/vnd.pactora.document", upsert: false },
  );
  if (uploadError) return NextResponse.json({ error: "Stockage de la nouvelle version impossible (version peut-être déjà utilisée)." }, { status: 409 });

  const { error: publishError } = await supabase.rpc("publish_marketplace_pact_version", {
    p_package_id: packageId, p_version: version, p_storage_path: storagePath,
    p_checksum_sha256: checksum, p_byte_size: bytes.byteLength, p_release_notes: releaseNotes,
  });
  if (publishError) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return NextResponse.json({ error: publishError.message.includes("already exists") ? "Cette version existe déjà." : "La version n’a pas pu être publiée." }, { status: 409 });
  }
  return NextResponse.json({ success: true, version, message: `Version ${version} publiée. L’historique précédent est conservé.` }, {
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
