import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routes = [
  ["analytics", "Studio analytique", "indicateurs et graphiques"],
  ["accounting", "Comptabilité", "journaux et balances comptables"],
  ["crm", "Gestion de la relation client", "contacts et opportunités"],
  ["documents", "Documents", "bibliothèque documentaire"],
  ["marketplace", "Marketplace .pact", "catalogue communautaire"],
  ["budgets", "Budgets", "budgets et écarts prévisionnels"],
  ["cash", "Trésorerie", "soldes et mouvements de trésorerie"],
  ["expenses", "Dépenses", "dépenses et justificatifs"],
  ["procurement", "Achats et fournisseurs", "commandes et fournisseurs"],
  ["receivables", "Créances clients", "échéances et relances"],
  ["contracts", "Contrats", "contrats et validations"],
  ["sign", "Pactora Sign", "signatures et vérifications"],
  ["settings", "Paramètres", "réglages de votre organisation"],
  ["team", "Équipe et accès", "membres et autorisations"],
  ["communications", "Communications", "échanges et campagnes"],
  ["forms", "Formulaires", "formulaires et réponses"],
  ["image-studio", "Studio image", "création visuelle"],
  ["logo-studio", "Studio logo", "identité graphique"],
  ["template-studio", "Studio de modèles", "modèles documentaires"],
  ["automations", "Automatisations", "flux et déclencheurs"],
  ["chat", "Messagerie", "conversations"],
  ["notifications", "Notifications", "centre de notifications"],
] as const;

describe("chargements contextuels des modules prioritaires", () => {
  it.each(routes)("fournit un fallback explicite pour %s", (route, title, description) => {
    const source = readFileSync(new URL(`./${route}/loading.tsx`, import.meta.url), "utf8");
    expect(source).toContain("WorkspaceStudioLoading");
    expect(source).toContain(title);
    expect(source).toContain(description);
  });
});
