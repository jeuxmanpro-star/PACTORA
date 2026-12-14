export function PactoraSocialCard() {
  return (
    <div
      style={{
        width: 1200,
        height: 630,
        display: "flex",
        position: "relative",
        overflow: "hidden",
        backgroundColor: "#F6F4EF",
        color: "#20211F",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div style={{ position: "absolute", right: -180, top: -220, width: 820, height: 820, borderRadius: 410, backgroundColor: "#E7E3DA", opacity: 0.82 }} />
      <div style={{ position: "absolute", right: -90, top: -120, width: 650, height: 650, borderRadius: 325, border: "2px solid #C8C0B1", opacity: 0.8 }} />
      <div style={{ position: "absolute", right: -125, top: 70, width: 770, height: 500, borderRadius: 260, backgroundColor: "#758579", opacity: 0.96, transform: "rotate(-18deg)" }} />
      <div style={{ position: "absolute", right: -110, top: 195, width: 800, height: 180, borderRadius: 100, backgroundColor: "#5539C8", transform: "rotate(-16deg)", opacity: 0.92 }} />
      <div style={{ position: "absolute", right: -80, top: 400, width: 820, height: 210, borderRadius: 120, backgroundColor: "#A66E58", transform: "rotate(-16deg)", opacity: 0.94 }} />
      <div style={{ position: "absolute", right: 100, top: 110, width: 370, height: 420, display: "flex", flexDirection: "column", padding: "38px 34px", backgroundColor: "#FFFEFC", border: "1px solid #E7E3DA", borderRadius: 18, transform: "rotate(7deg)", boxShadow: "0 24px 60px rgba(32,33,31,0.14)" }}>
        <div style={{ width: 68, height: 68, borderRadius: 12, backgroundColor: "#F1EEE8", marginBottom: 26 }} />
        <div style={{ width: 230, height: 13, borderRadius: 8, backgroundColor: "#D8D2C7", marginBottom: 13 }} />
        <div style={{ width: 275, height: 9, borderRadius: 6, backgroundColor: "#E7E3DA", marginBottom: 9 }} />
        <div style={{ width: 245, height: 9, borderRadius: 6, backgroundColor: "#E7E3DA", marginBottom: 9 }} />
        <div style={{ width: 270, height: 9, borderRadius: 6, backgroundColor: "#E7E3DA", marginBottom: 38 }} />
        <div style={{ width: 295, height: 1, backgroundColor: "#E7E3DA", marginBottom: 24 }} />
        <div style={{ width: 240, height: 9, borderRadius: 6, backgroundColor: "#D8D2C7", marginBottom: 10 }} />
        <div style={{ width: 260, height: 9, borderRadius: 6, backgroundColor: "#E7E3DA", marginBottom: 10 }} />
        <div style={{ width: 210, height: 9, borderRadius: 6, backgroundColor: "#E7E3DA" }} />
      </div>
      <div style={{ position: "absolute", left: 72, top: 92, width: 620, height: 446, display: "flex", flexDirection: "column", padding: "42px 42px", borderRadius: 26, backgroundColor: "rgba(255,253,248,0.72)", border: "1px solid rgba(255,255,255,0.78)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <svg width="112" height="112" viewBox="0 0 96 96" fill="none">
            <path d="M18 20H53C70 20 81 29 81 43C81 57 70 66 53 66H38V83H18V46H52C58 46 61 44 61 40C61 36 58 34 52 34H18V20Z" fill="#5539C8" />
            <path d="M8 62C17 42 42 27 68 25C87 24 94 34 89 48C83 64 57 79 31 82C18 84 8 81 5 75" stroke="#15213F" strokeWidth="5" strokeLinecap="round" />
            <path d="M78 5L81 14L90 17L81 20L78 29L75 20L66 17L75 14L78 5Z" fill="#6C4AD0" />
          </svg>
          <div style={{ display: "flex", fontSize: 54, fontWeight: 800, letterSpacing: 2, color: "#20211F" }}>PACTORA</div>
        </div>
        <div style={{ width: 92, height: 6, borderRadius: 4, backgroundColor: "#5539C8", marginTop: 24, marginBottom: 28 }} />
        <div style={{ display: "flex", flexDirection: "column", fontSize: 31, lineHeight: 1.35, fontWeight: 800, letterSpacing: 0.2, color: "#20211F" }}>
          <div>ONE PLATFORM.</div>
          <div>EVERY OPERATION.</div>
        </div>
        <div style={{ display: "flex", marginTop: 34, fontSize: 17, color: "#5D5E58", letterSpacing: 0.3 }}>
          Documents · Opérations · Engagements
        </div>
        <div style={{ display: "flex", marginTop: 24, fontSize: 11, fontWeight: 700, color: "#777970", letterSpacing: 1.7 }}>
          PACTORA / WORKSPACE PLATFORM
        </div>
      </div>
      <div style={{ position: "absolute", left: 0, bottom: 36, width: 500, height: 2, backgroundColor: "#A66E58", opacity: 0.7 }} />
    </div>
  );
}
