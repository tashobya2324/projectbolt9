# BOLT Status

What works, what is stubbed, and what is blocked, kept current after every
vertical slice (docs/SRS.md Section 0, rule 2). Most recent slice first.

## Current state, as of December 18, 2026

### Works

* The repository layout matches SRS Section 3.1.
* The Section 6.1 trip CSV format has two validators that agree through
  the shared vectors in sim/vectors/trip_rows.json: Python
  (analysis/analysis/trip_format.py) and TypeScript
  (server/src/tripFormat.ts).
* A trip simulator (analysis/analysis/simulate.py) generates a synthetic
  trip with a planted stop and slow zone, including their ground truth
  location, for recall testing.
* The analysis pipeline (analysis/analysis/pipeline.py) implements
  Section 10 steps 2 through 8, tested against the simulator across
  several synthetic vehicles, including the Section 13 acceptance shape
  itself.
* The server (server/) is a Cloudflare Worker using Hono, covering:
  * The D1 schema from Section 6.2 (server/migrations/0001_init.sql).
  * POST /api/trips: device token auth, format and size validation,
    checksum, duplicate detection, R2 storage.
  * POST /api/auth/login and /logout: a signed session cookie, PBKDF2
    password hashing (server/src/passwords.ts, server/src/session.ts).
  * POST /api/issue and /api/return: gate login required, a random trip
    token, a feedback URL, and the "did a trip file arrive" check,
    including a lazy backfill of trips.issue_id once a return closes the
    issue's time window.
  * GET /api/gate/stats: issued and returned today, a trailing 7 day
    average, the unreturned device list, and a supply estimate.
  * npm run typecheck and npm test both pass (21 tests); npm audit is
    clean.
* The gate web app (web/gate/) covers every screen Section 11 lists for
  it: login, issue, return, counts and supply, and the unreturned list.
  Shared fetch helpers and base styles live in web/shared/, for the
  other web apps to reuse.
* A GitHub Actions workflow (.github/workflows/test.yml) runs the
  analysis and server test suites on every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, README.md,
  and PROGRESS.md (a running log of each slice) are all written for this
  project.

### Stubbed

* firmware/, cad/, and the operator, tourist, and manager web apps are
  empty or not yet started.
* The server has no real Cloudflare resources yet; wrangler.toml has a
  placeholder D1 database id, and SESSION_SECRET is not set anywhere
  (see server/README.md for both).
* No endpoint has an automated integration test yet; that needs a
  Workers test runtime (Miniflare or vitest's Workers pool). Each
  endpoint's pure logic (format validation, checksums, password hashing,
  session signing) is tested; the D1 and R2 wiring around them is not.
* There is no signup endpoint; the first users and devices are created
  by hand with server/scripts/hash_password.mjs and `wrangler d1
  execute` (see server/README.md).
* The gate web app has not been run against a live server yet, only
  read through; it has no automated test of its own (Section 11's web
  apps have no test tooling specified beyond the end-to-end case in
  Section 13).
* /api/map/{layer}, /api/trips/mine, /api/pins, /api/feedback, and
  /api/feedback/moderate belong to steps 6 through 8 and do not exist.
* The pipeline's "typical speed" baseline, step 9's idempotent D1
  writer, and Section 9.3's scheduling choice (a Worker cron vs.
  analysis/run.py against R2) are still not built.

### Blocked

Nothing yet for steps 6 through 8; none need hardware or an answer to a
Section 16 open question. Steps 9 and 10 (firmware on the physical ESP32)
are blocked until hardware is assembled.

## Next slice

Section 14 step 6: the map API (/api/map/{layer}) and the manager app
(web/manager/): layer toggles, date range, gate counts, supply chart, and
feedback moderation.
