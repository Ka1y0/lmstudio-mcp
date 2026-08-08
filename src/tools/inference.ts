import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import type { Config } from "../config.js";
import { testEndpointsSummary, testInference } from "../lmstudio/diagnostics.js";
import { safeTool } from "./common.js";
import { endpointsOutputSchema, inferenceOutputSchema } from "./outputSchemas.js";

export const inferenceInputSchema = {
  model: z.string().trim().min(1).max(1_024).optional(),
  prompt: z.string().max(16_384).optional(),
  endpoint: z.enum(["native", "chat_completions", "responses"]).optional(),
  max_tokens: z.number().int().min(1).max(256).optional(),
};

export const endpointInputSchema = {
  model: z.string().trim().min(1).max(1_024).optional(),
};

export function registerInferenceTools(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_test_inference", {
    title: "Test local LM Studio inference",
    description: "Run one tiny deterministic inference against an explicitly selected local endpoint. Never falls back to cloud.",
    inputSchema: inferenceInputSchema,
    outputSchema: inferenceOutputSchema,
  }, async ({ model, prompt, endpoint, max_tokens }) => safeTool(() => testInference(config, {
    ...(model === undefined ? {} : { model }),
    ...(prompt === undefined ? {} : { prompt }),
    ...(endpoint === undefined ? {} : { endpoint }),
    ...(max_tokens === undefined ? {} : { maxTokens: max_tokens }),
  })));

  server.registerTool("lmstudio_test_endpoints", {
    title: "Test LM Studio API endpoints",
    description: "Classify native chat, OpenAI chat completions, and Responses API as passed, unsupported, or failed.",
    inputSchema: endpointInputSchema,
    outputSchema: endpointsOutputSchema,
  }, async ({ model }) => safeTool(() => testEndpointsSummary(config, model)));
}
