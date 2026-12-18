import { describe, expect, it } from "vitest";
import { sanitizeText } from "../src/sanitize";

describe("sanitizeText", () => {
  it("strips HTML tags", () => {
    expect(sanitizeText("<script>alert(1)</script>nice spot")).toBe("alert(1)nice spot");
  });

  it("strips control characters", () => {
    expect(sanitizeText("hello\u0000world")).toBe("helloworld");
  });

  it("trims surrounding whitespace", () => {
    expect(sanitizeText("  lovely view  ")).toBe("lovely view");
  });

  it("leaves ordinary text untouched", () => {
    expect(sanitizeText("a great stop, 10/10")).toBe("a great stop, 10/10");
  });
});
