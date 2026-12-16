/** Compare a computed SHA-256 digest with the immutable digest registered at upload. */
export function documentIntegrityMatches(actual: string, expected: string | null): boolean {
  return Boolean(expected && /^[a-f0-9]{64}$/.test(expected) && actual === expected);
}
