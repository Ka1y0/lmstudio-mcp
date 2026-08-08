import type { Config } from "../config.js";
import { redactSecrets } from "./logs.js";
import { LmStudioError, type EndpointName, type InferenceResult, type ModelInfo } from "./types.js";

interface ApiResponse<T> {
  status: number;
  headers: Headers;
  data: T;
}

function unknownRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function numeric(record: Record<string, unknown> | undefined, ...keys: string[]): number | undefined {
  for (const key of keys) if (typeof record?.[key] === "number") return record[key] as number;
  return undefined;
}

function stringValue(record: Record<string, unknown> | undefined, ...keys: string[]): string | undefined {
  for (const key of keys) if (typeof record?.[key] === "string") return record[key] as string;
  return undefined;
}

export class LmStudioApi {
  constructor(private readonly config: Config, private readonly fetchImpl: typeof fetch = fetch) {}

  async requestJson<T>(path: string, init: RequestInit = {}): Promise<ApiResponse<T>> {
    const controller = new AbortController();
    let timedOut = false;
    const externalSignal = init.signal;
    const abortFromCaller = (): void => controller.abort(externalSignal?.reason);
    if (externalSignal?.aborted) abortFromCaller();
    else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.config.requestTimeoutMs);
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body !== undefined) headers.set("Content-Type", "application/json");
    if (this.config.apiToken) headers.set("Authorization", `Bearer ${this.config.apiToken}`);
    try {
      const response = await this.fetchImpl(new URL(path, this.config.baseUrl), {
        ...init,
        headers,
        signal: controller.signal,
      });
      const text = await response.text();
      let data: unknown = null;
      if (text) {
        try { data = JSON.parse(text); }
        catch { data = { raw: redactSecrets(text.slice(0, 4_096)) }; }
      }
      if (!response.ok) {
        const record = unknownRecord(data);
        const errorRecord = unknownRecord(record?.error);
        const message = stringValue(errorRecord, "message") ?? stringValue(record, "message") ?? `HTTP ${response.status}`;
        throw new LmStudioError(
          response.status === 401 || response.status === 403 ? "AUTH_REQUIRED" : response.status === 404 ? "UNSUPPORTED_ENDPOINT" : "HTTP_ERROR",
          redactSecrets(message),
          { status: response.status, details: data },
        );
      }
      return { status: response.status, headers: response.headers, data: data as T };
    } catch (error) {
      if (error instanceof LmStudioError) throw error;
      if (error instanceof DOMException && error.name === "AbortError") {
        if (!timedOut && externalSignal?.aborted) throw new LmStudioError("CANCELLED", "LM Studio request was cancelled by the MCP client", { cause: error });
        throw new LmStudioError("TIMEOUT", `LM Studio request timed out after ${this.config.requestTimeoutMs} ms`, { cause: error });
      }
      throw new LmStudioError("CONNECTION_ERROR", "Could not connect to local LM Studio", { cause: error });
    } finally {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", abortFromCaller);
    }
  }

  async streamSse(
    path: string,
    body: unknown,
    onEvent: (event: unknown) => void | Promise<void>,
    signal?: AbortSignal,
  ): Promise<{ done: boolean; eventCount: number }> {
    const controller = new AbortController();
    let timedOut = false;
    const abortFromCaller = (): void => controller.abort(signal?.reason);
    if (signal?.aborted) abortFromCaller();
    else signal?.addEventListener("abort", abortFromCaller, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.config.requestTimeoutMs);
    const headers = new Headers({ Accept: "text/event-stream", "Content-Type": "application/json" });
    if (this.config.apiToken) headers.set("Authorization", `Bearer ${this.config.apiToken}`);
    let eventCount = 0;
    let done = false;
    try {
      const response = await this.fetchImpl(new URL(path, this.config.baseUrl), {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      if (!response.ok || !response.body) {
        const raw = redactSecrets((await response.text()).slice(0, 4_096));
        throw new LmStudioError(response.status === 404 ? "UNSUPPORTED_ENDPOINT" : "HTTP_ERROR", raw || `HTTP ${response.status}`, { status: response.status });
      }
      const decoder = new TextDecoder();
      let buffer = "";
      const consume = async (line: string): Promise<void> => {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) return;
        const data = trimmed.slice(5).trim();
        if (data === "[DONE]") { done = true; return; }
        if (!data) return;
        let parsed: unknown;
        try { parsed = JSON.parse(data); }
        catch { throw new LmStudioError("MALFORMED_STREAM_EVENT", "LM Studio emitted malformed JSON in an SSE event"); }
        eventCount += 1;
        await onEvent(parsed);
      };
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 1);
          await consume(line);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) await consume(buffer);
      return { done, eventCount };
    } catch (error) {
      if (error instanceof LmStudioError) throw error;
      if (error instanceof DOMException && error.name === "AbortError") {
        if (!timedOut && signal?.aborted) throw new LmStudioError("CANCELLED", "LM Studio streaming request was cancelled by the MCP client", { cause: error });
        throw new LmStudioError("TIMEOUT", `LM Studio streaming request timed out after ${this.config.requestTimeoutMs} ms`, { cause: error });
      }
      throw new LmStudioError("CONNECTION_ERROR", "Could not stream from local LM Studio", { cause: error });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abortFromCaller);
    }
  }

  async probe(path: string): Promise<{ reachable: boolean; status?: number; authenticationRequired: boolean; error?: ReturnType<LmStudioError["toJSON"]> }> {
    try {
      const result = await this.requestJson<unknown>(path);
      return { reachable: true, status: result.status, authenticationRequired: false };
    } catch (error) {
      const normalized = normalizeError(error);
      return {
        reachable: normalized.code === "AUTH_REQUIRED" || normalized.code === "UNSUPPORTED_ENDPOINT",
        ...(normalized.status === undefined ? {} : { status: normalized.status }),
        authenticationRequired: normalized.code === "AUTH_REQUIRED",
        error: normalized,
      };
    }
  }

  async listNativeModels(): Promise<unknown> {
    return (await this.requestJson<unknown>("/api/v1/models")).data;
  }

  async listOpenAiModels(): Promise<unknown> {
    return (await this.requestJson<unknown>("/v1/models")).data;
  }

  normalizeModels(payload: unknown, loadedIds = new Set<string>()): ModelInfo[] {
    const root = unknownRecord(payload);
    const candidates = Array.isArray(payload) ? payload : Array.isArray(root?.data) ? root.data : Array.isArray(root?.models) ? root.models : [];
    return candidates.flatMap((entry): ModelInfo[] => {
      const model = unknownRecord(entry);
      if (!model) return [];
      const id = stringValue(model, "id", "model", "key", "modelKey", "identifier", "path");
      if (!id) return [];
      const maxContext = numeric(model, "max_context_length", "maxContextLength", "context_length", "contextLength");
      const architecture = stringValue(model, "architecture", "arch");
      const format = stringValue(model, "format", "type");
      const quantizationRecord = unknownRecord(model.quantization);
      const quantization = stringValue(model, "quantization", "quantization_name", "quantizationName") ?? stringValue(quantizationRecord, "name");
      const path = stringValue(model, "path", "modelKey", "key");
      const loadedInstances = Array.isArray(model.loaded_instances) ? model.loaded_instances : [];
      return [{
        id,
        ...(path ? { path } : {}),
        ...(architecture ? { architecture } : {}),
        ...(format ? { format } : {}),
        ...(quantization ? { quantization } : {}),
        loaded: loadedIds.has(id) || Boolean(model.loaded) || loadedInstances.length > 0,
        ...(maxContext === undefined ? {} : { maxContext }),
        raw: entry,
      }];
    });
  }

  async infer(endpoint: EndpointName, options: { model: string; prompt: string; maxTokens: number }): Promise<InferenceResult> {
    const started = performance.now();
    try {
      const { path, body } = buildInferenceRequest(endpoint, options);
      const data = (await this.requestJson<unknown>(path, { method: "POST", body: JSON.stringify(body) })).data;
      const response = extractResponseText(endpoint, data);
      const reasoning = extractReasoningText(endpoint, data);
      const usage = extractUsage(data);
      const visibleAnswerSuccess = response.trim().length > 0;
      const reasoningOnly = !visibleAnswerSuccess && reasoning.trim().length > 0;
      return {
        success: true,
        transportSuccess: true,
        generationSuccess: visibleAnswerSuccess || reasoningOnly,
        reasoningOnly,
        visibleAnswerSuccess,
        exactSentinelSuccess: response.trim() === "LMSTUDIO_MCP_OK",
        endpoint,
        model: options.model,
        response,
        ...(reasoning ? { reasoning: reasoning.slice(0, 4_096) } : {}),
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
        ...(usage.promptTokens === undefined ? {} : { promptTokens: usage.promptTokens }),
        ...(usage.generatedTokens === undefined ? {} : { generatedTokens: usage.generatedTokens }),
      };
    } catch (error) {
      return {
        success: false,
        transportSuccess: false,
        generationSuccess: false,
        reasoningOnly: false,
        visibleAnswerSuccess: false,
        exactSentinelSuccess: false,
        endpoint,
        model: options.model,
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
        error: normalizeError(error),
      };
    }
  }

  async streamChatCompletion(options: { model: string; prompt: string; maxTokens: number }): Promise<{
    response: string;
    totalLatencyMs: number;
    timeToFirstTokenMs?: number;
    promptTokens?: number;
    generatedTokens?: number;
  }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
    const started = performance.now();
    let firstTokenAt: number | undefined;
    let responseText = "";
    let usage: { promptTokens?: number; generatedTokens?: number } = {};
    const headers = new Headers({ Accept: "text/event-stream", "Content-Type": "application/json" });
    if (this.config.apiToken) headers.set("Authorization", `Bearer ${this.config.apiToken}`);
    try {
      const response = await this.fetchImpl(new URL("/v1/chat/completions", this.config.baseUrl), {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: options.model,
          messages: [{ role: "user", content: options.prompt }],
          max_tokens: options.maxTokens,
          temperature: 0,
          stream: true,
          stream_options: { include_usage: true },
        }),
      });
      if (!response.ok || !response.body) {
        const raw = redactSecrets((await response.text()).slice(0, 4_096));
        throw new LmStudioError(response.status === 404 ? "UNSUPPORTED_ENDPOINT" : "HTTP_ERROR", raw || `HTTP ${response.status}`, { status: response.status });
      }
      const decoder = new TextDecoder();
      let buffer = "";
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let boundary: number;
        while ((boundary = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, boundary).trim();
          buffer = buffer.slice(boundary + 1);
          if (!line.startsWith("data:")) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          let parsed: unknown;
          try { parsed = JSON.parse(data); } catch { continue; }
          const root = unknownRecord(parsed);
          const choice = Array.isArray(root?.choices) ? unknownRecord(root.choices[0]) : undefined;
          const delta = unknownRecord(choice?.delta);
          const text = typeof delta?.content === "string" ? delta.content : "";
          const reasoningText = typeof delta?.reasoning_content === "string" ? delta.reasoning_content : "";
          if ((text || reasoningText) && firstTokenAt === undefined) firstTokenAt = performance.now();
          responseText += text;
          const foundUsage = extractUsage(parsed);
          if (foundUsage.promptTokens !== undefined || foundUsage.generatedTokens !== undefined) usage = foundUsage;
        }
      }
      const finished = performance.now();
      return {
        response: responseText,
        totalLatencyMs: Math.round((finished - started) * 100) / 100,
        ...(firstTokenAt === undefined ? {} : { timeToFirstTokenMs: Math.round((firstTokenAt - started) * 100) / 100 }),
        ...usage,
      };
    } catch (error) {
      if (error instanceof LmStudioError) throw error;
      if (error instanceof DOMException && error.name === "AbortError") throw new LmStudioError("TIMEOUT", "Streaming request timed out", { cause: error });
      throw new LmStudioError("CONNECTION_ERROR", "Could not stream from local LM Studio", { cause: error });
    } finally {
      clearTimeout(timer);
    }
  }
}

export function buildInferenceRequest(endpoint: EndpointName, options: { model: string; prompt: string; maxTokens: number }): { path: string; body: unknown } {
  switch (endpoint) {
    case "native":
      return { path: "/api/v1/chat", body: { model: options.model, input: options.prompt, max_output_tokens: options.maxTokens, temperature: 0 } };
    case "chat_completions":
      return { path: "/v1/chat/completions", body: { model: options.model, messages: [{ role: "user", content: options.prompt }], max_tokens: options.maxTokens, temperature: 0, stream: false } };
    case "responses":
      return { path: "/v1/responses", body: { model: options.model, input: options.prompt, max_output_tokens: options.maxTokens, temperature: 0, stream: false } };
  }
}

export function extractResponseText(endpoint: EndpointName, payload: unknown): string {
  const root = unknownRecord(payload);
  if (!root) return "";
  if (endpoint === "chat_completions") {
    const choice = Array.isArray(root.choices) ? unknownRecord(root.choices[0]) : undefined;
    const message = unknownRecord(choice?.message);
    return typeof message?.content === "string" ? message.content : "";
  }
  if (endpoint === "responses") {
    if (typeof root.output_text === "string") return root.output_text;
    if (Array.isArray(root.output)) {
      return root.output.flatMap((item) => {
        const record = unknownRecord(item);
        const content = Array.isArray(record?.content) ? record.content : [];
        return content.map((part) => stringValue(unknownRecord(part), "text") ?? "");
      }).join("");
    }
  }
  if (typeof root.output_text === "string") return root.output_text;
  if (typeof root.content === "string") return root.content;
  if (Array.isArray(root.output)) {
    return root.output.map((item) => {
      const record = unknownRecord(item);
      if (typeof record?.content === "string") return record.content;
      if (Array.isArray(record?.content)) return record.content.map((part) => stringValue(unknownRecord(part), "text") ?? "").join("");
      return stringValue(record, "text") ?? "";
    }).join("");
  }
  return "";
}

export function extractReasoningText(endpoint: EndpointName, payload: unknown): string {
  const root = unknownRecord(payload);
  if (!root) return "";
  if (endpoint === "chat_completions") {
    const choice = Array.isArray(root.choices) ? unknownRecord(root.choices[0]) : undefined;
    const message = unknownRecord(choice?.message);
    return typeof message?.reasoning_content === "string" ? message.reasoning_content : "";
  }
  const output = Array.isArray(root.output) ? root.output : [];
  return output.filter((item) => unknownRecord(item)?.type === "reasoning").flatMap((item) => {
    const content = Array.isArray(unknownRecord(item)?.content) ? unknownRecord(item)?.content as unknown[] : [];
    return content.map((part) => stringValue(unknownRecord(part), "text") ?? "");
  }).join("");
}

function extractUsage(payload: unknown): { promptTokens?: number; generatedTokens?: number } {
  const root = unknownRecord(payload);
  const usage = unknownRecord(root?.usage) ?? unknownRecord(root?.stats);
  const promptTokens = numeric(usage, "prompt_tokens", "input_tokens", "promptTokens");
  const generatedTokens = numeric(usage, "completion_tokens", "output_tokens", "generated_tokens", "completionTokens");
  return {
    ...(promptTokens === undefined ? {} : { promptTokens }),
    ...(generatedTokens === undefined ? {} : { generatedTokens }),
  };
}

export function normalizeError(error: unknown): ReturnType<LmStudioError["toJSON"]> {
  if (error instanceof LmStudioError) return error.toJSON();
  return { code: "UNKNOWN_ERROR", message: redactSecrets(error instanceof Error ? error.message : String(error)) };
}
