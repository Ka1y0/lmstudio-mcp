# LM Studio MCP Diagnostic Report

Date: 2026-08-07 (Asia/Taipei)  
Project: `Project_LMStudio_MCP`  
MCP server: `lmstudio-mcp`

No credentials or secret values are included in this report.

## VERIFIED

### Host and installed software

- OS: macOS 26.5.2, build 25F84, arm64.
- Kernel: Darwin 25.5.0 (`RELEASE_ARM64_T6020`).
- LM Studio app: **0.4.20+1**, read from the installed application bundle.
- `lms` CLI: `lms`; `lms --version` reports **CLI commit `71bd99c`**. This build does not print a semantic CLI version.
- Codex CLI: **`codex-cli 0.147.0-alpha.6.5`**.
- Interactive `PATH`: neither `node` nor `npm` was present.
- Codex bundled runtime used for the project: Node.js **24.14.0**, pnpm **11.16.0**.

### Local server and security posture

- Before testing, `lms server status --json --quiet` returned `{"running":false,"port":1234}` and port 1234 was not listening.
- The server was started explicitly with `--port 1234 --bind 127.0.0.1`; CORS was not enabled.
- Final CLI status: `{"running":true,"port":1234}`.
- Final listener: LM Studio process on **`127.0.0.1:1234`** (IPv4 loopback), confirmed with `lsof`.
- LM Studio HTTP configuration: port 1234, network interface `127.0.0.1`, CORS `false`, auto-start on launch `true`, just-in-time model loading `true`.
- Authentication: **not required for the tested local endpoints**. Both model-list APIs returned 200 without an authorization header.
- `GET /` returned HTTP 200 with an “Unexpected endpoint or method” JSON body. This was recorded as a non-API root response, not an installation failure.
- Warning: the existing LM Studio setting `logSensitiveData` is `true`. It was not modified.

### APIs and models

- `GET /api/v1/models`: HTTP 200.
- `GET /v1/models`: HTTP 200.
- `POST /api/v1/chat`: HTTP 200.
- `POST /v1/chat/completions`: HTTP 200.
- `POST /v1/responses`: HTTP 200.
- Streaming `POST /v1/chat/completions` with `stream:true`: SSE chunks and `[DONE]` received, HTTP 200.
- No tested API family was unsupported.

Downloaded models:

1. `gemma-4-31b-jang_4m-crack`
   - path: `douyamv/Gemma-4-31B-JANG_4M-CRACK-GGUF/gemma-4-31b-jang-crack-Q4_K_M.gguf`
   - architecture: `gemma4`
   - format: GGUF
   - quantization: Q4_K_M, 4 bits/weight
   - size: 18,687,057,344 bytes
   - parameters: 31B
   - model maximum context: **262144**
   - metadata says `trained_for_tool_use: true`
   - vision: false
   - reasoning: supported; default on
2. `text-embedding-nomic-embed-text-v1.5`
   - format: GGUF
   - quantization: Q4_K_M
   - size: 84,106,624 bytes
   - maximum context: 2048

Selected and finally loaded instance:

- identifier: **`gemma-4-31b-jang_4m-crack`**
- loaded context: **8192**
- parallel predictions: 4
- status when inspected: idle
- TTL: 3,600,000 ms
- The model was not explicitly loaded with `lms load`; LM Studio loaded it on the first inference through its pre-existing just-in-time setting.

### Inference and latency

- Native chat, 16-token cap: HTTP 200, input 26 tokens, 16 output tokens, 12.98 tokens/sec, TTFT 0.889 s, model load time 21.077 s, request total 23.263 s. The small cap ended during reasoning, so no final visible sentinel was produced in this particular call.
- Chat Completions, 32-token cap: HTTP 200 in 3.997 s; endpoint worked but the cap ended during reasoning.
- Responses API, 32-token cap: HTTP 200 in 7.122 s; status `completed`, with reasoning output.
- Streaming Chat Completions, 16-token cap: HTTP 200 in 4.162 s; SSE chunks and `[DONE]` verified.
- Chat Completions, 128-token cap: HTTP 200 in **10.504 s** and visible content was exactly **`LMSTUDIO_MCP_OK`**.
- Model identifier `gemma-4-31b-jang_4m-crack` was accepted by all tested inference families.

### Tool calling and MCP support

- Tool/function calling capability is detectable from model metadata: `trained_for_tool_use: true`.
- A live function-call round trip was not performed; capability metadata is not treated as proof that every tool schema/prompt combination will succeed.
- LM Studio MCP configuration support is detectable: `~/.lmstudio/mcp.json` and the internal synced MCP state both contain an `mcpServers` object.
- Current LM Studio MCP configuration is valid JSON and empty: zero configured servers.
- The MCP configuration was read only and was not overwritten.

## INFERRED

- The expected historical “effective context approximately 8192” corresponds to the now-verified loaded instance context of exactly 8192. The model file itself advertises a much larger maximum of 262144; maximum capability and loaded configuration are distinct.
- The first inference triggered model loading because just-in-time loading was already enabled and `lms ps` changed from an empty list to the Gemma instance without an explicit `lms load` command.
- AnythingLLM may still target `http://127.0.0.1:1234/v1`, but it was intentionally not inspected or modified, so its current state is not verified.

## UNKNOWN

- A semantic version for the `lms` CLI is unknown because this installed CLI prints only a commit.
- Live behavior for arbitrary function/tool schemas is unknown; only capability metadata was inspected.
- Any token-protected configuration path is unknown because authentication was not enabled on the tested endpoints and no secret stores were opened.
- AnythingLLM version and current connection state remain unknown by design.

## Diagnostic matrix

| Check | Result | Evidence |
|---|---|---|
| A. LM Studio process available | PASS | Installed app and final listening process |
| B. `lms` CLI available | PASS | CLI path and commit reported |
| C. Server running | PASS after start | Final CLI status and listener |
| D. Localhost binding | PASS | `127.0.0.1:1234` listener |
| E. Native models API | PASS | HTTP 200 |
| F. OpenAI models API | PASS | HTTP 200 |
| G. Downloaded models visible | PASS | Two models |
| H. Loaded models visible | PASS | Gemma instance after JIT inference |
| I. Expected Gemma found | PASS | Exact model key found |
| J. Native chat | PASS | HTTP 200 |
| K. Chat Completions | PASS | Exact sentinel at 128 tokens |
| L. Responses API | PASS | HTTP 200, completed |
| M. Streaming | PASS | SSE chunks plus `[DONE]` |
| N. Model identifier accepted | PASS | All inference APIs accepted it |
| O. Context discoverable | PASS | max 262144; loaded 8192 |
| P. Tool calling detectable | PASS (metadata) | `trained_for_tool_use: true` |
| Q. LM Studio MCP support | PASS (config support) | valid `mcpServers` objects |
| R. Basic latency | PASS | TTFT, load time, total time, tokens/sec captured |

## Warnings, failures, and probable causes

Warnings:

- Existing LM Studio `logSensitiveData` is enabled. The MCP log tool performs its own redaction, but LM Studio's own on-disk logging policy remains under user control.
- Reasoning is on by default for the Gemma model. Extremely small output caps may return only reasoning content and no visible final answer.
- System `node`/`npm` are absent from interactive `PATH`; Codex's bundled Node is used.

Failures encountered and resolved:

- Initial endpoint tests failed because the server was stopped. It was started on explicit loopback without CORS.
- Sandboxed loopback `curl` calls could not reach the host process; the same read-only calls succeeded outside the sandbox, confirming this was an execution sandbox boundary rather than an LM Studio failure.
- One redaction unit test exposed an unhandled `token value` log format. The regex was fixed and the full suite was rerun.

Probable causes for future failures:

- `CONNECTION_ERROR`: server stopped, wrong port, or local sandbox/network boundary.
- `AUTH_REQUIRED`: LM Studio authentication enabled without `LMSTUDIO_API_TOKEN` in the MCP environment.
- Empty visible content: reasoning consumed an output limit that was too small.
- `MODEL_REQUIRED`: no loaded/discoverable model and no explicit/default model id.

## Project and Codex validation

- Strict TypeScript build: **PASS**.
- Final Vitest result: **9 test files passed; 24 tests passed; 0 failed; 0 skipped**.
- MCP SDK stdio client: initialize **PASS**, tools/list **PASS** (12 tools), `lmstudio_status` **PASS**.
- Live MCP SDK checks: model list **PASS**, exact `LMSTUDIO_MCP_OK` inference **PASS**.
- Default mutation guard through MCP: **PASS** (`lmstudio_unload_model` returned `MUTATIONS_DISABLED`).
- Codex registration: **PASS**. `codex mcp get lmstudio-mcp` and `codex mcp list` show an enabled stdio server using the bundled Node executable and this project's `dist/index.js`.
- Fresh Codex CLI MCP invocation: **PASS**. An ephemeral read-only task called server `lmstudio-mcp`, tool `lmstudio_status`, received `serverRunning: true`, and returned `STATUS_TOOL_OK true`.
- Registration scope: global, because installed `codex mcp add --help` exposes no project-local persistence option.

## Exact commands used

The following representative commands were run. No token-bearing command was used.

```sh
sw_vers
uname -a
which lms
lms --version
lms server status --json --quiet
lms ls --json
lms ps --json
lms server --help
lms server start --help
lms load --help
lms unload --help
lms log --help
codex --version
codex mcp --help
codex mcp list
codex mcp add --help
codex mcp get lmstudio-mcp
lsof -nP -iTCP:1234 -sTCP:LISTEN
/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' '/Applications/LM Studio.app/Contents/Info.plist'
lms server start --port 1234 --bind 127.0.0.1
curl --silent --show-error --max-time 10 http://127.0.0.1:1234/api/v1/models
curl --silent --show-error --max-time 10 http://127.0.0.1:1234/v1/models
curl --header 'Content-Type: application/json' --data-binary '<small native JSON request>' http://127.0.0.1:1234/api/v1/chat
curl --header 'Content-Type: application/json' --data-binary '<small chat JSON request>' http://127.0.0.1:1234/v1/chat/completions
curl --header 'Content-Type: application/json' --data-binary '<small responses JSON request>' http://127.0.0.1:1234/v1/responses
node node_modules/typescript/bin/tsc -p tsconfig.json
node node_modules/vitest/vitest.mjs run
codex mcp add lmstudio-mcp --env '<non-secret local configuration>' -- '<bundled node>' '<project dist/index.js>'
codex exec --ephemeral --skip-git-repo-check --sandbox read-only --json '<single lmstudio_status instruction>'
```

## Intentionally unchanged

- No model was deleted, downloaded, or explicitly unloaded.
- No LM Studio model file was changed.
- LAN access, CORS, authentication, firewall, and AnythingLLM were not changed.
- Existing LM Studio `mcp.json` was not overwritten.
- No API token was read, printed, saved, or committed.
