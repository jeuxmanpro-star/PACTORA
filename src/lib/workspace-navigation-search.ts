export function normalizeWorkspaceSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .trim();
}

export function matchesWorkspaceNavigationQuery(
  label: string,
  query: string,
  aliases: readonly string[] = [],
): boolean {
  if (!query) return true;
  return [label, ...aliases].some((value) =>
    normalizeWorkspaceSearchText(value).includes(query),
  );
}
