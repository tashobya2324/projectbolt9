# BOLT Status

What works, what is stubbed, and what is blocked, kept current after every
vertical slice (docs/SRS.md Section 0, rule 2). Most recent slice first.

## Current state, as of December 18, 2026

### Works

* The repository layout matches SRS Section 3.1.
* The Section 6.1 trip CSV format has two validators that agree through
  the shared vectors in sim/vectors/trip_rows.json: a Python one
  (analysis/analysis/trip_format.py) and a TypeScript one
  (server/src/tripFormat.ts). Both pass their test suites.
* A trip simulator (analysis/analysis/simulate.py) generates a synthetic
  trip with a planted stop and slow zone, checked against the format
  validator in analysis/tests/test_simulate.py. Its output is always
  synthetic and labeled as such.
* The server (server/) is a Cloudflare Worker using Hono, with:
  * The D1 schema from Section 6.2 as a migration (server/migrations/0001_init.sql).
  * POST /api/trips (server/src/index.ts): device token auth, size and
    format validation, SHA-256 checksum, duplicate detection, R2 storage,
    and a trips row insert, per Section 9.1's rules for that endpoint.
  * Device token hashing and lookup (server/src/auth.ts).
  * npm run typecheck and npm test both pass; npm audit reports no
    known vulnerabilities.
* A GitHub Actions workflow (.github/workflows/test.yml) runs both the
  analysis and server test suites on every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, and README.md
  are all written for this project.

### Stubbed

* firmware/, web/, cad/ are empty skeleton directories; no slice
  touching them has started.
* The server has no real Cloudflare resources yet: wrangler.toml has a
  placeholder D1 database id. Someone with the Cloudflare account needs
  to run `wrangler d1 create bolt` and `wrangler r2 bucket create
  bolt-trips`, then fill in the real database id, before `npm run dev`
  or a deploy will work. See server/README.md.
* POST /api/trips is not exercised by an automated test yet; that needs
  a Workers test runtime (Miniflare or vitest's Workers pool), which
  this slice did not set up. Its pure logic (the format validator, the
  checksum function) is tested; the D1 and R2 wiring around them is not.
* Every other endpoint in Section 9.1's table (/api/issue, /api/return,
  /api/gate/stats, /api/trips/mine, /api/map/{layer}, /api/pins,
  /api/feedback, /api/feedback/moderate, /api/auth/login, /api/auth/logout)
  belongs to later steps (5 through 8) and has not been built.
* trips.issue_id is always inserted as NULL for now; matching a trip to
  its issue is step 5's job (see docs/DECISIONS.md).
* The analysis pipeline itself (cleaning, stop detection, cell binning,
  slow zone detection, clustering, k anonymity) has not been written yet;
  it belongs to step 4. requirements.txt only lists pytest so far.

### Blocked

Nothing yet for steps 4 through 8; none need hardware or an answer to a
Section 16 open question. Steps 9 and 10 (firmware on the physical ESP32)
are blocked until hardware is assembled.

## Next slice

Section 14 step 4: the analysis pipeline itself, in analysis/analysis/,
building on the validator and simulator already in place: clean, detect
stops, bin into cells, detect slow zones, cluster areas of interest, and
suppress low count results, measured against the simulator's planted
ground truth.
