export type EndpointName = "native" | "chat_completions" | "responses";
export type CheckStatus = "passed" | "unsupported" | "failed" | "unknown";

export interface StructuredError {
  code: string;
  message: string;
  status?: number;
  details?: unknown;
}

export class LmStudioError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly details?: unknown;

  constructor(code: string, message: string, options: { status?: number; details?: unknown; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "LmStudioError";
    this.code = code;
    if (options.status !== undefined) this.status = options.status;
    if (options.details !== undefined) this.details = options.details;
  }

  toJSON(): StructuredError {
    return {
      code: this.code,
      message: this.message,
      ...(this.status === undefined ? {} : { status: this.status }),
      ...(this.details === undefined ? {} : { details: this.details }),
    };
  }
}

export interface ModelInfo {
  id: string;
  path?: string;
  architecture?: string;
  format?: string;
  quantization?: string;
  loaded: boolean;
  maxContext?: number;
  raw?: unknown;
}

export interface InferenceResult {
  success: boolean;
  transportSuccess: boolean;
  generationSuccess: boolean;
  reasoningOnly: boolean;
  visibleAnswerSuccess: boolean;
  exactSentinelSuccess: boolean;
  endpoint: EndpointName;
  model?: string;
  response?: string;
  reasoning?: string;
  latencyMs: number;
  promptTokens?: number;
  generatedTokens?: number;
  error?: StructuredError;
}

export interface EndpointTest {
  endpoint: EndpointName;
  status: CheckStatus;
  latencyMs: number;
  model?: string;
  response?: string;
  error?: StructuredError;
}

export interface CliResult {
  command: string;
  args: string[];
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}
