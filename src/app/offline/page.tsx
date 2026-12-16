import Link from "next/link";
import styles from "./offline.module.css";

export const dynamic = "force-static";

export const metadata = {
  title: "Connexion indisponible",
  description: "PACTORA vous aide à reprendre dès que la connexion revient.",
  robots: { index: false, follow: false },
};

export default function OfflinePage() {
  return (
    <main className={styles.shell}>
      <section className={styles.card} aria-labelledby="offline-title">
        <div className={styles.mark} aria-hidden="true">P</div>
        <p className={styles.eyebrow}>PACTORA · MODE HORS LIGNE</p>
        <h1 id="offline-title">La connexion est interrompue.</h1>
        <p className={styles.copy}>
          Cette page ne contient aucune donnée de votre espace. Vos documents,
          paiements et opérations privées ne sont pas enregistrés hors ligne.
          Reconnectez-vous pour reprendre votre travail en toute sécurité.
        </p>
        <div className={styles.actions}>
          <button className={styles.retry} type="button" onClick={() => window.location.reload()}>
            Réessayer
          </button>
          <Link className={styles.home} href="/">Retour à l’accueil</Link>
        </div>
        <p className={styles.note}>Aucune opération n’a été envoyée ni mise en attente.</p>
      </section>
    </main>
  );
}
