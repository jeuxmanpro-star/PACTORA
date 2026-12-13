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
  const divisor = 10n ** BigInt(digits);
  const whole = value / divisor;
  const fraction = value % divisor;
  const formattedWhole = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(whole);
  const formattedNumber = digits === 0
    ? formattedWhole
    : `${formattedWhole},${fraction.toString().padStart(digits, "0")}`;
  return `${formattedNumber} ${currency}`;
}
