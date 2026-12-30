import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PersonalDocumentLoading from "./personal/[documentId]/loading";

describe("personal document detail loading", () => {
  it("announces that the private document and its history are opening", () => {
    const html = renderToStaticMarkup(createElement(PersonalDocumentLoading));

    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain("Document personnel");
    expect(html).toContain("versions et de son historique privé");
    expect(html).toContain("PACTORA");
  });
});
