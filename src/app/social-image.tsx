import { ImageResponse } from "next/og";

export const PACTORA_SOCIAL_IMAGE_SIZE = { width: 1200, height: 630 } as const;
export const PACTORA_SOCIAL_IMAGE_ALT = "PACTORA — One platform. Every operation.";

export function createPactoraSocialImage() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          position: "relative",
          width: "100%",
          height: "100%",
          overflow: "hidden",
          padding: 68,
          backgroundColor: "#F6F4EF",
          color: "#20211F",
          fontFamily: "Arial",
        }}
      >
        <div
          style={{
            display: "flex",
            position: "absolute",
            top: -160,
            right: -80,
            width: 560,
            height: 560,
            borderRadius: 280,
            backgroundColor: "#E8ECE6",
          }}
        />
        <div
          style={{
            display: "flex",
            position: "absolute",
            right: 90,
            bottom: -235,
            width: 470,
            height: 470,
            border: "2px solid #A66E58",
            borderRadius: 235,
          }}
        />
        <div style={{ display: "flex", position: "relative", flexDirection: "column", width: "100%" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            <svg width="78" height="78" viewBox="0 0 96 96" fill="none">
              <path d="M18 20H53C70 20 81 29 81 43C81 57 70 66 53 66H38V83H18V46H52C58 46 61 44 61 40C61 36 58 34 52 34H18V20Z" fill="#758579"/>
              <path d="M8 62C17 42 42 27 68 25C87 24 94 34 89 48C83 64 57 79 31 82C18 84 8 81 5 75" stroke="#A66E58" strokeWidth="5" strokeLinecap="round"/>
              <path d="M78 5L81 14L90 17L81 20L78 29L75 20L66 17L75 14L78 5Z" fill="#5539C8"/>
            </svg>
            <div style={{ display: "flex", fontSize: 34, fontWeight: 800, letterSpacing: 7 }}>PACTORA</div>
            <div style={{ display: "flex", marginLeft: "auto", color: "#77786F", fontSize: 13, fontWeight: 700, letterSpacing: 1.5 }}>
              ONE PLATFORM. EVERY OPERATION.
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", marginTop: 76 }}>
            <div style={{ display: "flex", fontSize: 64, fontWeight: 800, lineHeight: 1.04, letterSpacing: -2 }}>
              Un seul espace.
            </div>
            <div style={{ display: "flex", color: "#758579", fontSize: 64, fontWeight: 800, lineHeight: 1.04, letterSpacing: -2 }}>
              Toutes vos opérations.
            </div>
            <div style={{ display: "flex", marginTop: 22, color: "#77786F", fontSize: 22 }}>
              Documents, commerce, contrats et trésorerie.
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: "auto" }}>
            {["DOCUMENTS", "COMMERCE", "CONTRATS", "TRÉSORERIE"].map((label) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  padding: "10px 15px",
                  border: "1px solid #E7E3DA",
                  borderRadius: 999,
                  backgroundColor: "#FFFEFA",
                  color: "#758579",
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: 1,
                }}
              >
                {label}
              </div>
            ))}
            <div style={{ display: "flex", marginLeft: "auto", color: "#85867D", fontSize: 11, fontWeight: 700, letterSpacing: 1.5 }}>
              PACTORA · WORKSPACE
            </div>
          </div>
        </div>
      </div>
    ),
    PACTORA_SOCIAL_IMAGE_SIZE,
  );
}
