export type AnalyticsMonth = {
  key: string;
  label: string;
};

function dateParts(date: Date, timeZone: string): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(date);
  const year = Number(parts.find(part => part.type === "year")?.value);
  const month = Number(parts.find(part => part.type === "month")?.value);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError("Impossible de déterminer le mois du fuseau horaire.");
  }
  return { year, month };
}

export function getLastTwelveAnalyticsMonths(
  now: Date,
  locale = "fr-FR",
  timeZone = "UTC",
): AnalyticsMonth[] {
  if (Number.isNaN(now.getTime())) throw new RangeError("Date de référence invalide.");

  let zone = timeZone;
  try {
    dateParts(now, zone);
  } catch {
    zone = "UTC";
  }

  let language = locale;
  try {
    new Intl.DateTimeFormat(language);
  } catch {
    language = "fr-FR";
  }

  const current = dateParts(now, zone);
  const currentIndex = current.year * 12 + current.month - 1;

  return Array.from({ length: 12 }, (_, index) => {
    const absoluteMonth = currentIndex - (11 - index);
    const year = Math.floor(absoluteMonth / 12);
    const month = ((absoluteMonth % 12) + 12) % 12 + 1;
    // Use the middle of the month so the label cannot shift into an adjacent
    // month when rendered in a timezone behind or ahead of UTC.
    const labelDate = new Date(Date.UTC(year, month - 1, 15));
    return {
      key: year + "-" + String(month).padStart(2, "0"),
      label: new Intl.DateTimeFormat(language, { month: "short", timeZone: zone })
        .format(labelDate)
        .replace(/\.$/, ""),
    };
  });
}
