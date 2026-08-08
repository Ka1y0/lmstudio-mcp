import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../../src/lmstudio/capabilitySnapshot.js";

describe("capability snapshot canonicalization", () => {
  it("sorts object keys recursively and preserves array order", () => {
    expect(canonicalJson({ z: 1, a: { y: 2, x: 3 }, list: [2, 1] }))
      .toBe('{"a":{"x":3,"y":2},"list":[2,1],"z":1}');
  });

  it("produces a stable SHA-256 digest", () => {
    const one = canonicalJson({ b: true, a: "value" });
    const two = canonicalJson({ a: "value", b: true });
    expect(createHash("sha256").update(one).digest("hex")).toBe(createHash("sha256").update(two).digest("hex"));
  });
});
