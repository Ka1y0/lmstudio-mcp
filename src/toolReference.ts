import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Config } from "./config.js";
import { parseConfig } from "./config.js";
import { createServer } from "./server.js";
import { TOOL_OPERATIONAL_METADATA, type ToolOperationalMetadata } from "./toolDocumentation.js";
import { SERVER_NAME, SERVER_VERSION } from "./version.js";

export interface GeneratedToolReference {
  schemaVersion: "1.0.0";
  project: string;
  projectVersion: string;
  generatedFrom: string;
  toolCount: number;
  tools: Array<Record<string, unknown>>;
}

export async function generateToolReference(config: Config = parseConfig()): Promise<GeneratedToolReference> {
  const server = createServer(config);
  const client = new Client({ name: "lmstudio-mcp-tool-reference-generator", version: SERVER_VERSION });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    const registered = await client.listTools();
    const registeredNames = registered.tools.map((tool) => tool.name).sort();
    const metadataNames = Object.keys(TOOL_OPERATIONAL_METADATA).sort();
    if (JSON.stringify(registeredNames) !== JSON.stringify(metadataNames)) {
      throw new Error(`Tool metadata drift: registry=${registeredNames.join(",")} metadata=${metadataNames.join(",")}`);
    }
    const tools = registered.tools.map((tool) => {
      const metadata: ToolOperationalMetadata = TOOL_OPERATIONAL_METADATA[tool.name as keyof typeof TOOL_OPERATIONAL_METADATA];
      return {
        name: tool.name,
        description: tool.description ?? "",
        mutating: metadata.mutating,
        runtimeClass: metadata.runtimeClass,
        category: metadata.category,
        ...(metadata.mutationRequirement ? { mutationRequirement: metadata.mutationRequirement } : {}),
        likelyEndpointUsage: [...metadata.likelyEndpointUsage],
        notes: [...metadata.notes],
        inputSchema: tool.inputSchema,
        outputSchema: tool.outputSchema ?? {},
      };
    });
    return {
      schemaVersion: "1.0.0",
      project: SERVER_NAME,
      projectVersion: SERVER_VERSION,
      generatedFrom: "MCP tools/list plus src/toolDocumentation.ts operational metadata",
      toolCount: tools.length,
      tools,
    };
  } finally {
    await client.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
}
