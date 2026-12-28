import Link from "next/link";
import { PactoraMark } from "./pactora-mark";

export default function NotFound() {
  return (
    <main className="pactora-not-found">
      <section className="pactora-not-found-card">
        <Link className="pactora-not-found-brand" href="/">
          <PactoraMark size={38} />
          <span>PACTORA</span>
        </Link>
        <p className="pactora-not-found-eyebrow">ERREUR 404</p>
        <h1>Cette page a pris un autre chemin.</h1>
        <p className="pactora-not-found-copy">
          Le lien est peut-être ancien, l’adresse incorrecte ou la page a été déplacée.
          Revenez à votre espace et poursuivez votre travail.
        </p>
        <div className="pactora-not-found-actions">
          <Link href="/" className="pactora-not-found-primary">Retour à l’accueil <span aria-hidden="true">↗</span></Link>
          <Link href="/auth/sign-in" className="pactora-not-found-secondary">Se connecter</Link>
        </div>
      </section>
    </main>
  );
}
