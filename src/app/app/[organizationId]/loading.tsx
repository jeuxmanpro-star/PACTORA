export default function OrganizationLoading() {
  return (
    <main className="workspace-content" aria-busy="true" aria-live="polite" aria-label="Chargement du module" style={{ width: "min(100%, 1380px)", marginInline: "auto" }}>
      <div className="workspace-intro" style={{ display: "grid", gap: 12 }}>
        <div className="pm-skeleton" style={{ width: 116, height: 9 }} />
        <div className="pm-skeleton" style={{ width: "min(62%, 440px)", height: 38 }} />
        <div className="pm-skeleton" style={{ width: "min(86%, 620px)", height: 11 }} />
      </div>
      <section className="workspace-section" style={{ display: "grid", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}><div className="pm-skeleton" style={{ width: 156, height: 14 }} /><div className="pm-skeleton" style={{ width: 112, height: 34, borderRadius: 9 }} /></div>
        <div className="workspace-route-loading-metrics" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
          {[0,1,2].map((item) => <div key={item} style={{ display: "grid", gap: 12, padding: 18, border: "1px solid var(--workspace-line)", borderRadius: 13 }}><div className="pm-skeleton" style={{ width: "54%", height: 9 }} /><div className="pm-skeleton" style={{ width: "72%", height: 25 }} /><div className="pm-skeleton" style={{ width: "44%", height: 8 }} /></div>)}
        </div>
        {[0,1,2,3].map((item) => <div key={item} style={{ display: "flex", alignItems: "center", gap: 12, paddingTop: 12, borderTop: "1px solid var(--workspace-line)" }}><div className="pm-skeleton" style={{ width: 36, height: 36, borderRadius: 10 }} /><div style={{ display: "grid", gap: 7, flex: 1 }}><div className="pm-skeleton" style={{ width: item % 2 ? "38%" : "52%", height: 10 }} /><div className="pm-skeleton" style={{ width: "76%", height: 8 }} /></div><div className="pm-skeleton" style={{ width: 76, height: 22, borderRadius: 99 }} /></div>)}
      </section>
    </main>
  );
}