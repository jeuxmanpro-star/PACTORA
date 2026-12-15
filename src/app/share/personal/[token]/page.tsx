import Link from "next/link";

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

  return <main className="auth-shell">
    <section className="auth-card" style={{ width: "min(960px, 100%)" }}>
      <p className="eyebrow">PACTORA / DOCUMENT PERSONNEL PARTAGÉ</p>
      <h1>Un document vous a été partagé.</h1>
      <p>Ce lien est personnel et temporaire. Son accès peut être révoqué à tout moment par son propriétaire. Évitez de transmettre cette adresse à une autre personne.</p>
      <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", margin: "20px 0" }}>
        <a className="primary-button" href={`/api/personal-share/${token}?download=1`}>Télécharger si autorisé ↗</a>
        <Link className="quiet-button" href="/">En savoir plus sur Pactora</Link>
      </div>
      <iframe
        title="Aperçu du document partagé"
        src={`/api/personal-share/${token}`}
        style={{ width: "100%", minHeight: "70vh", border: "1px solid var(--border-subtle, #ddd)", borderRadius: "16px", background: "white" }}
        referrerPolicy="no-referrer"
      />
      <p style={{ fontSize: "0.85rem", marginTop: "16px" }}>L’aperçu dépend du format de fichier et des capacités de votre navigateur. Un lien révoqué, expiré ou limité en nombre d’accès ne peut plus être utilisé.</p>
    </section>
  </main>;
}
