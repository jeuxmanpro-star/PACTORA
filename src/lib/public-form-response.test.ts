import { describe, expect, it } from "vitest";
import { readPublicFormSubmissionResponse } from "./public-form-response";

describe("public form submission response", () => {
  it("accepts an explicit successful submission confirmation", async () => {
    await expect(readPublicFormSubmissionResponse(
      new Response(JSON.stringify({ submitted: true }), { status: 201 }),
    )).resolves.toBeUndefined();
  });

  it("shows the API error returned for a rejected submission", async () => {
    await expect(readPublicFormSubmissionResponse(
      new Response(JSON.stringify({ error: "Trop de tentatives." }), { status: 429 }),
    )).rejects.toThrow("Trop de tentatives.");
  });

  it("does not treat an empty success response as a saved submission", async () => {
    await expect(readPublicFormSubmissionResponse(
      new Response(null, { status: 200 }),
    )).rejects.toThrow("n’a pas confirmé l’enregistrement");
  });

  it("handles non-JSON server errors without leaking a JSON parse exception", async () => {
    await expect(readPublicFormSubmissionResponse(
      new Response("<html>Internal Server Error</html>", { status: 500 }),
    )).rejects.toThrow("HTTP 500");
  });

  it("handles malformed successful responses with a useful message", async () => {
    await expect(readPublicFormSubmissionResponse(
      new Response("{", { status: 200 }),
    )).rejects.toThrow("réponse illisible");
  });

  it("requires the API to confirm that the answer was stored", async () => {
    await expect(readPublicFormSubmissionResponse(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )).rejects.toThrow("n’a pas confirmé l’enregistrement");
  });
});
