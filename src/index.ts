#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { getConfig } from "./config.js";
import { createServer } from "./server.js";

async function main(): Promise<void> {
  const server = createServer(getConfig());
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(`lmstudio-mcp failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
