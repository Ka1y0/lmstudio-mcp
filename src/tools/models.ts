import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import type { Config } from "../config.js";
import { listLoadedModels, listModels } from "../lmstudio/diagnostics.js";
import { safeTool } from "./common.js";
import { inspectModelOutputSchema, loadedModelsOutputSchema, modelsOutputSchema } from "./outputSchemas.js";

export const inspectModelInputSchema = {
  model: z.string().trim().min(1).max(1_024).describe("Model id, key, path, or identifier"),
};

export function registerModelTools(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_list_models", {
    title: "List downloaded LM Studio models",
    description: "List locally downloaded models and discoverable metadata. Read-only.",
    inputSchema: {},
    outputSchema: modelsOutputSchema,
  }, async () => safeTool(() => listModels(config)));

  server.registerTool("lmstudio_list_loaded_models", {
    title: "List loaded LM Studio models",
    description: "List model instances currently loaded in memory. Read-only.",
    inputSchema: {},
    outputSchema: loadedModelsOutputSchema,
  }, async () => safeTool(() => listLoadedModels(config)));

  server.registerTool("lmstudio_inspect_model", {
    title: "Inspect an LM Studio model",
    description: "Return all discoverable local metadata and distinguish static capability from runtime configuration.",
    inputSchema: inspectModelInputSchema,
    outputSchema: inspectModelOutputSchema,
  }, async ({ model }) => safeTool(async () => {
    const [downloaded, loaded] = await Promise.all([listModels(config), listLoadedModels(config)]);
    const needle = model.toLowerCase();
    const capability = downloaded.models.filter((entry) => [entry.id, entry.path].some((value) => value?.toLowerCase().includes(needle)));
    const runtimeConfiguration = loaded.models.filter((entry) => JSON.stringify(entry).toLowerCase().includes(needle));
    return {
      model,
      found: capability.length > 0 || runtimeConfiguration.length > 0,
      capability,
      runtimeConfiguration,
      distinction: "capability comes from model metadata; runtimeConfiguration reflects the currently loaded instance only",
      warnings: downloaded.warnings,
    };
  }));
}
