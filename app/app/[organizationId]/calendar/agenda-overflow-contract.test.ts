import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const workspace = readFileSync(new URL("./agenda-workspace.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./agenda.css", import.meta.url), "utf8");

describe("agenda source completeness contract", () => {
  it("uses one sentinel row instead of exact-count scans for every bounded source", () => {
    expect(page).toContain(".limit(TASK_LIMIT + 1)");
    expect(page).toContain(".limit(INVOICE_LIMIT + 1)");
    expect(page).toContain(".limit(OBLIGATION_LIMIT + 1)");
    expect(page).toContain(".limit(CONTRACT_LIMIT + 1)");
    expect(page).not.toContain('count: "exact"');
    expect(page).toContain("hasAgendaSourceOverflow");
  });

  it("does not turn sentinel rows into visible calendar events", () => {
    expect(page).toContain(".slice(0, TASK_LIMIT)");
    expect(page).toContain(".slice(0, INVOICE_LIMIT)");
    expect(page).toContain(".slice(0, OBLIGATION_LIMIT)");
    expect(page).toContain(".slice(0, CONTRACT_LIMIT)");
    expect(page).toContain("const sourceOverflow = hasAgendaSourceOverflow");
  });

  it("passes overflow state into the calendar and explains that the view is incomplete", () => {
    expect(page).toContain("sourceOverflow={sourceOverflow}");
    expect(workspace).toContain('className="agenda-source-overflow" role="status"');
    expect(workspace).toContain("consultez les modules Tâches, Créances et Contrats");
    expect(styles).toContain(".agenda-source-overflow");
    expect(styles).toContain("html[data-theme=\"dark\"] .agenda-source-overflow");
  });
});


describe("agenda interaction and announcement contract", () => {
  it("announces month navigation and selected-date changes to assistive technology", () => {
    expect(workspace).toContain('<h2 aria-live="polite" aria-atomic="true">{formatMonth(visibleMonth)}</h2>');
    expect(workspace).toContain('<h2 aria-live="polite" aria-atomic="true">{formatDay(selectedDate)}</h2>');
    expect(workspace).toContain('ÉCHÉANCES SÉLECTIONNÉES');
    expect(workspace).toContain('selectedEvents.length > 1 ? "s" : ""');
  });

  it("keeps calendar interactions visible, motion-safe and usable in forced-colors mode", () => {
    expect(styles).toContain("@media (hover: hover) and (pointer: fine)");
    expect(styles).toContain(".agenda-day:not(.is-selected):hover");
    expect(styles).toContain(".agenda-calendar-controls button:focus-visible");
    expect(styles).toContain("@media (forced-colors: active)");
    expect(styles).toContain("outline: 2px solid Highlight");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("transition: none");
  });
});
