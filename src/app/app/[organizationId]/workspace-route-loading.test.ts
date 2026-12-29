import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routes = [
  ["analytics", "Studio analytique", "indicateurs et graphiques"],
  ["accounting", "Comptabilité", "journaux et balances comptables"],
  ["crm", "Gestion de la relation client", "contacts et opportunités"],
  ["documents", "Documents", "bibliothèque documentaire"],
  ["marketplace", "Marketplace .pact", "catalogue communautaire"],
] as const;

describe("chargements contextuels des modules prioritaires", () => {
  it.each(routes)("fournit un fallback explicite pour %s", (route, title, description) => {
    const source = readFileSync(new URL(`./${route}/loading.tsx`, import.meta.url), "utf8");
    expect(source).toContain("WorkspaceStudioLoading");
    expect(source).toContain(title);
    expect(source).toContain(description);
  });
});
