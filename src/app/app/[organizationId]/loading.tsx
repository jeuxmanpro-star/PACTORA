export default function OrganizationDashboardLoading() {
  return (
    <main className="workspace-loading" aria-busy="true" aria-live="polite" aria-label="Chargement de votre espace de travail">
      <aside className="workspace-loading-sidebar" aria-hidden="true">
        <div className="workspace-loading-brand" />
        <div className="workspace-loading-nav">
          {Array.from({ length: 10 }, (_, index) => <span key={index} />)}
        </div>
      </aside>
      <section className="workspace-loading-main">
        <header className="workspace-loading-heading">
          <span className="workspace-loading-line workspace-loading-kicker" />
          <span className="workspace-loading-line workspace-loading-title" />
          <span className="workspace-loading-line workspace-loading-subtitle" />
        </header>
        <section className="workspace-loading-actions" aria-hidden="true">
          {Array.from({ length: 4 }, (_, index) => <article key={index}><i /><span /><small /></article>)}
        </section>
        <section className="workspace-loading-grid" aria-hidden="true">
          {Array.from({ length: 3 }, (_, index) => <article key={index}><span /><strong /><small /></article>)}
        </section>
        <section className="workspace-loading-panel" aria-hidden="true">
          <span /><span /><span /><span />
        </section>
        <p className="workspace-loading-status">Préparation de votre espace PACTORA…</p>
      </section>
    </main>
  );
}
