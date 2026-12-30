/**
 * Native PACTORA Code 39 encoder.
 *
 * Produces deterministic, standards-based Code 39 bar/space runs and SVG.
 * Input is normalized to uppercase; unsupported characters are rejected.
 * The optional Mod-43 check character is useful for workflows that require it.
 */
const PATTERNS: Record<string, string> = {
  "*":"nwnnwnwnn",
  "0":"nnnwwnwnn","1":"wnnwnnnnw","2":"nnwwnnnnw","3":"wnwwnnnnn",
  "4":"nnnwwnnnw","5":"wnnwwnnnn","6":"nnwwwnnnn","7":"nnnwnnwnw",
  "8":"wnnwnnwnn","9":"nnwwnnwnn","A":"wnnnnwnnw","B":"nnwnnwnnw",
  "C":"wnwnnwnnn","D":"nnnnwwnnw","E":"wnnnwwnnn","F":"nnwnwwnnn",
  "G":"nnnnnwwnw","H":"wnnnnwwnn","I":"nnwnnwwnn","J":"nnnnwwwnn",
  "K":"wnnnnnnww","L":"nnwnnnnww","M":"wnwnnnnwn","N":"nnnnwnnww",
  "O":"wnnnwnnwn","P":"nnwnwnnwn","Q":"nnnnnnwww","R":"wnnnnnwwn",
  "S":"nnwnnnwwn","T":"nnnnwnwwn","U":"wwnnnnnnw","V":"nwwnnnnnw",
  "W":"wwwnnnnnn","X":"nwnnwnnnw","Y":"wwnnwnnnn","Z":"nwwnwnnnn",
  "-":"nwnnnnwnw",".":"wwnnnnwnn"," ":"nwwnnnwnn","$":"nwnwnwnnn",
  "/":"nwnwnnnwn","+":"nwnnnwnwn","%":"nnnwnwnwn",
};
const CHECK_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%";
const ALLOWED = new Set([...CHECK_ALPHABET]);

export type Code39Options = {
  moduleWidth?: number;
  wideRatio?: number;
  height?: number;
  quietZone?: number;
  includeChecksum?: boolean;
  showText?: boolean;
};

export type Code39Result = {
  value: string;
  encodedValue: string;
  checksum: string | null;
  runs: Array<{ bar: boolean; modules: number }>;
  moduleCount: number;
};

export class Code39InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Code39InputError";
  }
}

export function encodeCode39(input: string, includeChecksum = false): Code39Result {
  if (typeof input !== "string" || !input.trim()) {
    throw new Code39InputError("Saisissez une valeur à encoder.");
  }
  const value = input.toUpperCase();
  if (value.length > 80) throw new Code39InputError("Code 39 limité à 80 caractères.");
  const invalid = [...value].find((character) => !ALLOWED.has(character));
  if (invalid) throw new Code39InputError(`Caractère non pris en charge par Code 39 : "${invalid}".`);

  const checksum = includeChecksum
    ? CHECK_ALPHABET[[...value].reduce((sum, character) => sum + CHECK_ALPHABET.indexOf(character), 0) % 43]
    : null;
  const encodedValue = value + (checksum ?? "");
  const symbols = `*${encodedValue}*`;
  const runs: Array<{ bar: boolean; modules: number }> = [];
  let bar = true;
  for (let symbolIndex = 0; symbolIndex < symbols.length; symbolIndex++) {
    const pattern = PATTERNS[symbols[symbolIndex]];
    if (!pattern) throw new Code39InputError("Symbole Code 39 indisponible.");
    for (const width of pattern) {
      runs.push({ bar, modules: width === "w" ? 3 : 1 });
      bar = !bar;
    }
    if (symbolIndex < symbols.length - 1) {
      runs.push({ bar: false, modules: 1 });
      bar = true;
    }
  }
  return {
    value,
    encodedValue,
    checksum,
    runs,
    moduleCount: runs.reduce((total, run) => total + run.modules, 0),
  };
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[character] ?? character);
}

export function renderCode39Svg(input: string, options: Code39Options = {}): string {
  const result = encodeCode39(input, options.includeChecksum ?? false);
  const moduleWidth = options.moduleWidth ?? 2;
  const wideRatio = options.wideRatio ?? 3;
  const height = options.height ?? 96;
  const quietZone = options.quietZone ?? 10;
  const showText = options.showText ?? true;
  for (const [name, value, min, max] of [
    ["moduleWidth", moduleWidth, 1, 8],
    ["wideRatio", wideRatio, 2, 3],
    ["height", height, 24, 512],
    ["quietZone", quietZone, 10, 40],
  ] as const) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Code39InputError(`${name} doit être compris entre ${min} et ${max}.`);
    }
  }
  const width = (result.moduleCount + quietZone * 2) * moduleWidth;
  const textHeight = showText ? 24 : 0;
  let cursor = quietZone * moduleWidth;
  const rectangles: string[] = [];
  for (const run of result.runs) {
    const runWidth = run.modules === 3 ? wideRatio * moduleWidth : moduleWidth;
    if (run.bar) rectangles.push(`<rect x="${cursor}" y="0" width="${runWidth}" height="${height}"/>`);
    cursor += runWidth;
  }
  const label = showText
    ? `<text x="${width / 2}" y="${height + 18}" text-anchor="middle" font-family="Arial,sans-serif" font-size="14" fill="#111827">${escapeXml(result.encodedValue)}</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Code-barres Code 39 ${escapeXml(result.encodedValue)}" width="${width}" height="${height + textHeight}" viewBox="0 0 ${width} ${height + textHeight}"><title>Code 39 ${escapeXml(result.encodedValue)}</title><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rectangles.join("")}</g>${label}</svg>`;
}
