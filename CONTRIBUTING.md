# Contributing

Contributions are welcome. Please open an issue before a large behavioral change.

## Development

1. Install Node.js 20, 22, or 24 and enable Corepack.
2. Run `pnpm install --frozen-lockfile`.
3. Run `pnpm check` before submitting a change.
4. Add a focused test for every safety-sensitive or externally visible change.

Any MCP tool name, description, input schema, or output schema change must also update the operational metadata and agent manual. Run `pnpm docs:tools`, then keep `pnpm docs:check` and the documentation drift test passing.

Live integration tests require an already-running loopback LM Studio server. They must remain optional and must never download, load, or unload a model.

## Design constraints

Preserve loopback-only networking, default-disabled mutations, no shell interpolation, secret redaction, no telemetry/cloud fallback, and strict separation of declared, detected, and verified capabilities. Do not commit tokens, machine-specific absolute paths, model binaries, logs, or generated `dist` content.

Use concise commits and explain observable behavior, test evidence, and safety impact in pull requests.
