import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FeedbackInbox, type FeedbackInboxEntry } from "./feedback-inbox";

const entries: FeedbackInboxEntry[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    category: "bug",
    rating: 2,
    message: "Le bouton d’enregistrement ne répond pas.",
    status: "new",
    created_at: "2026-12-30T07:00:00.000Z",
    page_path: "/app/org/invoices",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    category: "idea",
    rating: 5,
    message: "Ajouter une vue synthétique des contrats.",
    status: "resolved",
    created_at: "2026-12-29T07:00:00.000Z",
    page_path: null,
  },
];

describe("FeedbackInbox", () => {
  it("renders a bounded administrator inbox with status counts and safe message text", () => {
    const html = renderToStaticMarkup(createElement(FeedbackInbox, {
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      initialEntries: entries,
    }));

    expect(html).toContain("Boîte de réception des retours");
    expect(html).toContain("2 / 100 récents");
    expect(html).toContain("Nouveaux");
    expect(html).toContain("Traités");
    expect(html).toContain("Le bouton d’enregistrement ne répond pas.");
    expect(html).toContain("Ajouter une vue synthétique des contrats.");
    expect(html).toContain("Page concernée : /app/org/invoices");
    expect(html).toContain("État du traitement");
    expect(html).toContain("En cours d’examen");
  });

  it("renders a useful empty state when the organization has no feedback", () => {
    const html = renderToStaticMarkup(createElement(FeedbackInbox, {
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      initialEntries: [],
    }));

    expect(html).toContain("Aucun retour dans cette catégorie.");
    expect(html).toContain("0 / 100 récents");
  });

  it("escapes user-provided content instead of interpreting it as markup", () => {
    const html = renderToStaticMarkup(createElement(FeedbackInbox, {
      organizationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      initialEntries: [{ ...entries[0], message: "<img src=x onerror=alert(1)>" }],
    }));

    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
  });
});
