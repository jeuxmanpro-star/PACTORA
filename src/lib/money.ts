export function currencyFractionDigits(currency: string): number {
  try {
    return new Intl.NumberFormat("fr-FR", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 0;
  } catch {
    throw new RangeError("Devise ISO 4217 invalide.");
  }
}

export function formatMinorAmount(amount: bigint | number | string, currency: string): string {
  const value = typeof amount === "bigint" ? amount : BigInt(String(amount));
  const digits = currencyFractionDigits(currency);
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const divisor = 10n ** BigInt(digits);
  const whole = absolute / divisor;
  const fraction = absolute % divisor;
  const formattedWhole = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(whole);
  const formattedNumber = digits === 0
    ? formattedWhole
    : `${formattedWhole},${fraction.toString().padStart(digits, "0")}`;
  return `${negative ? "-" : ""}${formattedNumber} ${currency}`;
}

export function parseMinorAmount(value: string, currency: string): bigint | null {
  const digits = currencyFractionDigits(currency);
  const normalized = value.trim().replace(",", ".");
  const pattern = digits === 0
    ? /^\d+$/
    : new RegExp("^\\d+(?:\\.\\d{1," + digits + "})?$");
  if (!pattern.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole) * (10n ** BigInt(digits))
    + BigInt((fraction + "0".repeat(digits)).slice(0, digits) || "0");
}
