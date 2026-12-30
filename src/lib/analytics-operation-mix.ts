export type AnalyticsOperationMixItem = { label: string; value: number };

type DocumentCategory = { document_type?: string | null };
type ExpenseCategory = { category?: string | null };

function normalizeCategory(value: string | null | undefined, fallback: string): string {
  const normalized = value?.replaceAll("_", " ").trim().replace(/\\s+/g, " ");
  return normalized || fallback;
}

/**
 * Aggregate every eligible source row before the client receives its small
 * recent-record preview. The final "Autres catégories" bucket keeps the
 * treemap representative without silently dropping long-tail categories.
 */
export function buildAnalyticsOperationMix(
  documents: readonly DocumentCategory[],
  expenses: readonly ExpenseCategory[],
  maxCategories = 12,
): AnalyticsOperationMixItem[] {
  const counts = new Map<string, number>();
  for (const document of documents) {
    const label = normalizeCategory(document.document_type, "Documents commerciaux");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  for (const expense of expenses) {
    const label = normalizeCategory(expense.category, "Dépenses");
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const sorted = [...counts.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, "fr"));

  const limit = Math.max(1, Math.floor(Number.isFinite(maxCategories) ? maxCategories : 12));
  if (sorted.length <= limit) return sorted;
  const visibleCount = Math.max(0, limit - 1);
  const visible = sorted.slice(0, visibleCount);
  const remainder = sorted.slice(visibleCount).reduce((sum, item) => sum + item.value, 0);
  return [...visible, { label: "Autres catégories", value: remainder }];
}
