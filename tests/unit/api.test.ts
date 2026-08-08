import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import { LmStudioApi, buildInferenceRequest } from "../../src/lmstudio/api.js";

describe("LM Studio API", () => {
  it("classifies authentication errors without exposing the request token", async () => {
    const api = new LmStudioApi(parseConfig({ LMSTUDIO_API_TOKEN: "client-secret" }), async () => new Response(
      JSON.stringify({ error: { message: "token server-secret is invalid" } }),
      { status: 401, headers: { "Content-Type": "application/json" } },
    ));
    await expect(api.requestJson("/v1/models")).rejects.toMatchObject({ code: "AUTH_REQUIRED", status: 401 });
    await api.requestJson("/v1/models").catch((error: Error) => {
      expect(error.message).not.toContain("server-secret");
      expect(error.message).not.toContain("client-secret");
    });
  });

  it("builds only the requested local endpoint", () => {
    expect(buildInferenceRequest("responses", { model: "m", prompt: "p", maxTokens: 4 }).path).toBe("/v1/responses");
  });

  it("distinguishes caller cancellation from request timeout", async () => {
    const pendingFetch: typeof fetch = async (_input, init) => await new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
    });
    const api = new LmStudioApi(parseConfig({ LMSTUDIO_REQUEST_TIMEOUT_MS: "5000" }), pendingFetch);
    const controller = new AbortController();
    const request = api.requestJson("/v1/models", { signal: controller.signal });
    controller.abort();
    await expect(request).rejects.toMatchObject({ code: "CANCELLED" });
  });
});
