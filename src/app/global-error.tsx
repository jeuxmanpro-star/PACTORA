"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("PACTORA global application error", error);
  }, [error]);

  return (
    <html lang="fr">
      <body>
        <main className="pactora-global-error" role="alert" aria-live="assertive">
          <section className="pactora-global-error-card">
            <div className="pactora-global-error-brand">
              <span className="pactora-global-error-mark" aria-hidden="true">P</span>
              PACTORA
            </div>
            <p className="pactora-global-error-kicker">INCIDENT INATTENDU</p>
            <h1>Un instant. On reprend.</h1>
            <p>
              Une erreur empêche cet écran de s’afficher correctement. Réessayez ou retournez à l’accueil.
              Cette erreur ne signifie pas que vos données enregistrées ont été supprimées.
            </p>
            <div className="pactora-global-error-actions">
              <button type="button" onClick={reset}>Réessayer</button>
              <Link href="/">Retour à l’accueil</Link>
            </div>
            {error.digest ? <p>Référence technique : {error.digest}</p> : null}
          </section>
        </main>
      </body>
    </html>
  );
}
