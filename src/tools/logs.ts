import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod/v4";
import type { Config } from "../config.js";
import { captureLogs } from "../lmstudio/logs.js";
import { safeTool } from "./common.js";

export const logsInputSchema = {
  seconds: z.number().int().min(1).max(120).optional(),
};

export function registerLogTool(server: McpServer, config: Config): void {
  server.registerTool("lmstudio_capture_logs", {
    title: "Capture LM Studio logs",
    description: "Capture a bounded lms log stream, redact secrets, and always terminate the child process.",
    inputSchema: logsInputSchema,
  }, async ({ seconds }) => safeTool(() => captureLogs(config, seconds ?? 5)));
}
