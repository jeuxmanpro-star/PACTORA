/** Only accept local absolute paths. URL parsers strip tab, CR and LF before
 * interpreting an authority, so validate control characters before parsing. */
export function safeNextPath(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/app";
  // Avoid a control-character regex (and its eslint exception) by checking code points.
  if (Array.from(value).some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return "/app";
  return value;
}
