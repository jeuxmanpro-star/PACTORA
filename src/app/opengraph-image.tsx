import { ImageResponse } from "next/og";

export const alt =
  "PACTORA — One platform. Every operation. Documents, facturation, trésorerie et collaboration.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Brand-consistent share card, generated at build time without external assets. */
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "66px 78px",
          color: "#172033",
          background: "linear-gradient(135deg, #fbfbfa 0%, #f1f3fa 58%, #e9eaf7 100%)",
          fontFamily: "Arial, sans-serif",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ position: "absolute", right: -120, top: -190, width: 620, height: 620, borderRadius: 310, background: "linear-gradient(135deg, rgba(171,43,251,.18), rgba(8,28,113,.08))", display: "flex" }} />
        <div style={{ position: "absolute", right: 120, bottom: -270, width: 520, height: 520, borderRadius: 260, border: "2px solid rgba(83,57,200,.12)", display: "flex" }} />
        <div style={{ display: "flex", alignItems: "center", gap: 18, position: "relative" }}>
          <div style={{ width: 58, height: 58, borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 34, fontWeight: 800, background: "linear-gradient(145deg, #a92df5, #1932b5)" }}>P</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 29, fontWeight: 800, letterSpacing: 3 }}>PACTORA</div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 2.4, color: "#69738b" }}>ONE PLATFORM. EVERY OPERATION.</div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22, maxWidth: 850, position: "relative" }}>
          <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: 3, color: "#5947bd" }}>VOTRE ACTIVITÉ, EN HARMONIE.</div>
          <div style={{ fontSize: 62, lineHeight: 1.08, fontWeight: 800, letterSpacing: -2 }}>Documents, opérations<br />et équipes réunis.</div>
          <div style={{ fontSize: 24, lineHeight: 1.4, color: "#59647b" }}>Un espace de travail sécurisé pour organiser<br />les activités de votre organisation.</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", position: "relative", borderTop: "1px solid rgba(54,65,96,.16)", paddingTop: 22 }}>
          <div style={{ fontSize: 17, color: "#58637a" }}>Gestion · Collaboration · Documents</div>
          <div style={{ fontSize: 17, fontWeight: 700, color: "#5947bd" }}>PACTORA</div>
        </div>
      </div>
    ),
    { ...size },
  );
}
