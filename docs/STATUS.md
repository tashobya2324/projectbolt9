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
  trip with a planted stop and slow zone, for recall testing.
* The analysis pipeline (analysis/analysis/pipeline.py) implements
  Section 10 steps 2 through 8, tested against the simulator, including
  the Section 13 acceptance shape itself.
* The server (server/) is a Cloudflare Worker using Hono, covering:
  * The D1 schema from Section 6.2.
  * POST /api/trips, POST /api/auth/login and /logout, POST /api/issue,
    POST /api/return, GET /api/gate/stats, GET /api/map/{layer}.
  * GET /api/trips/mine and POST /api/pins, both keyed by trip token
    rather than a stored plate list, per the user's answer to Section 16
    open question 4 (see docs/DECISIONS.md).
  * npm run typecheck and npm test both pass (31 tests); npm audit is
    clean.
* All four web apps built so far (gate, manager, operator) share one
  look (web/shared/style.css: cards, one accent color, system fonts,
  mobile first) and are served by the Worker itself at the same origin
  (wrangler.toml's [assets] block), so the session cookie works without
  any cross origin handling.
* The whole stack runs locally: `npm run dev` in server/ serves the API
  and every web app together. server/seed.sql loads a demo gate user,
  manager user, and device for trying it by hand (see server/README.md).
* A GitHub Actions workflow runs the analysis and server test suites on
  every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, README.md,
  and PROGRESS.md (a running log of each slice) are all written for this
  project.

### Stubbed

* firmware/, cad/, and the tourist web app are empty or not yet started.
* The server has no real Cloudflare resources yet; wrangler.toml has a
  placeholder D1 database id, and SESSION_SECRET is only set for local
  dev (server/.dev.vars, git ignored). See server/README.md.
* No endpoint has an automated integration test yet; that needs a
  Workers test runtime (Miniflare or vitest's Workers pool). Each
  endpoint's pure logic is tested; the D1 and R2 wiring around it is not.
* /api/feedback and /api/feedback/moderate, and the tourist web app,
  belong to step 8 and do not exist.
* The pipeline's "typical speed" baseline, step 9's idempotent D1
  writer, and Section 9.3's scheduling choice are still not built.
* The map API's `gate` and `park` query filters are accepted but not
  applied; the counts layer's features carry no geometry (see
  docs/DECISIONS.md for both).

### Blocked

Nothing yet for step 8; it needs no hardware and no answer to a Section
16 open question. Steps 9 and 10 (firmware on the physical ESP32) are
blocked until hardware is assembled.

## Next slice

Section 14 step 8: the tourist page (web/tourist/) and
/api/feedback plus /api/feedback/moderate, including the manager app's
moderation screen that was deferred from step 6.
