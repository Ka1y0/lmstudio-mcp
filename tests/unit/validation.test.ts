import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { benchmarkInputSchema } from "../../src/tools/benchmark.js";
import { loadModelInputSchema, unloadModelInputSchema } from "../../src/tools/control.js";
import { inferenceInputSchema } from "../../src/tools/inference.js";
import { capabilityTestInputSchema } from "../../src/tools/capabilities.js";

describe("tool input validation", () => {
  it("limits benchmark runs", () => {
    expect(() => z.object(benchmarkInputSchema).parse({ runs: 6 })).toThrow();
  });

  it("limits inference output tokens", () => {
    expect(() => z.object(inferenceInputSchema).parse({ max_tokens: 10_000 })).toThrow();
  });

  it("requires explicit identifiers for unload and safe identifiers for load", () => {
    expect(() => z.object(unloadModelInputSchema).parse({})).toThrow();
    expect(() => z.object(loadModelInputSchema).parse({ model: "m", identifier: "bad identifier; rm" })).toThrow();
  });

  it("validates capability endpoint selection", () => {
    expect(z.object(capabilityTestInputSchema).parse({ endpoint: "all" })).toEqual({ endpoint: "all" });
    expect(() => z.object(capabilityTestInputSchema).parse({ endpoint: "cloud" })).toThrow();
  });
});
