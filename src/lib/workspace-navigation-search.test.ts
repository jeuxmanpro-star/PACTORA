import { describe, expect, it } from "vitest";
import {
  matchesWorkspaceNavigationQuery,
  normalizeWorkspaceSearchText,
  scoreWorkspaceCommandMatch,
  WORKSPACE_NAVIGATION_ALIASES,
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

  it("matches partial multi-word phrases even when users omit connector words", () => {
    expect(matchesWorkspaceNavigationQuery("Vue d’ensemble", "tableau bord", ["dashboard", "tableau de bord"])).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Dépenses personnelles", "depenses perso", ["budget personnel"])).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Contrats", "contrat coffre", ["juridique", "engagement"])).toBe(false);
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


describe("workspace module discovery vocabulary", () => {
  it("finds creative tools through everyday French terms", () => {
    expect(matchesWorkspaceNavigationQuery("Studio de logos", "identite visuelle", WORKSPACE_NAVIGATION_ALIASES.logoStudio)).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Suppression d’arrière-plan", "detourage", WORKSPACE_NAVIGATION_ALIASES.backgroundRemoval)).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Atelier image", "retouche photo", WORKSPACE_NAVIGATION_ALIASES.imageStudio)).toBe(true);
  });

  it("finds operational tools through the words teams actually use", () => {
    expect(matchesWorkspaceNavigationQuery("Tâches", "a faire", WORKSPACE_NAVIGATION_ALIASES.tasks)).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Chat d’équipe", "messagerie", WORKSPACE_NAVIGATION_ALIASES.chat)).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Studio de reçus & bons", "bon de livraison", WORKSPACE_NAVIGATION_ALIASES.slipStudio)).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Atelier de tampons", "cachet entreprise", WORKSPACE_NAVIGATION_ALIASES.stamps)).toBe(true);
  });

  it("keeps aliases accent-insensitive and scoped to their own module", () => {
    expect(matchesWorkspaceNavigationQuery("Lecture de texte sur image", "ocr image", WORKSPACE_NAVIGATION_ALIASES.imageText)).toBe(true);
    expect(matchesWorkspaceNavigationQuery("Comptabilité générale", "detourage", WORKSPACE_NAVIGATION_ALIASES.accounting)).toBe(false);
  });
});
