export type ContinuityKind = "task" | "invoice" | "obligation";
export type ContinuityEvent = {
  id: string;
  kind: ContinuityKind;
  title: string;
  description: string;
  date: string;
  status: string;
  href: string;
};

const terminalStatuses = new Set(["completed", "cancelled", "fulfilled", "waived", "paid", "void"]);

export function buildContinuitySummary(events: ContinuityEvent[], today: string) {
  const open = events.filter((event) => !terminalStatuses.has(event.status));
  const overdue = open.filter((event) => event.date < today);
  const upcoming = open.filter((event) => event.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  return {
    total: events.length,
    open: open.length,
    overdue: overdue.length,
    upcoming: upcoming.length,
    next: upcoming[0] ?? null,
  };
}

export function sortContinuityEvents(events: ContinuityEvent[]) {
  return [...events].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, "fr"));
}
