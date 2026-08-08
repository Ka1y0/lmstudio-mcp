import { describe, expect, it } from "vitest";
import {
  classifyStructuredOutputMode,
  expectedStructuredContentCorrect,
  parseJsonOutput,
  validateJsonSchema,
} from "../../src/lmstudio/structuredOutput.js";

const valid = { status: "STRUCTURED_OUTPUT_OK", value: 314, items: ["alpha", "beta"] };

describe("structured output", () => {
  it("parses raw and fenced JSON", () => {
    expect(parseJsonOutput(JSON.stringify(valid))).toMatchObject({ validJson: true, strippedMarkdownFence: false, parsed: valid });
    expect(parseJsonOutput(`\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``)).toMatchObject({ validJson: true, strippedMarkdownFence: true, parsed: valid });
    expect(parseJsonOutput("not json").validJson).toBe(false);
  });

  it("validates JSON Schema, types, required fields, and additional properties", () => {
    expect(validateJsonSchema(valid).valid).toBe(true);
    expect(validateJsonSchema({ ...valid, value: "314" }).valid).toBe(false);
    expect(validateJsonSchema({ status: "STRUCTURED_OUTPUT_OK", value: 314 }).valid).toBe(false);
    expect(validateJsonSchema({ ...valid, extra: true }).valid).toBe(false);
    expect(expectedStructuredContentCorrect(valid)).toBe(true);
  });

  it("keeps schema enforcement, JSON mode, prompt-only JSON, and unsupported distinct", () => {
    expect(classifyStructuredOutputMode({ schemaRequested: true, schemaMechanismAccepted: true, validJson: true })).toBe("SCHEMA_ENFORCED");
    expect(classifyStructuredOutputMode({ schemaRequested: true, schemaMechanismAccepted: false, jsonModeAccepted: true, validJson: true })).toBe("JSON_MODE_ONLY");
    expect(classifyStructuredOutputMode({ schemaRequested: true, schemaMechanismAccepted: false, validJson: true })).toBe("PROMPT_ONLY_JSON");
    expect(classifyStructuredOutputMode({ schemaRequested: true, schemaMechanismAccepted: false, validJson: false })).toBe("UNSUPPORTED");
  });

  it.each([
    [{ status: "STRUCTURED_OUTPUT_OK", value: 314, items: ["alpha", "beta"], extra: "forbidden" }, "additional property"],
    [{ status: "WRONG", value: 314, items: ["alpha", "beta"] }, "contradictory sentinel"],
    [{ status: "STRUCTURED_OUTPUT_OK", value: null, items: ["alpha", "beta"] }, "wrong scalar type"],
    [{ status: "STRUCTURED_OUTPUT_OK", value: 314, items: "alpha" }, "wrong collection type"],
  ])("rejects adversarial schema output: %s", (candidate) => {
    expect(validateJsonSchema(candidate).valid).toBe(false);
  });

  it("rejects incomplete JSON and a refusal before schema evaluation", () => {
    expect(parseJsonOutput('{"status":"STRUCTURED_OUTPUT_OK"').validJson).toBe(false);
    expect(parseJsonOutput("I cannot comply with that schema.").validJson).toBe(false);
  });
});
