import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { WordStudio } from "./word-studio";

export const dynamic = "force-dynamic";

export default async function WordStudioPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const { organizationId } = await params;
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
        <WordStudio organizationId={organizationId} />
      </main>
    </WorkspaceShell>
  );
}
