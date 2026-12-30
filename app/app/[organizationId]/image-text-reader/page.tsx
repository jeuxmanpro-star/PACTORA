import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ImageTextReader } from "./image-text-reader";

export const dynamic = "force-dynamic";

export default async function ImageTextReaderPage({ params }: { params: Promise<{ organizationId: string }> }) {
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
    supabase.from("organizations").select("id,name,currency_code,timezone").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);

  if (!organization || membership?.status !== "active") notFound();
  const [{ data: suppliers }, todayParts] = await Promise.all([
    supabase.from("business_contacts").select("id,display_name")
      .eq("organization_id", organizationId).in("kind", ["supplier", "both"])
      .is("archived_at", null).order("display_name"),
    Promise.resolve(new Intl.DateTimeFormat("en-CA", {
      timeZone: organization.timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date())),
  ]);
  const today = (todayParts.find((part) => part.type === "year")?.value ?? "") + "-"
    + (todayParts.find((part) => part.type === "month")?.value ?? "") + "-"
    + (todayParts.find((part) => part.type === "day")?.value ?? "");

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="imageText">
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · RECONNAISSANCE LOCALE</p>
          <h1>Lecture de texte sur image</h1>
          <p>Extrayez le texte d’une photo ou d’une capture, sélectionnez les lignes détectées, corrigez le résultat et exportez-le. Le traitement s’effectue dans votre navigateur.</p>
        </section>
        {membership.role === "viewer"
          ? <p className="team-governance-note">Votre rôle autorise la consultation, mais pas l’utilisation des outils de création.</p>
          : <ImageTextReader organizationId={organizationId} currency={organization.currency_code} today={today} suppliers={suppliers ?? []} />}
      </main>
    </WorkspaceShell>
  );
}
