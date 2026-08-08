import type { Config } from "../config.js";
import { getCapabilityEvidence } from "./capabilityEvidence.js";
import { chooseModel, listModels, status } from "./diagnostics.js";

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function separateCapabilityLevels(declared: Record<string, unknown>, detected: Record<string, unknown>, verified: Record<string, unknown>) {
  return {
    declared: { level: "DECLARED", ...declared },
    detected: { level: "DETECTED", ...detected },
    verified: { level: "VERIFIED", ...verified },
    separation: "DECLARED is model metadata, DETECTED is passive inspection, and VERIFIED requires a completed live test.",
  };
}

export async function capabilitySummary(config: Config, explicitModel?: string) {
  const model = await chooseModel(config, explicitModel);
  if (!model) return { success: false, error: { code: "MODEL_REQUIRED", message: "No model was specified or discoverable" } };
  const [models, health] = await Promise.all([listModels(config), status(config)]);
  const selected = models.models.find((candidate) => candidate.id === model || candidate.path === model || candidate.id.toLowerCase().includes(model.toLowerCase()));
  const raw = object(selected?.raw);
  const declaredCapabilities = object(raw?.capabilities);
  const declaredToolUse = declaredCapabilities?.trained_for_tool_use === true || raw?.trainedForToolUse === true;
  const evidence = getCapabilityEvidence(model);
  const apiReachability = object(health.apiReachability);
  const toolPassed = evidence.toolCalling.filter((item) => item.passed).map((item) => item.endpoint);
  const schemaPassed = evidence.structuredOutput.filter((item) => item.passed && item.status === "SCHEMA_ENFORCED").map((item) => item.endpoint);
  const levels = separateCapabilityLevels({
      metadataClaimsToolUse: declaredToolUse,
      modelCapabilities: declaredCapabilities ?? {},
      source: selected ? "model metadata" : "model metadata unavailable",
    }, {
      nativeModelsApi: object(apiReachability?.nativeModels)?.reachable === true,
      openAiModelsApi: object(apiReachability?.openAiModels)?.reachable === true,
      loaded: selected?.loaded ?? false,
      source: "read-only endpoint and runtime inspection",
    }, {
      toolCalling: {
        roundTripVerified: toolPassed.length > 0,
        verifiedEndpoints: toolPassed,
        evidence: evidence.toolCalling,
      },
      streamingToolCalling: {
        roundTripVerified: evidence.streamingToolCalling.some((item) => item.passed),
        verifiedEndpoints: evidence.streamingToolCalling.filter((item) => item.passed).map((item) => item.endpoint),
        evidence: evidence.streamingToolCalling,
      },
      structuredOutput: {
        schemaEnforced: schemaPassed.length > 0,
        schemaEnforcedEndpoints: schemaPassed,
        evidence: evidence.structuredOutput,
      },
      source: evidence.toolCalling.length || evidence.streamingToolCalling.length || evidence.structuredOutput.length ? "live capability tests in this MCP process" : "no live capability evidence recorded in this MCP process",
    });
  return {
    success: true,
    model,
    ...levels,
  };
}
