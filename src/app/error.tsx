"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("PACTORA route error", error);
  }, [error]);

  return (
    <main style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: "32px 20px", boxSizing: "border-box", background: "var(--surface, #f5f4f0)", color: "var(--foreground, #20221f)" }}>
      <section style={{ width: "min(100%, 560px)", padding: "clamp(28px, 6vw, 52px)", border: "1px solid var(--border, #e4e2da)", borderRadius: 28, background: "var(--card, #fffefa)", boxShadow: "0 24px 80px rgba(32,34,31,.07)" }}>
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 10, color: "inherit", textDecoration: "none", fontWeight: 800, letterSpacing: ".12em" }}>
          <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 12, background: "#20221f", color: "#fff", fontSize: 18 }}>P</span>
          PACTORA
        </Link>
        <p style={{ margin: "42px 0 12px", color: "#9b7940", fontSize: 12, fontWeight: 700, letterSpacing: ".16em" }}>ÉCRAN TEMPORAIREMENT INDISPONIBLE</p>
        <h1 style={{ margin: 0, fontSize: "clamp(32px, 7vw, 48px)", lineHeight: 1.08, letterSpacing: "-.045em" }}>Reprenons là où vous en étiez.</h1>
        <p style={{ margin: "18px 0 28px", color: "var(--muted-foreground, #66675f)", fontSize: 16, lineHeight: 1.7 }}>Cet écran a rencontré un problème. Réessayez ; si cela persiste, revenez à votre espace de travail.</p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <button onClick={() => reset()} style={{ minHeight: 46, padding: "0 20px", border: 0, borderRadius: 999, background: "#20221f", color: "#fff", fontWeight: 700, cursor: "pointer" }}>Réessayer</button>
          <Link href="/app" style={{ display: "inline-flex", alignItems: "center", minHeight: 46, padding: "0 20px", border: "1px solid var(--border, #d9d7ce)", borderRadius: 999, color: "inherit", textDecoration: "none", fontWeight: 700 }}>Mon espace</Link>
        </div>
        {error.digest ? <p style={{ margin: "24px 0 0", color: "#898980", fontSize: 12 }}>Référence : {error.digest}</p> : null}
      </section>
    </main>
  );
}
