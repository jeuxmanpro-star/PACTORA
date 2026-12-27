import { describe, expect, it } from "vitest";
import { stampTemplatePresets } from "./document-template-catalog";
import {
  createBlankStampDesign, createStampElement, designFromPreset, escapeXml, fitFontSize, parseStampDesign,
  renderStampSvg, serializeStampDesign, stampBorderStyles, stampDesignSchema, stampFileName, stampFrameShapes,
  stampInkPalette, stampOrnaments, STAMP_MAX_ELEMENTS, type StampDesign, type StampElement,
} from "./stamp-design";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const common = { x: 500, y: 500, rotation: 0, scale: 1, opacity: 1, hidden: false } as const;

function design(elements: StampElement[], extra: Partial<StampDesign> = {}): StampDesign {
  return { ...createBlankStampDesign("Test"), elements, ...extra };
}

describe("stamp presets", () => {
  it("offers more than 20 ready-made models and every one becomes a valid editable design", () => {
    expect(stampTemplatePresets.length).toBeGreaterThan(20);
    for (const preset of stampTemplatePresets) {
      const built = designFromPreset(preset, "Faso Bâtiment SARL");
      expect(stampDesignSchema.safeParse(built).success, preset.id).toBe(true);
      const svg = renderStampSvg(built);
      expect(svg, preset.id).toContain("FASO BÂTIMENT SARL");
      expect(svg, preset.id).toContain(escapeXml(preset.centerText.toLocaleUpperCase("fr-FR")));
    }
  });

  it("uses round canvases for round presets and landscape canvases for the others", () => {
    const round = designFromPreset(stampTemplatePresets.find((p) => p.shape === "circle")!, "Org");
    const rect = designFromPreset(stampTemplatePresets.find((p) => p.shape === "rectangle")!, "Org");
    expect([round.width, round.height]).toEqual([1000, 1000]);
    expect([rect.width, rect.height]).toEqual([1200, 800]);
    expect(round.elements.some((el) => el.type === "arc" && el.side === "top")).toBe(true);
    expect(round.elements.some((el) => el.type === "arc" && el.side === "bottom")).toBe(true);
  });

  it("falls back to a placeholder when the organisation name is empty and truncates long names", () => {
    const preset = stampTemplatePresets[0];
    expect(renderStampSvg(designFromPreset(preset, "  "))).toContain("VOTRE ORGANISATION");
    const long = designFromPreset(preset, "A".repeat(200));
    expect(long.elements.find((el) => el.id === "organization")).toMatchObject({ text: "A".repeat(48) });
  });

  it("offers at least 12 ink colours, all valid hex values", () => {
    expect(stampInkPalette.length).toBeGreaterThanOrEqual(12);
    for (const ink of stampInkPalette) expect(ink.hex).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("stamp design persistence", () => {
  it("round-trips an editable design through the private-library JSON payload", () => {
    const original = design([
      { ...common, id: "frame-1", type: "frame", shape: "circle", border: "double", width: 700, height: 700, strokeWidth: 14, filled: false },
      { ...common, id: "text-1", type: "text", text: "DUPLICATA", fontSize: 48, font: "sans", bold: true, italic: false, uppercase: true, letterSpacing: 2 },
    ], { name: "Cachet de contrôle", width: 1000, height: 1000 });
    const stored = JSON.parse(serializeStampDesign(original)) as { design: StampDesign };
    const restored = parseStampDesign(JSON.stringify({ design: stored.design }));
    expect(restored).toEqual({ ok: true, design: original });
    expect(renderStampSvg(restored.ok ? restored.design : original)).toContain("DUPLICATA");
  });

  it("rejects malformed and oversized saved design payloads", () => {
    expect(parseStampDesign(JSON.stringify({ design: { version: 99 } })).ok).toBe(false);
    expect(parseStampDesign("x".repeat(300_000)).ok).toBe(false);
  });
});

describe("renderStampSvg", () => {
  it("renders a transparent standalone SVG at the requested pixel size", () => {
    const svg = renderStampSvg(design([], { width: 1200, height: 800 }), { pixelWidth: 2400 });
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600" viewBox="0 0 1200 800"')).toBe(true);
    expect(svg).not.toMatch(/<rect[^>]*fill="#fff/i);
  });

  it("renders every frame shape with every border style", () => {
    for (const shape of Object.keys(stampFrameShapes) as Array<keyof typeof stampFrameShapes>) {
      for (const border of Object.keys(stampBorderStyles) as Array<keyof typeof stampBorderStyles>) {
        const svg = renderStampSvg(design([{ ...common, id: "f", type: "frame", shape, border, width: 600, height: 400, strokeWidth: 12, filled: false }]));
        expect(svg, `${shape}/${border}`).toMatch(/<(ellipse|rect|polygon|path) /);
        expect(svg, `${shape}/${border}`).not.toContain("NaN");
      }
    }
  });

  it("draws two outlines for a double border and three for a triple border", () => {
    const count = (border: "solid" | "double" | "triple") => (renderStampSvg(design([
      { ...common, id: "f", type: "frame", shape: "circle", border, width: 600, height: 600, strokeWidth: 12, filled: false },
    ])).match(/<ellipse /g) ?? []).length;
    expect([count("solid"), count("double"), count("triple")]).toEqual([1, 2, 3]);
  });

  it("renders every ornament without invalid numbers", () => {
    for (const kind of Object.keys(stampOrnaments) as Array<keyof typeof stampOrnaments>) {
      const svg = renderStampSvg(design([{ ...common, id: "o", type: "ornament", kind, size: 80, strokeWidth: 6 }]));
      expect(svg, kind).not.toContain("NaN");
      expect(svg, kind).toMatch(/<(polygon|path|circle|ellipse) /);
    }
  });

  it("escapes user text so it can never inject markup", () => {
    const svg = renderStampSvg(design([
      { ...common, id: "t", type: "text", text: `</text><script>alert("x")</script> & 'q'`, fontSize: 40, font: "sans", bold: true, italic: false, uppercase: false, letterSpacing: 0 },
    ], { name: `A"><script>` }));
    expect(svg).not.toContain("<script");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
    expect(svg).toContain('aria-label="A&quot;&gt;&lt;script&gt;"');
  });

  it("curves text over the top clockwise and under the bottom counter-clockwise", () => {
    const arc = (side: "top" | "bottom") => renderStampSvg(design([
      { ...common, id: "a", type: "arc", text: "société", fontSize: 40, font: "serif", bold: true, italic: false, uppercase: true, letterSpacing: 4, radius: 300, side },
    ]), { idPrefix: "p1-" });
    expect(arc("top")).toContain('<path id="p1-arc-a" d="M -300 0 A 300 300 0 0 1 300 0"');
    expect(arc("bottom")).toContain('d="M -300 0 A 300 300 0 0 0 300 0"');
    expect(arc("top")).toContain('<textPath href="#p1-arc-a" startOffset="50%">SOCIÉTÉ</textPath>');
  });

  it("splits multi-line text into centred lines", () => {
    const svg = renderStampSvg(design([
      { ...common, id: "t", type: "text", text: "Ligne 1\nLigne 2", fontSize: 40, font: "sans", bold: false, italic: true, uppercase: false, letterSpacing: 0 },
    ]));
    expect(svg.match(/<tspan /g)).toHaveLength(2);
    expect(svg).toContain('font-style="italic"');
    expect(svg).toContain('font-weight="400"');
  });

  it("places, rotates, scales and fades each element, and skips hidden ones", () => {
    const svg = renderStampSvg(design([
      { ...common, id: "a", type: "ornament", kind: "star", size: 50, strokeWidth: 6, x: 120, y: 340, rotation: 30, scale: 2, opacity: 0.5 },
      { ...common, id: "b", type: "ornament", kind: "ring", size: 50, strokeWidth: 6, hidden: true },
    ]), { interactive: true });
    expect(svg).toContain('<g data-el-id="a" transform="translate(120 340) rotate(30) scale(2)" opacity="0.5">');
    expect(svg).not.toContain('data-el-id="b"');
    expect(renderStampSvg(design([{ ...common, id: "a", type: "ornament", kind: "star", size: 50, strokeWidth: 6 }]))).not.toContain("data-el-id");
  });

  it("uses the stamp ink unless an element has its own colour", () => {
    const svg = renderStampSvg(design([
      { ...common, id: "a", type: "ornament", kind: "star", size: 50, strokeWidth: 6 },
      { ...common, id: "b", type: "ornament", kind: "star", size: 50, strokeWidth: 6, color: "#d11a2a" },
    ], { ink: "#24664d" }));
    expect(svg).toContain('fill="#24664d"');
    expect(svg).toContain('fill="#d11a2a"');
  });

  it("embeds transparent PNG images and can print them in a single ink", () => {
    const image = { ...common, id: "i", type: "image", href: PNG, width: 200, height: 100 } as const;
    const plain = renderStampSvg(design([{ ...image, mono: false }]));
    expect(plain).toContain(`<image href="${PNG}" x="-100" y="-50" width="200" height="100"`);
    expect(plain).not.toContain("<filter");
    const mono = renderStampSvg(design([{ ...image, mono: true }], { ink: "#18284b" }));
    expect(mono).toContain('<filter id="mono-18284b"');
    expect(mono).toContain('filter="url(#mono-18284b)"');
  });

  it("applies tilt, ink opacity and the worn-ink effect to the whole stamp only when set", () => {
    const clean = renderStampSvg(design([]));
    expect(clean).not.toContain("worn");
    expect(clean).not.toContain("rotate(");
    const worn = renderStampSvg(design([], { tilt: -12, opacity: 0.8, distress: 0.5 }));
    expect(worn).toContain('transform="rotate(-12 500 500)"');
    expect(worn).toContain('opacity="0.8"');
    expect(worn).toContain('filter="url(#worn)"');
    expect(worn).toContain("feTurbulence");
  });
});

describe("design validation", () => {
  it("rejects images that are not base64 PNG, JPEG or WebP data URLs", () => {
    for (const href of [
      "https://example.com/logo.png", "javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:text/html;base64,PGI+", `${PNG}" onload="alert(1)`,
    ]) {
      const result = stampDesignSchema.safeParse(design([{ ...common, id: "i", type: "image", href, width: 100, height: 100, mono: false }]));
      expect(result.success, href).toBe(false);
    }
  });

  it("rejects invalid colours, duplicate ids, unknown fonts and too many elements", () => {
    const star = (id: string): StampElement => ({ ...common, id, type: "ornament", kind: "star", size: 40, strokeWidth: 6 });
    expect(stampDesignSchema.safeParse(design([], { ink: "red" })).success).toBe(false);
    expect(stampDesignSchema.safeParse(design([], { ink: '#fff"/><x' })).success).toBe(false);
    expect(stampDesignSchema.safeParse(design([star("a"), star("a")])).success).toBe(false);
    expect(stampDesignSchema.safeParse(design([{ ...star("a"), id: 'a"b' }])).success).toBe(false);
    expect(stampDesignSchema.safeParse(design([
      { ...common, id: "t", type: "text", text: "x", fontSize: 40, font: "Comic; }" as never, bold: true, italic: false, uppercase: false, letterSpacing: 0 },
    ])).success).toBe(false);
    expect(stampDesignSchema.safeParse(design(Array.from({ length: STAMP_MAX_ELEMENTS + 1 }, (_, i) => star(`s${i}`)))).success).toBe(false);
    expect(stampDesignSchema.safeParse(design(Array.from({ length: STAMP_MAX_ELEMENTS }, (_, i) => star(`s${i}`)))).success).toBe(true);
  });

  it("round-trips a design through its exported template file", () => {
    const original = designFromPreset(stampTemplatePresets[3], "Boutique Wend-Kuni");
    const parsed = parseStampDesign(serializeStampDesign(original));
    expect(parsed).toEqual({ ok: true, design: original });
  });

  it("refuses broken or tampered template files with a readable message", () => {
    expect(parseStampDesign("not json")).toEqual({ ok: false, error: expect.stringContaining("valide") });
    expect(parseStampDesign(JSON.stringify({ design: { version: 2 } })).ok).toBe(false);
    expect(parseStampDesign(JSON.stringify({ ...createBlankStampDesign("x"), width: 99999 })).ok).toBe(false);
    expect(parseStampDesign(" ".repeat(12_000_001)).ok).toBe(false);
  });
});

describe("helpers", () => {
  it("creates default elements centred on the canvas with unique ids", () => {
    let current = createBlankStampDesign("Nouveau", 1200, 800);
    for (const [kind, variant] of [["frame", "ellipse"], ["text", undefined], ["arc", "bottom"], ["ornament", "laurel"], ["ornament", "line"]] as const) {
      const element = createStampElement(current, kind, variant);
      expect([element.x, element.y]).toEqual([600, 400]);
      current = { ...current, elements: [...current.elements, element] };
    }
    expect(new Set(current.elements.map((el) => el.id)).size).toBe(5);
    expect(stampDesignSchema.safeParse(current).success).toBe(true);
    expect(current.elements[2]).toMatchObject({ type: "arc", side: "bottom" });
  });

  it("builds safe file names", () => {
    expect(stampFileName("Société Générale & Fils / 2026")).toBe("societe-generale-fils-2026");
    expect(stampFileName("***")).toBe("pactora-tampon");
  });

  it("shrinks long text to fit and never exceeds the maximum size", () => {
    expect(fitFontSize("OK", 96, 470)).toBe(96);
    expect(fitFontSize("COMPTABILISÉ", 96, 470)).toBeLessThan(96);
    expect(fitFontSize("COMPTABILISÉ", 96, 470) * 12 * 0.64).toBeLessThanOrEqual(471);
  });
});
