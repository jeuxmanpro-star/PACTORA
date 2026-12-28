import { describe, expect, it } from "vitest";
import { matchesWorkspaceNavigationQuery, normalizeWorkspaceSearchText } from "./workspace-navigation-search";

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
