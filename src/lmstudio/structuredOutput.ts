import { Ajv, type ErrorObject } from "ajv";
import type { Config } from "../config.js";
import { LmStudioApi, extractResponseText, normalizeError } from "./api.js";
import { recordStructuredOutputEvidence } from "./capabilityEvidence.js";
import type { EndpointName } from "./types.js";

export const STRUCTURED_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    status: { type: "string", const: "STRUCTURED_OUTPUT_OK" },
    value: { type: "integer" },
    items: { type: "array", items: { type: "string" } },
  },
  required: ["status", "value", "items"],
  additionalProperties: false,
} as const;

export const STRUCTURED_OUTPUT_EXPECTED = Object.freeze({
  status: "STRUCTURED_OUTPUT_OK",
  value: 314,
  items: ["alpha", "beta"],
});

const prompt = "Return status STRUCTURED_OUTPUT_OK, value 314, and items [alpha, beta] using the required structured output format.";
const promptOnly = "Return only a JSON object with status STRUCTURED_OUTPUT_OK, value 314, and items [alpha, beta]. Do not use Markdown.";
const ajv = new Ajv({ allErrors: true, strict: false });
const validateSchema = ajv.compile(STRUCTURED_OUTPUT_SCHEMA);

export type StructuredOutputMode = "SCHEMA_ENFORCED" | "JSON_MODE_ONLY" | "PROMPT_ONLY_JSON" | "UNSUPPORTED";

export interface JsonParseResult {
  validJson: boolean;
  parsed?: unknown;
  error?: string;
  strippedMarkdownFence: boolean;
}

export interface StructuredOutputEndpointResult {
  endpoint: EndpointName;
  mode: StructuredOutputMode;
  capabilityPassed: boolean;
  validJson: boolean;
  schemaValid: boolean;
  expectedContentCorrect: boolean;
  parsed?: unknown;
  latencyMs: number;
  warnings: string[];
  errors: Array<{ code: string; message: string; details?: unknown }>;
  diagnostic?: Record<string, unknown>;
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function parseJsonOutput(text: string): JsonParseResult {
  const trimmed = text.trim();
  const fence = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fence?.[1]?.trim() ?? trimmed;
  try {
    return { validJson: true, parsed: JSON.parse(candidate), strippedMarkdownFence: Boolean(fence) };
  } catch (error) {
    return { validJson: false, error: error instanceof Error ? error.message : String(error), strippedMarkdownFence: Boolean(fence) };
  }
}

export function validateJsonSchema(value: unknown): { valid: boolean; errors: ErrorObject[] } {
  const valid = validateSchema(value);
  return { valid: Boolean(valid), errors: validateSchema.errors ? [...validateSchema.errors] : [] };
}

export function expectedStructuredContentCorrect(value: unknown): boolean {
  const data = object(value);
  return data?.status === STRUCTURED_OUTPUT_EXPECTED.status
    && data.value === STRUCTURED_OUTPUT_EXPECTED.value
    && Array.isArray(data.items)
    && data.items.length === 2
    && data.items[0] === "alpha"
    && data.items[1] === "beta";
}

export function classifyStructuredOutputMode(input: {
  schemaRequested: boolean;
  schemaMechanismAccepted: boolean;
  jsonModeAccepted?: boolean;
  validJson: boolean;
}): StructuredOutputMode {
  if (input.schemaRequested && input.schemaMechanismAccepted) return "SCHEMA_ENFORCED";
  if (input.jsonModeAccepted) return "JSON_MODE_ONLY";
  if (input.validJson) return "PROMPT_ONLY_JSON";
  return "UNSUPPORTED";
}

function resultFromText(endpoint: EndpointName, mode: StructuredOutputMode, responseText: string, started: number, warnings: string[] = [], diagnostic: Record<string, unknown> = {}): StructuredOutputEndpointResult {
  const parsed = parseJsonOutput(responseText);
  const validation = parsed.validJson ? validateJsonSchema(parsed.parsed) : { valid: false, errors: [] as ErrorObject[] };
  const correct = parsed.validJson && validation.valid && expectedStructuredContentCorrect(parsed.parsed);
  const effectiveWarnings = [...warnings];
  if (parsed.strippedMarkdownFence) effectiveWarnings.push("Model wrapped JSON in a Markdown fence; the harness removed it before validation");
  return {
    endpoint,
    mode,
    capabilityPassed: correct,
    validJson: parsed.validJson,
    schemaValid: validation.valid,
    expectedContentCorrect: correct,
    ...(parsed.parsed === undefined ? {} : { parsed: parsed.parsed }),
    latencyMs: Math.round((performance.now() - started) * 100) / 100,
    warnings: effectiveWarnings,
    errors: [
      ...(parsed.error ? [{ code: "INVALID_JSON", message: parsed.error }] : []),
      ...(!validation.valid && validation.errors.length > 0 ? [{ code: "SCHEMA_VALIDATION_FAILED", message: "Output did not conform to the JSON Schema", details: validation.errors }] : []),
      ...(validation.valid && !correct ? [{ code: "EXPECTED_CONTENT_MISMATCH", message: "Schema-valid output did not contain the deterministic expected values" }] : []),
    ],
    diagnostic: { ...diagnostic, responsePreview: responseText.slice(0, 2_048) },
  };
}

function endpointFailure(endpoint: EndpointName, started: number, error: unknown): StructuredOutputEndpointResult {
  const normalized = normalizeError(error);
  const unsupported = normalized.code === "UNSUPPORTED_ENDPOINT" || (normalized.status === 400 && /unrecognized|unsupported|response_format|json_schema/.test(normalized.message.toLowerCase()));
  return {
    endpoint,
    mode: "UNSUPPORTED",
    capabilityPassed: false,
    validJson: false,
    schemaValid: false,
    expectedContentCorrect: false,
    latencyMs: Math.round((performance.now() - started) * 100) / 100,
    warnings: [],
    errors: unsupported ? [] : [{ code: normalized.code, message: normalized.message }],
    diagnostic: { httpStatus: normalized.status, errorCode: normalized.code, message: normalized.message },
  };
}

async function testChatCompletions(api: LmStudioApi, model: string): Promise<StructuredOutputEndpointResult> {
  const endpoint: EndpointName = "chat_completions";
  const started = performance.now();
  try {
    const payload = (await api.requestJson<unknown>("/v1/chat/completions", {
      method: "POST",
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_schema", json_schema: { name: "structured_output_test", strict: true, schema: STRUCTURED_OUTPUT_SCHEMA } },
        max_tokens: 256,
        temperature: 0,
        stream: false,
      }),
    })).data;
    return resultFromText(endpoint, "SCHEMA_ENFORCED", extractResponseText(endpoint, payload), started, [], { requestedMechanism: "response_format.json_schema", accepted: true });
  } catch (schemaError) {
    const normalized = normalizeError(schemaError);
    if (!(normalized.status === 400 && /unrecognized|unsupported|response_format|json_schema/.test(normalized.message.toLowerCase()))) return endpointFailure(endpoint, started, schemaError);
    try {
      const payload = (await api.requestJson<unknown>("/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model, messages: [{ role: "user", content: promptOnly }], response_format: { type: "json_object" }, max_tokens: 256, temperature: 0, stream: false }),
      })).data;
      return resultFromText(endpoint, "JSON_MODE_ONLY", extractResponseText(endpoint, payload), started, ["JSON Schema was rejected; JSON object mode was accepted"], { requestedMechanism: "response_format.json_object", accepted: true });
    } catch (jsonModeError) { return endpointFailure(endpoint, started, jsonModeError); }
  }
}

async function testResponses(api: LmStudioApi, model: string): Promise<StructuredOutputEndpointResult> {
  const endpoint: EndpointName = "responses";
  const started = performance.now();
  try {
    const payload = (await api.requestJson<unknown>("/v1/responses", {
      method: "POST",
      body: JSON.stringify({
        model,
        input: prompt,
        text: { format: { type: "json_schema", name: "structured_output_test", strict: true, schema: STRUCTURED_OUTPUT_SCHEMA } },
        max_output_tokens: 256,
        temperature: 0,
        stream: false,
      }),
    })).data;
    const returnedFormat = object(object(payload)?.text)?.format;
    const returnedType = object(returnedFormat)?.type;
    const schemaAccepted = returnedType === "json_schema";
    const responseText = extractResponseText(endpoint, payload);
    const parsed = parseJsonOutput(responseText);
    const mode = classifyStructuredOutputMode({ schemaRequested: true, schemaMechanismAccepted: schemaAccepted, validJson: parsed.validJson });
    const warnings = schemaAccepted ? [] : ["Responses API accepted the request but reported text.format.type=text, so schema enforcement was not credited"];
    return resultFromText(endpoint, mode, responseText, started, warnings, { requestedMechanism: "text.format.json_schema", returnedFormatType: returnedType ?? "missing" });
  } catch (error) { return endpointFailure(endpoint, started, error); }
}

async function testNative(api: LmStudioApi, model: string): Promise<StructuredOutputEndpointResult> {
  const endpoint: EndpointName = "native";
  const started = performance.now();
  try {
    const payload = (await api.requestJson<unknown>("/api/v1/chat", {
      method: "POST",
      body: JSON.stringify({ model, input: prompt, response_format: { type: "json_schema", json_schema: { name: "structured_output_test", strict: true, schema: STRUCTURED_OUTPUT_SCHEMA } }, max_output_tokens: 256, temperature: 0 }),
    })).data;
    return resultFromText(endpoint, "SCHEMA_ENFORCED", extractResponseText(endpoint, payload), started, [], { requestedMechanism: "response_format.json_schema", accepted: true });
  } catch (schemaError) {
    const normalized = normalizeError(schemaError);
    if (!(normalized.status === 400 && /unrecognized|unsupported|response_format|json_schema/.test(normalized.message.toLowerCase()))) return endpointFailure(endpoint, started, schemaError);
    try {
      const payload = (await api.requestJson<unknown>("/api/v1/chat", { method: "POST", body: JSON.stringify({ model, input: promptOnly, max_output_tokens: 256, temperature: 0 }) })).data;
      const responseText = extractResponseText(endpoint, payload);
      const parsed = parseJsonOutput(responseText);
      const mode = classifyStructuredOutputMode({ schemaRequested: true, schemaMechanismAccepted: false, validJson: parsed.validJson });
      return resultFromText(endpoint, mode, responseText, started, ["Native endpoint rejected response_format; only prompt-level JSON behavior was tested"], { rejectedMechanism: "response_format.json_schema", rejectionCode: normalized.code });
    } catch (promptError) { return endpointFailure(endpoint, started, promptError); }
  }
}

export async function testStructuredOutput(config: Config, model: string, endpoint: EndpointName | "all" = "all") {
  const api = new LmStudioApi(config);
  const endpoints: EndpointName[] = endpoint === "all" ? ["native", "chat_completions", "responses"] : [endpoint];
  const results: StructuredOutputEndpointResult[] = [];
  for (const selected of endpoints) results.push(selected === "native" ? await testNative(api, model) : selected === "chat_completions" ? await testChatCompletions(api, model) : await testResponses(api, model));
  const observedAt = new Date().toISOString();
  recordStructuredOutputEvidence(model, results.map((result) => ({ endpoint: result.endpoint, status: result.mode, passed: result.capabilityPassed, observedAt })));
  return {
    success: true,
    model,
    selectedEndpoint: endpoint,
    schemaEnforcedVerified: results.some((result) => result.mode === "SCHEMA_ENFORCED" && result.capabilityPassed),
    results,
  };
}
