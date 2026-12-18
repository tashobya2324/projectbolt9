// The Cloudflare Worker (docs/SRS.md Section 9). This slice (Section 14
// step 3) covers only POST /api/trips, the D1 schema, R2 storage, and
// device token auth; the other endpoints belong to later steps.

import { Hono } from "hono";
import { findDeviceByToken, extractBearerToken } from "./auth";
import { sha256Hex } from "./checksum";
import { MAX_FILE_BYTES, firstError, validateCsv } from "./tripFormat";

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
}

const app = new Hono<{ Bindings: Env }>();

function jsonError(error: string, detail: string, status: 401 | 409 | 413 | 422) {
  return new Response(JSON.stringify({ error, detail }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

app.post("/api/trips", async (c) => {
  const token = extractBearerToken(c.req.header("authorization") ?? null);
  if (!token) {
    return jsonError("unauthorized", "missing bearer token", 401);
  }

  const device = await findDeviceByToken(c.env.DB, token);
  if (!device) {
    return jsonError("unauthorized", "unknown or revoked token", 401);
  }

  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) {
    return jsonError("too_large", "file exceeds 2 MB", 413);
  }

  const allowBlankPhoneFields = device.kind === "phone";
  const result = validateCsv(text, { allowBlankPhoneFields });
  if (!result.ok) {
    const bad = firstError(result);
    return jsonError("bad_format", `line ${bad?.line}: ${bad?.reason}`, 422);
  }

  const checksum = await sha256Hex(text);

  const existing = await c.env.DB.prepare("SELECT id FROM trips WHERE checksum = ?")
    .bind(checksum)
    .first();
  if (existing) {
    return new Response(JSON.stringify({ checksum }), {
      status: 409,
      headers: { "content-type": "application/json" },
    });
  }

  const dataLines = text.split("\n").filter((l) => l !== "").slice(1);
  const startedAt = dataLines[0]?.split(",")[0] ?? "";
  const endedAt = dataLines[dataLines.length - 1]?.split(",")[0] ?? "";

  const fileKey = `trips/${checksum}.csv`;
  await c.env.BUCKET.put(fileKey, text);

  await c.env.DB.prepare(
    `INSERT INTO trips (device_id, issue_id, file_key, checksum, source, points, started_at, ended_at, processed)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 0)`
  )
    .bind(device.id, fileKey, checksum, device.kind, result.rowCount, startedAt, endedAt)
    .run();

  return new Response(JSON.stringify({ checksum }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
});

export default app;
