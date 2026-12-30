import { describe, expect, it, vi } from "vitest";
import { PreviewSizeLimitError, readPreviewBytes } from "./preview-bytes";

describe("readPreviewBytes", () => {
  it("combines streamed chunks without changing their order", async () => {
    const response = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4]));
        controller.close();
      },
    }));
    expect(Array.from(new Uint8Array(await readPreviewBytes(response, 4)))).toEqual([1, 2, 3, 4]);
  });

  it("rejects a declared oversized response before reading it", async () => {
    const cancel = vi.fn(async () => undefined);
    const response = new Response(new ReadableStream({ cancel }), {
      headers: { "content-length": "12" },
    });
    await expect(readPreviewBytes(response, 8)).rejects.toBeInstanceOf(PreviewSizeLimitError);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("cancels a stream when actual bytes exceed the limit", async () => {
    const cancel = vi.fn(async () => undefined);
    const response = new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5));
        controller.enqueue(new Uint8Array(5));
      },
      cancel,
    }));
    await expect(readPreviewBytes(response, 8)).rejects.toBeInstanceOf(PreviewSizeLimitError);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("accepts a small response without a body stream", async () => {
    const response = new Response(null);
    expect((await readPreviewBytes(response, 8)).byteLength).toBe(0);
  });
});
