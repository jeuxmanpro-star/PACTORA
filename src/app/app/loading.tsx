import { PactoraLoader } from "@/components/motion";

export default function WorkspaceLoading() {
  return (
    <main className="workspace-shell workspace-loading" aria-busy="true" aria-live="polite">
      <section className="workspace-loading-panel">
        <div className="workspace-loading-brand">
          <span className="workspace-loading-mark" aria-hidden="true">
            <svg viewBox="0 0 48 48" fill="none">
              <path d="M12 10h17c8 0 13 4 13 11S37 32 29 32H21v8H12V23h17c2 0 4-1 4-3s-2-3-4-3H12V10Z" fill="currentColor" />
              <path d="M5 31c5-10 17-17 29-17 7 0 10 4 8 9-3 9-16 16-28 17-5 0-8-1-9-4" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
              <path d="m38 3 2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="currentColor" />
            </svg>
          </span>
          <span><strong>PACTORA</strong><small>ONE PLATFORM. EVERY OPERATION.</small></span>
        </div>
        <div className="workspace-loading-progress"><span /></div>
        <p>Préparation de votre espace de travail…</p>
        <PactoraLoader label="Préparation de votre espace de travail" size="md" />
        <div className="workspace-loading-lines" aria-hidden="true"><i /><i /><i /></div>
      </section>
    </main>
  );
}
