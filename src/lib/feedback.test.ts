import { describe, expect, it } from "vitest";
import { parseFeedbackStatusChange, parseFeedbackSubmission } from "./feedback";

describe("organization product feedback validation", () => {
  it("accepts a valid feedback entry and keeps only a local path", () => {
    expect(parseFeedbackSubmission({ category: "usability", rating: 4, message: "Le tableau de bord est clair, mais je cherche plus vite les échéances.", pagePath: "/app/org/calendar" }))
      .toEqual({ category: "usability", rating: 4, message: "Le tableau de bord est clair, mais je cherche plus vite les échéances.", pagePath: "/app/org/calendar" });
  });
  it("rejects invalid category, rating and message lengths", () => {
    expect(parseFeedbackSubmission({ category: "finance", rating: 4, message: "message valide ici" })).toBeNull();
    expect(parseFeedbackSubmission({ category: "bug", rating: 6, message: "message valide ici" })).toBeNull();
    expect(parseFeedbackSubmission({ category: "bug", rating: 3, message: "court" })).toBeNull();
    expect(parseFeedbackSubmission({ category: "bug", rating: 3, message: "x".repeat(3001) })).toBeNull();
  });
  it("does not persist external or protocol-relative page URLs", () => {
    expect(parseFeedbackSubmission({ category: "idea", rating: 5, message: "Une idée suffisamment détaillée.", pagePath: "https://evil.example" })?.pagePath).toBeNull();
    expect(parseFeedbackSubmission({ category: "idea", rating: 5, message: "Une idée suffisamment détaillée.", pagePath: "//evil.example" })?.pagePath).toBeNull();
  });
});

describe("feedback triage status validation", () => {
  it.each(["new", "reviewing", "resolved", "closed"])("accepts the %s status", (status) => {
    expect(parseFeedbackStatusChange({ status })).toBe(status);
  });
  it.each(["pending", "deleted", "NEW", "", null, 4])("rejects an unsupported status: %s", (status) => {
    expect(parseFeedbackStatusChange({ status })).toBeNull();
  });
  it("rejects arrays and primitive request bodies", () => {
    expect(parseFeedbackStatusChange([])).toBeNull();
    expect(parseFeedbackStatusChange("resolved")).toBeNull();
    expect(parseFeedbackStatusChange(null)).toBeNull();
  });
});
