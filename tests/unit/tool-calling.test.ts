import { describe, expect, it } from "vitest";
import {
  LOOKUP_TEST_FIXTURE,
  buildChatToolResultMessage,
  buildResponsesToolResultInput,
  evaluateFinalToolAnswer,
  executeLookupTestRecord,
  extractToolCalls,
  validateToolCalls,
} from "../../src/lmstudio/toolCalling.js";

const validCall = { id: "call-1", name: "lookup_test_record", arguments: '{"record_id":"742"}' };

describe("tool-call parsing and validation", () => {
  it("extracts Chat Completions and Responses calls", () => {
    expect(extractToolCalls("chat_completions", { choices: [{ message: { tool_calls: [{ id: "c", function: { name: "lookup_test_record", arguments: '{"record_id":"742"}' } }] } }] })).toEqual([{ id: "c", name: "lookup_test_record", arguments: '{"record_id":"742"}' }]);
    expect(extractToolCalls("responses", { output: [{ type: "function_call", call_id: "r", name: "lookup_test_record", arguments: '{"record_id":"742"}' }] })).toEqual([{ id: "r", name: "lookup_test_record", arguments: '{"record_id":"742"}' }]);
  });

  it.each([
    [[], "MODEL_DID_NOT_CALL_TOOL"],
    [[validCall, validCall], "MULTIPLE_UNEXPECTED_TOOL_CALLS"],
    [[{}], "EMPTY_TOOL_CALL"],
    [[{ ...validCall, name: "wrong_tool" }], "UNKNOWN_TOOL_NAME"],
    [[{ id: "c", name: "lookup_test_record" }], "MISSING_ARGUMENTS"],
    [[{ ...validCall, arguments: "{" }], "MALFORMED_JSON_ARGUMENTS"],
    [[{ ...validCall, arguments: '{"record_id":742}' }], "SCHEMA_INVALID_ARGUMENTS"],
    [[{ name: "lookup_test_record", arguments: '{"record_id":"742"}' }], "MISSING_TOOL_CALL_ID"],
  ] as const)("classifies malformed call %#", (calls, failureClass) => {
    expect(validateToolCalls([...calls])).toMatchObject({ valid: false, failureClass });
  });

  it("validates, executes the deterministic tool, and injects its result", () => {
    const validation = validateToolCalls([validCall]);
    expect(validation.valid).toBe(true);
    if (!validation.valid) return;
    const result = executeLookupTestRecord(validation.arguments);
    expect(result).toEqual(LOOKUP_TEST_FIXTURE);
    expect(buildChatToolResultMessage(validation.id, result)).toMatchObject({ role: "tool", tool_call_id: "call-1" });
    expect(buildResponsesToolResultInput(validation.id, result)).toMatchObject({ type: "function_call_output", call_id: "call-1" });
  });

  it("evaluates the final answer against every fixture value", () => {
    expect(evaluateFinalToolAnswer("LMSTUDIO_MCP TOOL_CALL_OK 314")).toBe(true);
    expect(evaluateFinalToolAnswer("LMSTUDIO_MCP TOOL_CALL_OK")).toBe(false);
  });
});
