export type CashForecastDirection = "in" | "out";

export type CashForecastItem = {
  dueDate: string;
  amountMinor: string;
  direction: CashForecastDirection;
};

export type CashForecastBucket = {
  key: string;
  start: Date;
  end: Date;
  inflow: bigint;
  outflow: bigint;
  balance: bigint;
};

function dateAtUtcNoon(value: string): Date {
  const date = new Date(value + "T12:00:00.000Z");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError("Date de prévision invalide.");
  }
  return date;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

function monthStart(date: Date, offset: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1, 12));
}

export function applyForecastFactor(amountMinor: string, factorPercent: number): bigint {
  if (!/^[1-9]\d{0,18}$/.test(amountMinor) || !Number.isInteger(factorPercent) || factorPercent < 0 || factorPercent > 1000) {
    throw new RangeError("Montant ou coefficient de prévision invalide.");
  }
  // Round half up in integer minor units; never pass financial amounts through Number.
  return (BigInt(amountMinor) * BigInt(factorPercent) + 50n) / 100n;
}

export function ratioPercent(value: bigint, minimum: bigint, maximum: bigint): number {
  const range = maximum - minimum;
  if (range <= 0n) return 0;
  const clamped = value < minimum ? minimum : value > maximum ? maximum : value;
  // Convert only a bounded 0..10000 ratio to Number, never the source amount.
  return Number(((clamped - minimum) * 10_000n) / range) / 100;
}

export function buildCashForecastBuckets({
  items,
  startingBalance,
  today,
  horizonWeeks,
  view,
  inflowFactor,
  outflowFactor,
  incomingDelayDays,
}: {
  items: CashForecastItem[];
  startingBalance: string;
  today: string;
  horizonWeeks: number;
  view: "weekly" | "monthly";
  inflowFactor: number;
  outflowFactor: number;
  incomingDelayDays: number;
}): CashForecastBucket[] {
  if (!/^-?\d{1,19}$/.test(startingBalance)) throw new RangeError("Solde initial invalide.");
  if (![4, 13, 26].includes(horizonWeeks)) throw new RangeError("Horizon de prévision invalide.");
  if (!Number.isInteger(incomingDelayDays) || incomingDelayDays < 0 || incomingDelayDays > 365) {
    throw new RangeError("Retard simulé invalide.");
  }

  const startDate = dateAtUtcNoon(today);
  const count = view === "weekly" ? horizonWeeks : Math.ceil(horizonWeeks / 4.33);
  const buckets: CashForecastBucket[] = Array.from({ length: count }, (_, index) => {
    const start = view === "weekly" ? addDays(startDate, index * 7) : monthStart(startDate, index);
    const end = view === "weekly"
      ? addDays(start, 6)
      : addDays(monthStart(startDate, index + 1), -1);
    return { key: String(index), start, end, inflow: 0n, outflow: 0n, balance: 0n };
  });

  for (const item of items) {
    // Undated obligations are intentionally excluded from the projection.
    // The page reports them separately so users can complete their due dates.
    if (!item.dueDate) continue;
    const dueDate = dateAtUtcNoon(item.dueDate);
    const projectedDate = item.direction === "in" ? addDays(dueDate, incomingDelayDays) : dueDate;
    const bucket = buckets.find(candidate => projectedDate >= candidate.start && projectedDate <= candidate.end);
    if (!bucket) continue;
    const amount = applyForecastFactor(item.amountMinor, item.direction === "in" ? inflowFactor : outflowFactor);
    if (item.direction === "in") bucket.inflow += amount;
    else bucket.outflow += amount;
  }

  let balance = BigInt(startingBalance);
  for (const bucket of buckets) {
    balance += bucket.inflow - bucket.outflow;
    bucket.balance = balance;
  }
  return buckets;
}


export type CashForecastSankeyNode = { id: string; label: string; column: number };
export type CashForecastSankeyLink = { source: string; target: string; value: number; amount: bigint };
export type CashForecastSankeyData = { nodes: CashForecastSankeyNode[]; links: CashForecastSankeyLink[] };

/**
 * Builds a mathematically balanced cash-flow Sankey without converting monetary
 * amounts to floating point. The numeric value is only a bounded drawing ratio;
 * amount retains the exact minor-unit value for display and accessible tables.
 */
export function buildCashForecastSankey(
  startingBalance: string,
  buckets: Pick<CashForecastBucket, "inflow" | "outflow" | "balance">[],
): CashForecastSankeyData | null {
  if (!/^-?[0-9]{1,19}$/.test(startingBalance)) return null;

  const opening = BigInt(startingBalance);
  const inflows = buckets.reduce((sum, bucket) => sum + bucket.inflow, 0n);
  const outflows = buckets.reduce((sum, bucket) => sum + bucket.outflow, 0n);
  const closing = buckets.at(-1)?.balance ?? opening;
  const available = opening + inflows;

  // Negative balances cannot be represented honestly as positive Sankey flows.
  if (opening < 0n || inflows < 0n || outflows < 0n || closing < 0n || available <= 0n) return null;
  if (available !== outflows + closing) return null;

  const candidates = [
    { source: "opening", target: "available", amount: opening },
    { source: "inflows", target: "available", amount: inflows },
    { source: "available", target: "outflows", amount: outflows },
    { source: "available", target: "closing", amount: closing },
  ];
  const links: CashForecastSankeyLink[] = candidates
    .filter((link) => link.amount > 0n)
    .map((link) => ({
      source: link.source,
      target: link.target,
      amount: link.amount,
      value: Math.max(1, Number((link.amount * 1_000_000n) / available)),
    }));
  if (!links.length) return null;

  const allNodes: CashForecastSankeyNode[] = [
    { id: "opening", label: "Solde initial", column: 0 },
    { id: "inflows", label: "Encaissements", column: 0 },
    { id: "available", label: "Trésorerie disponible", column: 1 },
    { id: "outflows", label: "Décaissements", column: 2 },
    { id: "closing", label: "Solde projeté", column: 2 },
  ];
  const used = new Set(links.flatMap((link) => [link.source, link.target]));
  return { nodes: allNodes.filter((node) => used.has(node.id)), links };
}
