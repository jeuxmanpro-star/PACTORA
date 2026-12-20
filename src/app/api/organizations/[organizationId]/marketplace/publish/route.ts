import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { importPactPackage, PACT_LIMITS, PactFormatError } from "@/lib/pact-package";
import { toMinorUnits } from "@/lib/marketplace/commerce";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const BUCKET = "pactora-marketplace-pacts";
const CATEGORIES = ["document_template", "stamp_pack", "signature_pack", "brand_kit", "business_pack", "education_pack", "other"];
const LICENSES = ["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "MIT", "Apache-2.0", "proprietary"];
function clean(value: FormDataEntryValue | null, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) return NextResponse.json({ error: "Organisation invalide." }, { status: 400 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Authentification requise." }, { status: 401 });
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) {
    return NextResponse.json({ error: "La publication est réservée aux responsables de l’organisation." }, { status: 403 });
  }
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (declaredLength > PACT_LIMITS.compressedBytes + 1024 * 1024) return NextResponse.json({ error: "Le fichier dépasse la limite de 50 Mio." }, { status: 413 });
  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ error: "Formulaire de publication invalide." }, { status: 400 }); }

  const file = form.get("file");
  const title = clean(form.get("title"), 120);
  const description = clean(form.get("description"), 2000);
  const creatorName = clean(form.get("creatorName"), 80);
  const category = clean(form.get("category"), 40);
  const version = clean(form.get("version"), 40) || "1.0.0";
  const license = clean(form.get("license"), 30);
  const pricingModel = clean(form.get("pricingModel"), 10) || "free";
  const currency = clean(form.get("currency"), 3).toUpperCase() || "XOF";
  const rawPrice = clean(form.get("priceAmount"), 24) || "0";
  const priceAmount = Number(rawPrice);
  let amountMinor: number | null = null;
  if (!["free", "paid"].includes(pricingModel) || !["XOF", "XAF", "EUR", "USD"].includes(currency)
    || !Number.isFinite(priceAmount) || priceAmount < 0
    || (pricingModel === "free" && priceAmount !== 0)
    || (pricingModel === "paid" && priceAmount <= 0)
    || ((currency === "XOF" || currency === "XAF") && !Number.isInteger(priceAmount))
    || ((currency === "EUR" || currency === "USD") && Math.abs(priceAmount * 100 - Math.round(priceAmount * 100)) > 0.000001)) {
    return NextResponse.json({ error: "Vérifiez le mode de vente, la devise et le prix (FCFA sans décimales, EUR/USD avec deux décimales maximum)." }, { status: 400 });
  }
  try { amountMinor = pricingModel === "paid" ? toMinorUnits(priceAmount, currency) : null; }
  catch { return NextResponse.json({ error: "Prix invalide." }, { status: 400 }); }

  if (!(file instanceof File) || file.size < 22 || file.size > PACT_LIMITS.compressedBytes || !file.name.toLowerCase().endsWith(".pact")) {
    return NextResponse.json({ error: "Choisissez un fichier .pact valide de 50 Mio maximum." }, { status: 400 });
  }
  if (title.length < 3 || description.length < 20 || creatorName.length < 2 || !CATEGORIES.includes(category)
    || !LICENSES.includes(license) || !/^[0-9]+\.[0-9]+\.[0-9]+([+-][a-zA-Z0-9.-]+)?$/.test(version)) {
    return NextResponse.json({ error: "Complétez les informations et vérifiez la version, la catégorie et la licence." }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  let manifest;
  try { manifest = importPactPackage(bytes).manifest; }
  catch (error) {
    const message = error instanceof PactFormatError ? error.message : "Le paquet .pact n’est pas valide.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
  const packageId = randomUUID();
  const storagePath = `${organizationId}/${packageId}/${version}.pact`;
  const checksum = createHash("sha256").update(bytes).digest("hex");
  const { error: uploadError } = await supabase.storage.from(BUCKET).upload(
    storagePath, new Blob([bytes.buffer as ArrayBuffer], { type: "application/vnd.pactora.document" }),
    { contentType: "application/vnd.pactora.document", upsert: false },
  );
  if (uploadError) return NextResponse.json({ error: "Stockage sécurisé du paquet impossible." }, { status: 500 });

  const { data: listing, error: publishError } = await supabase.rpc("publish_marketplace_pact_package_with_pricing", {
    p_package_id: packageId, p_organization_id: organizationId, p_publisher_user_id: user.id,
    p_creator_name: creatorName, p_title: title, p_description: description, p_category: category,
    p_version: version, p_license: license, p_storage_path: storagePath,
    p_checksum_sha256: checksum, p_byte_size: bytes.byteLength,
    p_pricing_model: pricingModel, p_price_amount_minor: amountMinor, p_price_currency: pricingModel === "paid" ? currency : null,
  });
  if (publishError || !listing) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    return NextResponse.json({ error: "La publication atomique du paquet et de son prix a échoué." }, { status: 500 });
  }
  return NextResponse.json({
    success: true, listing,
    manifest: { documentTitle: manifest.document.title, pages: manifest.document.pages.length, elements: manifest.document.elements.length },
    message: pricingModel === "free" ? "Votre paquet .pact gratuit est publié." : "Votre paquet .pact est publié avec son prix. Les commandes et le registre sont préparés ; le paiement réel attend la connexion du prestataire.",
  }, { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
}
