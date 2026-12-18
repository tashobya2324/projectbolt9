import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../src/passwords";

describe("passwords", () => {
  it("verifies the correct password", async () => {
    const stored = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("correct horse battery staple", stored)).toBe(true);
  });

  it("rejects the wrong password", async () => {
    const stored = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("wrong password", stored)).toBe(false);
  });

  it("never stores the password in plain text", async () => {
    const stored = await hashPassword("a plain text password");
    expect(stored).not.toContain("a plain text password");
  });

  it("salts each hash differently", async () => {
    const a = await hashPassword("same password");
    const b = await hashPassword("same password");
    expect(a).not.toBe(b);
  });
});
