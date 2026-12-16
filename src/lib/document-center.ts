export const DOCUMENT_TYPES = ["quote", "invoice", "receipt", "contract", "purchase_order", "delivery_note", "identity", "other"] as const;
export const DOCUMENT_PAGE_SIZE = 20;

export type DocumentCenterStatus = "all" | "active" | "archived";
export type DocumentCenterType = "all" | typeof DOCUMENT_TYPES[number];
export type DocumentCenterSort = "recent" | "oldest" | "title";
export type DocumentCenterFilters = {
  query: string;
  status: DocumentCenterStatus;
  documentType: DocumentCenterType;
  sort: DocumentCenterSort;
  page: number;
};
export type RawDocumentCenterSearch = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

function safePage(value: string): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10_000) : 1;
}

export function parseDocumentCenterFilters(raw: RawDocumentCenterSearch): DocumentCenterFilters {
  const requestedStatus = first(raw.status);
  const requestedType = first(raw.type);
  const requestedSort = first(raw.sort);
  return {
    query: first(raw.q).trim().replace(/[%_]/g, "").slice(0, 100),
    status: (["active", "archived"].includes(requestedStatus) ? requestedStatus : "all") as DocumentCenterStatus,
    documentType: (DOCUMENT_TYPES.includes(requestedType as typeof DOCUMENT_TYPES[number]) ? requestedType : "all") as DocumentCenterType,
    sort: (["recent", "oldest", "title"].includes(requestedSort) ? requestedSort : "recent") as DocumentCenterSort,
    page: safePage(first(raw.page)),
  };
}

export function buildDocumentCenterHref(organizationId: string, filters: DocumentCenterFilters, page: number): string {
  const values = new URLSearchParams();
  if (filters.query) values.set("q", filters.query);
  if (filters.status !== "all") values.set("status", filters.status);
  if (filters.documentType !== "all") values.set("type", filters.documentType);
  if (filters.sort !== "recent") values.set("sort", filters.sort);
  if (page > 1) values.set("page", String(page));
  const suffix = values.toString();
  return `/app/${organizationId}/files${suffix ? `?${suffix}` : ""}`;
}

export function documentCenterPageCount(total: number): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / DOCUMENT_PAGE_SIZE));
}
