import { describe, expect, it } from "vitest";
import { separateCapabilityLevels } from "../../src/lmstudio/capabilities.js";
import { jsonToolResult } from "../../src/tools/common.js";

describe("MCP structured output", () => {
  it("serializes human-readable content and structuredContent together", () => {
    const result = jsonToolResult({ success: true, value: 314 });
    expect(result.structuredContent).toEqual({ success: true, value: 314 });
    expect(result.content[0]?.text).toContain('"value": 314');
  });

  it("does not serialize structuredContent for errors", () => {
    expect(jsonToolResult({ success: false }, true)).not.toHaveProperty("structuredContent");
  });

  it("separates declared, detected, and verified capability levels", () => {
    const levels = separateCapabilityLevels({ toolUse: true }, { endpoint: true }, { roundTrip: false });
    expect(levels.declared).toMatchObject({ level: "DECLARED", toolUse: true });
    expect(levels.detected).toMatchObject({ level: "DETECTED", endpoint: true });
    expect(levels.verified).toMatchObject({ level: "VERIFIED", roundTrip: false });
  });
});
