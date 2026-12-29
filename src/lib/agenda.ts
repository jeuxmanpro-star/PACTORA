const DAY_MS = 24 * 60 * 60 * 1000;

export function getAgendaMonthGrid(monthKey: string): string[] {
  if (!/^\\d{4}-\\d{2}$/.test(monthKey)) throw new Error("Invalid month key");
  const [year, month] = monthKey.split("-").map(Number);
  if (month < 1 || month > 12) throw new Error("Invalid month key");
  const first = new Date(Date.UTC(year, month - 1, 1));
  const mondayOffset = (first.getUTCDay() + 6) % 7;
  const start = Date.UTC(year, month - 1, 1 - mondayOffset);
  return Array.from({ length: 42 }, (_, index) =>
    new Date(start + index * DAY_MS).toISOString().slice(0, 10),
  );
}

export function getAgendaDateKey(value: string, timeZone: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid date");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new Error("Unable to format date");
  return year + "-" + month + "-" + day;
}

/**
 * Returns the next civil date for the keyboard controls of the agenda grid.
 * Dates are handled in UTC here because this is date-only arithmetic, not an
 * instant in the organization's time zone.
 */
export function getAgendaKeyboardTarget(dateKey: string, key: string): string | null {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(dateKey)) throw new Error("Invalid date key");
  const [year, month, day] = dateKey.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) throw new Error("Invalid date key");

  const mondayOffset = (date.getUTCDay() + 6) % 7;
  const offsets: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -7,
    ArrowDown: 7,
    Home: -mondayOffset,
    End: 6 - mondayOffset,
  };
  const offset = offsets[key];
  if (offset === undefined) return null;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
