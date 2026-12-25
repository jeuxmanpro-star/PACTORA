import { describe, expect, it } from "vitest";
import { Code39InputError, encodeCode39, renderCode39Svg } from "./code39";

describe("PACTORA Code 39", () => {
  it("encodes uppercase letters and digits with start/stop symbols", () => {
    const result = encodeCode39("pactora-2026");
    expect(result.value).toBe("PACTORA-2026");
    expect(result.encodedValue).toBe("PACTORA-2026");
    expect(result.runs.length).toBeGreaterThan(0);
    expect(result.runs[0]).toEqual({ bar: true, modules: 1 });
    expect(result.runs.at(-1)?.bar).toBe(true);
  });

  it("normalizes lowercase and calculates the Mod-43 check character", () => {
    const result = encodeCode39("abc", true);
    expect(result.value).toBe("ABC");
    expect(result.checksum).toBe("X");
    expect(result.encodedValue).toBe("ABCX");
  });

  it("rejects unsupported input and empty values", () => {
    expect(() => encodeCode39("")).toThrow(Code39InputError);
    expect(() => encodeCode39("PACTORA é")).toThrow(/non pris en charge/);
  });

  it("renders a standalone SVG with escaped text", () => {
    const svg = renderCode39Svg("ABC-123", { showText: true });
    expect(svg).toContain("<svg");
    expect(svg).toContain('role="img"');
    expect(svg).toContain("ABC-123");
    expect(svg).toContain("<rect");
  });

  it("rejects invalid visual dimensions", () => {
    expect(() => renderCode39Svg("ABC", { height: 2 })).toThrow(/height/);
  });
});
