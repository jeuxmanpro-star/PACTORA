import { PactoraMark } from "../pactora-mark";

export default function WorkspaceLoading() {
  return (
    <main className="workspace-shell workspace-loading" aria-busy="true" aria-live="polite">
      <section className="workspace-loading-panel">
        <div className="workspace-loading-brand">
          <span className="workspace-loading-mark" aria-hidden="true">
            <PactoraMark size={48} animated />
          </span>
          <span><strong>PACTORA</strong><small>ONE PLATFORM. EVERY OPERATION.</small></span>
        </div>
        <div className="workspace-loading-progress"><span /></div>
        <p>Préparation de votre espace de travail…</p>
        <div className="workspace-loading-lines" aria-hidden="true"><i /><i /><i /></div>
      </section>
    </main>
  );
}
