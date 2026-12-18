// Device token auth (Section 9.2): a per-device token sent as
// `Authorization: Bearer <token>`, checked against a hash stored in D1.
// Tokens are random and high entropy already, so hashing them with
// SHA-256 is the simplest adequate option; this is not the password path,
// which Section 9.2 requires a memory-hard or PBKDF2 hash for instead.
// Logged in docs/DECISIONS.md.

import { sha256Hex } from "./checksum";

export interface Device {
  id: string;
  kind: "device" | "phone";
  status: string;
}

export function extractBearerToken(authHeader: string | null): string | null {
  if (!authHeader) return null;
  const match = /^Bearer (.+)$/.exec(authHeader);
  return match ? match[1] : null;
}

export async function hashToken(token: string): Promise<string> {
  return sha256Hex(token);
}

export async function findDeviceByToken(db: D1Database, token: string): Promise<Device | null> {
  const tokenHash = await hashToken(token);
  const row = await db
    .prepare("SELECT id, kind, status FROM devices WHERE token_hash = ? AND status = 'active'")
    .bind(tokenHash)
    .first<Device>();
  return row ?? null;
}
