import { ImageResponse } from "next/og";

export const runtime = "edge";
export const alt =
  "PACTORA — Documents, opérations et équipes réunis dans un espace de travail clair.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Public share artwork follows the product identity: neutral surfaces,
 * graphite typography and restrained violet/blue accents. The preview is
 * illustrative and deliberately contains no fabricated business metrics.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        alignItems: "center",
        padding: "58px 64px",
        backgroundColor: "#F7F8FC",
        color: "#111B38",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div
        style={{
          width: "52%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          paddingRight: 36,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
            <div style={{ display: "flex", width: 7, height: 42, marginRight: 15, borderRadius: 8, backgroundColor: "#4722D9" }} />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 31, fontWeight: 800, letterSpacing: 3 }}>PACTORA</div>
              <div style={{ display: "flex", marginTop: 5, fontSize: 10, fontWeight: 700, letterSpacing: 1.8, color: "#68728A" }}>
                ONE PLATFORM. EVERY OPERATION.
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", maxWidth: 580 }}>
          <div style={{ display: "flex", marginBottom: 18, fontSize: 13, fontWeight: 800, letterSpacing: 2, color: "#4722D9" }}>
            VOTRE ACTIVITÉ, EN HARMONIE.
          </div>
          <div style={{ display: "flex", fontSize: 55, lineHeight: 1.08, fontWeight: 800, letterSpacing: -2.1 }}>
            Tout votre travail.
          </div>
          <div style={{ display: "flex", fontSize: 55, lineHeight: 1.08, fontWeight: 800, letterSpacing: -2.1 }}>
            Un seul espace.
          </div>
          <div style={{ display: "flex", marginTop: 20, maxWidth: 500, fontSize: 19, lineHeight: 1.5, color: "#68728A" }}>
            Documents, opérations et équipes réunis dans un espace de travail clair.
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "row", alignItems: "center", fontSize: 11, fontWeight: 700, letterSpacing: 1, color: "#68728A" }}>
          <div style={{ display: "flex", width: 26, height: 3, marginRight: 10, borderRadius: 4, backgroundColor: "#174FDC" }} />
          GESTION · DOCUMENTS · COLLABORATION
        </div>
      </div>

      <div
        style={{
          width: "48%",
          height: "88%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 19,
          border: "1px solid #E5E8F1",
          borderRadius: 27,
          backgroundColor: "#FFFFFF",
          boxShadow: "0 24px 70px rgba(17,27,56,.08)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", padding: 22, border: "1px solid #E9EBF2", borderRadius: 18, backgroundColor: "#FFFFFF" }}>
          <div style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 15, borderBottom: "1px solid #E9EBF2" }}>
            <div style={{ display: "flex", fontSize: 11, fontWeight: 800, letterSpacing: 1.4, color: "#68728A" }}>ESPACE DE TRAVAIL</div>
            <div style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
              <div style={{ display: "flex", width: 7, height: 7, marginRight: 5, borderRadius: 8, backgroundColor: "#4722D9" }} />
              <div style={{ display: "flex", width: 7, height: 7, marginRight: 5, borderRadius: 8, backgroundColor: "#174FDC" }} />
              <div style={{ display: "flex", width: 7, height: 7, borderRadius: 8, backgroundColor: "#D7DBE7" }} />
            </div>
          </div>
          <div style={{ display: "flex", marginTop: 20, fontSize: 22, fontWeight: 800 }}>Vos pôles, en un regard.</div>
          <div style={{ display: "flex", marginTop: 6, fontSize: 12, color: "#7A8294" }}>Une interface organisée autour de votre activité.</div>

          <div style={{ display: "flex", flexDirection: "row", marginTop: 22 }}>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 12, marginRight: 8, border: "1px solid #E9E7F7", borderRadius: 11, backgroundColor: "#F8F7FF" }}>
              <div style={{ display: "flex", fontSize: 10, fontWeight: 700, color: "#4722D9" }}>DOCUMENTS</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 14, fontWeight: 800 }}>Devis & factures</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 12, marginRight: 8, border: "1px solid #E3EAF8", borderRadius: 11, backgroundColor: "#F6F9FF" }}>
              <div style={{ display: "flex", fontSize: 10, fontWeight: 700, color: "#174FDC" }}>FINANCES</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 14, fontWeight: 800 }}>Suivi & flux</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 12, border: "1px solid #E9EBF2", borderRadius: 11, backgroundColor: "#FAFAFC" }}>
              <div style={{ display: "flex", fontSize: 10, fontWeight: 700, color: "#68728A" }}>ÉQUIPES</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 14, fontWeight: 800 }}>Accès & tâches</div>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", marginTop: 21, padding: 15, border: "1px solid #E9EBF2", borderRadius: 11, backgroundColor: "#FBFCFE" }}>
            <div style={{ display: "flex", marginBottom: 13, fontSize: 11, fontWeight: 700, color: "#414B61" }}>Une vue structurée de votre activité.</div>
            <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-end", height: 58 }}>
              <div style={{ display: "flex", width: 24, height: 21, marginRight: 10, borderRadius: 4, backgroundColor: "#D8D1F8" }} />
              <div style={{ display: "flex", width: 24, height: 34, marginRight: 10, borderRadius: 4, backgroundColor: "#B6A7F0" }} />
              <div style={{ display: "flex", width: 24, height: 28, marginRight: 10, borderRadius: 4, backgroundColor: "#9581E8" }} />
              <div style={{ display: "flex", width: 24, height: 45, marginRight: 10, borderRadius: 4, backgroundColor: "#6D69DF" }} />
              <div style={{ display: "flex", width: 24, height: 38, marginRight: 10, borderRadius: 4, backgroundColor: "#4776DF" }} />
              <div style={{ display: "flex", width: 24, height: 55, borderRadius: 4, backgroundColor: "#174FDC" }} />
            </div>
          </div>
        </div>
      </div>
    </div>,
    { width: size.width, height: size.height },
  );
}
