import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceRouteLoading } from "./workspace-route-loading";

describe("WorkspaceRouteLoading", () => {
  it.each([
    ["calendar", "Agenda", "Chargement de l’agenda…"],
    ["assistant", "Votre copilote", "Préparation de PACTOR-AI…"],
    ["inbox", "Retours et suggestions", "Chargement des retours…"],
    ["record", "Dossier", "Ouverture du dossier…"],
  ] as const)("renders a meaningful accessible %s fallback", (kind, title, status) => {
    const html = renderToStaticMarkup(createElement(WorkspaceRouteLoading, { kind }));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain(title);
    expect(html).toContain(status);
    expect(html).toContain("PACTORA");
  });
});
