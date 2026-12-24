import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const tools = [
  { href: "editor", title: "Éditeur PDF", description: "Sélectionner, copier, surligner, souligner et barrer du texte directement dans le PDF.", tag: "Éditer" },
  { href: "organize", title: "Organiser les pages", description: "Réordonner les pages, supprimer celles qui sont inutiles et prévisualiser le résultat.", tag: "Pages" },
  { href: "merge", title: "Fusionner des PDF", description: "Assembler plusieurs fichiers PDF en un document unique.", tag: "Assembler" },
  { href: "extract", title: "Extraire des pages", description: "Créer un nouveau PDF à partir d’une sélection de pages.", tag: "Extraire" },
  { href: "rotate", title: "Pivoter les pages", description: "Corriger l’orientation de pages sélectionnées.", tag: "Orientation" },
  { href: "decorate", title: "Filigrane et pagination", description: "Ajouter un filigrane et numéroter les pages.", tag: "Mise en page" },
  { href: "ocr", title: "Reconnaissance OCR", description: "Convertir les pages numérisées en texte français et anglais.", tag: "Reconnaissance" },
  { href: "text-edit", title: "Remplacer du texte", description: "Modifier une ligne existante avec un masquage visuel et un texte de remplacement.", tag: "Texte" },
];

export default async function PdfToolsPage({ params }: { params: Promise<{ organizationId: string }> }) {
  const { organizationId } = await params;
  let supabase;
  try { supabase = await createSupabaseServerClient(); } catch { redirect("/auth/sign-in"); }
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/auth/sign-in");
  const [{ data: organization }, { data: membership }] = await Promise.all([
    supabase.from("organizations").select("id,name").eq("id", organizationId).maybeSingle(),
    supabase.from("organization_memberships").select("status,role").eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if (!organization || membership?.status !== "active") notFound();
  return <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="pdf" canManageFinance={["owner","admin","manager"].includes(membership.role)}>
    <main className="workspace-content">
      <section className="workspace-intro"><p className="eyebrow">PACTORA · DOCUMENTS</p><h1>Atelier PDF</h1><p>Un espace unique pour organiser, assembler, extraire, décorer et reconnaître le contenu de vos PDF.</p></section>
      <section className="workspace-section">
        <div className="workspace-section-heading"><div><p className="eyebrow">BOÎTE À OUTILS</p><h2>Outils disponibles</h2></div></div>
        <div className="grid gap-3 md:grid-cols-2">
          {tools.map((tool) => <Link key={tool.href} href={`/app/${organizationId}/pdf-tools/${tool.href}`} className="file-card block transition hover:-translate-y-0.5">
            <div className="flex items-center justify-between gap-3"><span className="eyebrow">{tool.tag}</span><span aria-hidden="true">↗</span></div>
            <h3 className="mt-2 font-semibold">{tool.title}</h3><p className="mt-1 text-sm">{tool.description}</p>
          </Link>)}
        </div>
      </section>
    </main>
  </WorkspaceShell>;
}
