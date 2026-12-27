import { createHash } from "node:crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Document partagé · Pactora",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function PersonalSharedDocumentPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
    return <main className="auth-shell"><section className="auth-card">
      <p className="eyebrow">PACTORA / PARTAGE SÉCURISÉ</p>
      <h1>Lien indisponible</h1>
      <p>Ce lien de partage n’est pas valide.</p>
    </section></main>;
  }

  let share: { title: string; permission: "view" | "download"; expires_at: string; remaining_accesses: number } | null = null;
  try {
    const admin = createSupabaseAdminClient();
    const tokenHash = createHash("sha256").update(token, "utf8").digest("hex");
    const { data, error } = await admin.rpc("inspect_personal_document_share", {
      p_token_hash: tokenHash,
    });
    if (!error && data && typeof data === "object") {
      share = data as { title: string; permission: "view" | "download"; expires_at: string; remaining_accesses: number };
    }
  } catch {
    // Fail closed: never expose a document if the privileged lookup is unavailable.
  }

  if (!share) {
    return <main className="auth-shell"><section className="auth-card">
      <p className="eyebrow">PACTORA / PARTAGE SÉCURISÉ</p>
      <h1>Ce lien n’est plus disponible.</h1>
      <p>Il a peut-être expiré, été révoqué ou atteint sa limite d’accès par son propriétaire.</p>
    </section></main>;
  }

  return <main className="auth-shell">
    <section className="auth-card" style={{ width: "min(960px, 100%)" }}>
      <p className="eyebrow">PACTORA / DOCUMENT PERSONNEL PARTAGÉ</p>
      <h1>{share.title}</h1>
      <p>Ce lien temporaire donne accès à une version précise du document. Il peut être révoqué à tout moment par son propriétaire.</p>
      <p>Expire le {new Date(share.expires_at).toLocaleString("fr-FR")} · {share.remaining_accesses} accès restant(s).</p>
      {share.permission === "download" ? <a className="primary-button" href={`/api/personal-share/${token}?download=1`}>Télécharger le document ↗</a> : <p>Consultation uniquement : le téléchargement direct n’est pas autorisé par ce lien.</p>}
      <iframe
        title={`Aperçu de ${share.title}`}
        src={`/api/personal-share/${token}`}
        style={{ width: "100%", minHeight: "70vh", border: "1px solid var(--border-subtle, #ddd)", borderRadius: "16px", background: "white", marginTop: "20px" }}
        referrerPolicy="no-referrer"
      />
      <p style={{ fontSize: "0.85rem", marginTop: "16px" }}>L’aperçu dépend du format de fichier et des capacités de votre navigateur. Une consultation autorisée ne peut empêcher une capture d’écran ou une copie du contenu affiché.</p>
    </section>
  </main>;
}
