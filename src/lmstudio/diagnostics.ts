import { access, readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import net from "node:net";
import type { Config } from "../config.js";
import { LmStudioApi, normalizeError } from "./api.js";
import { buildLmsArgs, parseJsonOutput, runLms } from "./cli.js";
import { redactSecrets } from "./logs.js";
import type { CheckStatus, EndpointName, EndpointTest, ModelInfo } from "./types.js";

export async function checkPort(host: string, port: number, timeoutMs = 1_000): Promise<boolean> {
  return await new Promise<boolean>((resolve) => {
    const socket = net.createConnection({ host, port });
    const finish = (value: boolean): void => { socket.destroy(); resolve(value); };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function safeCli(config: Config, args: string[]): Promise<{ ok: boolean; data?: unknown; error?: string }> {
  try {
    const result = await runLms(config, args, Math.min(config.requestTimeoutMs, 15_000));
    return { ok: true, data: parseJsonOutput<unknown>(result) };
  } catch (error) {
    return { ok: false, error: redactSecrets(error instanceof Error ? error.message : String(error)) };
  }
}

export async function getLmsVersion(config: Config): Promise<string | undefined> {
  try {
    const result = await runLms(config, ["--version"]);
    const value = result.stdout || result.stderr;
    return result.exitCode === 0 && value ? value : undefined;
  } catch { return undefined; }
}

export async function getLmStudioVersion(): Promise<string | undefined> {
  if (process.platform !== "darwin") return undefined;
  const plist = "/Applications/LM Studio.app/Contents/Info.plist";
  try {
    await access(plist);
    const contents = await readFile(plist, "utf8");
    const match = contents.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/);
    return match?.[1];
  } catch { return undefined; }
}

function extractArray(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    for (const key of ["data", "models", "loadedModels"]) if (Array.isArray(record[key])) return record[key];
  }
  return [];
}

function loadedIdSet(payload: unknown): Set<string> {
  const ids = new Set<string>();
  for (const item of extractArray(payload)) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    for (const key of ["identifier", "id", "model", "modelKey", "path"]) {
      if (typeof record[key] === "string") ids.add(record[key] as string);
    }
  }
  return ids;
}

export async function listLoadedModels(config: Config): Promise<{ models: unknown[]; source: string; error?: string }> {
  const cli = await safeCli(config, buildLmsArgs("loaded"));
  if (!cli.ok) return { models: [], source: "lms ps --json", ...(cli.error ? { error: cli.error } : {}) };
  return { models: extractArray(cli.data), source: "lms ps --json" };
}

export async function listModels(config: Config): Promise<{ models: ModelInfo[]; source: string; warnings: string[] }> {
  const api = new LmStudioApi(config);
  const loaded = await listLoadedModels(config);
  const loadedIds = loadedIdSet(loaded.models);
  const warnings: string[] = [];
  try {
    const payload = await api.listNativeModels();
    return { models: api.normalizeModels(payload, loadedIds), source: "GET /api/v1/models", warnings };
  } catch (nativeError) {
    warnings.push(`Native models API unavailable: ${normalizeError(nativeError).message}`);
  }
  const cli = await safeCli(config, buildLmsArgs("list"));
  if (cli.ok) return { models: api.normalizeModels(cli.data, loadedIds), source: "lms ls --json", warnings };
  if (cli.error) warnings.push(`lms model listing unavailable: ${cli.error}`);
  try {
    const payload = await api.listOpenAiModels();
    return { models: api.normalizeModels(payload, loadedIds), source: "GET /v1/models", warnings };
  } catch (error) {
    warnings.push(`OpenAI-compatible models API unavailable: ${normalizeError(error).message}`);
    return { models: [], source: "unavailable", warnings };
  }
}

export async function status(config: Config): Promise<Record<string, unknown>> {
  const api = new LmStudioApi(config);
  const host = config.baseUrl.hostname;
  const port = Number(config.baseUrl.port || 80);
  const [portListening, native, openai, lmsVersion, lmStudioVersion, cliStatus] = await Promise.all([
    checkPort(host, port),
    api.probe("/api/v1/models"),
    api.probe("/v1/models"),
    getLmsVersion(config),
    getLmStudioVersion(),
    safeCli(config, buildLmsArgs("status")),
  ]);
  const models = portListening ? await listModels(config) : { models: [], source: "not queried", warnings: [] as string[] };
  const loaded = portListening ? await listLoadedModels(config) : { models: [], source: "not queried" };
  const cliState = cliStatus.data && typeof cliStatus.data === "object" ? cliStatus.data : undefined;
  return {
    serverRunning: portListening,
    host,
    port,
    localhostOnly: true,
    lmStudioVersion: lmStudioVersion ?? "unknown",
    lmsVersion: lmsVersion ?? "unavailable",
    authenticationRequired: native.authenticationRequired || openai.authenticationRequired,
    apiReachability: { nativeModels: native, openAiModels: openai },
    downloadedModelCount: models.models.length,
    loadedModelCount: loaded.models.length,
    modelSource: models.source,
    cliStatus: cliState ?? { available: cliStatus.ok, ...(cliStatus.error ? { error: cliStatus.error } : {}) },
    warnings: models.warnings,
  };
}

export async function chooseModel(config: Config, explicit?: string): Promise<string | undefined> {
  if (explicit) return explicit;
  if (config.defaultModel) return config.defaultModel;
  const loaded = await listLoadedModels(config);
  for (const item of loaded.models) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    for (const key of ["identifier", "id", "model", "modelKey", "path"]) if (typeof record[key] === "string") return record[key] as string;
  }
  const models = await listModels(config);
  return models.models[0]?.id;
}

export async function testInference(config: Config, input: { model?: string; prompt?: string; endpoint?: EndpointName; maxTokens?: number }) {
  const endpoint = input.endpoint ?? "chat_completions";
  const model = await chooseModel(config, input.model);
  if (!model) {
    return { success: false, endpoint, latencyMs: 0, error: { code: "MODEL_REQUIRED", message: "No model was specified or discoverable" } };
  }
  return await new LmStudioApi(config).infer(endpoint, {
    model,
    prompt: input.prompt ?? "Reply with exactly: LMSTUDIO_MCP_OK",
    maxTokens: input.maxTokens ?? 128,
  });
}

export async function testEndpoints(config: Config, modelInput?: string): Promise<EndpointTest[]> {
  const model = await chooseModel(config, modelInput);
  if (!model) return ["native", "chat_completions", "responses"].map((endpoint) => ({ endpoint: endpoint as EndpointName, status: "failed", latencyMs: 0, error: { code: "MODEL_REQUIRED", message: "No model was specified or discoverable" } }));
  const api = new LmStudioApi(config);
  return await Promise.all((["native", "chat_completions", "responses"] as EndpointName[]).map(async (endpoint): Promise<EndpointTest> => {
    const result = await api.infer(endpoint, { model, prompt: "Reply with exactly: LMSTUDIO_MCP_OK", maxTokens: 128 });
    const statusValue: CheckStatus = result.success ? "passed" : result.error?.code === "UNSUPPORTED_ENDPOINT" ? "unsupported" : "failed";
    return {
      endpoint,
      status: statusValue,
      latencyMs: result.latencyMs,
      model,
      ...(result.response === undefined ? {} : { response: result.response }),
      ...(result.error === undefined ? {} : { error: result.error }),
    };
  }));
}

export async function testEndpointsSummary(config: Config, modelInput?: string) {
  const model = await chooseModel(config, modelInput);
  return { model: model ?? "unknown", results: await testEndpoints(config, modelInput) };
}

function redactObject(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactObject);
  if (!value || typeof value !== "object") return typeof value === "string" ? redactSecrets(value) : value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key,
    /token|secret|password|authorization|api.?key|env/i.test(key) ? "<redacted>" : redactObject(child),
  ]));
}

export async function validateMcpConfig(): Promise<Record<string, unknown>> {
  const path = join(homedir(), ".lmstudio", "mcp.json");
  try {
    const raw = await readFile(path, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    const root = parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
    const servers = root.mcpServers && typeof root.mcpServers === "object" ? root.mcpServers as Record<string, unknown> : {};
    return {
      validJson: true,
      path,
      serverCount: Object.keys(servers).length,
      servers: redactObject(servers),
      warnings: Object.keys(servers).length === 0 ? ["LM Studio mcp.json contains no configured servers"] : [],
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { validJson: false, path, error: code === "ENOENT" ? "Configuration file not found" : redactSecrets(error instanceof Error ? error.message : String(error)) };
  }
}

export async function diagnose(config: Config): Promise<Record<string, unknown>> {
  const health = await status(config);
  const apiReachability = health.apiReachability as Record<string, { reachable?: boolean }>;
  const checks = [
    { name: "server_running", status: health.serverRunning ? "passed" : "failed" },
    { name: "localhost_only", status: health.localhostOnly ? "passed" : "failed" },
    { name: "native_models_api", status: apiReachability.nativeModels?.reachable ? "passed" : "failed" },
    { name: "openai_models_api", status: apiReachability.openAiModels?.reachable ? "passed" : "failed" },
  ];
  const failures = checks.filter((check) => check.status === "failed").map((check) => check.name);
  const warnings = [...(Array.isArray(health.warnings) ? health.warnings as string[] : [])];
  const probableCauses: string[] = [];
  const suggestedActions: string[] = [];
  if (!health.serverRunning) {
    probableCauses.push("LM Studio local server is stopped or not listening on the configured port");
    suggestedActions.push("Start the LM Studio local server while keeping its bind address on 127.0.0.1");
  }
  if (health.authenticationRequired) suggestedActions.push("Set LMSTUDIO_API_TOKEN in the MCP server environment");
  return {
    overallStatus: failures.length === 0 ? "healthy" : health.serverRunning ? "degraded" : "unavailable",
    health,
    checks,
    warnings,
    failures,
    probableCauses,
    suggestedActions,
  };
}
