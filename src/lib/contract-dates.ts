export type ObligationDueState =
  | { kind: "undated"; daysUntilDue: null }
  | { kind: "overdue"; daysUntilDue: number }
  | { kind: "due_today"; daysUntilDue: 0 }
  | { kind: "upcoming"; daysUntilDue: number }
  | { kind: "future"; daysUntilDue: number };

function utcDay(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const timestamp = Date.UTC(year, month - 1, day);
  const date = new Date(timestamp);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return timestamp;
}

export function getObligationDueState(dueDate: string | null, today: string): ObligationDueState {
  if (!dueDate) return { kind: "undated", daysUntilDue: null };
  const due = utcDay(dueDate);
  const current = utcDay(today);
  if (due === null || current === null) return { kind: "undated", daysUntilDue: null };
  const daysUntilDue = Math.round((due - current) / 86_400_000);
  if (daysUntilDue < 0) return { kind: "overdue", daysUntilDue };
  if (daysUntilDue === 0) return { kind: "due_today", daysUntilDue: 0 };
  if (daysUntilDue <= 7) return { kind: "upcoming", daysUntilDue };
  return { kind: "future", daysUntilDue };
}

export function obligationDueLabel(state: ObligationDueState): string {
  if (state.kind === "undated") return "Sans échéance";
  if (state.kind === "overdue") {
    const days = Math.abs(state.daysUntilDue);
    return `En retard de ${days} jour${days > 1 ? "s" : ""}`;
  }
  if (state.kind === "due_today") return "Échéance aujourd’hui";
  if (state.kind === "upcoming") return `Dans ${state.daysUntilDue} jour${state.daysUntilDue > 1 ? "s" : ""}`;
  return "Échéance à venir";
}
