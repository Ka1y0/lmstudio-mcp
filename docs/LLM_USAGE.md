# LLM and agent usage manual

This document is the canonical operating manual for agents using `lmstudio-mcp`. For exact current JSON Schemas, read [`mcp-tools.json`](mcp-tools.json). Runtime classifications are guidance, not deadlines.

# Identity

`lmstudio-mcp` is a **local MCP stdio server** for LM Studio. It communicates with a loopback LM Studio server and the local `lms` CLI. It must never silently fall back to cloud inference. It contains no cloud inference provider and no telemetry path.

# Intended use

Use this server to:

- inspect LM Studio health and configuration;
- diagnose local inference failures;
- list downloaded and loaded models;
- inspect static model metadata separately from loaded runtime configuration;
- test local inference endpoint behavior;
- verify non-streaming and streaming tool calling;
- distinguish schema enforcement from JSON-shaped output;
- run a small bounded local benchmark;
- export an integrity-hashed capability snapshot;
- perform read-only local security checks;
- optionally load or unload a specifically identified model when mutations are explicitly enabled.

Do not use this server as a general-purpose remote inference gateway, a model downloader, a host security remediator, or proof that all LM Studio endpoints have identical behavior.

# Architecture

```text
Codex or another MCP client
    ↓ MCP stdio
lmstudio-mcp
    ↓
LM Studio native REST API
OpenAI-compatible API
lms CLI
    ↓
local model
```

The MCP client launches one process. Standard output is reserved for MCP protocol frames. Local diagnostics and model requests remain on the host.

# Default safety state

```text
LMSTUDIO_MCP_ALLOW_MUTATIONS=false
```

Default behavior is:

- read-only with respect to LM Studio model state;
- localhost-only;
- no telemetry;
- no cloud fallback;
- no automatic model download;
- no automatic LAN exposure;
- no hidden authentication changes.

Inference and capability tests consume local model compute but do not change downloaded or loaded model state. The two mutation tools fail before acting while the mutation flag is false.

# Connection

Build the project, then configure an MCP client to launch the compiled stdio entry point. Use absolute paths in client configuration.

Generic MCP client configuration:

```json
{
  "mcpServers": {
    "lmstudio-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/lmstudio-mcp/dist/index.js"],
      "env": {
        "LMSTUDIO_BASE_URL": "http://127.0.0.1:1234",
        "LMSTUDIO_MCP_ALLOW_MUTATIONS": "false",
        "LMSTUDIO_LMS_PATH": "lms"
      }
    }
  }
}
```

Codex example:

```sh
codex mcp add lmstudio-mcp \
  --env LMSTUDIO_BASE_URL=http://127.0.0.1:1234 \
  --env LMSTUDIO_MCP_ALLOW_MUTATIONS=false \
  --env LMSTUDIO_LMS_PATH=lms \
  -- node /absolute/path/to/lmstudio-mcp/dist/index.js
```

Codex is optional. Any MCP client that supports local stdio servers can launch the same entry point.

# Environment variables

| Name | Type | Default | Effect | Safety implications |
|---|---|---|---|---|
| `LMSTUDIO_BASE_URL` | URL string | `http://127.0.0.1:1234` | Selects the local LM Studio HTTP origin. | Must use `http://` and hostname `localhost`, `127.0.0.1`, or `::1`. Embedded credentials and non-loopback hosts are rejected. |
| `LMSTUDIO_API_TOKEN` | optional string | unset | Sends a bearer token to a locally authenticated LM Studio server. | Keep it in process environment only. The project redacts secret-like values and never intentionally persists this token. |
| `LMSTUDIO_MCP_ALLOW_MUTATIONS` | boolean string | `false` | Enables model load/unload handlers when exactly `true`. | Setting `true` permits explicit LM Studio state changes. It does not permit downloads or unload-all behavior. |
| `LMSTUDIO_DEFAULT_MODEL` | optional string | unset | Supplies the model when a tool input omits `model`. | Selection only; it does not load or download the model. Discovery is used if this is unset. |
| `LMSTUDIO_REQUEST_TIMEOUT_MS` | integer milliseconds | `120000` | Bounds API and most CLI operations. Accepted range: 250-300000. | Prevents unbounded waits. Increasing it can make LONG calls occupy the client longer. |
| `LMSTUDIO_LOG_CAPTURE_MAX_SECONDS` | integer seconds | `30` | Upper bound for log capture. Accepted range: 1-120. | Limits child-process lifetime and captured data volume. Logs are redacted but still require user review before sharing. |
| `LMSTUDIO_LMS_PATH` | executable string | `lms` | Selects the local `lms` executable. | Use a trusted executable path. Arguments are passed with `spawn`, never shell interpolation. |

# MCP result conventions

Successful tools return human-readable JSON in `content`. Tools with an output schema also return the corresponding object in `structuredContent`; current handlers return structured content for other successful object results as well. A thrown operation error becomes `isError: true` with a normalized `{success:false,error:{code,message,...}}` text result. Some diagnostic functions intentionally return `success:false` as structured state without throwing.

Preserve error codes. Do not infer missing fields. Optional measurements and unavailable facts are omitted or explicitly marked unknown.

# Tool catalog

Runtime classes:

- `SHORT`: local inspection with no model generation, normally quick.
- `MEDIUM`: CLI/API discovery, bounded log capture, or one model operation.
- `LONG`: one or more model generations, multiple endpoints, or model loading.

## `lmstudio_status`

- Purpose: summarize server health, versions, reachability, and model counts.
- State: read-only. Runtime: `SHORT`.
- Inputs: none.
- Key outputs: `serverRunning`, `localhostOnly`, `authenticationRequired`, `apiReachability`, `downloadedModelCount`, `loadedModelCount`, `warnings`.
- Failures: unavailable API/CLI components are represented in structured fields; a stopped server must not crash MCP.
- Use when: beginning any investigation or confirming local availability.
- Do not use when: semantic inference or model capability proof is required.

## `lmstudio_diagnose`

- Purpose: synthesize high-level checks, likely causes, and suggested actions.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: none.
- Key outputs: `overallStatus`, `health`, `checks`, `failures`, `probableCauses`, `suggestedActions`.
- Failures: `unavailable` or `degraded` is a diagnostic result, not permission to change settings.
- Use when: health checks fail or a concise diagnosis is needed.
- Do not use when: automatic remediation is expected; it never applies suggestions.

## `lmstudio_validate_mcp`

- Purpose: parse LM Studio's local MCP JSON and redact secret-like values.
- State: read-only. Runtime: `SHORT`.
- Inputs: none.
- Key outputs: `validJson`, `serverCount`, redacted `servers`, `warnings`, or `error`.
- Failures: a missing or invalid file returns `validJson:false`; it is not rewritten.
- Use when: diagnosing LM Studio-side MCP configuration.
- Do not use when: a client expects this server to repair or register MCP entries.

## `lmstudio_list_models`

- Purpose: list locally downloaded model metadata.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: none.
- Key outputs: `models`, `source`, `warnings`; model entries may include `id`, `path`, architecture, format, quantization, load state, and maximum context.
- Failures: the implementation falls through local native API, CLI, and OpenAI-compatible discovery; `source:"unavailable"` and warnings mean discovery failed.
- Use when: selecting an already-downloaded model or reviewing metadata.
- Do not use when: proof of runtime capability is required; metadata is DECLARED evidence.

## `lmstudio_list_loaded_models`

- Purpose: list currently loaded runtime instances.
- State: read-only. Runtime: `SHORT`.
- Inputs: none.
- Key outputs: `models`, `source`, optional `error`.
- Failures: an unavailable `lms` CLI yields an empty structured result with an error.
- Use when: determining active model identifiers and runtime instances.
- Do not use when: downloaded-but-unloaded models must be enumerated.

## `lmstudio_inspect_model`

- Purpose: inspect one model while keeping static capability separate from loaded configuration.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: required `model` string; it may be an ID, key, path, or identifier fragment.
- Key outputs: `found`, `capability`, `runtimeConfiguration`, `distinction`, `warnings`.
- Failures: `found:false` is a normal result; discovery warnings describe unavailable sources.
- Use when: evaluating a candidate model or comparing declared and runtime configuration.
- Do not use when: VERIFIED tool calling or structured output is required.

## `lmstudio_test_inference`

- Purpose: perform one small local inference on one selected endpoint.
- State: non-mutating inference. Runtime: `MEDIUM`.
- Inputs: optional `model`, `prompt`, `endpoint` (`native`, `chat_completions`, or `responses`), and `max_tokens` 1-256.
- Key outputs: `success`, `transportSuccess`, `generationSuccess`, `reasoningOnly`, `visibleAnswerSuccess`, `exactSentinelSuccess`, `endpoint`, `response`, optional `reasoning`, `latencyMs`, optional token counts, or `error`.
- Failures: connection, timeout, authentication, unsupported endpoint, and generation outcomes remain distinct.
- Use when: verifying one endpoint or distinguishing transport from visible model output.
- Do not use when: testing all endpoints, tool calling, or private user content. Prefer synthetic prompts.

## `lmstudio_test_endpoints`

- Purpose: test native chat, Chat Completions, and Responses independently.
- State: non-mutating inference. Runtime: `LONG`.
- Inputs: optional `model`.
- Key outputs: `model` and per-endpoint `results` containing `endpoint`, `status`, `latencyMs`, optional response/error.
- Failures: each endpoint is `passed`, `unsupported`, or `failed`; one endpoint does not determine another.
- Use when: mapping endpoint availability or investigating endpoint-specific behavior.
- Do not use when: one quick inference is sufficient or repeated endpoint runs would waste compute.

## `lmstudio_benchmark`

- Purpose: run bounded streaming Chat Completions measurements.
- State: non-mutating inference. Runtime: `LONG`.
- Inputs: optional `model`, `runs` 1-5, and `prompt`; default runs is 1.
- Key outputs: `success`, `model`, `requestedRuns`, `executedRuns`, per-run latency/time-to-first-token/token metrics when available, and `measurementsNote`.
- Failures: individual runs contain normalized `error`; unavailable measurements are omitted, never estimated.
- Use when: obtaining a small local performance sample after functional checks pass.
- Do not use when: a statistically rigorous benchmark or an unbounded load test is expected.

## `lmstudio_capture_logs`

- Purpose: capture and redact a bounded `lms log stream` session.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: optional `seconds` 1-120; effective duration is also capped by `LMSTUDIO_LOG_CAPTURE_MAX_SECONDS`.
- Key outputs: `seconds`, redacted `output`, `truncated`.
- Failures: CLI spawn failures are normalized MCP errors; the child is terminated on timeout.
- Use when: investigating a failure after status and endpoint tests.
- Do not use when: logs might be shared without user review or continuous monitoring is required.

## `lmstudio_test_tool_calling`

- Purpose: verify a real deterministic non-streaming tool-call round trip.
- State: non-mutating inference. Runtime: `LONG`.
- Inputs: optional `model`; optional `endpoint` (`native`, `chat_completions`, `responses`, or `all`).
- Key outputs: `roundTripVerified` and per-endpoint classification, call observation, argument validation, execution, result delivery, continuation, final-answer checks, steps, warnings, and errors.
- Failures: `SUPPORTED_BUT_FAILED`, `UNSUPPORTED`, and `INDETERMINATE` have different meanings; malformed/missing calls retain specific failure classes.
- Use when: deciding whether a model/endpoint can support agent tool use.
- Do not use when: metadata alone is sufficient or arbitrary external tools are expected; the harness exposes only an inert fixture.

## `lmstudio_test_streaming_tool_calling`

- Purpose: verify streamed Chat Completions tool calling and reconstruct fragmented deltas.
- State: non-mutating inference. Runtime: `LONG`.
- Inputs: optional `model`.
- Key outputs: `classification`, `streamCompleted`, `fragmentedToolCallReassembled`, `toolCallCount`, validation/execution/delivery/continuation flags, `finalAnswerCorrect`, steps, warnings, and errors.
- Failures: incomplete streams, malformed arguments, multiple calls, incorrect continuation, timeout, and `CANCELLED` remain distinct. MCP progress is emitted only if requested.
- Use when: a client depends on streaming tool calls or needs progress/cancellation behavior.
- Do not use when: inferring streaming support for native chat or Responses; only Chat Completions streaming is currently verified.

## `lmstudio_test_structured_output`

- Purpose: distinguish actual schema enforcement from weaker JSON behavior.
- State: non-mutating inference. Runtime: `LONG`.
- Inputs: optional `model`; optional `endpoint` (`native`, `chat_completions`, `responses`, or `all`).
- Key outputs: `schemaEnforcedVerified` and per-endpoint `mode`, `capabilityPassed`, `validJson`, `schemaValid`, `expectedContentCorrect`, warnings, and errors.
- Failures: invalid JSON, schema mismatch, unsupported mechanisms, and prompt-only JSON remain separate.
- Use when: an agent requires reliable structured output.
- Do not use when: visually JSON-like text is being treated as proof of schema enforcement.

## `lmstudio_capabilities`

- Purpose: summarize DECLARED, DETECTED, and process-local VERIFIED evidence.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: optional `model`.
- Key outputs: `model`, `declared`, `detected`, `verified`, and `separation`.
- Failures: `MODEL_REQUIRED` means no explicit/default/discoverable model; empty VERIFIED evidence means tests have not succeeded in this server process.
- Use when: making an evidence-based model decision after relevant live tests.
- Do not use when: expecting it to execute or refresh every capability test automatically.

## `lmstudio_security_audit`

- Purpose: report loopback binding, LAN exposure, CORS, authentication, sensitive logging, and remote destination posture.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: none.
- Key outputs: `localhostOnly`, `lanExposureDetected`, `corsEnabled`, `authenticationRequired`, `sensitiveLoggingEnabled`, `remoteDestinationConfigured`, `findings`, `changedSettings:false`.
- Failures: unavailable platform-specific settings remain unknown; findings are not automatically changed.
- Use when: checking local exposure before using a model with sensitive data.
- Do not use when: automated firewall, CORS, authentication, or bind-address changes are desired.

## `lmstudio_export_capability_snapshot`

- Purpose: export current identity, policy, security, and capability evidence as canonical JSON with an integrity digest.
- State: read-only. Runtime: `MEDIUM`.
- Inputs: optional `model`.
- Key outputs: `snapshot`, `canonicalJson`, lowercase 64-character `sha256`, and `hashScope`.
- Failures: unknowns and warnings are explicit; the tool does not rerun capability tests or write a file.
- Use when: preserving a machine-readable evidence artifact after verification.
- Do not use when: expecting old VERIFIED evidence to persist across MCP process restarts.

## `lmstudio_load_model`

- Purpose: estimate and optionally load one already-downloaded model.
- State: **mutating**. Runtime: `LONG`. Requires `LMSTUDIO_MCP_ALLOW_MUTATIONS=true`.
- Inputs: required `model`; optional `context_length`, safe-format `identifier`, and `estimate_only`.
- Key outputs: `success`, `plan`, `estimate`, and, for a real load, `result`.
- Failures: default is `MUTATIONS_DISABLED`; other classes include `MODEL_NOT_FOUND`, `INVALID_CONTEXT_LENGTH`, and `LOAD_ESTIMATE_FAILED`.
- Use when: the user explicitly permits state mutation and names a local model. Use `estimate_only:true` first when planning resources.
- Do not use when: mutations are disabled, the model is absent, or downloading/loading by guess is contemplated. `estimate_only` is also guarded.

## `lmstudio_unload_model`

- Purpose: unload one explicitly identified loaded instance.
- State: **mutating**. Runtime: `MEDIUM`. Requires `LMSTUDIO_MCP_ALLOW_MUTATIONS=true`.
- Inputs: required `identifier`.
- Key outputs: `success`, `plan` with `unloadAll:false`, and CLI `result`.
- Failures: default is `MUTATIONS_DISABLED`; an unmatched identity returns `LOADED_MODEL_NOT_FOUND`.
- Use when: the user explicitly permits mutation and provides a verified loaded identifier.
- Do not use when: unloading all models, guessing an identifier, or freeing resources without explicit authorization.

# Capability evidence semantics

`DECLARED` means metadata or a model/runtime claim says a capability exists.

`DETECTED` means a local interface exists, exposes a mechanism, or appears to accept a capability.

`VERIFIED` means `lmstudio-mcp` completed a real successful execution proving the behavior in the current MCP process.

An agent must prefer VERIFIED evidence when making decisions. Never convert DECLARED or DETECTED evidence into VERIFIED. Missing VERIFIED evidence means unknown/not-yet-tested, not necessarily unsupported.

# Endpoint semantics

- `/api/v1/chat` is LM Studio's native chat endpoint.
- `/v1/chat/completions` is the OpenAI-compatible Chat Completions endpoint.
- `/v1/responses` is the OpenAI-compatible Responses endpoint.

Support may differ among endpoints for the same model and LM Studio version. Success on one endpoint must not be projected onto another. HTTP success proves transport acceptance only; it does not prove correct tool calling, schema enforcement, visible output, or continuation behavior.

# Tool calling

Verified tool calling requires the complete sequence:

```text
model receives tool schema
→ model emits a valid call
→ arguments validate
→ synthetic deterministic tool executes
→ result is returned to model
→ continuation succeeds
→ final answer is consistent with the tool result
```

The fixture cannot access shell, files, arbitrary network, LM Studio controls, or other MCP tools. A direct answer without a tool call does not pass.

# Structured output

- `SCHEMA_ENFORCED`: an endpoint-level schema mechanism was accepted and the result passed independent JSON Schema validation.
- `JSON_MODE_ONLY`: JSON object mode was accepted, but schema enforcement was not established.
- `PROMPT_ONLY_JSON`: JSON was produced through prompting without a credited endpoint schema mechanism.
- `UNSUPPORTED`: the tested structured-output behavior did not succeed.

A model merely returning valid JSON does not prove JSON Schema enforcement.

# Streaming

Streaming verification currently targets `/v1/chat/completions`. It reconstructs fragmented tool-call indices, IDs, names, and JSON argument strings across SSE events; rejects incomplete, duplicated, multiple, malformed, or schema-invalid calls; executes the deterministic fixture; streams the continuation; and checks labeled fixture values. The tool reports MCP progress when the caller requests it and propagates client cancellation to the local HTTP request.

Do not infer native or Responses streaming tool-call support from this result.

# Reasoning-capable models

Interpret inference fields independently:

- `transportSuccess`: the local request/response transport succeeded.
- `generationSuccess`: visible answer or reasoning content was generated.
- `reasoningOnly`: reasoning exists but visible answer does not.
- `visibleAnswerSuccess`: non-empty visible answer exists.
- `exactSentinelSuccess`: visible answer exactly equals the deterministic sentinel.

A reasoning-only completion is not a network failure. It also does not satisfy an exact visible-answer requirement.

# Capability snapshot

Call `lmstudio_export_capability_snapshot` after relevant live tests in the same MCP process. Snapshot schema version is `1.0.0`, independent of package version `0.3.0-beta.0`.

The result contains:

- environment/runtime and LM Studio identity that was safely discoverable;
- selected model identity;
- DECLARED, DETECTED, and process-local VERIFIED evidence;
- current safety policy and read-only security findings;
- warnings and explicit unknowns;
- `canonicalJson`, with object keys sorted recursively and array order preserved;
- SHA-256 over the UTF-8 bytes of `canonicalJson`.

Privacy exclusions include tokens, full environment contents, home paths, executable paths, model filesystem paths, raw API/model payloads, and arbitrary log text. Review the model identifier and warnings before sharing a snapshot.

# Common agent workflows

## Diagnose LM Studio

1. `lmstudio_status`
2. `lmstudio_diagnose`
3. `lmstudio_list_loaded_models`
4. `lmstudio_test_endpoints`

Stop or narrow the workflow when the failure is already explained. Do not mutate settings automatically.

## Verify a model for agent use

1. `lmstudio_inspect_model`
2. `lmstudio_test_inference`
3. `lmstudio_test_tool_calling`
4. `lmstudio_test_structured_output`
5. `lmstudio_capabilities`
6. `lmstudio_export_capability_snapshot`

Add `lmstudio_test_streaming_tool_calling` only when streaming tool calls are a requirement.

## Investigate a failure

1. `lmstudio_status`
2. `lmstudio_test_endpoints`
3. `lmstudio_capture_logs`
4. `lmstudio_diagnose`

Review captured logs for private data even though automatic redaction is applied.

## Check local security posture

1. `lmstudio_security_audit`

Do not automatically modify findings.

# Mutation policy

Load and unload tools MUST fail by default. Execute them only when the server process was deliberately launched with:

```text
LMSTUDIO_MCP_ALLOW_MUTATIONS=true
```

Even when mutations are enabled:

- never unload every model implicitly;
- never download models implicitly;
- require explicit model or loaded-instance identity;
- validate model presence and context limits;
- prefer a load estimate before an actual load;
- report the exact requested operation.

# Error interpretation

- `SUPPORTED_AND_PASSED`: the complete tested semantic behavior succeeded.
- `SUPPORTED_BUT_FAILED`: the interface accepted the feature, but one or more semantic verification steps failed.
- `UNSUPPORTED`: the selected endpoint/mechanism does not support the tested behavior. This is often a valid capability result, not a broken installation.
- `INDETERMINATE`: timeout, connection, authentication, or insufficient evidence prevented a reliable capability conclusion.
- `MUTATIONS_DISABLED`: the requested state change was blocked by the default mutation policy.
- `CANCELLED`: the MCP caller cancelled an in-flight streaming request and the local request was aborted.
- `MODEL_REQUIRED`: no explicit, configured, or discoverable model was available.
- `AUTH_REQUIRED`: the local LM Studio server requires a token not accepted/provided for the request.

Preserve exact failure classes. Do not rewrite `UNSUPPORTED` as `failed`, or `INDETERMINATE` as `UNSUPPORTED`.

# Agent decision rules

1. Prefer VERIFIED evidence over metadata.
2. Do not infer unsupported endpoint behavior from another endpoint.
3. Do not mutate state unless explicitly permitted.
4. Do not retry LONG tests indefinitely; this implementation intentionally avoids automatic retry loops.
5. Do not treat HTTP 200 as feature verification.
6. Do not expose LM Studio outside loopback.
7. Do not send private user data into synthetic capability tests.
8. Do not enable cloud fallback.
9. Preserve exact failure classes.
10. When uncertain, report UNKNOWN or INDETERMINATE rather than guessing.
11. Treat process-local VERIFIED evidence as expired after the MCP process restarts.
12. Use exact model/instance identities for control operations; never select destructive targets by broad matching.

# Minimal examples

MCP calls are shown as tool name plus arguments. The client provides protocol framing.

```json
{"name":"lmstudio_status","arguments":{}}
```

```json
{"name":"lmstudio_test_inference","arguments":{"model":"local-model-id","endpoint":"chat_completions","max_tokens":128}}
```

```json
{"name":"lmstudio_test_tool_calling","arguments":{"model":"local-model-id","endpoint":"chat_completions"}}
```

```json
{"name":"lmstudio_test_structured_output","arguments":{"model":"local-model-id","endpoint":"chat_completions"}}
```

```json
{"name":"lmstudio_export_capability_snapshot","arguments":{"model":"local-model-id"}}
```

Mutating example, valid only when mutations were explicitly enabled and the identity was verified:

```json
{"name":"lmstudio_unload_model","arguments":{"identifier":"explicit-loaded-instance-id"}}
```
