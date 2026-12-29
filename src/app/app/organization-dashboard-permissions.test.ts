import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(
  new URL("./[organizationId]/page.tsx", import.meta.url),
  "utf8",
);

describe("organization dashboard permission-aware shortcuts", () => {
  it("only exposes the cash workspace shortcut to finance managers", () => {
    expect(page).toContain("{canManageOperations ? <Link href={`/app/${organizationId}/cash`}");
    expect(page).toContain("Trésorerie réservée aux responsables");
    expect(page).toContain("Accessible aux responsables financiers de l’organisation.");
  });

  it("labels the organization file area as documents, not a personal vault", () => {
    expect(page).toContain(">Documents ↗</Link>");
    expect(page).not.toContain(">Coffre privé ↗</Link>");
  });
});
