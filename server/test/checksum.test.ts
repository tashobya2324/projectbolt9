import { describe, expect, it } from "vitest";
import { sha256Hex } from "../src/checksum";

describe("sha256Hex", () => {
  it("matches a known SHA-256 value", async () => {
    // echo -n "abc" | sha256sum
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
  });

  it("is deterministic for the same input", async () => {
    const a = await sha256Hex("same trip file contents");
    const b = await sha256Hex("same trip file contents");
    expect(a).toBe(b);
  });

  it("differs for different input", async () => {
    const a = await sha256Hex("trip file one");
    const b = await sha256Hex("trip file two");
    expect(a).not.toBe(b);
  });
});
