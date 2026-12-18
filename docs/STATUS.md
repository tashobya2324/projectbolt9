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
  * POST /api/trips, POST /api/auth/login and /logout, POST /api/issue,
    POST /api/return, and GET /api/gate/stats (with a by_gate breakdown
    for the manager role).
  * GET /api/map/{layer} (heat, slow, interest, counts): k-anonymity
    suppression on heat and interest, cell ids converted back to real
    coordinates (server/src/cells.ts) to agree with analysis's own
    projection, and GeoJSON output.
  * npm run typecheck and npm test both pass (24 tests); npm audit is
    clean.
* The gate web app (web/gate/) and the manager web app (web/manager/)
  cover every screen Section 11 lists for them except feedback
  moderation, which stays with step 8 (see docs/DECISIONS.md). The
  manager app uses Leaflet with OpenStreetMap tiles for layer toggles
  and a date range, plus a gate counts table and a small inline supply
  chart. Shared fetch and style helpers live in web/shared/.
* A GitHub Actions workflow (.github/workflows/test.yml) runs the
  analysis and server test suites on every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, README.md,
  and PROGRESS.md (a running log of each slice) are all written for this
  project.

### Stubbed

* firmware/, cad/, and the operator and tourist web apps are empty or
  not yet started.
* The server has no real Cloudflare resources yet; wrangler.toml has a
  placeholder D1 database id, and SESSION_SECRET is not set anywhere
  (see server/README.md for both).
* No endpoint has an automated integration test yet; that needs a
  Workers test runtime (Miniflare or vitest's Workers pool). Each
  endpoint's pure logic is tested; the D1 and R2 wiring around it is not.
* The map API's `gate` and `park` query filters are accepted but not
  applied (no matching column exists on cells, clusters or
  slow_segments yet), and the counts layer's features carry no geometry
  (no gate location exists yet). Both logged in docs/DECISIONS.md.
* /api/trips/mine, /api/pins, /api/feedback, and
  /api/feedback/moderate belong to steps 7 and 8 and do not exist.
* The pipeline's "typical speed" baseline, step 9's idempotent D1
  writer, and Section 9.3's scheduling choice (a Worker cron vs.
  analysis/run.py against R2) are still not built.

### Blocked

Nothing yet for steps 7 and 8; neither needs hardware or an answer to a
Section 16 open question. Steps 9 and 10 (firmware on the physical ESP32)
are blocked until hardware is assembled.

## Next slice

Section 14 step 7: the operator app (web/operator/) and /api/pins: own
trips list, a trip map with stops and distance, and a labelled pin on
the operator's own track.
