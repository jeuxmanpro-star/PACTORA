import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routes = [
  ["analytics", "Studio analytique", "indicateurs et graphiques"],
  ["accounting", "Comptabilité", "journaux et balances comptables"],
  ["crm", "Gestion de la relation client", "contacts et opportunités"],
  ["documents/pact/import", "Importation .PACT", "aperçu de votre fichier .PACT"],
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
  ["activity", "Activité", "journal des activités"],
  ["atelier", "Atelier de création", "espace de travail créatif"],
  ["background-removal", "Détourage", "outil de détourage"],
  ["barcode-studio", "Studio codes-barres", "outils de codes-barres"],
  ["pdf-tools", "Outils PDF", "traitement PDF"],
  ["qr-studio", "Studio QR", "codes QR"],
  ["signature-studio", "Studio de signature", "outils de signature"],
  ["stamps", "Cachets et tampons", "cachets et tampons"],
  ["slip-studio", "Studio de bordereaux", "bordereaux"],
  ["word-studio", "Studio texte", "espace de rédaction"],
  ["pact-format", "Format .pact", "format .pact"],
  ["receipts", "Reçus", "reçus"],
  ["vouchers", "Bons et avoirs", "bons et avoirs"],
  ["tasks", "Tâches", "tâches et échéances"],
  ["developer", "Espace développeur", "API et intégrations"],
  ["cash/forecast", "Prévisions de trésorerie", "prévisions de trésorerie"],
  ["cash/reconciliation", "Rapprochement bancaire", "rapprochement bancaire"],
  ["files", "Documents & fichiers", "coffre documentaire privé"],
  ["image-text-reader", "Lecture de texte sur image", "reconnaissance locale"],
  ["pdf-tools/ocr", "Lecture OCR PDF", "reconnaissance des documents"],
  ["subscription", "Abonnement PACTORA", "abonnement et de facturation"],
  ["../personal", "Mon coffre personnel", "documents personnels privés"],
  ["../personal-finance", "Finances personnelles", "journal financier personnel"],
  ["../personal/reminders", "Rappels personnels", "échéances et rappels"],
  ["../personal/trash", "Corbeille personnelle", "documents à restaurer"],
] as const;

describe("chargements contextuels des modules prioritaires", () => {
  it.each(routes)("fournit un fallback explicite pour %s", (route, title, description) => {
    const source = readFileSync(new URL(`./${route}/loading.tsx`, import.meta.url), "utf8");
    expect(source).toContain("WorkspaceStudioLoading");
    expect(source).toContain(title);
    expect(source).toContain(description);
  });
});
