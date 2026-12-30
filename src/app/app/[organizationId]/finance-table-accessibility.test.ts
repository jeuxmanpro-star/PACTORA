import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const budgets = readFileSync(new URL("./budgets/page.tsx", import.meta.url), "utf8");
const expenses = readFileSync(new URL("./expenses/page.tsx", import.meta.url), "utf8");
const accounting = readFileSync(new URL("./accounting/page.tsx", import.meta.url), "utf8");

describe("financial data table keyboard access", () => {
  it("makes budget and expense table regions keyboard-focusable and named", () => {
    expect(budgets).toMatch(/className="budget-table-wrap" role="region" aria-label=\{\x60Suivi du budget/);
    expect(budgets).toMatch(/className="budget-table-wrap"[^>]*tabIndex=\{0\}/);
    expect(expenses).toMatch(/className="expense-table-wrap" role="region" aria-label=\{\x60Lignes de la dépense/);
    expect(expenses).toMatch(/className="expense-table-wrap"[^>]*tabIndex=\{0\}/);
  });

  it("names both the accounting balance and journal-line scroll regions", () => {
    expect(accounting).toMatch(/className="accounting-table-wrap" role="region" aria-label=\{\x60Balance des comptes/);
    expect(accounting).toMatch(/className="accounting-table-wrap"[^>]*tabIndex=\{0\}/);
    expect(accounting).toMatch(/aria-label=\{\x60Lignes de la pièce comptable/);
    expect(accounting.match(/className="accounting-table-wrap"/g)).toHaveLength(2);
  });
});
