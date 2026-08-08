import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import type { Config } from "../config.js";
import { buildLmsArgs, runLms } from "../lmstudio/cli.js";
import { listLoadedModels, listModels } from "../lmstudio/diagnostics.js";
import { LmStudioError } from "../lmstudio/types.js";
import { safeTool } from "./common.js";

export const loadModelInputSchema = {
  model: z.string().trim().min(1).max(1_024),
  context_length: z.number().int().min(256).max(1_048_576).optional(),
  identifier: z.string().trim().min(1).max(256).regex(/^[A-Za-z0-9._:-]+$/).optional(),
  estimate_only: z.boolean().optional(),
};

export const unloadModelInputSchema = {
  identifier: z.string().trim().min(1).max(1_024),
};

export function assertMutationsAllowed(config: Config): void {
  if (!config.allowMutations) {
    throw new LmStudioError("MUTATIONS_DISABLED", "Mutation tools are disabled. Set LMSTUDIO_MCP_ALLOW_MUTATIONS=true explicitly to enable load/unload.");
  }
}

export function registerControlTools(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_load_model", {
    title: "Load an LM Studio model",
    description: "MUTATING and disabled by default. Validates a downloaded model and context before invoking lms load; never downloads.",
    inputSchema: loadModelInputSchema,
  }, async ({ model, context_length, identifier, estimate_only }) => safeTool(async () => {
    assertMutationsAllowed(config);
    const available = await listModels(config);
    const match = available.models.find((entry) => entry.id === model || entry.path === model || entry.id.toLowerCase().includes(model.toLowerCase()));
    if (!match) throw new LmStudioError("MODEL_NOT_FOUND", `Model is not present locally: ${model}`);
    if (context_length !== undefined && match.maxContext !== undefined && context_length > match.maxContext) {
      throw new LmStudioError("INVALID_CONTEXT_LENGTH", `Requested context ${context_length} exceeds discoverable maximum ${match.maxContext}`);
    }
    const plan = { operation: estimate_only ? "estimate model load" : "load model", model: match.path ?? match.id, ...(context_length === undefined ? {} : { contextLength: context_length }), ...(identifier === undefined ? {} : { identifier }), downloads: false };
    const estimate = await runLms(config, buildLmsArgs("load", { model: match.path ?? match.id, ...(context_length === undefined ? {} : { contextLength: context_length }), ...(identifier === undefined ? {} : { identifier }), estimateOnly: true }), 120_000);
    if (estimate_only) return { success: estimate.exitCode === 0, plan, estimate };
    if (estimate.exitCode !== 0) throw new LmStudioError("LOAD_ESTIMATE_FAILED", estimate.stderr || "LM Studio could not estimate the load");
    const result = await runLms(config, buildLmsArgs("load", { model: match.path ?? match.id, ...(context_length === undefined ? {} : { contextLength: context_length }), ...(identifier === undefined ? {} : { identifier }) }), 300_000);
    return { success: result.exitCode === 0, plan, estimate, result };
  }));

  server.registerTool("lmstudio_unload_model", {
    title: "Unload an LM Studio model",
    description: "MUTATING and disabled by default. Requires one explicit loaded identifier and never unloads all models.",
    inputSchema: unloadModelInputSchema,
  }, async ({ identifier }) => safeTool(async () => {
    assertMutationsAllowed(config);
    const loaded = await listLoadedModels(config);
    const match = loaded.models.some((entry) => JSON.stringify(entry).includes(identifier));
    if (!match) throw new LmStudioError("LOADED_MODEL_NOT_FOUND", `No loaded instance matches the explicit identifier: ${identifier}`);
    const plan = { operation: "unload one model", identifier, unloadAll: false };
    const result = await runLms(config, buildLmsArgs("unload", { identifier }), 120_000);
    return { success: result.exitCode === 0, plan, result };
  }));
}
