export type ExpenseSummaryExpense = {
  status: string;
  total_minor: bigint | number | string;
};

export type ExpenseSummaryPayment = {
  amount_minor: bigint | number | string;
};

export type ExpenseSummaryCredit = {
  amount_minor: bigint | number | string;
};

export type ExpenseRegisterSummary = {
  recordedMinor: bigint;
  committedMinor: bigint;
  paidCashMinor: bigint;
  creditedMinor: bigint;
  outstandingMinor: bigint;
};

export function summarizeExpenseRegister(
  expenses: readonly ExpenseSummaryExpense[],
  payments: readonly ExpenseSummaryPayment[],
  credits: readonly ExpenseSummaryCredit[] = [],
): ExpenseRegisterSummary {
  const recordedMinor = expenses
    .filter((expense) => expense.status !== "void")
    .reduce((sum, expense) => sum + BigInt(String(expense.total_minor)), 0n);

  const committedMinor = expenses
    .filter((expense) => ["approved", "partially_paid", "paid"].includes(expense.status))
    .reduce((sum, expense) => sum + BigInt(String(expense.total_minor)), 0n);

  const paidCashMinor = payments
    .reduce((sum, payment) => sum + BigInt(String(payment.amount_minor)), 0n);

  const creditedMinor = credits.reduce((sum, credit) => sum + BigInt(String(credit.amount_minor)), 0n);

  return {
    recordedMinor,
    committedMinor,
    paidCashMinor,
    creditedMinor,
    outstandingMinor: committedMinor - paidCashMinor - creditedMinor,
  };
}


export type CurrencyExpenseSummary = {
  currency: string;
  recordedMinor: bigint;
  committedMinor: bigint;
  paidCashMinor: bigint;
  creditedMinor: bigint;
  outstandingMinor: bigint;
};

export function summarizeExpenseRegisterByCurrency(
  expenses: readonly (ExpenseSummaryExpense & { currency: string })[],
  payments: readonly (ExpenseSummaryPayment & { currency: string })[],
  credits: readonly (ExpenseSummaryCredit & { currency: string })[] = [],
): CurrencyExpenseSummary[] {
  const summaries = new Map<string, CurrencyExpenseSummary>();
  const get = (currency: string) => {
    const existing = summaries.get(currency);
    if (existing) return existing;
    const created = { currency, recordedMinor: 0n, committedMinor: 0n, paidCashMinor: 0n, creditedMinor: 0n, outstandingMinor: 0n };
    summaries.set(currency, created);
    return created;
  };
  for (const expense of expenses) {
    const summary = get(expense.currency);
    const amount = BigInt(String(expense.total_minor));
    if (expense.status !== "void") summary.recordedMinor += amount;
    if (["approved", "partially_paid", "paid"].includes(expense.status)) summary.committedMinor += amount;
  }
  for (const payment of payments) {
    get(payment.currency).paidCashMinor += BigInt(String(payment.amount_minor));
  }
  for (const credit of credits) {
    get(credit.currency).creditedMinor += BigInt(String(credit.amount_minor));
  }
  for (const summary of summaries.values()) {
    summary.outstandingMinor = summary.committedMinor - summary.paidCashMinor - summary.creditedMinor;
  }
  return [...summaries.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}
