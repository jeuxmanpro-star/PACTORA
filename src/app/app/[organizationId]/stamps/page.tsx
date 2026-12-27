import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { StampStudio } from "./stamp-studio";
import { parseStampDesign } from "@/lib/stamp-design";

export const dynamic = "force-dynamic";

export default async function StampsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId)
    .eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();

  const { data: organization, error } = await supabase.from("organizations")
    .select("id,name").eq("id", organizationId).maybeSingle();
  if (error || !organization) notFound();

  const [{ data: assets }, { data: documents }, { data: pdfVersions }] = await Promise.all([
    supabase.from("stamp_assets").select("id,name,storage_path,mime_type,created_at,design_json")
      .eq("organization_id", organizationId).is("archived_at", null)
      .order("created_at", { ascending: false }).limit(50),
    supabase.from("documents").select("id,title")
      .eq("organization_id", organizationId).eq("status", "active")
      .is("archived_at", null).order("updated_at", { ascending: false }).limit(100),
    supabase.from("document_versions").select("id,document_id,version_number,original_filename")
      .eq("organization_id", organizationId).eq("mime_type", "application/pdf")
      .order("version_number", { ascending: false }).limit(300),
  ]);
  const stamps = await Promise.all((assets ?? []).map(async (asset) => {
    const { data } = await supabase.storage.from("pactora-private-stamps").createSignedUrl(asset.storage_path, 300);
    const parsedDesign = asset.design_json ? parseStampDesign(JSON.stringify({ design: asset.design_json })) : null;
    return data?.signedUrl ? { id: asset.id, name: asset.name, url: data.signedUrl, mimeType: asset.mime_type, createdAt: asset.created_at, design: parsedDesign?.ok ? parsedDesign.design : null } : null;
  }));
  const latestPdfByDocument = new Map<string, { versionId: string; versionNumber: number; filename: string }>();
  for (const version of pdfVersions ?? []) {
    if (!latestPdfByDocument.has(version.document_id)) {
      latestPdfByDocument.set(version.document_id, {
        versionId: version.id, versionNumber: version.version_number, filename: version.original_filename,
      });
    }
  }
  const pdfDocuments = (documents ?? []).flatMap((document) => {
    const latest = latestPdfByDocument.get(document.id);
    return latest ? [{ id: document.id, title: document.title, ...latest }] : [];
  });

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="stamps" canManageFinance>
    <main className="workspace-content stamp-studio-page">
      <section className="workspace-intro">
        <p className="eyebrow">IDENTITÉ DOCUMENTAIRE / ATELIER DE CRÉATION</p>
        <h1>Stamp Studio</h1>
        <p>Créez un cachet visuel cohérent avec votre organisation, puis exportez-le pour vos documents.</p>
      </section>
      <StampStudio organizationId={organizationId} organizationName={organization.name} savedStamps={stamps.filter((item): item is NonNullable<typeof item> => item !== null)} pdfDocuments={pdfDocuments} />
    </main>
  </WorkspaceShell>;
}
