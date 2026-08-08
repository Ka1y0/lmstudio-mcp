import { describe, expect, it } from "vitest";
import { buildLmsArgs } from "../../src/lmstudio/cli.js";

describe("lms argument construction", () => {
  it("constructs load arguments without shell syntax", () => {
    expect(buildLmsArgs("load", { model: "org/model", contextLength: 8192, identifier: "local-model" })).toEqual([
      "load", "org/model", "--context-length", "8192", "--identifier", "local-model", "--yes",
    ]);
  });

  it("requires an explicit unload identifier and never adds --all", () => {
    expect(() => buildLmsArgs("unload")).toThrow(/explicit identifier/i);
    expect(buildLmsArgs("unload", { identifier: "one-model" })).toEqual(["unload", "one-model"]);
  });
});
