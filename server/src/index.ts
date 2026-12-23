// The Cloudflare Worker (docs/SRS.md Section 9). Covers POST /api/trips
// (Section 14 step 3) and the gate app's endpoints, /api/auth/login,
// /api/auth/logout, /api/issue, /api/return, /api/gate/stats (step 5).
// Every other endpoint in Section 9.1's table belongs to later steps.

import { Hono } from "hono";
import { findDeviceByToken, extractBearerToken } from "./auth";
import { cellPolygon } from "./cells";
import { sha256Hex } from "./checksum";
import { verifyPassword } from "./passwords";
import { sanitizeText } from "./sanitize";
import { Session, clearSessionCookie, extractSessionToken, sessionCookie, signSession, verifySession } from "./session";
import { MAX_FILE_BYTES, firstError, validateCsv } from "./tripFormat";
import { nearestDistanceM, parseFixes, summarizeTrip } from "./tripSummary";

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  BASE_URL: string;
}

const K_ANONYMITY = 5; // matches analysis/analysis/pipeline.py's Config.k_anonymity default; see docs/DECISIONS.md

const app = new Hono<{ Bindings: Env }>();

// Section 12: "security headers on web responses (CSP, no inline scripts
// where practical)". Applied to every response, API and static alike,
// since Workers Assets serves both from this same app. No 'unsafe-inline'
// script-src anywhere; Leaflet's CSS from unpkg needs style-src to allow
// that one host. No HSTS: it would force HTTPS on this origin even
// during local http dev, which Section 14's build order does not assume.
app.use("*", async (c, next) => {
  await next();
  // A Fetcher binding's response (the static asset fallback below) has
  // read-only headers in the Workers runtime; wrap it in a fresh
  // Response rather than mutating in place, which works for both that
  // and this app's own `new Response(...)` results.
  const response = new Response(c.res.body, c.res);
  response.headers.set(
    "content-security-policy",
    "default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' https://unpkg.com; img-src 'self' data: https://*.tile.openstreetmap.org; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  );
  response.headers.set("x-content-type-options", "nosniff");
  response.headers.set("x-frame-options", "DENY");
  response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  c.res = response;
});

// Section 6.2's gate_counts table is a running per-gate, per-day tally.
// Nothing in Section 9.1 says who writes it, so issue and return
// increment it themselves rather than waiting on a scheduled job that
// does not exist yet (logged in docs/DECISIONS.md).
async function bumpGateCount(db: D1Database, gate: string, day: string, field: "issued" | "returned") {
  await db
    .prepare(
      `INSERT INTO gate_counts (gate, day, issued, returned) VALUES (?, ?, ?, ?)
       ON CONFLICT (gate, day) DO UPDATE SET ${field} = ${field} + 1`
    )
    .bind(gate, day, field === "issued" ? 1 : 0, field === "returned" ? 1 : 0)
    .run();
}

function jsonError(error: string, detail: string, status: 401 | 404 | 409 | 413 | 422 | 429) {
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

// Section 14 step 11: rate limit uploads per device, beyond feedback's
// existing limit. A real trip uploads once; this number is generous
// enough to cover retries after a dropped connection without capping
// normal use. Picked for the same reason as the other new limits here;
// see docs/DECISIONS.md.
const TRIPS_WINDOW_S = 60 * 60;
const TRIPS_MAX_PER_WINDOW = 20;

app.post("/api/trips", async (c) => {
  const token = extractBearerToken(c.req.header("authorization") ?? null);
  if (!token) {
    return jsonError("unauthorized", "missing bearer token", 401);
  }

  const device = await findDeviceByToken(c.env.DB, token);
  if (!device) {
    return jsonError("unauthorized", "unknown or revoked token", 401);
  }

  const recentUploads = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM trips WHERE device_id = ? AND uploaded_at >= ?"
  )
    .bind(device.id, new Date(Date.now() - TRIPS_WINDOW_S * 1000).toISOString())
    .first<{ n: number }>();
  if ((recentUploads?.n ?? 0) >= TRIPS_MAX_PER_WINDOW) {
    return jsonError("rate_limited", "too many uploads from this device, try again later", 429);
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
    `INSERT INTO trips (device_id, issue_id, file_key, checksum, source, points, started_at, ended_at, processed, uploaded_at)
     VALUES (?, NULL, ?, ?, ?, ?, ?, ?, 0, ?)`
  )
    .bind(device.id, fileKey, checksum, device.kind, result.rowCount, startedAt, endedAt, new Date().toISOString())
    .run();

  return jsonOk({ checksum });
});

// Section 14 step 11: rate limit login beyond feedback's existing limit,
// to blunt password brute forcing. Counts every attempt for an email
// (not just failures), since the goal is to slow guessing regardless of
// whether a guess happens to land. Numbers picked the same way as
// feedback's, since Section 12 gives no number either; see docs/DECISIONS.md.
const LOGIN_WINDOW_S = 15 * 60;
const LOGIN_MAX_ATTEMPTS = 10;

app.post("/api/auth/login", async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  if (!body.email || !body.password) {
    return jsonError("bad_request", "email and password are required", 422);
  }

  const recentAttempts = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM login_attempts WHERE email = ? AND attempted_at >= ?"
  )
    .bind(body.email, new Date(Date.now() - LOGIN_WINDOW_S * 1000).toISOString())
    .first<{ n: number }>();
  if ((recentAttempts?.n ?? 0) >= LOGIN_MAX_ATTEMPTS) {
    return jsonError("rate_limited", "too many login attempts for this account, try again later", 429);
  }
  await c.env.DB.prepare("INSERT INTO login_attempts (email, attempted_at) VALUES (?, ?)")
    .bind(body.email, new Date().toISOString())
    .run();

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
  const gate = (session.gate ?? body.gate) as string; // validated truthy above

  const tripToken = crypto.randomUUID();
  const issuedAt = new Date().toISOString();

  await c.env.DB.prepare(
    `INSERT INTO issues (device_id, plate, gate, party_size, issued_at, returned_at, trip_token)
     VALUES (?, ?, ?, ?, ?, NULL, ?)`
  )
    .bind(body.device_id, body.plate, gate, body.party_size ?? null, issuedAt, tripToken)
    .run();
  await bumpGateCount(c.env.DB, gate, issuedAt.slice(0, 10), "issued");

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

  const issue = await c.env.DB.prepare(
    "SELECT id, issued_at, gate FROM issues WHERE device_id = ? AND returned_at IS NULL"
  )
    .bind(body.device_id)
    .first<{ id: number; issued_at: string; gate: string }>();
  if (!issue) {
    return jsonError("not_found", "no open issue for that device", 404);
  }

  const returnedAt = new Date().toISOString();
  await c.env.DB.prepare("UPDATE issues SET returned_at = ? WHERE id = ?").bind(returnedAt, issue.id).run();
  await bumpGateCount(c.env.DB, issue.gate, returnedAt.slice(0, 10), "returned");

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

  let byGate: unknown[] | undefined;
  if (session.role === "manager") {
    const from = c.req.query("from") ?? sevenDaysAgo.slice(0, 10);
    const to = c.req.query("to") ?? today;
    const rows = await c.env.DB.prepare(
      "SELECT gate, day, issued, returned FROM gate_counts WHERE day >= ? AND day <= ? ORDER BY day, gate"
    )
      .bind(from, to)
      .all();
    byGate = rows.results;
  }

  return jsonOk({
    gate,
    issued_today: issuedToday?.n ?? 0,
    returned_today: returnedToday?.n ?? 0,
    seven_day_avg_issued: sevenDayAvg?.avg_issued ?? 0,
    devices_out: devicesOut.results,
    supply_estimate: (totalActive?.n ?? 0) - (totalOut?.n ?? 0),
    ...(byGate ? { by_gate: byGate } : {}),
  });
});

const MAP_LAYERS = ["heat", "slow", "interest", "counts"] as const;
type MapLayer = (typeof MAP_LAYERS)[number];

app.get("/api/map/:layer", async (c) => {
  const session = await currentSession(c);
  if (!session) {
    return jsonError("unauthorized", "login required", 401);
  }

  const layer = c.req.param("layer") as MapLayer;
  if (!MAP_LAYERS.includes(layer)) {
    return jsonError("not_found", `unknown layer, use one of ${MAP_LAYERS.join(", ")}`, 404);
  }

  // Section 9.1 also takes `gate` and `park` query params. Neither cells,
  // clusters nor slow_segments carries a gate or park column (Section
  // 6.2), so there is nothing to filter on yet; both are accepted and
  // ignored until that is added. Logged in docs/DECISIONS.md.
  const from = c.req.query("from") ?? "0000-01-01";
  const to = c.req.query("to") ?? "9999-12-31";

  const features: unknown[] = [];

  if (layer === "heat") {
    const rows = await c.env.DB.prepare(
      "SELECT cell_id, day, vehicles, dwell_s, mean_speed FROM cells WHERE vehicles >= ? AND day >= ? AND day <= ?"
    )
      .bind(K_ANONYMITY, from, to)
      .all<{ cell_id: string; day: string; vehicles: number; dwell_s: number; mean_speed: number }>();
    for (const row of rows.results) {
      features.push({
        type: "Feature",
        geometry: cellPolygon(row.cell_id),
        properties: { day: row.day, vehicles: row.vehicles, dwell_s: row.dwell_s, mean_speed: row.mean_speed },
      });
    }
  }

  if (layer === "slow") {
    const rows = await c.env.DB.prepare(
      "SELECT geom, vehicles, median_speed, typical_speed FROM slow_segments WHERE vehicles >= ?"
    )
      .bind(K_ANONYMITY)
      .all<{ geom: string; vehicles: number; median_speed: number; typical_speed: number }>();
    for (const row of rows.results) {
      features.push({
        type: "Feature",
        geometry: JSON.parse(row.geom),
        properties: { vehicles: row.vehicles, median_speed: row.median_speed, typical_speed: row.typical_speed },
      });
    }
  }

  if (layer === "interest") {
    const rows = await c.env.DB.prepare(
      "SELECT lat, lon, vehicles, kind, day_from, day_to FROM clusters WHERE vehicles >= ? AND day_from >= ? AND day_to <= ?"
    )
      .bind(K_ANONYMITY, from, to)
      .all<{ lat: number; lon: number; vehicles: number; kind: string; day_from: string; day_to: string }>();
    for (const row of rows.results) {
      features.push({
        type: "Feature",
        geometry: { type: "Point", coordinates: [row.lon, row.lat] },
        properties: { vehicles: row.vehicles, kind: row.kind, day_from: row.day_from, day_to: row.day_to },
      });
    }
  }

  if (layer === "counts") {
    // gate_counts (Section 6.2) has no location column, and there is no
    // gates table yet to look one up in (Section 16 open question 3 is
    // still unanswered). Each feature carries no geometry until a gate
    // has a real coordinate; see docs/DECISIONS.md.
    const rows = await c.env.DB.prepare("SELECT gate, day, issued, returned FROM gate_counts WHERE day >= ? AND day <= ?")
      .bind(from, to)
      .all<{ gate: string; day: string; issued: number; returned: number }>();
    for (const row of rows.results) {
      features.push({
        type: "Feature",
        geometry: null,
        properties: { gate: row.gate, day: row.day, issued: row.issued, returned: row.returned },
      });
    }
  }

  return jsonOk({ type: "FeatureCollection", features });
});

async function findIssueByTripToken(db: D1Database, tripToken: string) {
  return db
    .prepare("SELECT id, device_id, plate, gate, issued_at, returned_at FROM issues WHERE trip_token = ?")
    .bind(tripToken)
    .first<{ id: number; device_id: string; plate: string; gate: string; issued_at: string; returned_at: string | null }>();
}

async function loadTripFixes(env: Env, issueId: number) {
  const trip = await env.DB.prepare("SELECT file_key FROM trips WHERE issue_id = ? ORDER BY id DESC LIMIT 1")
    .bind(issueId)
    .first<{ file_key: string }>();
  if (!trip) return null;
  const object = await env.BUCKET.get(trip.file_key);
  if (!object) return null;
  return parseFixes(await object.text());
}

// Section 16 open question 4 (plate to operator mapping) was answered as
// "trip token only": an operator's own trip is whichever trip_token they
// hold, the same mechanism Section 11 already uses for the tourist page,
// rather than a stored plate list on the account. No operator login is
// needed for v1; see docs/DECISIONS.md.
app.get("/api/trips/mine", async (c) => {
  const tripToken = c.req.query("t");
  if (!tripToken) {
    return jsonError("bad_request", "t (trip token) is required", 422);
  }

  const issue = await findIssueByTripToken(c.env.DB, tripToken);
  if (!issue) {
    return jsonError("not_found", "unknown trip token", 404);
  }

  const fixes = await loadTripFixes(c.env, issue.id);
  if (!fixes) {
    return jsonOk({ trip_token: tripToken, issued_at: issue.issued_at, returned_at: issue.returned_at, has_trip: false });
  }

  const summary = summarizeTrip(fixes);
  return jsonOk({
    trip_token: tripToken,
    issued_at: issue.issued_at,
    returned_at: issue.returned_at,
    has_trip: true,
    points: summary.points.map((f) => [f.lat, f.lon]),
    distance_m: summary.distanceM,
    stops: summary.stops,
    longest_stop_s: summary.longestStopS,
  });
});

interface PinBody {
  trip_token?: string;
  lat?: number;
  lon?: number;
  label?: string;
}

const PIN_MAX_DISTANCE_M = 100;
// Section 14 step 11: rate limit pins beyond feedback's existing limit,
// a lifetime cap per trip token for the same reason feedback has one:
// an operator will drop a handful of pins per trip, not hundreds.
const PINS_LIFETIME_MAX = 50;

app.post("/api/pins", async (c) => {
  const body = await c.req.json<PinBody>();
  if (!body.trip_token || typeof body.lat !== "number" || typeof body.lon !== "number") {
    return jsonError("bad_request", "trip_token, lat and lon are required", 422);
  }

  const issue = await findIssueByTripToken(c.env.DB, body.trip_token);
  if (!issue) {
    return jsonError("not_found", "unknown trip token", 404);
  }

  const lifetimeCount = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM pins WHERE issue_id = ?")
    .bind(issue.id)
    .first<{ n: number }>();
  if ((lifetimeCount?.n ?? 0) >= PINS_LIFETIME_MAX) {
    return jsonError("rate_limited", "too many pins on this trip", 429);
  }

  const fixes = await loadTripFixes(c.env, issue.id);
  if (!fixes) {
    return jsonError("not_found", "no trip uploaded for that token yet", 404);
  }

  if (nearestDistanceM(fixes, body.lat, body.lon) > PIN_MAX_DISTANCE_M) {
    return jsonError("bad_request", `pin must be within ${PIN_MAX_DISTANCE_M} m of your own track`, 422);
  }

  const createdAt = new Date().toISOString();
  const result = await c.env.DB.prepare(
    "INSERT INTO pins (issue_id, lat, lon, label, created_at) VALUES (?, ?, ?, ?, ?)"
  )
    .bind(issue.id, body.lat, body.lon, body.label ?? null, createdAt)
    .run();

  return jsonOk({ id: result.meta.last_row_id, lat: body.lat, lon: body.lon, label: body.label ?? null });
});

interface FeedbackBody {
  trip_token?: string;
  lat?: number;
  lon?: number;
  rating?: number;
  text?: string;
}

const FEEDBACK_TEXT_MAX = 280;
// Section 9.1 says to rate limit feedback per trip token but does not
// give a number. Picked a small, simple pair of limits rather than
// guess at a time window scheme: a short burst cap and a lifetime cap
// per token. Logged in docs/DECISIONS.md.
const FEEDBACK_RECENT_WINDOW_S = 60;
const FEEDBACK_RECENT_MAX = 5;
const FEEDBACK_LIFETIME_MAX = 50;

app.post("/api/feedback", async (c) => {
  const body = await c.req.json<FeedbackBody>();
  if (
    !body.trip_token ||
    typeof body.lat !== "number" ||
    typeof body.lon !== "number" ||
    !Number.isInteger(body.rating) ||
    (body.rating as number) < 1 ||
    (body.rating as number) > 5
  ) {
    return jsonError("bad_request", "trip_token, lat, lon and a rating from 1 to 5 are required", 422);
  }

  const text = sanitizeText(body.text ?? "");
  if (text.length > FEEDBACK_TEXT_MAX) {
    return jsonError("bad_request", `text must be ${FEEDBACK_TEXT_MAX} characters or fewer`, 422);
  }

  const issue = await findIssueByTripToken(c.env.DB, body.trip_token);
  if (!issue) {
    return jsonError("not_found", "unknown trip token", 404);
  }

  const fixes = await loadTripFixes(c.env, issue.id);
  if (!fixes) {
    return jsonError("not_found", "no trip uploaded for that token yet", 404);
  }
  if (nearestDistanceM(fixes, body.lat, body.lon) > PIN_MAX_DISTANCE_M) {
    return jsonError("bad_request", `feedback must be within ${PIN_MAX_DISTANCE_M} m of that trip's track`, 422);
  }

  const recentCount = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM feedback WHERE trip_token = ? AND created_at >= ?"
  )
    .bind(body.trip_token, new Date(Date.now() - FEEDBACK_RECENT_WINDOW_S * 1000).toISOString())
    .first<{ n: number }>();
  const lifetimeCount = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM feedback WHERE trip_token = ?")
    .bind(body.trip_token)
    .first<{ n: number }>();
  if ((recentCount?.n ?? 0) >= FEEDBACK_RECENT_MAX || (lifetimeCount?.n ?? 0) >= FEEDBACK_LIFETIME_MAX) {
    return jsonError("rate_limited", "too much feedback from this trip token, try again later", 409);
  }

  const createdAt = new Date().toISOString();
  await c.env.DB.prepare(
    "INSERT INTO feedback (trip_token, lat, lon, rating, text, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)"
  )
    .bind(body.trip_token, body.lat, body.lon, body.rating, text, createdAt)
    .run();

  return jsonOk({ status: "pending" });
});

// Not in Section 9.1's endpoint table, but POST /api/feedback/moderate
// cannot be used without some way to see what is waiting to be
// moderated; added as the smallest addition that makes that endpoint
// usable. Logged in docs/DECISIONS.md.
app.get("/api/feedback", async (c) => {
  const session = await currentSession(c);
  if (!session || session.role !== "manager") {
    return jsonError("unauthorized", "manager login required", 401);
  }
  const status = c.req.query("status") ?? "pending";
  const rows = await c.env.DB.prepare(
    "SELECT id, trip_token, lat, lon, rating, text, status, created_at FROM feedback WHERE status = ? ORDER BY created_at"
  )
    .bind(status)
    .all();
  return jsonOk({ feedback: rows.results });
});

app.post("/api/feedback/moderate", async (c) => {
  const session = await currentSession(c);
  if (!session || session.role !== "manager") {
    return jsonError("unauthorized", "manager login required", 401);
  }

  const body = await c.req.json<{ id?: number; action?: "approve" | "reject" }>();
  if (!body.id || (body.action !== "approve" && body.action !== "reject")) {
    return jsonError("bad_request", "id and action ('approve' or 'reject') are required", 422);
  }

  const status = body.action === "approve" ? "approved" : "rejected";
  const result = await c.env.DB.prepare("UPDATE feedback SET status = ? WHERE id = ?").bind(status, body.id).run();
  if (result.meta.changes === 0) {
    return jsonError("not_found", "unknown feedback id", 404);
  }

  return jsonOk({ id: body.id, status });
});

// With wrangler.toml's [assets] run_worker_first on, every request (API
// and static web app alike) reaches this Worker, so the security header
// middleware above actually covers every response (Section 12). Anything
// not matching an /api/ route above falls through to the static files.
app.get("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
