export type ExpenseSummaryExpense = {
  status: string;
  total_minor: bigint | number | string;
};

export type ExpenseSummaryPayment = {
  amount_minor: bigint | number | string;
};

export type ExpenseRegisterSummary = {
  recordedMinor: bigint;
  committedMinor: bigint;
  paidCashMinor: bigint;
  outstandingMinor: bigint;
};

export function summarizeExpenseRegister(
  expenses: readonly ExpenseSummaryExpense[],
  payments: readonly ExpenseSummaryPayment[],
): ExpenseRegisterSummary {
  const recordedMinor = expenses
    .filter((expense) => expense.status !== "void")
    .reduce((sum, expense) => sum + BigInt(String(expense.total_minor)), 0n);

  const committedMinor = expenses
    .filter((expense) => ["approved", "partially_paid", "paid"].includes(expense.status))
    .reduce((sum, expense) => sum + BigInt(String(expense.total_minor)), 0n);

  const paidCashMinor = payments
    .reduce((sum, payment) => sum + BigInt(String(payment.amount_minor)), 0n);

  return {
    recordedMinor,
    committedMinor,
    paidCashMinor,
    outstandingMinor: committedMinor - paidCashMinor,
  };
}
