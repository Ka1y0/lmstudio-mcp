import { z } from "zod/v4";

const booleanString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const optionalString = z.string().trim().transform((value) => value || undefined).optional();

const envSchema = z.object({
  LMSTUDIO_BASE_URL: z.string().url().default("http://127.0.0.1:1234"),
  LMSTUDIO_API_TOKEN: optionalString,
  LMSTUDIO_MCP_ALLOW_MUTATIONS: booleanString,
  LMSTUDIO_DEFAULT_MODEL: optionalString,
  LMSTUDIO_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(250).max(300_000).default(120_000),
  LMSTUDIO_LOG_CAPTURE_MAX_SECONDS: z.coerce.number().int().min(1).max(120).default(30),
  LMSTUDIO_LMS_PATH: optionalString,
});

export interface Config {
  baseUrl: URL;
  apiToken?: string;
  allowMutations: boolean;
  defaultModel?: string;
  requestTimeoutMs: number;
  logCaptureMaxSeconds: number;
  lmsPath: string;
}

export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

export function parseConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  const baseUrl = new URL(parsed.LMSTUDIO_BASE_URL);

  if (baseUrl.protocol !== "http:") {
    throw new Error("LMSTUDIO_BASE_URL must use http:// for the local-only v1 server");
  }
  if (!isLoopbackHostname(baseUrl.hostname)) {
    throw new Error("LMSTUDIO_BASE_URL must target localhost, 127.0.0.1, or ::1");
  }
  if (baseUrl.username || baseUrl.password) {
    throw new Error("LMSTUDIO_BASE_URL must not embed credentials; use LMSTUDIO_API_TOKEN");
  }
  baseUrl.pathname = baseUrl.pathname.replace(/\/$/, "");

  return {
    baseUrl,
    ...(parsed.LMSTUDIO_API_TOKEN ? { apiToken: parsed.LMSTUDIO_API_TOKEN } : {}),
    allowMutations: parsed.LMSTUDIO_MCP_ALLOW_MUTATIONS,
    ...(parsed.LMSTUDIO_DEFAULT_MODEL ? { defaultModel: parsed.LMSTUDIO_DEFAULT_MODEL } : {}),
    requestTimeoutMs: parsed.LMSTUDIO_REQUEST_TIMEOUT_MS,
    logCaptureMaxSeconds: parsed.LMSTUDIO_LOG_CAPTURE_MAX_SECONDS,
    lmsPath: parsed.LMSTUDIO_LMS_PATH ?? "lms",
  };
}

let cachedConfig: Config | undefined;

export function getConfig(): Config {
  cachedConfig ??= parseConfig();
  return cachedConfig;
}

export function resetConfigForTests(): void {
  cachedConfig = undefined;
}
