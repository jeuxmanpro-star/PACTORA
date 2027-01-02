import { parseMinorAmount } from "./money";

export type PersonalFinanceEntry = {
  id: string; entry_type: "income" | "expense"; amount_minor: string | number;
  currency_code: string; category: string; description: string; merchant: string | null;
  payment_method: string; occurred_on: string; created_at: string;
};

/** No currency conversion: all views must use the same filtered source. */
export function filterPersonalEntries(entries: PersonalFinanceEntry[], currency: string, month: string) {
  return entries.filter(entry => entry.currency_code === currency && (!month || entry.occurred_on.slice(0, 7) === month));
}

export function summarizePersonalFinance(entries: PersonalFinanceEntry[]) {
  let income = 0n, expense = 0n, incomeCount = 0, expenseCount = 0;
  const grouped = new Map<string, { amount: bigint; count: number }>();
  for (const entry of entries) {
    const amount = BigInt(entry.amount_minor);
    if (entry.entry_type === "income") { income += amount; incomeCount++; }
    else {
      expense += amount; expenseCount++;
      const group = grouped.get(entry.category) ?? { amount: 0n, count: 0 };
      group.amount += amount; group.count++;
      grouped.set(entry.category, group);
    }
  }
  const categories = [...grouped].map(([category, group]) => ({
    category, ...group, percentage: expense ? Number(group.amount * 10000n / expense) / 100 : 0,
  })).sort((a, b) => a.amount === b.amount ? a.category.localeCompare(b.category, "fr") : a.amount > b.amount ? -1 : 1);
  return { income, expense, balance: income - expense, categories, incomeCount, expenseCount };
}

export function parsePersonalAmount(value: string, currency: string): bigint | null {
  const amount = parseMinorAmount(value, currency);
  return amount !== null && amount > 0n && amount <= 1000000000000000n ? amount : null;
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  // CSV quoting alone does not stop spreadsheet formula execution.
  const safe = /^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function personalFinanceCsv(entries: PersonalFinanceEntry[]) {
  const rows = [["Date", "Type", "Montant mineur", "Devise", "Catégorie", "Description", "Commerçant", "Paiement"],
    ...entries.map(entry => [entry.occurred_on, entry.entry_type, String(entry.amount_minor), entry.currency_code,
      entry.category, entry.description, entry.merchant ?? "", entry.payment_method])];
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(";")).join("\r\n");
}
