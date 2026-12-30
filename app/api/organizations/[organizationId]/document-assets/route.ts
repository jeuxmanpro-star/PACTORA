import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DOCUMENT_ASSET_CATEGORIES,
  DOCUMENT_ASSET_MAX_BYTES,
  detectDocumentAssetMime,
  documentAssetExtension,
  isDocumentAssetCategoryCompatible,
  isDocumentAssetPdfBrandCompatible,
  isValidImageStudioProject,
  isValidLogoStudioProject,
  type DocumentAssetCategory,
} from "@/lib/document-asset-validation";

export const dynamic = "force-dynamic";
const BUCKET = "organization-brand-assets";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getContext(organizationId: string) {
  if (!uuid.test(organizationId)) {
    return { response: NextResponse.json({ error: "Organisation introuvable." }, { status: 404 }) };
  }
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    return { response: NextResponse.json({ error: "Service indisponible." }, { status: 503 }) };
  }
  const { data: auth, error } = await supabase.auth.getUser();
  if (error || !auth.user) {
    return { response: NextResponse.json({ error: "Authentification requise." }, { status: 401 }) };
  }
  const { data: membership } = await supabase
    .from("organization_memberships")
    .select("status,role")
    .eq("organization_id", organizationId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (membership?.status !== "active") {
    return { response: NextResponse.json({ error: "Accès refusé." }, { status: 403 }) };
  }
  return { supabase, userId: auth.user.id, membership };
}

function canManage(role: string): boolean {
  return ["owner", "admin", "manager"].includes(role);
}

export async function GET(_request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await getContext(organizationId);
  if ("response" in ctx) return ctx.response;

  const { data, error } = await ctx.supabase
    .from("organization_document_assets")
    .select("id,display_name,category,mime_type,size_bytes,storage_path,created_at")
    .eq("organization_id", organizationId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return NextResponse.json({ error: "Impossible de charger la bibliothèque." }, { status: 500 });

  const assets = await Promise.all((data ?? []).map(async (asset) => {
    const { data: signed, error: signedError } = await ctx.supabase.storage
      .from(BUCKET).createSignedUrl(asset.storage_path, 600, asset.mime_type === "application/json" ? { download: `${asset.display_name}.json` } : {});
    return {
      id: asset.id,
      name: asset.display_name,
      category: asset.category,
      mimeType: asset.mime_type,
      sizeBytes: asset.size_bytes,
      createdAt: asset.created_at,
      url: signedError ? null : signed.signedUrl,
    };
  }));
  return NextResponse.json({ assets }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await getContext(organizationId);
  if ("response" in ctx) return ctx.response;
  let form: FormData;
  try { form = await request.formData(); }
  catch { return NextResponse.json({ error: "Formulaire de fichier invalide." }, { status: 400 }); }
  const file = form.get("file");
  const category = form.get("category");
  const requestedName = form.get("name");
  if (!(file instanceof File) || file.size < 1 || file.size > DOCUMENT_ASSET_MAX_BYTES) {
    return NextResponse.json({ error: "Choisissez un fichier non vide de 8 Mo maximum." }, { status: 400 });
  }
  if (typeof category !== "string" || !DOCUMENT_ASSET_CATEGORIES.includes(category as DocumentAssetCategory)) {
    return NextResponse.json({ error: "Type de ressource invalide." }, { status: 400 });
  }
  if (!canManage(ctx.membership.role) && !["signature", "other"].includes(category)) {
    return NextResponse.json({ error: "Seuls les gestionnaires peuvent ajouter des logos, cachets ou fonds. Chaque membre actif peut enregistrer une signature ou une image générique dans le coffre." }, { status: 403 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (category === "project" && !isValidImageStudioProject(bytes)) {
    return NextResponse.json({ error: "Ce fichier n’est pas un modèle natif Image Studio valide." }, { status: 400 });
  }
  if (category === "logo_project" && !isValidLogoStudioProject(bytes)) {
    return NextResponse.json({ error: "Ce fichier n’est pas un projet vectoriel Logo Studio PACTORA valide." }, { status: 400 });
  }
  const mimeType = category === "project" || category === "logo_project" ? "application/json" : detectDocumentAssetMime(bytes);
  if (!mimeType) {
    return NextResponse.json({ error: "Format refusé. Utilisez PNG, JPEG, WebP ou PDF. Les SVG ne sont pas acceptés." }, { status: 415 });
  }
  if (!isDocumentAssetCategoryCompatible(category, mimeType)) {
    return NextResponse.json({ error: "Les fonds acceptent les images ou les PDF ; les autres catégories acceptent uniquement les images." }, { status: 400 });
  }
  if ((category === "logo" || category === "stamp") &&
      !isDocumentAssetPdfBrandCompatible(category, mimeType, file.size)) {
    return NextResponse.json({
      error: "Pour l’insertion automatique dans les PDF, le logo et le cachet doivent être en PNG ou JPEG et peser 2 Mo maximum.",
    }, { status: 400 });
  }

  const suppliedName = typeof requestedName === "string" ? requestedName.trim() : "";
  const originalName = file.name.includes(".") ? file.name.slice(0, file.name.lastIndexOf(".")) : file.name;
  const displayName = (suppliedName || originalName.replace(/[\/\\]+/g, "-")).slice(0, 120);
  if (!displayName) return NextResponse.json({ error: "Donnez un nom à cette ressource." }, { status: 400 });

  const id = crypto.randomUUID();
  const storagePath = `${organizationId}/${id}.${documentAssetExtension(mimeType)}`;
  const { error: uploadError } = await ctx.supabase.storage.from(BUCKET).upload(storagePath, bytes, {
    contentType: mimeType,
    cacheControl: "3600",
    upsert: false,
  });
  if (uploadError) return NextResponse.json({ error: "Le téléversement a échoué. Vérifiez les droits du stockage." }, { status: 500 });

  const { data, error } = await ctx.supabase.from("organization_document_assets").insert({
    id,
    organization_id: organizationId,
    display_name: displayName,
    category,
    storage_path: storagePath,
    mime_type: mimeType,
    size_bytes: file.size,
    created_by: ctx.userId,
  }).select("id,display_name,category,mime_type,size_bytes,created_at").single();

  if (error) {
    await ctx.supabase.storage.from(BUCKET).remove([storagePath]);
    return NextResponse.json({ error: "La ressource n'a pas pu être enregistrée." }, { status: 500 });
  }
  const { data: signed } = await ctx.supabase.storage.from(BUCKET).createSignedUrl(storagePath, 600, mimeType === "application/json" ? { download: `${displayName}.json` } : {});
  return NextResponse.json({
    asset: {
      id: data.id,
      name: data.display_name,
      category: data.category,
      mimeType: data.mime_type,
      sizeBytes: data.size_bytes,
      createdAt: data.created_at,
      url: signed?.signedUrl ?? null,
    },
  }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await getContext(organizationId);
  if ("response" in ctx) return ctx.response;
  if (!canManage(ctx.membership.role)) {
    return NextResponse.json({ error: "Seuls les gestionnaires peuvent modifier les ressources." }, { status: 403 });
  }
  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  }
  const input = body as { id?: unknown; name?: unknown; category?: unknown };
  if (typeof input.id !== "string" || !uuid.test(input.id) ||
      typeof input.name !== "string" || input.name.trim().length < 1 || input.name.trim().length > 120 ||
      typeof input.category !== "string" || !DOCUMENT_ASSET_CATEGORIES.includes(input.category as DocumentAssetCategory)) {
    return NextResponse.json({ error: "Nom ou catégorie invalide." }, { status: 400 });
  }
  const { data: existing } = await ctx.supabase.from("organization_document_assets")
    .select("mime_type,size_bytes,category").eq("organization_id", organizationId).eq("id", input.id).maybeSingle();
  if (!existing) return NextResponse.json({ error: "Ressource introuvable." }, { status: 404 });
  if (existing.mime_type === "application/json" && input.category !== existing.category) {
    return NextResponse.json({ error: "Le type de projet natif ne peut pas être changé après son enregistrement." }, { status: 400 });
  }
  if (!isDocumentAssetCategoryCompatible(input.category, existing.mime_type)) {
    return NextResponse.json({ error: "Les fonds acceptent les images ou les PDF ; les autres catégories acceptent uniquement les images." }, { status: 400 });
  }
  if ((input.category === "logo" || input.category === "stamp") &&
      !isDocumentAssetPdfBrandCompatible(input.category, existing.mime_type, existing.size_bytes)) {
    return NextResponse.json({
      error: "Pour l’insertion automatique dans les PDF, le logo et le cachet doivent être en PNG ou JPEG et peser 2 Mo maximum.",
    }, { status: 400 });
  }
  const { data, error } = await ctx.supabase.from("organization_document_assets")
    .update({ display_name: input.name.trim(), category: input.category })
    .eq("organization_id", organizationId).eq("id", input.id)
    .select("id,display_name,category,mime_type,size_bytes,storage_path,created_at").maybeSingle();
  if (error || !data) return NextResponse.json({ error: "La modification n’a pas pu être enregistrée." }, { status: 500 });
  const { data: signed } = await ctx.supabase.storage.from(BUCKET).createSignedUrl(data.storage_path, 600, data.mime_type === "application/json" ? { download: `${data.display_name}.json` } : {});
  return NextResponse.json({
    asset: {
      id: data.id, name: data.display_name, category: data.category, mimeType: data.mime_type,
      sizeBytes: data.size_bytes, createdAt: data.created_at, url: signed?.signedUrl ?? null,
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const ctx = await getContext(organizationId);
  if ("response" in ctx) return ctx.response;
  if (!canManage(ctx.membership.role)) {
    return NextResponse.json({ error: "Seuls les gestionnaires peuvent supprimer des ressources." }, { status: 403 });
  }
  let id: unknown;
  try { id = (await request.json()).id; }
  catch { return NextResponse.json({ error: "Requête invalide." }, { status: 400 }); }
  if (typeof id !== "string" || !uuid.test(id)) {
    return NextResponse.json({ error: "Ressource introuvable." }, { status: 400 });
  }

  const { data: asset, error: findError } = await ctx.supabase.from("organization_document_assets")
    .select("id,storage_path").eq("organization_id", organizationId).eq("id", id).maybeSingle();
  if (findError || !asset) return NextResponse.json({ error: "Ressource introuvable." }, { status: 404 });

  const { error: deleteError } = await ctx.supabase.from("organization_document_assets")
    .delete().eq("organization_id", organizationId).eq("id", id);
  if (deleteError) return NextResponse.json({ error: "La suppression a échoué." }, { status: 500 });

  const { error: storageError } = await ctx.supabase.storage.from(BUCKET).remove([asset.storage_path]);
  if (storageError) {
    return NextResponse.json({ error: "La ressource a été retirée de la bibliothèque, mais son fichier privé doit être nettoyé." }, { status: 202 });
  }
  return NextResponse.json({ success: true });
}
