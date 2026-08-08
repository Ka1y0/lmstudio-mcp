import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import type { Config } from "../config.js";
import { capabilitySummary } from "../lmstudio/capabilities.js";
import { chooseModel } from "../lmstudio/diagnostics.js";
import { securityAudit } from "../lmstudio/securityAudit.js";
import { exportCapabilitySnapshot } from "../lmstudio/capabilitySnapshot.js";
import { testStructuredOutput } from "../lmstudio/structuredOutput.js";
import { testStreamingToolCalling } from "../lmstudio/streamingToolCalling.js";
import { testToolCalling } from "../lmstudio/toolCalling.js";
import { LmStudioError } from "../lmstudio/types.js";
import { safeTool } from "./common.js";
import { capabilitiesOutputSchema, capabilitySnapshotOutputSchema, securityAuditOutputSchema, streamingToolCallingOutputSchema, structuredOutputSchema, toolCallingOutputSchema } from "./outputSchemas.js";

export const capabilityTestInputSchema = {
  model: z.string().trim().min(1).max(1_024).optional(),
  endpoint: z.enum(["native", "chat_completions", "responses", "all"]).optional(),
};

export const capabilitySummaryInputSchema = {
  model: z.string().trim().min(1).max(1_024).optional(),
};

async function requireModel(config: Config, explicit?: string): Promise<string> {
  const model = await chooseModel(config, explicit);
  if (!model) throw new LmStudioError("MODEL_REQUIRED", "No model was specified or discoverable");
  return model;
}

export function registerCapabilityTools(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_test_tool_calling", {
    title: "Test LM Studio tool calling",
    description: "Run a real deterministic local tool-call round trip with argument validation, fixture execution, result delivery, and continuation verification.",
    inputSchema: capabilityTestInputSchema,
    outputSchema: toolCallingOutputSchema,
  }, async ({ model, endpoint }) => safeTool(async () => testToolCalling(config, await requireModel(config, model), endpoint ?? "all")));

  server.registerTool("lmstudio_test_streaming_tool_calling", {
    title: "Test streaming LM Studio tool calling",
    description: "Verify a real streamed Chat Completions tool-call round trip, including fragmented delta reassembly, strict argument validation, fixture execution, streamed continuation, progress, and cancellation.",
    inputSchema: { model: capabilityTestInputSchema.model },
    outputSchema: streamingToolCallingOutputSchema,
  }, async ({ model }, extra) => safeTool(async () => testStreamingToolCalling(config, await requireModel(config, model), {
    signal: extra.signal,
    onProgress: async (progress, total, message) => {
      if (extra._meta?.progressToken === undefined) return;
      await extra.sendNotification({ method: "notifications/progress", params: { progressToken: extra._meta.progressToken, progress, total, message } });
    },
  })));

  server.registerTool("lmstudio_test_structured_output", {
    title: "Test LM Studio structured output",
    description: "Test JSON Schema enforcement independently from JSON mode and prompt-only JSON, then validate output with Ajv.",
    inputSchema: capabilityTestInputSchema,
    outputSchema: structuredOutputSchema,
  }, async ({ model, endpoint }) => safeTool(async () => testStructuredOutput(config, await requireModel(config, model), endpoint ?? "all")));

  server.registerTool("lmstudio_capabilities", {
    title: "Summarize LM Studio capabilities",
    description: "Separate DECLARED metadata, passively DETECTED support, and live VERIFIED capability evidence recorded in this MCP process.",
    inputSchema: capabilitySummaryInputSchema,
    outputSchema: capabilitiesOutputSchema,
  }, async ({ model }) => safeTool(() => capabilitySummary(config, model)));

  server.registerTool("lmstudio_security_audit", {
    title: "Audit local LM Studio security",
    description: "Read-only audit of loopback binding, LAN exposure, CORS, authentication, sensitive logging, and remote destinations.",
    inputSchema: {},
    outputSchema: securityAuditOutputSchema,
  }, async () => safeTool(() => securityAudit(config)));

  server.registerTool("lmstudio_export_capability_snapshot", {
    title: "Export LM Studio capability snapshot",
    description: "Return a deterministic-schema, secret-free capability snapshot plus canonical JSON and its SHA-256 digest. This tool does not write files or rerun capability tests.",
    inputSchema: capabilitySummaryInputSchema,
    outputSchema: capabilitySnapshotOutputSchema,
  }, async ({ model }) => safeTool(() => exportCapabilitySnapshot(config, model)));
}
