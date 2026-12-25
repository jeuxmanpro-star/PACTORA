import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PACT_FORMAT_MIME } from "@/lib/pact-format";
import { PactFormatStudio } from "./pact-format-studio";

export const dynamic = "force-dynamic";

export default async function PactFormatPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/auth/sign-in");
  const { data: membership } = await supabase.from("organization_memberships").select("role,status")
    .eq("organization_id", organizationId).eq("user_id", user.id).maybeSingle();
  if (membership?.status !== "active") notFound();
  const { data: organization } = await supabase.from("organizations").select("name")
    .eq("id", organizationId).maybeSingle();
  if (!organization) notFound();

  const { data: versions } = await supabase.from("document_versions").select("document_id,version_number")
    .eq("organization_id", organizationId).eq("mime_type", PACT_FORMAT_MIME)
    .order("version_number", { ascending: false }).limit(500);
  const documentIds = [...new Set((versions ?? []).map((version) => version.document_id))];
  const { data: documents } = documentIds.length
    ? await supabase.from("documents").select("id,title,document_type")
      .eq("organization_id", organizationId).is("archived_at", null).in("id", documentIds)
    : { data: [] };
  const pactDocuments = (documents ?? []).map((document) => ({
    id: document.id,
    title: document.title,
    kind: document.document_type,
  })).sort((a, b) => a.title.localeCompare(b.title, "fr"));

  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="pactFormat">
    <main className="workspace-content pact-format-page">
      <section className="workspace-intro">
        <p className="eyebrow">PACTORA · TECHNOLOGIE DOCUMENTAIRE</p>
        <h1>Le format .PACT</h1>
        <p>Le format natif de PACTORA : modifiable, transportable, archivable et vérifiable.</p>
      </section>
      <PactFormatStudio organizationId={organizationId} pactDocuments={pactDocuments} />
    </main>
  </WorkspaceShell>;
}
