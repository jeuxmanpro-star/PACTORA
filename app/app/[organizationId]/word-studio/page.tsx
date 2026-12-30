import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { WordStudioLoader } from "./word-studio-loader";

export const dynamic = "force-dynamic";

export default async function WordStudioPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { organizationId } = await params;
  const query = await searchParams;
  let supabase;
  try {
    supabase = await createSupabaseServerClient();
  } catch {
    redirect("/auth/sign-in");
  }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");

  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase
      .from("organization_memberships")
      .select("status,role")
      .eq("organization_id", organizationId)
      .eq("user_id", auth.user.id)
      .maybeSingle(),
  ]);

  if (!organization || membership?.status !== "active") notFound();

  let initialVersion: { documentId: string; versionId: string; filename: string } | null = null;
  let historicalVersion = false;
  if (query.documentId || query.versionId) {
    const ids = z.object({ documentId: z.string().uuid(), versionId: z.string().uuid() })
      .safeParse({ documentId: query.documentId, versionId: query.versionId });
    if (!ids.success) notFound();
    const [{ data: document }, { data: version }, { data: latestVersion }] = await Promise.all([
      supabase.from("documents").select("id,status,archived_at")
        .eq("id", ids.data.documentId).eq("organization_id", organizationId).maybeSingle(),
      supabase.from("document_versions").select("id,original_filename,mime_type")
        .eq("id", ids.data.versionId).eq("document_id", ids.data.documentId)
        .eq("organization_id", organizationId).maybeSingle(),
      supabase.from("document_versions").select("id,mime_type")
        .eq("document_id", ids.data.documentId).eq("organization_id", organizationId)
        .order("version_number", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!document || document.status !== "active" || document.archived_at ||
        !version || version.mime_type !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
        !version.original_filename.toLowerCase().endsWith(".docx")) notFound();
    initialVersion = { documentId: ids.data.documentId, versionId: ids.data.versionId, filename: version.original_filename };
    historicalVersion = latestVersion?.id !== version.id;
  }

  return (
    <WorkspaceShell
      organizationId={organizationId}
      organizationName={organization.name}
      active="files"
      canManageFinance={["owner", "admin", "manager"].includes(membership.role)}
    >
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · BUREAUTIQUE</p>
          <h1>Studio Word</h1>
          <p>
            Ouvrez, modifiez et exportez des documents Word paginés dans votre espace de travail.
          </p>
        </section>
        <WordStudioLoader organizationId={organizationId} initialVersion={initialVersion} canEdit={membership.role !== "viewer" && !historicalVersion} historicalVersion={historicalVersion} />
      </main>
    </WorkspaceShell>
  );
}
