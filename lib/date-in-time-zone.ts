/**
 * Returns the calendar date for an instant in an organization's IANA time zone.
 * Date inputs in financial forms must follow the organization's business day,
 * not the server's UTC day.
 */
export function dateInTimeZone(date: Date, timeZone: string): string {
  if (!Number.isFinite(date.getTime())) {
    throw new RangeError("A valid date is required.");
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = new Map<string, string>(parts.map((part) => [part.type, part.value] as const));
  const year = values.get("year");
  const month = values.get("month");
  const day = values.get("day");

  if (!year || !month || !day) {
    throw new RangeError("The time zone did not produce a complete calendar date.");
  }

  return `${year}-${month}-${day}`;
}
