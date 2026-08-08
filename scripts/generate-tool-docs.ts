import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { generateToolReference } from "../src/toolReference.js";

const outputPath = fileURLToPath(new URL("../docs/mcp-tools.json", import.meta.url));
const rendered = `${JSON.stringify(await generateToolReference(), null, 2)}\n`;

if (process.argv.includes("--check")) {
  const existing = await readFile(outputPath, "utf8").catch(() => "");
  if (existing.replace(/\r\n/g, "\n") !== rendered) {
    process.stderr.write("docs/mcp-tools.json is stale. Run pnpm docs:tools.\n");
    process.exitCode = 1;
  }
} else {
  await writeFile(outputPath, rendered, "utf8");
  process.stdout.write("Generated docs/mcp-tools.json from the live MCP registry.\n");
}
