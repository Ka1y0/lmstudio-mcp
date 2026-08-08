import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, test } from "vitest";

test("live MCP inference and v1 capability round trips", async ({ skip }) => {
  try {
    const probe = await fetch("http://127.0.0.1:1234/api/v1/models", { signal: AbortSignal.timeout(2_000) });
    if (!probe.ok) skip("Local LM Studio is unavailable");
  } catch {
    skip("Local LM Studio is unavailable");
  }

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve("dist/index.js")],
    env: {
      PATH: process.env.PATH ?? "",
      LMSTUDIO_BASE_URL: "http://127.0.0.1:1234",
      LMSTUDIO_LMS_PATH: "lms",
      LMSTUDIO_DEFAULT_MODEL: "gemma-4-31b-jang_4m-crack",
      LMSTUDIO_REQUEST_TIMEOUT_MS: "300000",
      LMSTUDIO_MCP_ALLOW_MUTATIONS: "false",
    },
  });
  const client = new Client({ name: "lmstudio-mcp-live-test", version: "1.0.0" });
  try {
    await client.connect(transport);
    const models = await client.callTool({ name: "lmstudio_list_models", arguments: {} });
    expect(models.isError).not.toBe(true);
    expect(JSON.stringify(models.content)).toContain("gemma-4-31b-jang_4m-crack");
    const inference = await client.callTool({
      name: "lmstudio_test_inference",
      arguments: { endpoint: "chat_completions", max_tokens: 128 },
    });
    expect(inference.isError).not.toBe(true);
    const textBlock = Array.isArray(inference.content) ? inference.content.find((block) => block.type === "text") : undefined;
    expect(textBlock?.type).toBe("text");
    const payload = JSON.parse(textBlock?.type === "text" ? textBlock.text : "{}") as { success?: boolean; response?: string };
    expect(payload.success).toBe(true);
    expect(payload.response).toBe("LMSTUDIO_MCP_OK");

    const toolCalling = await client.callTool({ name: "lmstudio_test_tool_calling", arguments: { endpoint: "all" } }, undefined, { timeout: 300_000 });
    expect(toolCalling.isError).not.toBe(true);
    const toolPayload = toolCalling.structuredContent as { roundTripVerified?: boolean; results?: Array<{ endpoint: string; classification: string }> } | undefined;
    expect(toolPayload?.roundTripVerified).toBe(true);
    expect(toolPayload?.results?.find((result) => result.endpoint === "chat_completions")?.classification).toBe("SUPPORTED_AND_PASSED");
    expect(toolPayload?.results?.find((result) => result.endpoint === "responses")?.classification).toBe("SUPPORTED_AND_PASSED");
    expect(toolPayload?.results?.find((result) => result.endpoint === "native")?.classification).toBe("UNSUPPORTED");

    const structured = await client.callTool({ name: "lmstudio_test_structured_output", arguments: { endpoint: "all" } }, undefined, { timeout: 300_000 });
    expect(structured.isError).not.toBe(true);
    const structuredPayload = structured.structuredContent as { schemaEnforcedVerified?: boolean; results?: Array<{ endpoint: string; mode: string; schemaValid: boolean }> } | undefined;
    expect(structuredPayload?.schemaEnforcedVerified).toBe(true);
    expect(structuredPayload?.results?.find((result) => result.endpoint === "chat_completions")?.mode).toBe("SCHEMA_ENFORCED");
    expect(structuredPayload?.results?.find((result) => result.endpoint === "chat_completions")?.schemaValid).toBe(true);
    const progress: unknown[] = [];
    const streaming = await client.callTool(
      { name: "lmstudio_test_streaming_tool_calling", arguments: {} },
      undefined,
      { timeout: 300_000, resetTimeoutOnProgress: true, onprogress: (update) => progress.push(update) },
    );
    expect(streaming.isError).not.toBe(true);
    expect(progress.length).toBeGreaterThanOrEqual(6);
    expect(streaming.structuredContent).toMatchObject({ success: true, classification: "SUPPORTED_AND_PASSED", streamCompleted: true });

    console.info("V1 capability matrix", JSON.stringify({
      toolCalling: toolPayload?.results?.map((result) => ({ endpoint: result.endpoint, classification: result.classification })),
      structuredOutput: structuredPayload?.results?.map((result) => ({ endpoint: result.endpoint, mode: result.mode, schemaValid: result.schemaValid })),
      streamingToolCalling: streaming.structuredContent,
    }));

    const capabilities = await client.callTool({ name: "lmstudio_capabilities", arguments: {} });
    expect(capabilities.isError).not.toBe(true);
    const capabilityPayload = capabilities.structuredContent as { declared?: { level?: string }; detected?: { level?: string }; verified?: { level?: string; toolCalling?: { roundTripVerified?: boolean }; structuredOutput?: { schemaEnforced?: boolean } } } | undefined;
    expect(capabilityPayload?.declared?.level).toBe("DECLARED");
    expect(capabilityPayload?.detected?.level).toBe("DETECTED");
    expect(capabilityPayload?.verified?.level).toBe("VERIFIED");
    expect(capabilityPayload?.verified?.toolCalling?.roundTripVerified).toBe(true);
    expect(capabilityPayload?.verified?.structuredOutput?.schemaEnforced).toBe(true);
    expect((capabilityPayload?.verified as { streamingToolCalling?: { roundTripVerified?: boolean } })?.streamingToolCalling?.roundTripVerified).toBe(true);

    const snapshot = await client.callTool({ name: "lmstudio_export_capability_snapshot", arguments: {} }, undefined, { timeout: 30_000 });
    expect(snapshot.isError).not.toBe(true);
    const snapshotPayload = snapshot.structuredContent as { canonicalJson?: string; sha256?: string } | undefined;
    expect(snapshotPayload?.canonicalJson).toBeTruthy();
    expect(snapshotPayload?.sha256).toBe(createHash("sha256").update(snapshotPayload?.canonicalJson ?? "", "utf8").digest("hex"));
    expect(snapshotPayload?.canonicalJson).not.toContain("/Users/");
    expect(snapshotPayload?.canonicalJson).not.toMatch(/bearer|api.?token|authorization/i);
  } finally {
    await client.close();
  }
}, 600_000);
