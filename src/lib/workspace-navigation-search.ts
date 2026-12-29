export function normalizeWorkspaceSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\\u0300-\\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .trim();
}

export function matchesWorkspaceNavigationQuery(
  label: string,
  query: string,
  aliases: readonly string[] = [],
): boolean {
  if (!query) return true;
  const normalizedQuery = normalizeWorkspaceSearchText(query);
  return [label, ...aliases].some((value) =>
    normalizeWorkspaceSearchText(value).includes(normalizedQuery),
  );
}

/** Scores a command against every word typed by the user, ignoring French accents. */
export function scoreWorkspaceCommandMatch(
  label: string,
  description: string,
  keywords: readonly string[],
  query: string,
): number | null {
  const normalizedQuery = normalizeWorkspaceSearchText(query);
  if (!normalizedQuery) return 0;

  const normalizedLabel = normalizeWorkspaceSearchText(label);
  const normalizedDescription = normalizeWorkspaceSearchText(description);
  const normalizedKeywords = keywords.map(normalizeWorkspaceSearchText);
  const searchable = [normalizedLabel, normalizedDescription, ...normalizedKeywords];
  const words = normalizedQuery.split(/\\s+/).filter(Boolean);

  if (!words.every((word) => searchable.some((value) => value.includes(word)))) {
    return null;
  }

  return words.reduce((score, word) => {
    if (normalizedLabel.includes(word)) return score + 5;
    if (normalizedKeywords.some((keyword) => keyword.includes(word))) return score + 2;
    return score + 1;
  }, normalizedLabel === normalizedQuery ? 10 : 0);
}
