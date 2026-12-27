"use client";

import Link from "next/link";

export default function OrganizationRouteError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="workspace-route-error" role="alert">
      <section className="workspace-route-error-card">
        <p className="workspace-route-error-kicker">ESPACE DE TRAVAIL · INCIDENT TEMPORAIRE</p>
        <h1>Votre espace reste intact.</h1>
        <p>Ce module n’a pas pu être affiché correctement. Vos données ne sont pas supprimées. Vous pouvez relancer le chargement ou revenir à la vue d’ensemble de votre organisation.</p>
        <div className="workspace-route-error-actions">
          <button type="button" onClick={() => reset()}>Réessayer</button>
          <Link href="/app">Mes espaces</Link>
        </div>
      </section>
    </main>
  );
}
