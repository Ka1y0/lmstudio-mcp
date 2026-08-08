import type { Config } from "../config.js";
import { LmStudioApi, normalizeError } from "./api.js";
import { recordStreamingToolCallingEvidence } from "./capabilityEvidence.js";
import {
  LOOKUP_TEST_FIXTURE,
  LOOKUP_TEST_RECORD_ID,
  LOOKUP_TEST_TOOL_NAME,
  buildChatToolResultMessage,
  executeLookupTestRecord,
  type RawToolCall,
  validateToolCalls,
} from "./toolCalling.js";

type JsonRecord = Record<string, unknown>;
export type CapabilityProgress = (progress: number, total: number, message: string) => void | Promise<void>;

function record(value: unknown): JsonRecord | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : undefined;
}

interface PartialCall { id: string; name: string; arguments: string }

/** Reassembles fragmented OpenAI-compatible tool-call deltas without executing them. */
export class ChatToolCallStreamAssembler {
  private readonly partial = new Map<number, PartialCall>();
  private readonly fingerprints = new Set<string>();
  private answer = "";
  private finish?: string;

  push(event: unknown): void {
    const fingerprint = JSON.stringify(event);
    if (this.fingerprints.has(fingerprint)) return;
    this.fingerprints.add(fingerprint);
    const root = record(event);
    const choice = Array.isArray(root?.choices) ? record(root.choices[0]) : undefined;
    if (!choice) return;
    if (typeof choice.finish_reason === "string") this.finish = choice.finish_reason;
    const delta = record(choice.delta);
    if (typeof delta?.content === "string") this.answer += delta.content;
    const calls = Array.isArray(delta?.tool_calls) ? delta.tool_calls : [];
    for (const value of calls) {
      const call = record(value);
      if (!call) continue;
      const index = typeof call.index === "number" ? call.index : 0;
      const current = this.partial.get(index) ?? { id: "", name: "", arguments: "" };
      const fn = record(call.function);
      if (typeof call.id === "string") current.id += call.id;
      if (typeof fn?.name === "string") current.name += fn.name;
      if (typeof fn?.arguments === "string") current.arguments += fn.arguments;
      this.partial.set(index, current);
    }
  }

  toolCalls(): RawToolCall[] {
    return [...this.partial.entries()].sort(([a], [b]) => a - b).map(([, call]) => ({
      ...(call.id ? { id: call.id } : {}),
      ...(call.name ? { name: call.name } : {}),
      arguments: call.arguments,
    }));
  }

  responseText(): string { return this.answer; }
  finishReason(): string | undefined { return this.finish; }
}

export function evaluateStreamingFinalAnswer(answer: string): boolean {
  const compact = answer.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return compact.includes("PROJECTLMSTUDIOMCP")
    && compact.includes("STATUSTOOLCALLOK")
    && compact.includes("VALUE314");
}

const definition = {
  type: "function",
  function: {
    name: LOOKUP_TEST_TOOL_NAME,
    description: "Look up a deterministic local test record by id.",
    parameters: {
      type: "object",
      properties: { record_id: { type: "string" } },
      required: ["record_id"],
      additionalProperties: false,
    },
  },
};

const streamingMessages = [
  { role: "system", content: "You are testing tool-call transport. You must call the provided tool. After receiving its result, copy the returned project, status, and value verbatim in the format: project=<project> status=<status> value=<value>." },
  { role: "user", content: `Use ${LOOKUP_TEST_TOOL_NAME} to look up record ${LOOKUP_TEST_RECORD_ID}.` },
];

export async function testStreamingToolCalling(
  config: Config,
  model: string,
  options: { signal?: AbortSignal; onProgress?: CapabilityProgress } = {},
) {
  const started = performance.now();
  const steps: Array<{ name: string; status: "passed" | "failed"; detail?: string }> = [];
  const progress = async (value: number, message: string): Promise<void> => options.onProgress?.(value, 6, message);
  try {
    await progress(1, "Submitting streaming tool definition");
    const initial = new ChatToolCallStreamAssembler();
    const initialStream = await new LmStudioApi(config).streamSse("/v1/chat/completions", {
      model,
      messages: streamingMessages,
      tools: [definition],
      tool_choice: "required",
      max_tokens: 256,
      temperature: 0,
      stream: true,
    }, (event) => initial.push(event), options.signal);
    steps.push({ name: "consume_initial_stream", status: initialStream.done ? "passed" : "failed", detail: `${initialStream.eventCount} events` });
    if (!initialStream.done) throw new Error("Initial stream ended before the [DONE] marker");

    await progress(2, "Reassembling fragmented tool call");
    const validation = validateToolCalls(initial.toolCalls());
    if (!validation.valid) throw Object.assign(new Error(validation.message), { code: validation.failureClass });
    steps.push({ name: "reassemble_and_validate", status: "passed" });

    await progress(3, "Executing deterministic local fixture");
    const fixture = executeLookupTestRecord(validation.arguments);
    steps.push({ name: "execute_fixture", status: "passed" });

    await progress(4, "Delivering tool result to model");
    const assistantToolCall = { role: "assistant", content: "", tool_calls: [{ type: "function", id: validation.id, function: { name: validation.name, arguments: JSON.stringify(validation.arguments) } }] };
    const continuation = new ChatToolCallStreamAssembler();
    const continuationStream = await new LmStudioApi(config).streamSse("/v1/chat/completions", {
      model,
      messages: [
        ...streamingMessages,
        assistantToolCall,
        buildChatToolResultMessage(validation.id, fixture),
      ],
      tools: [definition],
      tool_choice: "auto",
      max_tokens: 1_024,
      temperature: 0,
      stream: true,
    }, (event) => continuation.push(event), options.signal);
    steps.push({ name: "deliver_result_and_continue", status: continuationStream.done ? "passed" : "failed", detail: `${continuationStream.eventCount} events` });
    if (!continuationStream.done) throw new Error("Continuation stream ended before the [DONE] marker");

    await progress(5, "Validating streamed continuation");
    const answer = continuation.responseText();
    const finalAnswerCorrect = evaluateStreamingFinalAnswer(answer);
    steps.push({ name: "validate_final_answer", status: finalAnswerCorrect ? "passed" : "failed" });
    await progress(6, "Streaming tool-call verification complete");
    const observedAt = new Date().toISOString();
    recordStreamingToolCallingEvidence(model, [{ endpoint: "chat_completions", status: finalAnswerCorrect ? "SUPPORTED_AND_PASSED" : "SUPPORTED_BUT_FAILED", passed: finalAnswerCorrect, observedAt }]);
    return {
      success: finalAnswerCorrect,
      model,
      endpoint: "chat_completions" as const,
      classification: finalAnswerCorrect ? "SUPPORTED_AND_PASSED" : "SUPPORTED_BUT_FAILED",
      streamCompleted: initialStream.done && continuationStream.done,
      fragmentedToolCallReassembled: true,
      toolCallCount: initial.toolCalls().length,
      toolName: validation.name,
      argumentsValid: true,
      toolExecuted: true,
      toolResultDelivered: true,
      continuationObserved: answer.length > 0,
      finalAnswerCorrect,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      steps,
      warnings: finalAnswerCorrect ? [] : ["The streamed continuation omitted one or more deterministic fixture values"],
      errors: finalAnswerCorrect ? [] : [{ code: "FINAL_ANSWER_INCORRECT", message: "Expected all deterministic fixture values in the continuation" }],
      diagnostic: { finishReason: continuation.finishReason(), finalAnswer: answer.slice(0, 2_048), expectedFixture: LOOKUP_TEST_FIXTURE },
    };
  } catch (error) {
    const normalized = normalizeError(error);
    const cancelled = normalized.code === "CANCELLED" || options.signal?.aborted === true;
    recordStreamingToolCallingEvidence(model, [{ endpoint: "chat_completions", status: cancelled ? "CANCELLED" : "SUPPORTED_BUT_FAILED", passed: false, observedAt: new Date().toISOString() }]);
    return {
      success: false,
      model,
      endpoint: "chat_completions" as const,
      classification: cancelled ? "CANCELLED" : "SUPPORTED_BUT_FAILED",
      streamCompleted: false,
      fragmentedToolCallReassembled: false,
      toolCallCount: 0,
      argumentsValid: false,
      toolExecuted: false,
      toolResultDelivered: false,
      continuationObserved: false,
      finalAnswerCorrect: false,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      steps: [...steps, { name: "streaming_round_trip", status: "failed" as const, detail: normalized.message }],
      warnings: [],
      errors: [{ code: cancelled ? "CANCELLED" : normalized.code, message: normalized.message }],
    };
  }
}
