import { describe, expect, it } from "vitest";
import { isLoopbackHostname, parseConfig } from "../../src/config.js";

describe("configuration", () => {
  it("uses safe local defaults", () => {
    const config = parseConfig({});
    expect(config.baseUrl.href).toBe("http://127.0.0.1:1234/");
    expect(config.allowMutations).toBe(false);
    expect(config.apiToken).toBeUndefined();
  });

  it.each(["localhost", "127.0.0.1", "::1"])("accepts loopback hostname %s", (host) => {
    expect(isLoopbackHostname(host)).toBe(true);
  });

  it.each([
    "http://192.168.1.5:1234",
    "http://0.0.0.0:1234",
    "https://127.0.0.1:1234",
    "http://user:secret@127.0.0.1:1234",
  ])("rejects unsafe base URL %s", (url) => {
    expect(() => parseConfig({ LMSTUDIO_BASE_URL: url })).toThrow();
  });
});
