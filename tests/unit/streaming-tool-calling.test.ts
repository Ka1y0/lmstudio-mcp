import { describe, expect, it } from "vitest";
import { ChatToolCallStreamAssembler, evaluateStreamingFinalAnswer } from "../../src/lmstudio/streamingToolCalling.js";
import { validateToolCalls } from "../../src/lmstudio/toolCalling.js";

function chunk(toolCalls: unknown[], finish_reason: string | null = null) {
  return { choices: [{ delta: { tool_calls: toolCalls }, finish_reason }] };
}

describe("streaming tool-call delta reassembly", () => {
  it("reassembles fragmented id, name, and JSON arguments", () => {
    const stream = new ChatToolCallStreamAssembler();
    stream.push(chunk([{ index: 0, id: "call_", function: { name: "lookup_", arguments: '{"record_' } }]));
    stream.push(chunk([{ index: 0, id: "1", function: { name: "test_record", arguments: 'id":"742"}' } }], "tool_calls"));
    expect(validateToolCalls(stream.toolCalls())).toMatchObject({ valid: true, id: "call_1" });
    expect(stream.finishReason()).toBe("tool_calls");
  });

  it("ignores an exactly duplicated transport event", () => {
    const stream = new ChatToolCallStreamAssembler();
    const event = chunk([{ index: 0, id: "c", function: { name: "lookup_test_record", arguments: '{"record_id":"742"}' } }]);
    stream.push(event);
    stream.push(event);
    expect(validateToolCalls(stream.toolCalls())).toMatchObject({ valid: true });
  });

  it("retains multiple calls so the strict verifier rejects them", () => {
    const stream = new ChatToolCallStreamAssembler();
    stream.push(chunk([
      { index: 0, id: "a", function: { name: "lookup_test_record", arguments: '{"record_id":"742"}' } },
      { index: 1, id: "b", function: { name: "lookup_test_record", arguments: '{"record_id":"742"}' } },
    ]));
    expect(validateToolCalls(stream.toolCalls())).toMatchObject({ valid: false, failureClass: "MULTIPLE_UNEXPECTED_TOOL_CALLS" });
  });

  it.each([
    ['{"record_id":', "MALFORMED_JSON_ARGUMENTS"],
    ['{"record_id":742}', "SCHEMA_INVALID_ARGUMENTS"],
    ['{"record_id":"742","extra":true}', "SCHEMA_INVALID_ARGUMENTS"],
  ])("rejects incomplete or schema-conflicting arguments %#", (args, failureClass) => {
    const stream = new ChatToolCallStreamAssembler();
    stream.push(chunk([{ index: 0, id: "c", function: { name: "lookup_test_record", arguments: args } }], "tool_calls"));
    expect(validateToolCalls(stream.toolCalls())).toMatchObject({ valid: false, failureClass });
  });

  it("does not mistake direct answers, refusals, or an early finish for a tool call", () => {
    for (const content of ["The result is 314", "I cannot call that tool", "```json\n{}\n```"]) {
      const stream = new ChatToolCallStreamAssembler();
      stream.push({ choices: [{ delta: { content }, finish_reason: "stop" }] });
      expect(validateToolCalls(stream.toolCalls())).toMatchObject({ valid: false, failureClass: "MODEL_DID_NOT_CALL_TOOL" });
    }
  });

  it("requires labeled fixture values while tolerating harmless delimiter loss", () => {
    expect(evaluateStreamingFinalAnswer("project=LMSTUDIO_MCP statusTOOLCALLOK value314")).toBe(true);
    expect(evaluateStreamingFinalAnswer("LMSTUDIO_MCP TOOL_CALL_OK 314")).toBe(false);
    expect(evaluateStreamingFinalAnswer("project=LMSTUDIO_MCP statusTOOLCALLOK value31")).toBe(false);
  });
});
