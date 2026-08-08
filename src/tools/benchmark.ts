import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import type { Config } from "../config.js";
import { benchmark } from "../lmstudio/benchmark.js";
import { safeTool } from "./common.js";

export const benchmarkInputSchema = {
  model: z.string().trim().min(1).max(1_024).optional(),
  runs: z.number().int().min(1).max(5).optional(),
  prompt: z.string().max(16_384).optional(),
};

export function registerBenchmarkTool(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_benchmark", {
    title: "Benchmark local LM Studio",
    description: "Run at most five small streaming requests and report only measurements actually available.",
    inputSchema: benchmarkInputSchema,
  }, async ({ model, runs, prompt }) => safeTool(() => benchmark(config, {
    ...(model === undefined ? {} : { model }),
    ...(runs === undefined ? {} : { runs }),
    ...(prompt === undefined ? {} : { prompt }),
  })));
}
