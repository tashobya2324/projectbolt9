# BOLT Status

What works, what is stubbed, and what is blocked, kept current after every
vertical slice (docs/SRS.md Section 0, rule 2). Most recent slice first.

## Current state, as of December 18, 2026

### Works

Steps 1 through 8 of the build order (Section 14) are all in place:

* The repository layout matches SRS Section 3.1.
* The Section 6.1 trip CSV format has two validators that agree through
  the shared vectors in sim/vectors/trip_rows.json: Python and
  TypeScript (analysis/analysis/trip_format.py, server/src/tripFormat.ts).
* A trip simulator generates synthetic trips with a planted stop and
  slow zone, for recall testing.
* The analysis pipeline (analysis/analysis/pipeline.py) implements
  Section 10 steps 2 through 8, tested against the simulator, including
  the Section 13 acceptance shape itself.
* The server (server/) is a Cloudflare Worker using Hono, covering every
  endpoint in Section 9.1's table: POST /api/trips, POST /api/auth/login
  and /logout, POST /api/issue, POST /api/return, GET /api/gate/stats,
  GET /api/map/{layer}, GET /api/trips/mine, POST /api/pins, POST
  /api/feedback, and POST /api/feedback/moderate (plus GET /api/feedback
  to list what needs moderating, added since nothing else did; see
  docs/DECISIONS.md). npm run typecheck and npm test both pass (35
  tests); npm audit is clean.
* All four web apps exist: gate, manager, operator, and tourist, sharing
  one card based look (web/shared/style.css), served by the Worker
  itself at the same origin (wrangler.toml's [assets] block).
* The whole stack runs locally: `npm run dev` in server/ serves the API
  and every web app together. server/seed.sql loads demo accounts and a
  device for trying it by hand (see server/README.md).
* A GitHub Actions workflow runs the analysis and server test suites on
  every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, README.md,
  and PROGRESS.md (a running log of each slice) are all written for this
  project.

### Stubbed

* firmware/ and cad/ are empty; no slice touching them has started.
* The server has no real Cloudflare resources yet; wrangler.toml has a
  placeholder D1 database id, and SESSION_SECRET is only set for local
  dev (server/.dev.vars, git ignored). See server/README.md.
* No endpoint has an automated integration test yet; that needs a
  Workers test runtime (Miniflare or vitest's Workers pool). Each
  endpoint's pure logic is tested; the D1 and R2 wiring around it is not.
* The pipeline's "typical speed" baseline, step 9's idempotent D1
  writer, and Section 9.3's scheduling choice are still not built: the
  server and the pipeline are not wired together yet, so a trip uploads
  and sits with processed = 0 forever for now.
* The map API's `gate` and `park` query filters are accepted but not
  applied; the counts layer's features carry no geometry (see
  docs/DECISIONS.md for both).
* Section 11's rule that synthetic demo data be labelled "Demo data"
  has nothing to apply to yet, since no demo dataset is loaded anywhere.

### Blocked

Nothing for any of steps 1 through 8. Steps 9 and 10 (firmware on the
physical ESP32) are blocked until hardware is assembled; see
docs/DECISIONS.md for the open questions that also need an answer before
firmware and the pilot can finish.

## Next slice

Section 14 step 9: the firmware logic library (firmware/lib/) with
native, laptop runnable unit tests: the state machine, geofence test,
interval decision, and CSV line formatting. Needs no hardware. Step 11's
hardening work (rate limits beyond feedback's, the purge script, security
headers, an accessibility pass) is also unblocked and could run before
or alongside step 9, since it needs no hardware either.
