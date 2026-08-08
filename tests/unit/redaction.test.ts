import { describe, expect, it } from "vitest";
import { redactSecrets } from "../../src/lmstudio/logs.js";

describe("secret redaction", () => {
  it.each([
    "Authorization: Bearer abc.def.ghi",
    "api_key=supersecret",
    "token: hidden-value",
    '{"password":"dont-print-me"}',
  ])("redacts %s", (input) => {
    const output = redactSecrets(input);
    expect(output).toContain("<redacted>");
    expect(output).not.toMatch(/abc\.def|supersecret|hidden-value|dont-print-me/);
  });
});
