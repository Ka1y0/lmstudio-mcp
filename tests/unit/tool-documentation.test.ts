import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { generateToolReference } from "../../src/toolReference.js";

describe("LLM-facing tool documentation", () => {
  it("matches the live MCP registry, generated JSON, and canonical manual", async () => {
    const generated = await generateToolReference();
    const committed = JSON.parse(await readFile(new URL("../../docs/mcp-tools.json", import.meta.url), "utf8")) as typeof generated;
    expect(committed).toEqual(generated);
    expect(committed.toolCount).toBe(18);

    const actualNames = generated.tools.map((tool) => String(tool.name)).sort();
    const manual = await readFile(new URL("../../docs/LLM_USAGE.md", import.meta.url), "utf8");
    for (const name of actualNames) expect(manual).toContain(`\`${name}\``);

    const mentionedNames = [...manual.matchAll(/`(lmstudio_[a-z0-9_]+)`/g)].map((match) => match[1] as string);
    expect([...new Set(mentionedNames)].sort()).toEqual(actualNames);
  });

  it("marks exactly the two control tools as mutating", async () => {
    const generated = await generateToolReference();
    expect(generated.tools.filter((tool) => tool.mutating).map((tool) => tool.name).sort())
      .toEqual(["lmstudio_load_model", "lmstudio_unload_model"]);
  });
});
