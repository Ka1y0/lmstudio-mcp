import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Config } from "./config.js";
import { registerBenchmarkTool } from "./tools/benchmark.js";
import { registerCapabilityTools } from "./tools/capabilities.js";
import { registerControlTools } from "./tools/control.js";
import { registerInferenceTools } from "./tools/inference.js";
import { registerLogTool } from "./tools/logs.js";
import { registerModelTools } from "./tools/models.js";
import { registerStatusTools } from "./tools/status.js";
import { SERVER_NAME, SERVER_VERSION } from "./version.js";

export function createServer(config: Config): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerStatusTools(server, config);
  registerModelTools(server, config);
  registerInferenceTools(server, config);
  registerCapabilityTools(server, config);
  registerBenchmarkTool(server, config);
  registerLogTool(server, config);
  registerControlTools(server, config);
  return server;
}
