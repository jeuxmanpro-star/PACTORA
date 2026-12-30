import { describe, expect, it } from "vitest";
import { parseFeedbackStatusChange, parseFeedbackSubmission, readBoundedRequestText } from "./feedback";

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

describe("bounded feedback request bodies", () => {
  it("rejects a declared oversized body without reading it", async () => {
    const request = new Request("https://pactora.test/feedback", {
      method: "POST",
      headers: { "content-length": "5001" },
      body: "{}",
    });
    expect(await readBoundedRequestText(request, 5000)).toEqual({ kind: "too_large" });
  });

  it("cancels a chunked body immediately after the byte ceiling is crossed", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(1000));
        controller.enqueue(new Uint8Array([1]));
      },
      cancel() { cancelled = true; },
    });
    const request = new Request("https://pactora.test/feedback", {
      method: "POST",
      body,
      duplex: "half",
    } as RequestInit & { duplex: "half" });
    expect(await readBoundedRequestText(request, 1000)).toEqual({ kind: "too_large" });
    expect(cancelled).toBe(true);
  });

  it("counts UTF-8 bytes and rejects malformed UTF-8", async () => {
    const valid = new Request("https://pactora.test/feedback", { method: "POST", body: "é" });
    expect(await readBoundedRequestText(valid, 2)).toEqual({ kind: "ok", text: "é" });
    const invalid = new Request("https://pactora.test/feedback", {
      method: "POST",
      body: new Uint8Array([0xc3, 0x28]),
    });
    expect(await readBoundedRequestText(invalid, 8)).toEqual({ kind: "invalid" });
  });

  it("rejects invalid byte ceilings and empty request bodies", async () => {
    const request = new Request("https://pactora.test/feedback", { method: "POST", body: "" });
    expect(await readBoundedRequestText(request, 0)).toEqual({ kind: "invalid" });
    expect(await readBoundedRequestText(new Request("https://pactora.test/feedback"), 100)).toEqual({ kind: "invalid" });
  });
});
