import { PactoraMark } from "@/app/pactora-mark";

export default function WorkspaceLoading() {
  return (
    <main className="workspace-loading-frame" aria-busy="true" aria-label="Chargement de l’espace de travail">
      <aside className="workspace-loading-sidebar" aria-hidden="true">
        <div className="workspace-loading-brand"><PactoraMark size={34} /><strong>PACTORA</strong></div>
        <div className="workspace-loading-nav-caption" />
        {Array.from({ length: 5 }, (_, index) => (
          <div className="workspace-loading-nav-item" key={index}>
            <i /><span />
          </div>
        ))}
        <div className="workspace-loading-nav-caption workspace-loading-nav-caption--secondary" />
        {Array.from({ length: 7 }, (_, index) => (
          <div className="workspace-loading-nav-item" key={index + 5}>
            <i /><span />
          </div>
        ))}
        <div className="workspace-loading-sidebar-footer"><i /><span /></div>
      </aside>

      <div className="workspace-loading-main">
        <header className="workspace-loading-topbar" aria-hidden="true">
          <div className="workspace-loading-breadcrumb"><i /><span /></div>
          <div className="workspace-loading-top-actions"><i /><i /><i /></div>
        </header>
        <section className="workspace-loading-content" aria-hidden="true">
          <div className="workspace-loading-kicker" />
          <div className="workspace-loading-title" />
          <div className="workspace-loading-subtitle" />
          <div className="workspace-loading-action-row"><i /><i /><i /></div>
          <div className="workspace-loading-card-grid">
            {Array.from({ length: 4 }, (_, index) => (
              <div className="workspace-loading-card" key={index}>
                <i /><span /><span /><b />
              </div>
            ))}
          </div>
          <div className="workspace-loading-section-heading"><i /><span /></div>
          <div className="workspace-loading-wide-card">
            <i /><span /><span /><span />
          </div>
        </section>
      </div>
      <span className="workspace-loading-announcement" role="status">Chargement de votre espace de travail…</span>
    </main>
  );
}
