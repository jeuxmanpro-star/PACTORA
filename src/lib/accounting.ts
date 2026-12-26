import { currencyFractionDigits, parseMinorAmount } from "@/lib/money";

export const ACCOUNTING_MAPPING_KEYS = [
  "customer_receivable",
  "sales_revenue",
  "output_tax",
  "cash",
  "bank",
  "mobile_money",
  "card_clearing",
  "cheque_clearing",
  "other_treasury",
  "supplier_payable",
  "expense_cost",
] as const;

export type AccountingMappingKey = (typeof ACCOUNTING_MAPPING_KEYS)[number];
export type AccountingMappingAccount = {
  account_class: number;
  account_type: string;
};

export function isEligibleAccountingMappingAccount(
  mappingKey: AccountingMappingKey,
  account: AccountingMappingAccount,
): boolean {
  switch (mappingKey) {
    case "customer_receivable":
      return account.account_class === 4 && account.account_type === "asset";
    case "sales_revenue":
      return account.account_class === 7 && account.account_type === "income";
    case "output_tax":
      return account.account_class === 4 && account.account_type === "liability";
    case "supplier_payable":
      return account.account_class === 4 && account.account_type === "liability";
    case "expense_cost":
      return account.account_class === 6 && account.account_type === "expense";
    case "cash":
    case "bank":
    case "mobile_money":
    case "card_clearing":
    case "cheque_clearing":
    case "other_treasury":
      return account.account_class === 5 && account.account_type === "asset";
  }
  return false;
}

export type AccountingStatusFilter = "all" | "posted" | "reversed";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ACCOUNT_TYPES = ["asset", "liability", "equity", "income", "expense"] as const;

export type JournalSide = "debit" | "credit";
export type ManualJournalLineInput = {
  account_id: string;
  side: JournalSide;
  amount_minor: string;
  memo: string | null;
};

export type ManualJournalValue = {
  organizationId: string;
  entryDate: string;
  currency: string;
  description: string;
  idempotencyKey: string;
  lines: ManualJournalLineInput[];
};

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: "invalid" | "unbalanced" };

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function normalizeCurrency(value: string): string | null {
  const currency = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) return null;
  try {
    currencyFractionDigits(currency);
    return currency;
  } catch {
    return null;
  }
}

function stringArray(formData: FormData, key: string): string[] | null {
  const values = formData.getAll(key);
  if (values.some((value) => typeof value !== "string")) return null;
  return values as string[];
}

export function parseManualJournalForm(formData: FormData): ParseResult<ManualJournalValue> {
  const organizationId = String(formData.get("organizationId") ?? "").trim();
  const entryDate = String(formData.get("entryDate") ?? "").trim();
  const currency = normalizeCurrency(String(formData.get("currency") ?? ""));
  const description = String(formData.get("description") ?? "").trim();
  const idempotencyKey = String(formData.get("idempotencyKey") ?? "").trim();
  const accountIds = stringArray(formData, "lineAccountId");
  const sides = stringArray(formData, "lineSide");
  const amounts = stringArray(formData, "lineAmount");
  const memos = stringArray(formData, "lineMemo");

  if (
    !isUuid(organizationId) || !isValidIsoDate(entryDate) || !currency
    || description.length < 3 || description.length > 500 || !isUuid(idempotencyKey)
    || !accountIds || !sides || !amounts || !memos
  ) {
    return { ok: false, reason: "invalid" };
  }
  const count = accountIds.length;
  if (count < 2 || count > 20 || sides.length !== count || amounts.length !== count || memos.length !== count) {
    return { ok: false, reason: "invalid" };
  }

  const lines: ManualJournalLineInput[] = [];
  let debitTotal = 0n;
  let creditTotal = 0n;
  for (let index = 0; index < count; index += 1) {
    const accountId = accountIds[index].trim();
    const side = sides[index];
    const memo = memos[index].trim();
    if (!isUuid(accountId) || (side !== "debit" && side !== "credit") || memo.length > 500) {
      return { ok: false, reason: "invalid" };
    }
    let amount: bigint | null;
    try {
      amount = parseMinorAmount(amounts[index], currency);
    } catch {
      amount = null;
    }
    if (amount === null || amount <= 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) {
      return { ok: false, reason: "invalid" };
    }
    if (side === "debit") debitTotal += amount;
    else creditTotal += amount;
    lines.push({ account_id: accountId, side, amount_minor: amount.toString(), memo: memo || null });
  }

  if (debitTotal <= 0n || debitTotal !== creditTotal) {
    return { ok: false, reason: "unbalanced" };
  }
  return { ok: true, value: { organizationId, entryDate, currency, description, idempotencyKey, lines } };
}

export type CustomAccountValue = {
  organizationId: string;
  code: string;
  name: string;
  accountClass: number;
  type: (typeof ACCOUNT_TYPES)[number];
  normalSide: JournalSide;
};

export function parseCustomAccountForm(formData: FormData): ParseResult<CustomAccountValue> {
  const organizationId = String(formData.get("organizationId") ?? "").trim();
  const code = String(formData.get("accountCode") ?? "").trim();
  const name = String(formData.get("accountName") ?? "").trim();
  const classRaw = String(formData.get("accountClass") ?? "").trim();
  const type = String(formData.get("accountType") ?? "");
  const normalSide = String(formData.get("normalSide") ?? "");
  if (
    !isUuid(organizationId) || !/^\d{2,12}$/.test(code) || name.length < 2 || name.length > 160
    || !/^[1-8]$/.test(classRaw) || !(ACCOUNT_TYPES as readonly string[]).includes(type)
    || (normalSide !== "debit" && normalSide !== "credit")
  ) {
    return { ok: false, reason: "invalid" };
  }
  return {
    ok: true,
    value: {
      organizationId,
      code,
      name,
      accountClass: Number(classRaw),
      type: type as CustomAccountValue["type"],
      normalSide,
    },
  };
}

export type ReversalValue = {
  organizationId: string;
  journalId: string;
  entryDate: string;
  reason: string;
};

export function parseReversalForm(formData: FormData): ParseResult<ReversalValue> {
  const organizationId = String(formData.get("organizationId") ?? "").trim();
  const journalId = String(formData.get("journalId") ?? "").trim();
  const entryDate = String(formData.get("entryDate") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!isUuid(organizationId) || !isUuid(journalId) || !isValidIsoDate(entryDate) || reason.length < 3 || reason.length > 500) {
    return { ok: false, reason: "invalid" };
  }
  return { ok: true, value: { organizationId, journalId, entryDate, reason } };
}

export function parseAccountingFilters(
  input: { currency?: string; status?: string },
  fallbackCurrency: string,
): { currency: string; status: AccountingStatusFilter } {
  const currency = input.currency ? normalizeCurrency(input.currency) : null;
  const status: AccountingStatusFilter = input.status === "posted" || input.status === "reversed" ? input.status : "all";
  return { currency: currency ?? fallbackCurrency, status };
}

export type AccountSummaryRow = {
  id: string;
  account_code: string;
  account_name: string;
  account_class: number;
  account_type: string;
  is_active: boolean;
  is_postable: boolean;
};

export type TrialBalanceSourceRow = {
  account_id: string;
  currency?: string | null;
  debit_total_minor: string | number;
  credit_total_minor: string | number;
  net_balance_minor: string | number;
};

export type TrialBalanceDisplayRow = {
  account_id: string;
  account_code: string;
  account_name: string;
  account_class: number;
  currency: string;
  debit_total_minor: string;
  credit_total_minor: string;
  net_balance_minor: string;
};

export function buildTrialBalanceRows(
  accounts: AccountSummaryRow[],
  balances: TrialBalanceSourceRow[],
  currency: string,
): { rows: TrialBalanceDisplayRow[]; totalDebit: bigint; totalCredit: bigint } {
  let totalDebit = 0n;
  let totalCredit = 0n;
  const rows = accounts.map((account) => {
    const match = balances.find((row) => row.account_id === account.id && (row.currency ?? currency) === currency);
    const debit = BigInt(String(match?.debit_total_minor ?? 0));
    const credit = BigInt(String(match?.credit_total_minor ?? 0));
    totalDebit += debit;
    totalCredit += credit;
    return {
      account_id: account.id,
      account_code: account.account_code,
      account_name: account.account_name,
      account_class: account.account_class,
      currency,
      debit_total_minor: debit.toString(),
      credit_total_minor: credit.toString(),
      net_balance_minor: BigInt(String(match?.net_balance_minor ?? 0)).toString(),
    };
  });
  return { rows, totalDebit, totalCredit };
}
