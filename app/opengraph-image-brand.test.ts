import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = readFileSync(new URL("./opengraph-image.tsx", import.meta.url), "utf8");

describe("PACTORA social preview brand contract", () => {
  it("uses neutral surfaces with restrained official accents", () => {
    expect(source).toContain('backgroundColor: "#F7F8FC"');
    expect(source).toContain('color: "#111B38"');
    expect(source).toContain('backgroundColor: "#4722D9"');
    expect(source).toContain('backgroundColor: "#174FDC"');
  });

  it("does not reintroduce the rejected night-violet full-screen gradient", () => {
    expect(source).not.toContain("#10112f");
    expect(source).not.toContain("#21145d");
    expect(source).not.toContain("#123d94");
  });

  it("does not fabricate business performance metrics in the preview", () => {
    expect(source).not.toMatch(/\b(94%|95%|80%|10x|40%)\b/);
  });
});
