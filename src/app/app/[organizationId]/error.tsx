"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function OrganizationRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("PACTORA organization route error", error);
  }, [error]);

  return (
    <main className="workspace-route-error" role="alert" aria-live="assertive">
      <section className="workspace-route-error-card">
        <p className="workspace-route-error-kicker">ESPACE DE TRAVAIL · INCIDENT TEMPORAIRE</p>
        <h1>Reprenons votre travail.</h1>
        <p>Ce module n’a pas pu être affiché correctement. Réessayez ou revenez à la vue d’ensemble de votre organisation. Cette erreur ne signifie pas que vos données ont été supprimées.</p>
        <div className="workspace-route-error-actions">
          <button type="button" onClick={() => reset()}>Réessayer</button>
          <Link href="/app">Mes espaces</Link>
        </div>
        {error.digest ? <p className="workspace-route-error-reference">Référence technique : {error.digest}</p> : null}
      </section>
    </main>
  );
}
