import { z } from "zod/v4";
import type { Config } from "../config.js";
import { LmStudioApi, extractResponseText, normalizeError } from "./api.js";
import { recordToolCallingEvidence } from "./capabilityEvidence.js";
import type { EndpointName, StructuredError } from "./types.js";

export const LOOKUP_TEST_TOOL_NAME = "lookup_test_record";
export const LOOKUP_TEST_RECORD_ID = "742";
export const LOOKUP_TEST_FIXTURE = Object.freeze({
  project: "LMSTUDIO_MCP",
  status: "TOOL_CALL_OK",
  value: 314,
});

const toolArgumentsSchema = z.object({ record_id: z.string() }).strict();

const toolParameters = {
  type: "object",
  properties: { record_id: { type: "string" } },
  required: ["record_id"],
  additionalProperties: false,
} as const;

const prompt = "Use the provided tool to look up record 742. Then reply with the returned project, status, and value.";

export type ToolCallingClassification = "SUPPORTED_AND_PASSED" | "SUPPORTED_BUT_FAILED" | "UNSUPPORTED" | "INDETERMINATE";
export type ToolCallFailureClass =
  | "MODEL_DID_NOT_CALL_TOOL"
  | "MULTIPLE_UNEXPECTED_TOOL_CALLS"
  | "EMPTY_TOOL_CALL"
  | "UNKNOWN_TOOL_NAME"
  | "MISSING_ARGUMENTS"
  | "MALFORMED_JSON_ARGUMENTS"
  | "SCHEMA_INVALID_ARGUMENTS"
  | "MISSING_TOOL_CALL_ID";

export interface RawToolCall {
  id?: string;
  name?: string;
  arguments?: unknown;
}

export type ValidatedToolCall =
  | { valid: true; id: string; name: typeof LOOKUP_TEST_TOOL_NAME; arguments: { record_id: string } }
  | { valid: false; failureClass: ToolCallFailureClass; message: string; observed?: unknown };

export interface ToolCallingEndpointResult {
  endpoint: EndpointName;
  classification: ToolCallingClassification;
  capabilityPassed: boolean;
  toolCallObserved: boolean;
  toolName?: string;
  argumentsValid: boolean;
  toolExecuted: boolean;
  toolResultDelivered: boolean;
  continuationObserved: boolean;
  finalAnswerCorrect: boolean;
  latencyMs: number;
  steps: Array<{ name: string; status: "passed" | "failed" | "unsupported" | "indeterminate"; detail?: string }>;
  warnings: string[];
  errors: Array<{ code: string; message: string }>;
  diagnostic?: Record<string, unknown>;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(recordValue: Record<string, unknown> | undefined, key: string): string | undefined {
  return typeof recordValue?.[key] === "string" ? recordValue[key] as string : undefined;
}

export function extractToolCalls(endpoint: EndpointName, payload: unknown): RawToolCall[] {
  const root = record(payload);
  if (!root) return [];
  if (endpoint === "chat_completions") {
    const choice = Array.isArray(root.choices) ? record(root.choices[0]) : undefined;
    const message = record(choice?.message);
    const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
    return calls.map((value): RawToolCall => {
      const call = record(value);
      const fn = record(call?.function);
      const id = text(call, "id");
      const name = text(fn, "name");
      return {
        ...(id ? { id } : {}),
        ...(name ? { name } : {}),
        ...(fn && Object.hasOwn(fn, "arguments") ? { arguments: fn.arguments } : {}),
      };
    });
  }
  if (endpoint === "responses") {
    const output = Array.isArray(root.output) ? root.output : [];
    return output.filter((value) => record(value)?.type === "function_call").map((value): RawToolCall => {
      const call = record(value);
      const id = text(call, "call_id") ?? text(call, "id");
      const name = text(call, "name");
      return {
        ...(id ? { id } : {}),
        ...(name ? { name } : {}),
        ...(call && Object.hasOwn(call, "arguments") ? { arguments: call.arguments } : {}),
      };
    });
  }
  const output = Array.isArray(root.output) ? root.output : [];
  return output.filter((value) => ["tool_call", "function_call"].includes(String(record(value)?.type))).map((value): RawToolCall => {
    const call = record(value);
    const id = text(call, "tool_call_id") ?? text(call, "call_id") ?? text(call, "id");
    const name = text(call, "tool_name") ?? text(call, "name");
    return {
      ...(id ? { id } : {}),
      ...(name ? { name } : {}),
      ...(call && Object.hasOwn(call, "arguments") ? { arguments: call.arguments } : {}),
    };
  });
}

export function validateToolCalls(calls: RawToolCall[]): ValidatedToolCall {
  if (calls.length === 0) return { valid: false, failureClass: "MODEL_DID_NOT_CALL_TOOL", message: "The model answered without emitting the required tool call" };
  if (calls.length > 1) return { valid: false, failureClass: "MULTIPLE_UNEXPECTED_TOOL_CALLS", message: `Expected exactly one tool call but observed ${calls.length}` };
  const call = calls[0];
  if (!call) return { valid: false, failureClass: "EMPTY_TOOL_CALL", message: "The tool call was empty" };
  if (!call.name && call.arguments === undefined) return { valid: false, failureClass: "EMPTY_TOOL_CALL", message: "The tool call had no name or arguments" };
  if (call.name !== LOOKUP_TEST_TOOL_NAME) return { valid: false, failureClass: "UNKNOWN_TOOL_NAME", message: `Unexpected tool: ${call.name ?? "<missing>"}`, observed: call.name };
  if (call.arguments === undefined || call.arguments === null || call.arguments === "") return { valid: false, failureClass: "MISSING_ARGUMENTS", message: "The tool call did not contain arguments" };
  let parsed: unknown = call.arguments;
  if (typeof call.arguments === "string") {
    try { parsed = JSON.parse(call.arguments); }
    catch { return { valid: false, failureClass: "MALFORMED_JSON_ARGUMENTS", message: "Tool arguments were not valid JSON" }; }
  }
  const validation = toolArgumentsSchema.safeParse(parsed);
  if (!validation.success) return { valid: false, failureClass: "SCHEMA_INVALID_ARGUMENTS", message: "Tool arguments did not match the required schema", observed: validation.error.issues };
  if (!call.id) return { valid: false, failureClass: "MISSING_TOOL_CALL_ID", message: "The tool call did not include an id required for continuation" };
  return { valid: true, id: call.id, name: LOOKUP_TEST_TOOL_NAME, arguments: validation.data };
}

export function executeLookupTestRecord(args: { record_id: string }): typeof LOOKUP_TEST_FIXTURE {
  if (args.record_id !== LOOKUP_TEST_RECORD_ID) throw new Error(`No deterministic test record exists for id ${args.record_id}`);
  return LOOKUP_TEST_FIXTURE;
}

export function evaluateFinalToolAnswer(answer: string): boolean {
  return answer.includes(LOOKUP_TEST_FIXTURE.project)
    && answer.includes(LOOKUP_TEST_FIXTURE.status)
    && answer.includes(String(LOOKUP_TEST_FIXTURE.value));
}

export function buildChatToolResultMessage(toolCallId: string, result: unknown) {
  return { role: "tool" as const, tool_call_id: toolCallId, content: JSON.stringify(result) };
}

export function buildResponsesToolResultInput(toolCallId: string, result: unknown) {
  return { type: "function_call_output" as const, call_id: toolCallId, output: JSON.stringify(result) };
}

function endpointError(endpoint: EndpointName, started: number, error: unknown): ToolCallingEndpointResult {
  const normalized = normalizeError(error);
  const message = normalized.message.toLowerCase();
  const unsupported = normalized.code === "UNSUPPORTED_ENDPOINT"
    || (normalized.status === 400 && /unrecognized|unsupported|tools?|tool_choice/.test(message));
  const indeterminate = normalized.code === "TIMEOUT" || normalized.code === "CONNECTION_ERROR" || normalized.code === "AUTH_REQUIRED";
  return {
    endpoint,
    classification: unsupported ? "UNSUPPORTED" : indeterminate ? "INDETERMINATE" : "SUPPORTED_BUT_FAILED",
    capabilityPassed: false,
    toolCallObserved: false,
    argumentsValid: false,
    toolExecuted: false,
    toolResultDelivered: false,
    continuationObserved: false,
    finalAnswerCorrect: false,
    latencyMs: Math.round((performance.now() - started) * 100) / 100,
    steps: [{ name: "submit_tool_definition", status: unsupported ? "unsupported" : indeterminate ? "indeterminate" : "failed", detail: normalized.message }],
    warnings: [],
    errors: unsupported ? [] : [{ code: normalized.code, message: normalized.message }],
    diagnostic: { httpStatus: normalized.status, errorCode: normalized.code },
  };
}

function validationFailure(endpoint: EndpointName, started: number, validation: Extract<ValidatedToolCall, { valid: false }>): ToolCallingEndpointResult {
  return {
    endpoint,
    classification: "SUPPORTED_BUT_FAILED",
    capabilityPassed: false,
    toolCallObserved: validation.failureClass !== "MODEL_DID_NOT_CALL_TOOL",
    argumentsValid: false,
    toolExecuted: false,
    toolResultDelivered: false,
    continuationObserved: false,
    finalAnswerCorrect: false,
    latencyMs: Math.round((performance.now() - started) * 100) / 100,
    steps: [
      { name: "submit_tool_definition", status: "passed" },
      { name: "validate_tool_call", status: "failed", detail: validation.message },
    ],
    warnings: [],
    errors: [{ code: validation.failureClass, message: validation.message }],
  };
}

async function runChatCompletions(api: LmStudioApi, model: string): Promise<ToolCallingEndpointResult> {
  const endpoint: EndpointName = "chat_completions";
  const started = performance.now();
  try {
    const definition = { type: "function", function: { name: LOOKUP_TEST_TOOL_NAME, description: "Look up a deterministic local test record by id.", parameters: toolParameters } };
    const initial = (await api.requestJson<unknown>("/v1/chat/completions", { method: "POST", body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], tools: [definition], tool_choice: "required", max_tokens: 256, temperature: 0, stream: false }) })).data;
    const calls = extractToolCalls(endpoint, initial);
    const validation = validateToolCalls(calls);
    if (!validation.valid) return validationFailure(endpoint, started, validation);
    let fixture: typeof LOOKUP_TEST_FIXTURE;
    try { fixture = executeLookupTestRecord(validation.arguments); }
    catch (error) {
      return validationFailure(endpoint, started, { valid: false, failureClass: "SCHEMA_INVALID_ARGUMENTS", message: error instanceof Error ? error.message : String(error) });
    }
    const assistantToolCall = { role: "assistant", content: "", tool_calls: [{ type: "function", id: validation.id, function: { name: validation.name, arguments: JSON.stringify(validation.arguments) } }] };
    const continuation = (await api.requestJson<unknown>("/v1/chat/completions", { method: "POST", body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }, assistantToolCall, buildChatToolResultMessage(validation.id, fixture)], tools: [definition], tool_choice: "auto", max_tokens: 256, temperature: 0, stream: false }) })).data;
    const answer = extractResponseText(endpoint, continuation);
    const correct = evaluateFinalToolAnswer(answer);
    return {
      endpoint,
      classification: correct ? "SUPPORTED_AND_PASSED" : "SUPPORTED_BUT_FAILED",
      capabilityPassed: correct,
      toolCallObserved: true,
      toolName: validation.name,
      argumentsValid: true,
      toolExecuted: true,
      toolResultDelivered: true,
      continuationObserved: answer.length > 0,
      finalAnswerCorrect: correct,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      steps: [
        { name: "submit_tool_definition", status: "passed" },
        { name: "observe_tool_call", status: "passed" },
        { name: "validate_arguments", status: "passed" },
        { name: "execute_fixture", status: "passed" },
        { name: "deliver_tool_result", status: "passed" },
        { name: "observe_continuation", status: answer ? "passed" : "failed" },
        { name: "validate_final_answer", status: correct ? "passed" : "failed" },
      ],
      warnings: [],
      errors: correct ? [] : [{ code: "FINAL_ANSWER_INCORRECT", message: "The continuation did not contain all fixture values" }],
      diagnostic: { toolCallId: validation.id, recordId: validation.arguments.record_id, finalAnswer: answer.slice(0, 2_048) },
    };
  } catch (error) { return endpointError(endpoint, started, error); }
}

async function runResponses(api: LmStudioApi, model: string): Promise<ToolCallingEndpointResult> {
  const endpoint: EndpointName = "responses";
  const started = performance.now();
  try {
    const definition = { type: "function", name: LOOKUP_TEST_TOOL_NAME, description: "Look up a deterministic local test record by id.", parameters: toolParameters, strict: true };
    const initial = (await api.requestJson<unknown>("/v1/responses", { method: "POST", body: JSON.stringify({ model, input: prompt, tools: [definition], tool_choice: "required", max_output_tokens: 256, temperature: 0, stream: false }) })).data;
    const calls = extractToolCalls(endpoint, initial);
    const validation = validateToolCalls(calls);
    if (!validation.valid) return validationFailure(endpoint, started, validation);
    let fixture: typeof LOOKUP_TEST_FIXTURE;
    try { fixture = executeLookupTestRecord(validation.arguments); }
    catch (error) { return validationFailure(endpoint, started, { valid: false, failureClass: "SCHEMA_INVALID_ARGUMENTS", message: error instanceof Error ? error.message : String(error) }); }
    const responseId = text(record(initial), "id");
    if (!responseId) return validationFailure(endpoint, started, { valid: false, failureClass: "MISSING_TOOL_CALL_ID", message: "Responses API did not return a response id for continuation" });
    const continuation = (await api.requestJson<unknown>("/v1/responses", { method: "POST", body: JSON.stringify({ model, previous_response_id: responseId, input: [buildResponsesToolResultInput(validation.id, fixture)], tools: [definition], tool_choice: "auto", max_output_tokens: 256, temperature: 0, stream: false }) })).data;
    const answer = extractResponseText(endpoint, continuation);
    const correct = evaluateFinalToolAnswer(answer);
    return {
      endpoint,
      classification: correct ? "SUPPORTED_AND_PASSED" : "SUPPORTED_BUT_FAILED",
      capabilityPassed: correct,
      toolCallObserved: true,
      toolName: validation.name,
      argumentsValid: true,
      toolExecuted: true,
      toolResultDelivered: true,
      continuationObserved: answer.length > 0,
      finalAnswerCorrect: correct,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      steps: [
        { name: "submit_tool_definition", status: "passed" },
        { name: "observe_tool_call", status: "passed" },
        { name: "validate_arguments", status: "passed" },
        { name: "execute_fixture", status: "passed" },
        { name: "deliver_tool_result", status: "passed" },
        { name: "observe_continuation", status: answer ? "passed" : "failed" },
        { name: "validate_final_answer", status: correct ? "passed" : "failed" },
      ],
      warnings: [],
      errors: correct ? [] : [{ code: "FINAL_ANSWER_INCORRECT", message: "The continuation did not contain all fixture values" }],
      diagnostic: { responseId, callId: validation.id, recordId: validation.arguments.record_id, finalAnswer: answer.slice(0, 2_048) },
    };
  } catch (error) { return endpointError(endpoint, started, error); }
}

async function runNative(api: LmStudioApi, model: string): Promise<ToolCallingEndpointResult> {
  const endpoint: EndpointName = "native";
  const started = performance.now();
  try {
    const definition = { type: "function", function: { name: LOOKUP_TEST_TOOL_NAME, description: "Look up a deterministic local test record by id.", parameters: toolParameters } };
    const payload = (await api.requestJson<unknown>("/api/v1/chat", { method: "POST", body: JSON.stringify({ model, input: prompt, tools: [definition], tool_choice: "required", max_output_tokens: 256, temperature: 0 }) })).data;
    const validation = validateToolCalls(extractToolCalls(endpoint, payload));
    if (!validation.valid) return validationFailure(endpoint, started, validation);
    return {
      endpoint,
      classification: "INDETERMINATE",
      capabilityPassed: false,
      toolCallObserved: true,
      toolName: validation.name,
      argumentsValid: true,
      toolExecuted: false,
      toolResultDelivered: false,
      continuationObserved: false,
      finalAnswerCorrect: false,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      steps: [{ name: "submit_tool_definition", status: "passed" }, { name: "native_continuation", status: "indeterminate", detail: "Native continuation shape was not established" }],
      warnings: ["A tool call was detected, but native continuation behavior is not verified"],
      errors: [],
    };
  } catch (error) { return endpointError(endpoint, started, error); }
}

export async function testToolCalling(config: Config, model: string, endpoint: EndpointName | "all" = "all") {
  const api = new LmStudioApi(config);
  const endpoints: EndpointName[] = endpoint === "all" ? ["native", "chat_completions", "responses"] : [endpoint];
  const results: ToolCallingEndpointResult[] = [];
  for (const selected of endpoints) {
    results.push(selected === "native" ? await runNative(api, model) : selected === "chat_completions" ? await runChatCompletions(api, model) : await runResponses(api, model));
  }
  const observedAt = new Date().toISOString();
  recordToolCallingEvidence(model, results.map((result) => ({ endpoint: result.endpoint, status: result.classification, passed: result.capabilityPassed, observedAt })));
  return {
    success: results.every((result) => result.classification !== "INDETERMINATE"),
    model,
    selectedEndpoint: endpoint,
    roundTripVerified: results.some((result) => result.capabilityPassed),
    results,
  };
}
