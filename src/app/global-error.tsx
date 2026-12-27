"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("PACTORA global application error", error);
  }, [error]);

  return (
    <html lang="fr">
      <body style={{ margin: 0, minHeight: "100vh", background: "#f5f4f0", color: "#20221f", fontFamily: "Arial, sans-serif" }}>
        <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "32px 20px", boxSizing: "border-box" }}>
          <section style={{ width: "min(100%, 560px)", padding: "clamp(28px, 6vw, 52px)", border: "1px solid #e4e2da", borderRadius: 28, background: "#fffefa", boxShadow: "0 24px 80px rgba(32,34,31,.08)" }}>
            <div style={{ display: "inline-flex", alignItems: "center", gap: 10, color: "#20221f", fontWeight: 800, letterSpacing: ".12em" }}>
              <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 12, background: "#20221f", color: "#fff", fontSize: 18 }}>P</span>
              PACTORA
            </div>
            <p style={{ margin: "42px 0 12px", color: "#8b6c38", fontSize: 12, fontWeight: 700, letterSpacing: ".16em" }}>INCIDENT INATTENDU</p>
            <h1 style={{ margin: 0, fontSize: "clamp(32px, 7vw, 48px)", lineHeight: 1.08, letterSpacing: "-.045em" }}>Un instant. On reprend.</h1>
            <p style={{ margin: "18px 0 28px", color: "#66675f", fontSize: 16, lineHeight: 1.7 }}>
              Une erreur empêche cet écran de s’afficher correctement. Vos données enregistrées ne sont pas supprimées. Vous pouvez réessayer ou revenir à l’accueil.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
              <button onClick={() => reset()} style={{ minHeight: 46, padding: "0 20px", border: 0, borderRadius: 999, background: "#20221f", color: "#fff", fontWeight: 700, cursor: "pointer" }}>Réessayer</button>
              <button onClick={() => window.location.assign("/")} style={{ display: "inline-flex", alignItems: "center", minHeight: 46, padding: "0 20px", border: "1px solid #d9d7ce", borderRadius: 999, background: "transparent", color: "#20221f", fontWeight: 700, cursor: "pointer" }}>Retour à l’accueil</button>
            </div>
            {error.digest ? <p style={{ margin: "24px 0 0", color: "#898980", fontSize: 12 }}>Référence : {error.digest}</p> : null}
          </section>
        </main>
      </body>
    </html>
  );
}
