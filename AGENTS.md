# AGENTS.md

## Mission

Maintain `lmstudio-mcp` as a production-quality, local-only MCP stdio server. It diagnoses and exercises LM Studio without cloud fallback, telemetry, implicit downloads, or broad machine mutations.

## Architecture

- `src/index.ts`: stdio entrypoint; stdout is reserved for MCP protocol frames.
- `src/server.ts`: constructs the MCP server and registers tools.
- `src/config.ts`: environment parsing and mandatory loopback restriction.
- `src/lmstudio/api.ts`: abortable native/OpenAI-compatible HTTP client and response parsing.
- `src/lmstudio/cli.ts`: `spawn`-based `lms` wrapper using argument arrays.
- `src/lmstudio/diagnostics.ts`: health, model, endpoint, and MCP config checks.
- `src/lmstudio/benchmark.ts`: small streaming benchmarks.
- `src/lmstudio/logs.ts`: bounded log process lifecycle and redaction.
- `src/lmstudio/toolCalling.ts`: deterministic real tool-call parsing, validation, execution, delivery, and continuation checks.
- `src/lmstudio/streamingToolCalling.ts`: streamed tool-call delta assembly, progress, cancellation, and continuation verification.
- `src/lmstudio/capabilitySnapshot.ts`: canonical, hashed, secret-free capability snapshots.
- `src/lmstudio/structuredOutput.ts`: endpoint-mode detection, fenced/raw JSON parsing, and Ajv JSON Schema validation.
- `src/lmstudio/capabilityEvidence.ts`: process-local verified evidence; never persist capability claims as facts.
- `src/lmstudio/capabilities.ts`: strict DECLARED/DETECTED/VERIFIED synthesis.
- `src/lmstudio/securityAudit.ts`: read-only local security inspection.
- `src/toolDocumentation.ts`: operational metadata merged into the generated LLM tool reference.
- `src/toolReference.ts`: introspects the real MCP registry and builds `docs/mcp-tools.json`.
- `llms.txt` and `docs/LLM_USAGE.md`: LLM routing index and canonical agent operating manual.
- `src/tools/`: Zod schemas and MCP registrations grouped by responsibility.
- `tests/unit`: isolated security and validation tests.
- `tests/integration`: live LM Studio tests that skip when unavailable.
- `tests/mcp`: official MCP SDK stdio initialize/list/call smoke test.
- `scripts/run-node-tool.sh`: portable system-Node launcher with a Codex bundled-runtime fallback.

## Safety invariants

1. `LMSTUDIO_BASE_URL` must use plain HTTP on `localhost`, `127.0.0.1`, or `::1`; do not weaken this for v1.
2. `LMSTUDIO_MCP_ALLOW_MUTATIONS` defaults to `false`. Keep the guard as the first control-tool action.
3. Never add implicit model downloads, `lms unload --all`, LAN binding, CORS enablement, firewall changes, or cloud fallback.
4. Never interpolate user input into shell text. Continue using `spawn(executable, args)`.
5. Redact bearer tokens, authorization headers, API keys, passwords, and secrets from errors and logs.
6. Do not write `LMSTUDIO_API_TOKEN` to files, command arguments, reports, or test snapshots.
7. A stopped LM Studio server is a supported state and must not crash MCP.
8. Do not modify `~/.lmstudio/mcp.json`; validation is read-only.
9. Never classify metadata such as `trained_for_tool_use` as VERIFIED; only a completed round trip qualifies.
10. Never classify prompt-produced JSON as schema-enforced output. Inspect the requested and returned endpoint mechanism and run Ajv.

## Commands

Normal Node.js installation:

```sh
npm install
npm run build
npm test
```

When Node is not on the interactive `PATH`, use the optional launcher:

```sh
CODEX_BUNDLED_NODE=/path/to/node ./scripts/run-node-tool.sh node_modules/typescript/bin/tsc -p tsconfig.json
CODEX_BUNDLED_NODE=/path/to/node ./scripts/run-node-tool.sh node_modules/vitest/vitest.mjs run
```

Useful read-only diagnostics:

```sh
lms server status --json --quiet
lms ls --json
lms ps --json
lsof -nP -iTCP:1234 -sTCP:LISTEN
codex mcp list
```

## Coding conventions

- Keep TypeScript strict, ESM, and explicit about unknown JSON.
- Preserve structured error codes and omit unavailable measurements instead of inventing them.
- Preserve both MCP `content` and `structuredContent` for tools with `outputSchema`; SDK validation failures are regressions.
- Validate every MCP input with Zod and keep inference/benchmark limits small.
- Add tests for every safety-sensitive change.
- Every tool addition, removal, rename, description change, or schema change must update `src/toolDocumentation.ts`, `docs/LLM_USAGE.md`, and regenerated `docs/mcp-tools.json`.
- Run `pnpm docs:tools` after tool changes. Keep the automated registry/reference/manual drift test passing; do not hand-edit generated tool schemas.
- Use the official MCP SDK for server and smoke-client protocol behavior.
- Never write diagnostic messages to stdout from the server; stderr only.
- Keep dependencies minimal and avoid telemetry-bearing libraries.

## Live-test policy

Integration tests may list models and issue a tiny deterministic inference only when the local server is already reachable. They must never download or unload a model. A live reasoning model may need up to 128 output tokens to emit `LMSTUDIO_MCP_OK` after internal reasoning.

Capability integration tests use one run per endpoint and no retries. The synthetic tool fixture is local and must remain incapable of shell, filesystem, arbitrary network, or model control. Long all-endpoint MCP calls need an explicit client timeout above the SDK's 60-second default.
