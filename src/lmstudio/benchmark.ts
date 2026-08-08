import type { Config } from "../config.js";
import { LmStudioApi, normalizeError } from "./api.js";
import { chooseModel } from "./diagnostics.js";

export async function benchmark(config: Config, input: { model?: string; runs?: number; prompt?: string }) {
  const runs = Math.min(Math.max(Math.trunc(input.runs ?? 1), 1), 5);
  const model = await chooseModel(config, input.model);
  if (!model) return { success: false, runs: [], error: { code: "MODEL_REQUIRED", message: "No model was specified or discoverable" } };
  const api = new LmStudioApi(config);
  const results: Record<string, unknown>[] = [];
  for (let index = 0; index < runs; index += 1) {
    try {
      const result = await api.streamChatCompletion({
        model,
        prompt: input.prompt ?? "Reply with exactly: LMSTUDIO_MCP_OK",
        maxTokens: 16,
      });
      const generationDurationMs = result.timeToFirstTokenMs === undefined ? undefined : result.totalLatencyMs - result.timeToFirstTokenMs;
      const tokensPerSecond = result.generatedTokens !== undefined && generationDurationMs !== undefined && generationDurationMs > 0
        ? Math.round((result.generatedTokens / (generationDurationMs / 1_000)) * 100) / 100
        : undefined;
      results.push({ run: index + 1, ...result, ...(generationDurationMs === undefined ? {} : { generationDurationMs }), ...(tokensPerSecond === undefined ? {} : { tokensPerSecond }) });
    } catch (error) {
      results.push({ run: index + 1, error: normalizeError(error) });
    }
  }
  const successful = results.filter((result) => result.error === undefined);
  return {
    success: successful.length === runs,
    model,
    requestedRuns: input.runs ?? 1,
    executedRuns: runs,
    runs: results,
    measurementsNote: "Unavailable metrics are omitted rather than estimated.",
  };
}
