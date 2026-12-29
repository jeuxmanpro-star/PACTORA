import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const page = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const workspace = readFileSync(new URL("./agenda-workspace.tsx", import.meta.url), "utf8");
const styles = readFileSync(new URL("./agenda.css", import.meta.url), "utf8");

describe("agenda source completeness contract", () => {
  it("requests exact counts for every bounded source", () => {
    expect(page).toContain('.select("id,title,status,priority,due_at,assigned_to", { count: "exact" })');
    expect(page).toContain('.select("id,document_number,status,due_date,total_minor,currency", { count: "exact" })');
    expect(page).toContain('.select("id,contract_id,title,status,due_date,obligation_type", { count: "exact" })');
    expect(page).toContain('.select("id,contract_number,status", { count: "exact" })');
    expect(page).toContain("hasAgendaSourceOverflow");
  });

  it("passes overflow state into the calendar and explains that the view is incomplete", () => {
    expect(page).toContain("sourceOverflow={sourceOverflow}");
    expect(workspace).toContain('className="agenda-source-overflow" role="status"');
    expect(workspace).toContain("consultez les modules Tâches, Créances et Contrats");
    expect(styles).toContain(".agenda-source-overflow");
    expect(styles).toContain("html[data-theme=\"dark\"] .agenda-source-overflow");
  });
});
