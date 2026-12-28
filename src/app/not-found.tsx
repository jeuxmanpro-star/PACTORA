import Link from "next/link";

export default function NotFound() {
  return (
    <main style={{ minHeight: "100svh", display: "grid", placeItems: "center", padding: "32px 20px", boxSizing: "border-box", background: "var(--surface, #f5f4f0)", color: "var(--foreground, #20221f)" }}>
      <section style={{ width: "min(100%, 560px)", padding: "clamp(28px, 6vw, 52px)", border: "1px solid var(--border, #e4e2da)", borderRadius: 28, background: "var(--card, #fffefa)", boxShadow: "0 24px 80px rgba(32,34,31,.07)" }}>
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 10, color: "inherit", textDecoration: "none", fontWeight: 800, letterSpacing: ".12em" }}>
          <span aria-hidden="true" style={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 12, background: "#20221f", color: "#fff", fontSize: 18 }}>P</span>
          PACTORA
        </Link>
        <p style={{ margin: "42px 0 12px", color: "#9b7940", fontSize: 12, fontWeight: 700, letterSpacing: ".16em" }}>ERREUR 404</p>
        <h1 style={{ margin: 0, fontSize: "clamp(40px, 8vw, 64px)", lineHeight: 1, letterSpacing: "-.055em" }}>Cette page a pris un autre chemin.</h1>
        <p style={{ margin: "20px 0 28px", color: "var(--muted-foreground, #66675f)", fontSize: 16, lineHeight: 1.7 }}>
          Le lien est peut-être ancien, l’adresse incorrecte ou la page a été déplacée. Revenez à votre espace et poursuivez votre travail.
        </p>
        <Link href="/" style={{ display: "inline-flex", alignItems: "center", minHeight: 46, padding: "0 20px", borderRadius: 999, background: "#20221f", color: "#fff", textDecoration: "none", fontWeight: 700 }}>Retour à l’accueil ↗</Link>
      </section>
    </main>
  );
}
