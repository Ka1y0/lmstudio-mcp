import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Config } from "../config.js";
import { diagnose, status, validateMcpConfig } from "../lmstudio/diagnostics.js";
import { safeTool } from "./common.js";
import { diagnoseOutputSchema, statusOutputSchema } from "./outputSchemas.js";

export function registerStatusTools(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_status", {
    title: "LM Studio status",
    description: "Return a read-only local LM Studio health summary, including API and model counts.",
    inputSchema: {},
    outputSchema: statusOutputSchema,
  }, async () => safeTool(() => status(config)));

  server.registerTool("lmstudio_diagnose", {
    title: "Diagnose LM Studio",
    description: "Run a high-level, non-mutating diagnostic suite against local LM Studio.",
    inputSchema: {},
    outputSchema: diagnoseOutputSchema,
  }, async () => safeTool(() => diagnose(config)));

  server.registerTool("lmstudio_validate_mcp", {
    title: "Validate LM Studio MCP configuration",
    description: "Read and validate LM Studio's MCP JSON without changing it; secret-like values are redacted.",
    inputSchema: {},
  }, async () => safeTool(validateMcpConfig));
}
