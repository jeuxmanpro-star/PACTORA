import { PactoraMark } from "./pactora-mark";

export default function Loading() {
  return (
    <main className="pactora-loading" aria-busy="true" aria-live="polite" aria-label="Chargement de PACTORA">
      <section className="pactora-loading-inner">
        <header className="pactora-loading-header">
          <PactoraMark size={38} animated />
          <strong>PACTORA</strong>
          <span role="status" aria-atomic="true">Préparation de votre espace…</span>
        </header>
        <div className="pactora-loading-panel" aria-hidden="true">
          <div className="pm-skeleton pactora-skeleton-kicker" />
          <div className="pm-skeleton pactora-skeleton-title" />
          <div className="pm-skeleton pactora-skeleton-copy" />
          <div className="pactora-loading-metrics">
            {[0, 1, 2].map((item) => (
              <div className="pactora-loading-metric" key={item}>
                <div className="pm-skeleton" />
                <div className="pm-skeleton" />
                <div className="pm-skeleton" />
              </div>
            ))}
          </div>
          {[0, 1, 2, 3].map((item) => (
            <div className="pactora-loading-row" key={item}>
              <div className="pm-skeleton pactora-loading-avatar" />
              <div className="pactora-loading-row-copy">
                <div className="pm-skeleton" />
                <div className="pm-skeleton" />
              </div>
              <div className="pm-skeleton pactora-loading-pill" />
            </div>
          ))}
        </div>
        <p className="pactora-loading-note">Vos informations restent privées pendant le chargement.</p>
      </section>
    </main>
  );
}
