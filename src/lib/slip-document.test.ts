import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect, it } from "vitest";
import {
  amountInWords, changeSlipKind, computeSlipTotals, createSlipDocument, encodeCode39, frenchNumberWords,
  getNextSlipKindIndex, getSlipTemplates, layoutSlip, parseSlipDocument, slipFormats, slipKinds, toPrintableText, validateSlip,
  type SlipDocument, type SlipMeasure,
} from "./slip-document";
import { createSlipMeasurer, renderSlipPdf } from "./slip-document-pdf";

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function ticket(overrides: Partial<SlipDocument> = {}): SlipDocument {
  return {
    ...createSlipDocument({ kind: "sales_receipt", issuerName: "Boutique Wend-Kuuni", currency: "XOF", date: "2026-12-25", time: "09:30" }),
    lines: [{ label: "Riz 5 kg", quantity: "2", unitPrice: "1 500" }, { label: "Huile", quantity: "1,5", unitPrice: "1000" }],
    ...overrides,
  };
}

let measure: SlipMeasure;
beforeAll(async () => { measure = await createSlipMeasurer(); });

describe("slip totals", () => {
  it("adds lines, applies the discount and extracts an included tax", () => {
    const totals = computeSlipTotals(ticket({ discount: "500", taxRate: "18", taxIncluded: true, amountTendered: "5000" }));
    expect(totals.lineTotals).toEqual([3000n, 1500n]);
    expect(totals.subtotal).toBe(4500n);
    expect(totals.total).toBe(4000n);
    expect(totals.tax).toBe(610n);
    expect(totals.change).toBe(1000n);
  });

  it("adds the tax on top when it is not included", () => {
    const totals = computeSlipTotals(ticket({ currency: "EUR", lines: [{ label: "Service", quantity: "1", unitPrice: "10,00" }], taxRate: "20", taxIncluded: false }));
    expect(totals.tax).toBe(200n);
    expect(totals.total).toBe(1200n);
  });

  it("computes what is left to pay after a deposit", () => {
    const doc = { ...createSlipDocument({ kind: "deposit_receipt", issuerName: "A", currency: "XOF", date: "2026-12-25" }), amount: "25000", totalDue: "100 000" };
    expect(computeSlipTotals(doc).remaining).toBe(75000n);
  });
});

describe("slip validation", () => {
  it("accepts a complete ticket and refuses an empty one", () => {
    expect(validateSlip(ticket())).toEqual([]);
    expect(validateSlip(ticket({ lines: [{ label: "", quantity: "1", unitPrice: "" }] }))).toContain("Ajoutez au moins un article.");
  });

  it("refuses a payment lower than the total, a bad quantity and an oversized discount", () => {
    expect(validateSlip(ticket({ amountTendered: "100" }))).toContain("Le montant reçu est inférieur au total à payer.");
    expect(validateSlip(ticket({ lines: [{ label: "Riz", quantity: "0", unitPrice: "100" }] })).join(" ")).toMatch(/quantité/);
    expect(validateSlip(ticket({ discount: "999999" }))).toContain("La remise dépasse le sous-total.");
  });

  it("checks vouchers and coupons", () => {
    const coupon = { ...createSlipDocument({ kind: "discount_coupon", issuerName: "A", currency: "XOF", date: "2026-12-25" }), discountValue: "150" };
    expect(validateSlip(coupon)).toContain("La réduction doit être un pourcentage entre 0 et 100.");
    expect(validateSlip({ ...coupon, discountValue: "15", validFrom: "2027-02-01", validUntil: "2027-01-01" })).toEqual(["La fin de validité précède le début."]);
    expect(validateSlip({ ...coupon, discountValue: "15", code: "NOËL" }).join(" ")).toMatch(/code-barres/);
    const voucher = createSlipDocument({ kind: "gift_voucher", issuerName: "A", currency: "XOF", date: "2026-12-25" });
    expect(validateSlip(voucher)).toContain("Indiquez un montant supérieur à zéro.");
  });
});

describe("amount in words", () => {
  it.each([
    [71n, "soixante et onze"], [80n, "quatre-vingts"], [91n, "quatre-vingt-onze"], [200n, "deux cents"], [201n, "deux cent un"],
    [1000n, "mille"], [80000n, "quatre-vingt mille"], [200000n, "deux cent mille"], [1_000_001n, "un million un"],
  ])("writes %s", (value, words) => { expect(frenchNumberWords(value)).toBe(words); });

  it("names the currency and its cents", () => {
    expect(amountInWords(1500n, "XOF")).toBe("Mille cinq cents francs CFA");
    expect(amountInWords(1_000_000n, "XOF")).toBe("Un million de francs CFA");
    expect(amountInWords(1250n, "EUR")).toBe("Douze euros et cinquante centimes");
    expect(amountInWords(100n, "EUR")).toBe("Un euro");
  });
});

describe("code 39", () => {
  it("encodes with start and stop characters", () => {
    const code = encodeCode39("a");
    expect(code?.width).toBe(47);
    expect(code?.bars).toHaveLength(15);
  });
  it("refuses characters outside the alphabet", () => {
    expect(encodeCode39("NOËL")).toBeNull();
    expect(encodeCode39("A*B")).toBeNull();
    expect(encodeCode39("")).toBeNull();
  });
});

describe("slip type selector keyboard navigation", () => {
  it("moves through options in both directions and wraps at either end", () => {
    expect(getNextSlipKindIndex(0, "ArrowLeft")).toBe(slipKinds.length - 1);
    expect(getNextSlipKindIndex(slipKinds.length - 1, "ArrowRight")).toBe(0);
    expect(getNextSlipKindIndex(2, "ArrowDown")).toBe(3);
    expect(getNextSlipKindIndex(2, "ArrowUp")).toBe(1);
  });

  it("supports Home and End and ignores unsupported keys or invalid indices", () => {
    expect(getNextSlipKindIndex(3, "Home")).toBe(0);
    expect(getNextSlipKindIndex(1, "End")).toBe(slipKinds.length - 1);
    expect(getNextSlipKindIndex(1, "Enter")).toBeNull();
    expect(getNextSlipKindIndex(-1, "ArrowRight")).toBeNull();
    expect(getNextSlipKindIndex(slipKinds.length, "ArrowLeft")).toBeNull();
  });
});

describe("slip model", () => {
  it("offers at least 20 styles for every kind", () => {
    for (const kind of slipKinds) expect(getSlipTemplates(kind.id).length).toBeGreaterThanOrEqual(20);
  });

  it("round-trips an exported model and refuses tampered ones", () => {
    const doc = ticket({ logo: { dataUrl: PNG, width: 1, height: 1 } });
    expect(parseSlipDocument(JSON.parse(JSON.stringify(doc)))).toEqual(doc);
    expect(parseSlipDocument({ ...doc, extra: 1 })).toBeNull();
    expect(parseSlipDocument({ ...doc, logo: { dataUrl: "data:image/svg+xml;base64,AAAA", width: 1, height: 1 } })).toBeNull();
    expect(parseSlipDocument({ ...doc, templateId: "receipt-unknown" })).toBeNull();
    expect(parseSlipDocument({ ...doc, currency: "ZZZZ" })).toBeNull();
  });

  it("keeps what was typed when the kind changes", () => {
    const next = changeSlipKind({ ...ticket(), templateId: "receipt-luxury" }, "gift_voucher");
    expect(next.issuer.name).toBe("Boutique Wend-Kuuni");
    expect(next.title).toBe("BON CADEAU");
    expect(next.templateId).toBe("coupon-luxury");
    expect(next.number).toBe("BC-20261225-0930");
    expect(next.format).toBe("third");
  });

  it("replaces characters the PDF fonts cannot draw", () => {
    expect(toPrintableText("Café\u00A0€ 🎁")).toBe("Café € ??".replace("??", toPrintableText("🎁")));
    expect(toPrintableText("🎁")).toMatch(/^\?+$/);
  });
});

describe("slip layout", () => {
  it("prints a thermal ticket in black on one roll-length page", () => {
    const layout = layoutSlip(ticket({ templateId: "receipt-vibrant", amountTendered: "5000" }), measure);
    expect(layout.pages).toHaveLength(1);
    expect(layout.pages[0].width).toBeCloseTo(226.77, 1);
    expect(layout.style.accent).toBe("#000000");
    const texts = layout.pages[0].ops.filter((op) => op.type === "text");
    expect(texts.some((op) => op.type === "text" && op.text.includes("Monnaie rendue"))).toBe(true);
  });

  it("never lets text leave the paper, on every format and kind", () => {
    for (const kind of slipKinds) for (const format of slipFormats) {
      const base = createSlipDocument({ kind: kind.id, issuerName: "Établissements Ouédraogo & Frères International SARL", currency: "XOF", date: "2026-12-25" });
      const doc: SlipDocument = {
        ...base, format: format.id, amount: "1250000", totalDue: "2000000", discountValue: "15", code: "NOEL-2026",
        purpose: "Règlement de la facture n° 2026-0042 pour la fourniture de matériel", conditions: "Non remboursable. ".repeat(12),
        lines: [{ label: "Désignationtrèslonguesansaucunespacepourvérifierlacoupure", quantity: "3", unitPrice: "125000" }],
        issuer: { ...base.issuer, address: "Avenue Kwame Nkrumah, Ouagadougou", phone: "+226 70 00 00 00", email: "contact@exemple.bf", taxId: "IFU 00012345A" },
        party: { name: "Madame Aïssata Compaoré", phone: "+226 76 00 00 00" },
      };
      const layout = layoutSlip(doc, measure);
      for (const page of layout.pages) for (const op of page.ops) {
        if (op.type !== "text") continue;
        const where = `${kind.id}/${format.id}: ${op.text}`;
        expect(op.x, where).toBeGreaterThanOrEqual(-0.01);
        expect(op.x + measure(op.text, op.font, op.size), where).toBeLessThanOrEqual(page.width + 0.01);
        expect(op.y, where).toBeLessThanOrEqual(page.height + 0.01);
      }
    }
  });

  it("paginates a long ticket on A4 and puts the stamp on the last page", () => {
    const lines = Array.from({ length: 150 }, (_, index) => ({ label: `Article ${index + 1}`, quantity: "1", unitPrice: "100" }));
    const layout = layoutSlip(ticket({ format: "a4", lines, stamp: { dataUrl: PNG, width: 200, height: 100, cx: 0.5, cy: 0.25, widthRatio: 0.2, rotation: -8, opacity: 0.9 } }), measure);
    expect(layout.pages.length).toBeGreaterThan(1);
    expect(layout.totals.total).toBe(15000n);
    for (const page of layout.pages.slice(0, -1)) expect(page.ops.some((op) => op.type === "image" && op.role === "stamp")).toBe(false);
    const last = layout.pages[layout.pages.length - 1];
    const stamp = last.ops.find((op) => op.type === "image" && op.role === "stamp");
    expect(stamp && stamp.type === "image" ? stamp.x + stamp.w / 2 : null).toBeCloseTo(last.width / 2, 3);
    expect(stamp && stamp.type === "image" ? stamp.h : null).toBeCloseTo(last.width * 0.1, 3);
  });
});

describe("slip pdf", () => {
  it("produces a readable PDF with the same page count and size as the layout", async () => {
    const { bytes, layout } = await renderSlipPdf(ticket({ format: "a5", logo: { dataUrl: PNG, width: 1, height: 1 }, stamp: { dataUrl: PNG, width: 1, height: 1, cx: 0.7, cy: 0.8, widthRatio: 0.2, rotation: 12, opacity: 0.8 } }));
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(layout.pages.length);
    expect(pdf.getPage(0).getWidth()).toBeCloseTo(419.53, 1);
    expect(pdf.getTitle()).toContain("TICKET DE CAISSE");
  });
});
