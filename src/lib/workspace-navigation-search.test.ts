import { describe, expect, it } from "vitest";
import {
  matchesWorkspaceNavigationQuery,
  normalizeWorkspaceSearchText,
  scoreWorkspaceCommandMatch,
} from "./workspace-navigation-search";

describe("workspace navigation search", () => {
  it("normalizes accents and case for French terms", () => {
    expect(normalizeWorkspaceSearchText("Trésorerie")).toBe("tresorerie");
    expect(matchesWorkspaceNavigationQuery("Trésorerie", "tresorerie")).toBe(true);
  });

  it("matches useful synonyms without changing the displayed label", () => {
    expect(matchesWorkspaceNavigationQuery("Comptabilité générale", "grand livre", ["journal", "grand livre"])).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Documents & fichiers", "archivage", ["coffre", "archivage"])).toBe(true);
  });

  it("matches multi-word phrases and rejects unrelated modules", () => {
    expect(matchesWorkspaceNavigationQuery("Vue d’ensemble", "tableau de bord", ["dashboard", "tableau de bord"])).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Contrats", "trésorerie")).toBe(false);
  });

  it("shows every item when the query is empty", () => {
    expect(matchesWorkspaceNavigationQuery("Contrats", "")).toBe(true);
  });
});

describe("workspace command palette search", () => {
  it("matches accented French labels when users omit accents", () => {
    expect(scoreWorkspaceCommandMatch("Trésorerie", "Encaissements et décaissements", ["banque", "caisse"], "tresorerie")).toBeGreaterThan(0);
    expect(scoreWorkspaceCommandMatch("Dépenses", "Notes de frais", ["frais", "dépense"], "depenses")).toBeGreaterThan(0);
  });

  it("requires every query word to match the command", () => {
    expect(scoreWorkspaceCommandMatch("Clients et fournisseurs", "Carnet de contacts", ["crm"], "clients carnet")).toBeGreaterThan(0);
    expect(scoreWorkspaceCommandMatch("Contrats", "Consulter les engagements", ["juridique"], "contrats trésorerie")).toBeNull();
  });

  it("ranks label matches above keyword-only matches", () => {
    const labelScore = scoreWorkspaceCommandMatch("Trésorerie", "Gérer les flux", [], "tresorerie");
    const keywordScore = scoreWorkspaceCommandMatch("Finances", "Gérer les flux", ["tresorerie"], "tresorerie");
    expect(labelScore).toBeGreaterThan(keywordScore ?? -1);
  });
});
