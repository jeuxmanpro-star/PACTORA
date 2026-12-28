import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "PACTORA — One platform. Every operation. Documents, facturation, trésorerie et collaboration.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Social preview built with the conservative Satori flexbox subset. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "58px 72px",
        backgroundColor: "#f8f9fc",
        color: "#151b32",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
        <div
          style={{
            width: 10,
            height: 54,
            display: "flex",
            backgroundColor: "#5932ce",
            borderRadius: 8,
            marginRight: 20,
          }}
        />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 800, letterSpacing: 3 }}>
            PACTORA
          </div>
          <div style={{ display: "flex", fontSize: 12, fontWeight: 700, letterSpacing: 2, color: "#59627a" }}>
            ONE PLATFORM. EVERY OPERATION.
          </div>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", maxWidth: 850 }}>
        <div style={{ display: "flex", fontSize: 17, fontWeight: 800, letterSpacing: 2, color: "#5932ce", marginBottom: 20 }}>
          VOTRE ACTIVITÉ, EN HARMONIE.
        </div>
        <div style={{ display: "flex", fontSize: 58, lineHeight: 1.12, fontWeight: 800, letterSpacing: -1.5 }}>
          Documents, opérations
        </div>
        <div style={{ display: "flex", fontSize: 58, lineHeight: 1.12, fontWeight: 800, letterSpacing: -1.5 }}>
          et équipes réunis.
        </div>
        <div style={{ display: "flex", fontSize: 22, lineHeight: 1.4, color: "#59627a", marginTop: 22 }}>
          Un espace de travail sécurisé pour faire avancer votre organisation.
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "row", alignItems: "center", fontSize: 14, fontWeight: 700, letterSpacing: 1.1, color: "#303b5d" }}>
        <div style={{ width: 30, height: 4, display: "flex", backgroundColor: "#5932ce", borderRadius: 3, marginRight: 12 }} />
        GESTION · COLLABORATION · DOCUMENTS
      </div>
    </div>,
    { width: size.width, height: size.height },
  );
}
