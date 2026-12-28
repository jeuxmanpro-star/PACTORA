import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./receipt-printer.tsx", import.meta.url), "utf8");

describe("receipt output consistency", () => {
  it("includes recipient and due-date details in both the receipt and PDF output preview", () => {
    expect(source.match(/className=\{styles\.recipient\}/g)).toHaveLength(2);
    expect(source.match(/CLIENT : \{recipientName\}/g)).toHaveLength(2);
    expect(source.match(/\{recipientDetails\}/g)).toHaveLength(2);
    expect(source.match(/ÉCHÉANCE : \{dueDate\}/g)).toHaveLength(2);
  });

  it("keeps the print preview and the thermal raster renderer bound to the same document details", () => {
    expect(source).toContain("if (recipientName) centered(`CLIENT : ${recipientName}`");
    expect(source).toContain("if (recipientDetails) centered(recipientDetails");
    expect(source).toContain("if (dueDate) centered(`ÉCHÉANCE : ${dueDate}`");
    expect(source).toContain("formatLabel={`Ticket thermique · ${paperWidth} mm`}");
  });
});
