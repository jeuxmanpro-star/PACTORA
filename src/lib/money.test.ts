import { describe, expect, it } from "vitest";
import { currencyFractionDigits, formatMinorAmount } from "./money";

describe("minor currency formatting", () => {
  it("does not divide XOF into fictitious cents", () => {
    expect(currencyFractionDigits("XOF")).toBe(0);
    expect(formatMinorAmount(125000n, "XOF").replace(/\s/g, "")).toBe("125000XOF");
  });
  it("uses ISO 4217 precision for zero- and three-decimal currencies", () => {
    expect(currencyFractionDigits("JPY")).toBe(0);
    expect(currencyFractionDigits("KWD")).toBe(3);
    expect(formatMinorAmount(1234n, "KWD").replace(/\\s/g, "")).toBe("1,234KWD");
  });
  it("formats EUR minor units as cents", () => {
    expect(formatMinorAmount(125099n, "EUR").replace(/\s/g, "")).toBe("1250,99EUR");
  });
  it("formats negative balances without corrupting the fractional part", () => {
    expect(formatMinorAmount(-150n, "EUR").replace(/\s/g, "")).toBe("-1,50EUR");
    expect(formatMinorAmount(-125000n, "XOF").replace(/\s/g, "")).toBe("-125000XOF");
  });
  it("preserves large integer precision", () => {
    expect(formatMinorAmount(9007199254740993n, "XOF").replace(/\s/g, "")).toContain("9007199254740993");
  });
});
