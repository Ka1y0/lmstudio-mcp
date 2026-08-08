export type ToolRuntimeClass = "SHORT" | "MEDIUM" | "LONG";

export interface ToolOperationalMetadata {
  mutating: boolean;
  runtimeClass: ToolRuntimeClass;
  category: "status" | "models" | "inference" | "capabilities" | "diagnostics" | "security" | "control";
  mutationRequirement?: "LMSTUDIO_MCP_ALLOW_MUTATIONS=true";
  likelyEndpointUsage: string[];
  notes: string[];
}

/** Operational facts not represented by MCP tools/list. Registry drift is tested. */
export const TOOL_OPERATIONAL_METADATA = {
  lmstudio_status: {
    mutating: false, runtimeClass: "SHORT", category: "status",
    likelyEndpointUsage: ["GET /api/v1/models", "GET /v1/models", "lms server status", "lms ps"],
    notes: ["A stopped server is structured state, not a process crash."],
  },
  lmstudio_diagnose: {
    mutating: false, runtimeClass: "MEDIUM", category: "diagnostics",
    likelyEndpointUsage: ["GET /api/v1/models", "GET /v1/models", "lms server status", "lms ps"],
    notes: ["Returns findings and suggested actions without applying them."],
  },
  lmstudio_validate_mcp: {
    mutating: false, runtimeClass: "SHORT", category: "diagnostics",
    likelyEndpointUsage: ["local LM Studio MCP configuration file"],
    notes: ["Reads configuration only and redacts secret-like values."],
  },
  lmstudio_list_models: {
    mutating: false, runtimeClass: "MEDIUM", category: "models",
    likelyEndpointUsage: ["GET /api/v1/models", "lms ls", "GET /v1/models"],
    notes: ["Fallback order depends on available local interfaces."],
  },
  lmstudio_list_loaded_models: {
    mutating: false, runtimeClass: "SHORT", category: "models",
    likelyEndpointUsage: ["lms ps"],
    notes: ["An unavailable CLI produces structured unavailable state."],
  },
  lmstudio_inspect_model: {
    mutating: false, runtimeClass: "MEDIUM", category: "models",
    likelyEndpointUsage: ["GET /api/v1/models", "lms ls", "lms ps"],
    notes: ["Static capability and loaded runtime configuration remain separate."],
  },
  lmstudio_test_inference: {
    mutating: false, runtimeClass: "MEDIUM", category: "inference",
    likelyEndpointUsage: ["POST /api/v1/chat", "POST /v1/chat/completions", "POST /v1/responses"],
    notes: ["Uses exactly one selected endpoint and never falls back to cloud."],
  },
  lmstudio_test_endpoints: {
    mutating: false, runtimeClass: "LONG", category: "inference",
    likelyEndpointUsage: ["POST /api/v1/chat", "POST /v1/chat/completions", "POST /v1/responses"],
    notes: ["Runs one bounded inference per endpoint; support can differ by endpoint."],
  },
  lmstudio_benchmark: {
    mutating: false, runtimeClass: "LONG", category: "inference",
    likelyEndpointUsage: ["POST /v1/chat/completions (streaming)"],
    notes: ["Runs one request by default and at most five; absent measurements are omitted."],
  },
  lmstudio_capture_logs: {
    mutating: false, runtimeClass: "MEDIUM", category: "diagnostics",
    likelyEndpointUsage: ["lms log stream"],
    notes: ["Capture is bounded to 1-120 seconds, redacted, and the child process is terminated."],
  },
  lmstudio_test_tool_calling: {
    mutating: false, runtimeClass: "LONG", category: "capabilities",
    likelyEndpointUsage: ["POST /api/v1/chat", "POST /v1/chat/completions", "POST /v1/responses"],
    notes: ["Uses only an inert deterministic synthetic fixture and performs no arbitrary action."],
  },
  lmstudio_test_streaming_tool_calling: {
    mutating: false, runtimeClass: "LONG", category: "capabilities",
    likelyEndpointUsage: ["POST /v1/chat/completions (streaming)"],
    notes: ["Supports MCP progress and cancellation; other streaming endpoint families are not claimed verified."],
  },
  lmstudio_test_structured_output: {
    mutating: false, runtimeClass: "LONG", category: "capabilities",
    likelyEndpointUsage: ["POST /api/v1/chat", "POST /v1/chat/completions", "POST /v1/responses"],
    notes: ["Separates schema enforcement, JSON mode, prompt-only JSON, and unsupported behavior."],
  },
  lmstudio_capabilities: {
    mutating: false, runtimeClass: "MEDIUM", category: "capabilities",
    likelyEndpointUsage: ["GET /api/v1/models", "GET /v1/models", "process-local verified evidence"],
    notes: ["VERIFIED evidence exists only after a successful live test in the current server process."],
  },
  lmstudio_security_audit: {
    mutating: false, runtimeClass: "MEDIUM", category: "security",
    likelyEndpointUsage: ["GET /api/v1/models", "local LM Studio settings when available"],
    notes: ["Reports findings without changing LM Studio or host security settings."],
  },
  lmstudio_export_capability_snapshot: {
    mutating: false, runtimeClass: "MEDIUM", category: "capabilities",
    likelyEndpointUsage: ["local health inspection", "process-local verified evidence"],
    notes: ["Does not rerun capability tests or write files; returns canonical JSON and SHA-256."],
  },
  lmstudio_load_model: {
    mutating: true, runtimeClass: "LONG", category: "control", mutationRequirement: "LMSTUDIO_MCP_ALLOW_MUTATIONS=true",
    likelyEndpointUsage: ["local model discovery", "lms load --estimate-only", "lms load"],
    notes: ["Requires a locally present model and never downloads one; estimate_only still requires mutation opt-in."],
  },
  lmstudio_unload_model: {
    mutating: true, runtimeClass: "MEDIUM", category: "control", mutationRequirement: "LMSTUDIO_MCP_ALLOW_MUTATIONS=true",
    likelyEndpointUsage: ["lms ps", "lms unload"],
    notes: ["Requires one explicit loaded identifier and never unloads all models."],
  },
} as const satisfies Record<string, ToolOperationalMetadata>;

export type DocumentedToolName = keyof typeof TOOL_OPERATIONAL_METADATA;
