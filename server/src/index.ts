// The Cloudflare Worker (docs/SRS.md Section 9). Covers POST /api/trips
// (Section 14 step 3) and the gate app's endpoints, /api/auth/login,
// /api/auth/logout, /api/issue, /api/return, /api/gate/stats (step 5).
// Every other endpoint in Section 9.1's table belongs to later steps.

import { Hono } from "hono";
import { findDeviceByToken, extractBearerToken } from "./auth";
import { sha256Hex } from "./checksum";
import { verifyPassword } from "./passwords";
import { Session, clearSessionCookie, extractSessionToken, sessionCookie, signSession, verifySession } from "./session";
import { MAX_FILE_BYTES, firstError, validateCsv } from "./tripFormat";

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  SESSION_SECRET: string;
  BASE_URL: string;
}

const app = new Hono<{ Bindings: Env }>();

function jsonError(error: string, detail: string, status: 401 | 404 | 409 | 413 | 422) {
  return new Response(JSON.stringify({ error, detail }), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function jsonOk(body: unknown, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...extraHeaders },
  });
}

async function currentSession(c: { req: { header(name: string): string | undefined }; env: Env }): Promise<Session | null> {
  const token = extractSessionToken(c.req.header("cookie") ?? null);
  if (!token) return null;
  return verifySession(token, c.env.SESSION_SECRET);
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

  const existing = await c.env.DB.prepare("SELECT id FROM trips WHERE checksum = ?").bind(checksum).first();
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

  return jsonOk({ checksum });
});

app.post("/api/auth/login", async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  if (!body.email || !body.password) {
    return jsonError("bad_request", "email and password are required", 422);
  }

  const user = await c.env.DB.prepare("SELECT id, pw_hash, role, gate FROM users WHERE email = ?")
    .bind(body.email)
    .first<{ id: number; pw_hash: string; role: Session["role"]; gate: string | null }>();

  if (!user || !(await verifyPassword(body.password, user.pw_hash))) {
    return jsonError("unauthorized", "bad email or password", 401);
  }

  const token = await signSession({ uid: user.id, role: user.role, gate: user.gate }, c.env.SESSION_SECRET);
  return jsonOk({ role: user.role }, { "set-cookie": sessionCookie(token) });
});

app.post("/api/auth/logout", async () => {
  return jsonOk({}, { "set-cookie": clearSessionCookie() });
});

interface IssueBody {
  device_id?: string;
  plate?: string;
  gate?: string;
  party_size?: number;
}

app.post("/api/issue", async (c) => {
  const session = await currentSession(c);
  if (!session || session.role !== "gate") {
    return jsonError("unauthorized", "gate login required", 401);
  }

  const body = await c.req.json<IssueBody>();
  if (!body.device_id || !body.plate || !(session.gate || body.gate)) {
    return jsonError("bad_request", "device_id, plate and gate are required", 422);
  }
  if (body.party_size !== undefined && (!Number.isInteger(body.party_size) || body.party_size < 1)) {
    return jsonError("bad_request", "party_size must be a positive integer", 422);
  }

  const device = await c.env.DB.prepare("SELECT id FROM devices WHERE id = ?").bind(body.device_id).first();
  if (!device) {
    return jsonError("not_found", "unknown device_id", 404);
  }

  const openIssue = await c.env.DB.prepare("SELECT id FROM issues WHERE device_id = ? AND returned_at IS NULL")
    .bind(body.device_id)
    .first();
  if (openIssue) {
    return jsonError("already_issued", "device is already out", 409);
  }

  // A gate account's own session.gate is the real source of truth, so a
  // logged-in gate cannot claim to be issuing for a different gate; the
  // body's gate field (Section 9.1) is only used as a fallback for an
  // account with none pinned, such as an admin filling in for a gate.
  const gate = session.gate ?? body.gate;

  const tripToken = crypto.randomUUID();
  const issuedAt = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO issues (device_id, plate, gate, party_size, issued_at, returned_at, trip_token)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`
  )
    .bind(body.device_id, body.plate, gate, body.party_size ?? null, issuedAt, tripToken)
    .run();

  const feedbackUrl = `${c.env.BASE_URL}/tourist/?t=${tripToken}`;
  return jsonOk({ trip_token: tripToken, feedback_url: feedbackUrl });
});

app.post("/api/return", async (c) => {
  const session = await currentSession(c);
  if (!session || session.role !== "gate") {
    return jsonError("unauthorized", "gate login required", 401);
  }

  const body = await c.req.json<{ device_id?: string }>();
  if (!body.device_id) {
    return jsonError("bad_request", "device_id is required", 422);
  }

  const issue = await c.env.DB.prepare("SELECT id, issued_at FROM issues WHERE device_id = ? AND returned_at IS NULL")
    .bind(body.device_id)
    .first<{ id: number; issued_at: string }>();
  if (!issue) {
    return jsonError("not_found", "no open issue for that device", 404);
  }

  const returnedAt = new Date().toISOString();
  await c.env.DB.prepare("UPDATE issues SET returned_at = ? WHERE id = ?").bind(returnedAt, issue.id).run();

  // A trip may have uploaded before the gate returned the device, with
  // no issue to attach to yet (Section 14 step 3). Attach any such trip
  // for this device inside the issue's window now that the window has
  // a known end.
  await c.env.DB.prepare(
    `UPDATE trips SET issue_id = ?
     WHERE device_id = ? AND issue_id IS NULL AND started_at >= ? AND started_at <= ?`
  )
    .bind(issue.id, body.device_id, issue.issued_at, returnedAt)
    .run();

  const arrived = await c.env.DB.prepare("SELECT id FROM trips WHERE issue_id = ?").bind(issue.id).first();

  return jsonOk({ returned_at: returnedAt, trip_arrived: Boolean(arrived) });
});

app.get("/api/gate/stats", async (c) => {
  const session = await currentSession(c);
  if (!session || (session.role !== "gate" && session.role !== "manager")) {
    return jsonError("unauthorized", "gate or manager login required", 401);
  }

  // A gate user only ever sees their own gate. A manager may ask for one
  // gate (?gate=) or, with none given, every gate's totals together.
  const gate = session.role === "gate" ? session.gate : c.req.query("gate") ?? null;
  const today = new Date().toISOString().slice(0, 10);
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString();

  const gateClause = gate ? "AND gate = ?" : "";
  const bind = (sql: string, ...args: unknown[]) => (gate ? c.env.DB.prepare(sql).bind(...args, gate) : c.env.DB.prepare(sql).bind(...args));

  const issuedToday = await bind(
    `SELECT COUNT(*) AS n FROM issues WHERE substr(issued_at, 1, 10) = ? ${gateClause}`,
    today
  ).first<{ n: number }>();

  const returnedToday = await bind(
    `SELECT COUNT(*) AS n FROM issues WHERE returned_at IS NOT NULL AND substr(returned_at, 1, 10) = ? ${gateClause}`,
    today
  ).first<{ n: number }>();

  const sevenDayAvg = await bind(
    `SELECT AVG(daily) AS avg_issued FROM (
       SELECT substr(issued_at, 1, 10) AS d, COUNT(*) AS daily
       FROM issues WHERE issued_at >= ? ${gateClause}
       GROUP BY d
     )`,
    sevenDaysAgo
  ).first<{ avg_issued: number | null }>();

  const devicesOutQuery = gate
    ? c.env.DB.prepare(
        "SELECT device_id, plate, issued_at FROM issues WHERE returned_at IS NULL AND gate = ? ORDER BY issued_at"
      ).bind(gate)
    : c.env.DB.prepare("SELECT device_id, plate, gate, issued_at FROM issues WHERE returned_at IS NULL ORDER BY issued_at");
  const devicesOut = await devicesOutQuery.all();

  // Devices are not assigned to a single gate in Section 6.2's schema, so
  // supply is one shared pool: active devices minus however many are out
  // anywhere right now. Logged in docs/DECISIONS.md.
  const totalActive = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM devices WHERE status = 'active'").first<{
    n: number;
  }>();
  const totalOut = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM issues WHERE returned_at IS NULL").first<{
    n: number;
  }>();

  return jsonOk({
    gate,
    issued_today: issuedToday?.n ?? 0,
    returned_today: returnedToday?.n ?? 0,
    seven_day_avg_issued: sevenDayAvg?.avg_issued ?? 0,
    devices_out: devicesOut.results,
    supply_estimate: (totalActive?.n ?? 0) - (totalOut?.n ?? 0),
  });
});

export default app;
