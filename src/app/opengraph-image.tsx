import { ImageResponse } from "next/og";

export const runtime = "nodejs";
export const alt = "PACTORA — One platform. Every operation. Documents, facturation, trésorerie et collaboration.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Self-contained social artwork: official PACTORA symbol geometry is inline SVG. */
export default function OpenGraphImage() {
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", overflow: "hidden", flexDirection: "column", justifyContent: "space-between", padding: "54px 70px", color: "#101a3b", background: "linear-gradient(135deg, #f8f9fc 0%, #f0edff 58%, #ffffff 100%)", fontFamily: "Arial, sans-serif" }}>
      <div style={{ position: "absolute", width: 620, height: 620, right: -120, top: -190, borderRadius: 310, border: "1px solid rgba(89,50,206,.16)", display: "flex" }} />
      <div style={{ position: "absolute", width: 470, height: 470, right: -40, top: -115, borderRadius: 235, border: "1px solid rgba(5,80,232,.16)", display: "flex" }} />
      <div style={{ display: "flex", alignItems: "center", gap: 16, position: "relative" }}>
        <svg width="72" height="64" viewBox="0 0 442.2 389.2">
          <path d="M146.096,272.252c-20.063,6.633-39.675,12.005-60.109,16.401l.846-74.249.125-43.767c.018-6.236,5.541-9.933,10.84-9.951l20.673-.07h151.942s-50.544,55.619-50.544,55.619c-2.915,1.944-6.319,2.935-9.905,2.969l-63.816.041-.052,53.007Z" fill="#23116c" />
          <path d="M85.912,389.184l-.126-36.682c20.722-3.11,39.037-8.203,60.069-13.088l-59.943,49.77Z" fill="#23116c" />
          <path d="M35.223 115.123L93.934 41.571L131.264 41.736L156.673 41.706L156.633 115.188L35.223 115.123Z" fill="#9b2cf5" />
          <path d="M280,118.957c-7.828-3.076-14.885-3.711-23.251-3.716l-221.526-.118,49.103-60.332,2.086,15.713,12.257-1.261c1.812,2.995,5.966,5.627,8.597,3.571l5.614-4.387c3.464-2.707,6.149-5.902,10.708-6.457,3.22-.392,5.691-1.652,7.277-4.477,1.212-2.158.276-5.412-.182-8.105l.581-7.653,139.381-.164c14.66-.017,28.313,2.621,41.999,7.068,18.505,6.013,34.991,16.883,46.532,32.367,9.238,12.394,14.67,26.927,12.6,42.302-2.614,19.417-23.891,40.601-40.018,52.964-19.652,15.065-40.025,28.096-61.813,40.34,16.945-15.949,34.841-30.893,36.867-55.143,1.579-18.902-9.051-35.534-26.812-42.513Z" fill="#5932ce" />
          <path d="M14.817,328.059c8.734-2.22-.07-13.836,5.88-20.893,2.575-3.054,6.076-5.711,9.374-8.097,17.833,8.554,43.291,7.31,62.928,3.054,73.82-15.999,156.532-53.738,220.14-94.476,31.051-19.887,72.323-51.355,85.693-84.861,4.309-10.797,3.391-21.333-2.288-31.521,1.79.79,3.899,2.334,4.939,3.416,1.352,2.736,2.626,3.739,4.46,5.727,7.063,7.656,9.198,18.596,8.591,28.995-2.435,41.732-52.71,85.654-86.372,109.237-61.153,42.842-139.759,74.956-212.095,92.941-31.334,7.791-75.482,13.815-101.251-3.521Z" fill="#0752df" />
          <path d="M406.41,73.56l-5.188-20.687c-1.294-5.16-6.089-9.994-11.214-11.377l-17.405-4.697c2.284-1.023,4.863-1.853,7.736-2.388,20.696-3.855,21.862-14.338,26.075-34.411,3.279,14.56,4.138,28.808,19.956,32.742l15.834,3.939-19.165,4.865c-11.017,2.797-14.314,19.631-16.629,32.014Z" fill="#6848d8" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: 3 }}>PACTORA</div>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 2.2, color: "#56617b" }}>ONE PLATFORM. EVERY OPERATION.</div>
        </div>
      </div>
      <div style={{ display: "flex", position: "relative", flexDirection: "column", gap: 16, maxWidth: 700 }}>
        <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: 2.5, color: "#5935c5" }}>VOTRE ACTIVITÉ, EN HARMONIE.</div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 55, lineHeight: 1.08, fontWeight: 800, letterSpacing: -1.7 }}>Documents, opérations<br />et équipes réunis.</div>
        <div style={{ display: "flex", flexDirection: "column", fontSize: 20, lineHeight: 1.35, color: "#4c5873" }}>Un espace de travail sécurisé<br />pour faire avancer votre organisation.</div>
      </div>
      <div style={{ display: "flex", position: "relative", alignItems: "center", gap: 12, fontSize: 14, fontWeight: 700, letterSpacing: 1.1, color: "#303b5d" }}>
        <div style={{ width: 28, height: 3, borderRadius: 2, background: "linear-gradient(90deg, #AB2BFB, #081C71)" }} />
        GESTION · COLLABORATION · DOCUMENTS
      </div>
    </div>,
    { ...size },
  );
}
