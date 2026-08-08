import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config.js";
import { assertMutationsAllowed } from "../../src/tools/control.js";

describe("mutation guard", () => {
  it("blocks mutations by default", () => {
    expect(() => assertMutationsAllowed(parseConfig({}))).toThrow(/disabled/i);
  });

  it("allows mutations only after explicit opt-in", () => {
    expect(() => assertMutationsAllowed(parseConfig({ LMSTUDIO_MCP_ALLOW_MUTATIONS: "true" }))).not.toThrow();
  });
});
