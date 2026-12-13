import { describe, expect, it } from "vitest";
import { currencyFractionDigits, formatMinorAmount } from "./money";

describe("minor currency formatting", () => {
  it("does not divide XOF into fictitious cents", () => {
    expect(currencyFractionDigits("XOF")).toBe(0);
    expect(formatMinorAmount(125000n, "XOF")).toBe("125 000 XOF");
  });
  it("formats EUR minor units as cents", () => {
    expect(formatMinorAmount(125099n, "EUR")).toBe("1 250,99 EUR");
  });
  it("preserves large integer precision", () => {
    expect(formatMinorAmount(9007199254740993n, "XOF")).toContain("9 007 199 254 740 993");
  });
});
