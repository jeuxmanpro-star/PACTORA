export type PageReadResult<T> = { data: T[]; error: unknown | null; truncated: boolean };
export type PageReader<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown | null }>;

/** Explicit range pagination prevents PostgREST row caps from masquerading as complete financial ledgers. */
export async function readAllPages<T>(readPage: PageReader<T>, options: { pageSize?: number; maxRows?: number } = {}): Promise<PageReadResult<T>> {
  const pageSize = options.pageSize ?? 500;
  const maxRows = options.maxRows ?? 10_000;
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) throw new RangeError("pageSize must be a positive safe integer");
  if (!Number.isSafeInteger(maxRows) || maxRows < pageSize || maxRows % pageSize !== 0) throw new RangeError("maxRows must be a safe integer multiple of pageSize");
  const rows: T[] = [];
  for (let from = 0; from <= maxRows; from += pageSize) {
    const { data, error } = await readPage(from, from + pageSize - 1);
    if (error) return { data: [], error, truncated: false };
    const page = data ?? [];
    if (from === maxRows && page.length > 0) return { data: [], error: null, truncated: true };
    rows.push(...page);
    if (page.length < pageSize) return { data: rows, error: null, truncated: false };
  }
  return { data: [], error: null, truncated: true };
}
