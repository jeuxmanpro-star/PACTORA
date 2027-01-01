import { describe, expect, it } from "vitest";
import { readBoundedJsonObject } from "./request-body";

describe("readBoundedJsonObject", () => {
  it("parses a bounded JSON object", async () => {
    const request = new Request("https://pactora.test/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ body: "Bonjour" }),
    });

    await expect(readBoundedJsonObject(request, 128)).resolves.toEqual({
      kind: "ok",
      value: { body: "Bonjour" },
    });
  });

  it("rejects a declared oversized body before reading it", async () => {
    const request = new Request("https://pactora.test/api", {
      method: "POST",
      headers: { "content-length": "129" },
      body: "{}",
    });

    await expect(readBoundedJsonObject(request, 128)).resolves.toEqual({ kind: "too_large" });
  });

  it("stops and cancels a chunked body as soon as the byte ceiling is exceeded", async () => {
    let reads = 0;
    let cancelled = false;
    const request = new Request("https://pactora.test/api", {
      method: "POST",
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          reads += 1;
          controller.enqueue(new Uint8Array(80));
        },
        cancel() {
          cancelled = true;
        },
      }),
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    await expect(readBoundedJsonObject(request, 100)).resolves.toEqual({ kind: "too_large" });
    expect(reads).toBe(2);
    expect(cancelled).toBe(true);
  });

  it("rejects malformed JSON, arrays and invalid UTF-8", async () => {
    const malformed = new Request("https://pactora.test/api", { method: "POST", body: "{" });
    const array = new Request("https://pactora.test/api", { method: "POST", body: "[]" });
    const invalidUtf8 = new Request("https://pactora.test/api", {
      method: "POST",
      body: new Uint8Array([0x7b, 0xff, 0x7d]),
    });

    await expect(readBoundedJsonObject(malformed, 128)).resolves.toEqual({ kind: "invalid" });
    await expect(readBoundedJsonObject(array, 128)).resolves.toEqual({ kind: "invalid" });
    await expect(readBoundedJsonObject(invalidUtf8, 128)).resolves.toEqual({ kind: "invalid" });
  });
});
