export default function Loading() {
  return (
    <main aria-busy="true" aria-live="polite" aria-label="Chargement de PACTORA" style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: 24, background: "var(--workspace-bg, #f7f7f4)", color: "var(--workspace-ink, #20221f)" }}>
      <section style={{ width: "min(100%, 760px)", display: "grid", gap: 22 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 12, background: "var(--workspace-ink, #20221f)", color: "#fff", fontWeight: 800 }}>P</span>
          <strong style={{ fontSize: 13, letterSpacing: ".14em" }}>PACTORA</strong>
          <span style={{ marginLeft: "auto", color: "var(--workspace-muted, #777)", fontSize: 12 }}>Préparation de votre espace…</span>
        </div>
        <div style={{ display: "grid", gap: 14, padding: "clamp(20px, 4vw, 34px)", border: "1px solid var(--workspace-line, #e7e7e2)", borderRadius: 20, background: "var(--workspace-panel, #fff)" }}>
          <div className="pm-skeleton" style={{ width: 112, height: 10 }} />
          <div className="pm-skeleton" style={{ width: "min(72%, 420px)", height: 34 }} />
          <div className="pm-skeleton" style={{ width: "min(90%, 560px)", height: 12, marginBottom: 8 }} />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
            {[0,1,2].map((item) => <div key={item} style={{ display: "grid", gap: 12, padding: 16, border: "1px solid var(--workspace-line, #e7e7e2)", borderRadius: 13 }}><div className="pm-skeleton" style={{ width: "58%", height: 9 }} /><div className="pm-skeleton" style={{ width: "76%", height: 25 }} /><div className="pm-skeleton" style={{ width: "42%", height: 8 }} /></div>)}
          </div>
          {[0,1,2,3].map((item) => <div key={item} style={{ display: "flex", alignItems: "center", gap: 12, paddingTop: 12, borderTop: "1px solid var(--workspace-line, #e7e7e2)" }}><div className="pm-skeleton" style={{ width: 34, height: 34, borderRadius: 10 }} /><div style={{ display: "grid", gap: 7, flex: 1 }}><div className="pm-skeleton" style={{ width: item % 2 ? "42%" : "58%", height: 10 }} /><div className="pm-skeleton" style={{ width: "78%", height: 8 }} /></div><div className="pm-skeleton" style={{ width: 64, height: 20, borderRadius: 99 }} /></div>)}
        </div>
        <p style={{ margin: 0, textAlign: "center", color: "var(--workspace-muted, #777)", fontSize: 11 }}>Vos informations restent privées pendant le chargement.</p>
      </section>
    </main>
  );
}