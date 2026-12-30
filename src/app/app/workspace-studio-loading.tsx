import { PactoraMark } from "@/app/pactora-mark";

export function WorkspaceStudioLoading({ title, description }: { title: string; description: string }) {
  return (
    <section className="workspace-section" aria-busy="true" aria-live="polite" aria-label={title}
      style={{ display: "grid", gap: 14, minHeight: 320 }}>
      <div className="workspace-studio-loading-brand">
        <PactoraMark size={22} animated />
        <span>PACTORA</span>
      </div>
      <div className="pm-skeleton" style={{ width: 176, height: 12 }} />
      <div className="pm-skeleton" style={{ width: "min(68%, 460px)", height: 28 }} />
      <div className="pm-skeleton" style={{ width: "100%", minHeight: 220, borderRadius: 14 }} />
      <p role="status" style={{ margin: 0, color: "var(--workspace-muted)", fontSize: 12 }}>{description}</p>
    </section>
  );
}
