export type PaginatedRowsResult<T> = {
  data: T[] | null;
  error: unknown;
};

/** Fetch every row in stable, inclusive ranges instead of silently stopping at the API row cap. */
export async function fetchAllPages<T>(
  fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  pageSize = 1000,
  maxPages = 50,
): Promise<PaginatedRowsResult<T>> {
  if (!Number.isInteger(pageSize) || pageSize < 1 || !Number.isInteger(maxPages) || maxPages < 1) {
    throw new RangeError("Les paramètres de pagination doivent être des entiers positifs.");
  }
  const rows: T[] = [];
  for (let page = 0; page < maxPages; page++) {
    const { data, error } = await fetchPage(page * pageSize, (page + 1) * pageSize - 1);
    if (error) return { data: null, error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < pageSize) return { data: rows, error: null };
  }
  return { data: null, error: new Error("Le volume dépasse la limite de sécurité de pagination.") };
}
