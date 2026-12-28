import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt =
  "PACTORA — Votre activité en harmonie. Documents, opérations et équipes réunis dans un espace de travail.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/**
 * Branded social artwork rendered by the application itself.
 * Keep to Satori's stable flexbox and typography subset: no remote assets,
 * runtime image decoding, SVG parsing, or fabricated product metrics.
 */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        padding: "54px 58px",
        backgroundImage: "linear-gradient(118deg, #10112f 0%, #21145d 52%, #123d94 100%)",
        color: "#ffffff",
        fontFamily: "Arial, sans-serif",
      }}
    >
      <div
        style={{
          width: "55%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          paddingRight: 24,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", flexDirection: "row", alignItems: "center" }}>
            <div
              style={{
                width: 8,
                height: 48,
                display: "flex",
                borderRadius: 8,
                marginRight: 16,
                backgroundImage: "linear-gradient(180deg, #b33cff 0%, #2765f0 100%)",
              }}
            />
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 34, fontWeight: 800, letterSpacing: 3 }}>
                PACTORA
              </div>
              <div style={{ display: "flex", marginTop: 7, fontSize: 11, fontWeight: 700, letterSpacing: 1.7, color: "#c9c5ff" }}>
                ONE PLATFORM. EVERY OPERATION.
              </div>
            </div>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", maxWidth: 600 }}>
          <div style={{ display: "flex", marginBottom: 19, fontSize: 15, fontWeight: 800, letterSpacing: 2.1, color: "#c5a5ff" }}>
            VOTRE ACTIVITÉ, EN HARMONIE.
          </div>
          <div style={{ display: "flex", fontSize: 57, lineHeight: 1.08, fontWeight: 800, letterSpacing: -1.7 }}>
            Documents,
          </div>
          <div style={{ display: "flex", fontSize: 57, lineHeight: 1.08, fontWeight: 800, letterSpacing: -1.7, color: "#c7b5ff" }}>
            opérations et équipes.
          </div>
          <div style={{ display: "flex", marginTop: 22, maxWidth: 520, fontSize: 20, lineHeight: 1.45, color: "#e1e4ff" }}>
            Un espace de travail clair pour organiser et faire avancer votre organisation.
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "row", alignItems: "center", fontSize: 12, fontWeight: 700, letterSpacing: 1, color: "#d8dcff" }}>
          <div style={{ width: 28, height: 4, display: "flex", marginRight: 11, borderRadius: 4, backgroundImage: "linear-gradient(90deg, #b33cff 0%, #2765f0 100%)" }} />
          GESTION · COLLABORATION · DOCUMENTS
        </div>
      </div>
      <div
        style={{
          width: "45%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: 20,
          borderRadius: 30,
          backgroundImage: "linear-gradient(145deg, rgba(148,115,255,.28) 0%, rgba(27,94,220,.24) 100%)",
          border: "1px solid rgba(218,220,255,.3)",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", padding: 22, borderRadius: 20, backgroundColor: "#f9faff", color: "#171832", boxShadow: "0 22px 50px rgba(4,7,35,.28)" }}>
          <div style={{ display: "flex", flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 16, borderBottom: "1px solid #e7e8f4" }}>
            <div style={{ display: "flex", fontSize: 12, fontWeight: 800, letterSpacing: 1.2, color: "#45318f" }}>
              ESPACE DE TRAVAIL
            </div>
            <div style={{ display: "flex", flexDirection: "row" }}>
              <div style={{ width: 7, height: 7, marginRight: 5, borderRadius: 8, backgroundColor: "#8c6af1" }} />
              <div style={{ width: 7, height: 7, marginRight: 5, borderRadius: 8, backgroundColor: "#5c7fe9" }} />
              <div style={{ width: 7, height: 7, borderRadius: 8, backgroundColor: "#c5c9dd" }} />
            </div>
          </div>
          <div style={{ display: "flex", marginTop: 19, fontSize: 23, fontWeight: 800 }}>
            Une vue d’ensemble.
          </div>
          <div style={{ display: "flex", marginTop: 6, fontSize: 12, color: "#777b91" }}>
            Les éléments essentiels, réunis.
          </div>
          <div style={{ display: "flex", flexDirection: "row", marginTop: 21 }}>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 12, marginRight: 8, borderRadius: 12, backgroundColor: "#f0edff" }}>
              <div style={{ display: "flex", fontSize: 10, color: "#6852b5" }}>DOCUMENTS</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 17, fontWeight: 800, color: "#31215f" }}>Centralisés</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 12, marginRight: 8, borderRadius: 12, backgroundColor: "#edf2ff" }}>
              <div style={{ display: "flex", fontSize: 10, color: "#4565b5" }}>OPÉRATIONS</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 17, fontWeight: 800, color: "#203a78" }}>Structurées</div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: 12, borderRadius: 12, backgroundColor: "#f3edff" }}>
              <div style={{ display: "flex", fontSize: 10, color: "#7653b6" }}>ÉQUIPES</div>
              <div style={{ display: "flex", marginTop: 8, fontSize: 17, fontWeight: 800, color: "#43256f" }}>En lien</div>
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginTop: 22, padding: 15, borderRadius: 12, backgroundColor: "#f5f6fc" }}>
            <div style={{ display: "flex", marginBottom: 13, fontSize: 11, fontWeight: 700, color: "#444861" }}>Une plateforme, plusieurs outils.</div>
            <div style={{ display: "flex", flexDirection: "row", alignItems: "flex-end", height: 58 }}>
              <div style={{ display: "flex", width: 26, height: 21, marginRight: 10, borderRadius: 5, backgroundColor: "#c6b5ff" }} />
              <div style={{ display: "flex", width: 26, height: 35, marginRight: 10, borderRadius: 5, backgroundColor: "#9a83f4" }} />
              <div style={{ display: "flex", width: 26, height: 29, marginRight: 10, borderRadius: 5, backgroundColor: "#7b78ef" }} />
              <div style={{ display: "flex", width: 26, height: 48, marginRight: 10, borderRadius: 5, backgroundColor: "#527ce9" }} />
              <div style={{ display: "flex", width: 26, height: 42, marginRight: 10, borderRadius: 5, backgroundColor: "#3264d7" }} />
              <div style={{ display: "flex", width: 26, height: 56, borderRadius: 5, backgroundColor: "#284bb4" }} />
            </div>
          </div>
        </div>
      </div>
    </div>,
    { width: size.width, height: size.height },
  );
}
