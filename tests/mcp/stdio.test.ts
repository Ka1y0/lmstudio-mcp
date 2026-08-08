import { resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

describe("MCP stdio smoke test", () => {
  it("initializes, lists tools, and calls lmstudio_status", async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [resolve("dist/index.js")],
      env: {
        PATH: process.env.PATH ?? "",
        LMSTUDIO_BASE_URL: "http://127.0.0.1:9",
        LMSTUDIO_LMS_PATH: "lms-command-not-present-in-ci",
        LMSTUDIO_REQUEST_TIMEOUT_MS: "1000",
        LMSTUDIO_MCP_ALLOW_MUTATIONS: "false",
      },
    });
    const client = new Client({ name: "lmstudio-mcp-test", version: "1.0.0" });
    try {
      await client.connect(transport);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name)).toContain("lmstudio_status");
      expect(tools.tools).toHaveLength(18);
      expect(tools.tools.map((tool) => tool.name)).toContain("lmstudio_test_tool_calling");
      expect(tools.tools.map((tool) => tool.name)).toContain("lmstudio_test_structured_output");
      expect(tools.tools.map((tool) => tool.name)).toContain("lmstudio_test_streaming_tool_calling");
      expect(tools.tools.map((tool) => tool.name)).toContain("lmstudio_export_capability_snapshot");
      expect(tools.tools.find((tool) => tool.name === "lmstudio_status")?.outputSchema?.type).toBe("object");
      const result = await client.callTool({ name: "lmstudio_status", arguments: {} });
      expect(result.isError).not.toBe(true);
      expect(result.content).toBeDefined();
      expect(result.structuredContent).toMatchObject({ serverRunning: expect.any(Boolean), localhostOnly: true });
      const mutation = await client.callTool({ name: "lmstudio_unload_model", arguments: { identifier: "must-not-unload" } });
      expect(mutation.isError).toBe(true);
      expect(JSON.stringify(mutation.content)).toContain("MUTATIONS_DISABLED");
      const progress: unknown[] = [];
      const streaming = await client.callTool(
        { name: "lmstudio_test_streaming_tool_calling", arguments: { model: "intentionally-unavailable-model" } },
        undefined,
        { timeout: 5_000, onprogress: (notification) => progress.push(notification) },
      );
      expect(progress.length).toBeGreaterThan(0);
      expect(streaming.structuredContent).toMatchObject({ success: false, endpoint: "chat_completions" });
    } finally {
      await client.close();
    }
  }, 30_000);
});
