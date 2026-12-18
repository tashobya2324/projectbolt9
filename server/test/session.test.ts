import { describe, expect, it } from "vitest";
import { extractSessionToken, sessionCookie, signSession, verifySession } from "../src/session";

const SECRET = "test secret, not a real one";

describe("session", () => {
  it("verifies a session it signed itself", async () => {
    const token = await signSession({ uid: 1, role: "gate", gate: "North" }, SECRET);
    const session = await verifySession(token, SECRET);
    expect(session?.uid).toBe(1);
    expect(session?.role).toBe("gate");
    expect(session?.gate).toBe("North");
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await signSession({ uid: 1, role: "gate", gate: "North" }, SECRET);
    expect(await verifySession(token, "a different secret")).toBeNull();
  });

  it("rejects a tampered payload", async () => {
    const token = await signSession({ uid: 1, role: "gate", gate: "North" }, SECRET);
    const [, signature] = token.split(".");
    const tampered = await signSession({ uid: 2, role: "manager", gate: null }, SECRET);
    const [tamperedPayload] = tampered.split(".");
    expect(await verifySession(`${tamperedPayload}.${signature}`, SECRET)).toBeNull();
  });

  it("round trips through the cookie header and back", async () => {
    const token = await signSession({ uid: 7, role: "manager", gate: null }, SECRET);
    const cookieHeader = sessionCookie(token).split(";")[0];
    expect(extractSessionToken(cookieHeader)).toBe(token);
  });
});
