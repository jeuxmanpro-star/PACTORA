import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WorkspaceShell } from "@/app/app/workspace-shell";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

type AtelierTool = {
  number: string;
  title: string;
  description: string;
  href: string;
  tag: string;
  accent: string;
};

function ToolCard({ tool }: { tool: AtelierTool }) {
  return (
    <Link
      href={tool.href}
      className="file-card group"
      style={{
        display: "grid",
        gap: 14,
        minHeight: 220,
        padding: 22,
        textDecoration: "none",
        color: "var(--text)",
        borderRadius: 22,
        transition: "transform .2s ease, border-color .2s ease, box-shadow .2s ease",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <span style={{ fontSize: 11, letterSpacing: ".14em", fontWeight: 800, color: "var(--muted)" }}>{tool.number}</span>
        <span style={{ padding: "6px 9px", borderRadius: 999, fontSize: 10, fontWeight: 800, color: tool.accent, background: "var(--surface-soft)" }}>{tool.tag}</span>
      </div>
      <div style={{ display: "grid", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 20, letterSpacing: "-.035em", fontWeight: 750 }}>{tool.title}</h2>
        <p style={{ margin: 0, color: "var(--muted)", fontSize: 13, lineHeight: 1.65 }}>{tool.description}</p>
      </div>
      <span style={{ alignSelf: "end", fontSize: 12, fontWeight: 800, color: "var(--text)" }}>Ouvrir l’atelier <span aria-hidden="true">↗</span></span>
    </Link>
  );
}

export default async function AtelierPage({ params }: { params: Promise<{ organizationId: string }> }) {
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
    supabase.from("organization_memberships").select("status,role")
      .eq("organization_id", organizationId).eq("user_id", auth.user.id).maybeSingle(),
  ]);

  if (!organization || membership?.status !== "active") notFound();

  const tools: AtelierTool[] = [
    {
      number: "01",
      title: "Atelier de tampons",
      description: "Composez des cachets circulaires, ovales ou rectangulaires. Ajoutez textes, ornements et images, gérez les calques, exportez en PNG/SVG et apposez le résultat sur vos PDF.",
      href: `/app/${organizationId}/stamps`,
      tag: "CACHETS · PDF",
      accent: "var(--brand-strong, var(--text))",
    },
    {
      number: "02",
      title: "Détourage intelligent",
      description: "Supprimez un arrière-plan par segmentation ou sélection de couleur. Affinez les contours avec les pinceaux, restaurez les détails et traitez plusieurs images.",
      href: `/app/${organizationId}/background-removal`,
      tag: "PNG TRANSPARENT",
      accent: "var(--success, #287653)",
    },
    {
      number: "03",
      title: "Retouche d’image",
      description: "Recadrez, faites pivoter, dessinez, ajoutez du texte et des formes, travaillez avec les masques et les calques, puis exportez votre création.",
      href: `/app/${organizationId}/image-studio`,
      tag: "ÉDITEUR GRAPHIQUE",
      accent: "var(--text)",
    },
    {
      number: "04",
      title: "Lecture OCR & extraction",
      description: "Extrayez le texte de vos documents PDF et récupérez un contenu réutilisable, notamment pour préparer des documents Word.",
      href: `/app/${organizationId}/pdf-tools/ocr`,
      tag: "OCR · PDF",
      accent: "var(--text)",
    },
    {
      number: "05",
      title: "Atelier PDF",
      description: "Retrouvez les outils de manipulation de PDF : organisation, rotation, fusion, extraction et préparation de vos documents.",
      href: `/app/${organizationId}/pdf-tools`,
      tag: "DOCUMENTS",
      accent: "var(--text)",
    },
    {
      number: "06",
      title: "Studio de signature",
      description: "Créez et exportez une signature visuelle destinée à vos documents et à vos parcours de validation.",
      href: `/app/${organizationId}/signature-studio`,
      tag: "SIGNATURE VISUELLE",
      accent: "var(--text)",
    },
    {
      number: "07",
      title: "Studio de logos",
      description: "Préparez des identités visuelles et des éléments graphiques pour vos documents et votre organisation.",
      href: `/app/${organizationId}/logo-studio`,
      tag: "IDENTITÉ VISUELLE",
      accent: "var(--text)",
    },
    {
      number: "08",
      title: "Studio QR Code",
      description: "Créez et exportez des QR codes pour partager des liens, des informations et des ressources.",
      href: `/app/${organizationId}/qr-studio`,
      tag: "QR · IDENTIFICATION",
      accent: "var(--text)",
    },
    {
      number: "09",
      title: "Studio code-barres",
      description: "Générez des codes-barres pour vos produits, références et opérations de suivi.",
      href: `/app/${organizationId}/barcode-studio`,
      tag: "EAN · CODE 128",
      accent: "var(--text)",
    },
    {
      number: "10",
      title: "Lecture de texte sur image",
      description: "Reconnaissez le texte d’une photo directement dans le navigateur, sélectionnez les lignes détectées, corrigez le résultat et exportez-le en fichier texte.",
      href: `/app/${organizationId}/image-text-reader`,
      tag: "OCR LOCAL",
      accent: "var(--text)",
    },
  ];

  const availableTools = tools.filter((tool) => tool.number !== "01" || ["owner", "admin", "manager"].includes(membership.role ?? ""));

  return (
    <WorkspaceShell organizationId={organizationId} organizationName={organization.name} active="atelier">
      <main className="workspace-content">
        <section className="workspace-intro">
          <p className="eyebrow">PACTORA · ESPACE DE CRÉATION</p>
          <h1>Atelier créatif</h1>
          <p>Un point d’entrée unique pour créer, transformer, signer visuellement et préparer vos ressources professionnelles. Choisissez un atelier : vos outils s’ouvrent dans leur espace dédié.</p>
        </section>

        <section className="workspace-section" aria-label="Outils de création">
          <div style={{ display: "flex", alignItems: "end", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <div>
              <p className="eyebrow" style={{ marginBottom: 6 }}>VOS OUTILS</p>
              <h2 style={{ margin: 0, fontSize: 22, letterSpacing: "-.035em" }}>Créer et transformer</h2>
            </div>
            <span style={{ color: "var(--muted)", fontSize: 12 }}>{availableTools.length} ateliers accessibles dans cet espace</span>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 255px), 1fr))", gap: 14 }}>
            {availableTools.map((tool) => <ToolCard key={tool.number} tool={tool} />)}
          </div>
        </section>

        <section className="workspace-section file-card" style={{ padding: 22, borderRadius: 20 }}>
          <p className="eyebrow">UN FLUX DE TRAVAIL COHÉRENT</p>
          <h2 style={{ margin: "6px 0 8px", fontSize: 20 }}>De la création au document final</h2>
          <p style={{ margin: 0, maxWidth: 760, color: "var(--muted)", fontSize: 13, lineHeight: 1.7 }}>
            Préparez un visuel dans l’atelier image, créez un cachet ou une signature, puis utilisez l’atelier PDF pour finaliser votre document. Les ateliers restent séparés pour préserver leurs outils spécialisés, mais sont maintenant accessibles depuis un même espace.
          </p>
        </section>
      </main>
    </WorkspaceShell>
  );
}
