import Link from "next/link";
import { notFound } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CreateSignatureEnvelopeForm } from "./create-signature-envelope-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pactora Sign | PACTORA", robots: { index: false, follow: false } };

export default async function OrganizationSignPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(organizationId)) notFound();
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) notFound();
  const { data: membership } = await supabase.from("organization_memberships")
    .select("role,status").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle();
  if (membership?.status !== "active" || !["owner", "admin", "manager"].includes(membership.role)) notFound();
  return (
    <main className="workspace-page">
      <header className="workspace-page-header"><p className="eyebrow">PACTORA SIGN</p><h1>Circuits de signature</h1><p>Préparez un circuit rattaché à une version documentaire précise et partagez les liens individuels.</p></header>
      <section className="workspace-panel"><h2>Nouveau circuit</h2><CreateSignatureEnvelopeForm organizationId={organizationId} /></section>
      <p className="auth-copy">Les invitations sont actuellement à transmettre manuellement. L’envoi d’e-mails automatisé et le PDF final probant feront l’objet d’un chantier distinct.</p>
      <Link href={`/app/${organizationId}/files`}>Retour au coffre documentaire</Link>
    </main>
  );
}
