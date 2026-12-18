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
  location, for recall testing. Its output is always synthetic and
  labeled as such.
* The server (server/) is a Cloudflare Worker using Hono: the D1 schema
  from Section 6.2 (server/migrations/0001_init.sql), device token auth,
  and POST /api/trips with its checksum, duplicate, size, and format
  rules. npm run typecheck and npm test both pass; npm audit is clean.
* The analysis pipeline (analysis/analysis/pipeline.py) implements
  Section 10 steps 2 through 8: cleaning, stop detection, cell binning,
  slow zone detection, DBSCAN area of interest clustering, k anonymity
  suppression, and sensitive zone blurring or delay. Tested against the
  simulator across several synthetic vehicles, including the Section 13
  acceptance shape itself: recall of a planted stop within 100 m, using
  only clusters and cells at or above k.
* A GitHub Actions workflow (.github/workflows/test.yml) runs the
  analysis and server test suites on every push and pull request.
* docs/STATUS.md, docs/DECISIONS.md, CLAUDE.md, AGENTS.md, README.md,
  and PROGRESS.md (now a running log of each slice) are all written for
  this project.

### Stubbed

* firmware/, web/, cad/ are empty skeleton directories; no slice
  touching them has started.
* The server has no real Cloudflare resources yet; wrangler.toml has a
  placeholder D1 database id (see server/README.md for the setup
  commands, which need a free Cloudflare account).
* POST /api/trips is not exercised by an automated test yet; that needs
  a Workers test runtime (Miniflare or vitest's Workers pool).
* Every other endpoint in Section 9.1's table belongs to steps 5 through
  8 and has not been built. trips.issue_id is always NULL for now.
* The pipeline's "typical speed" baseline is taken as a plain argument
  (analysis/analysis/pipeline.py's detect_slow_zones), not yet computed
  from the cells table's history; step 9 (idempotent writes to D1) and
  the scheduling trigger (Section 9.3) have not been built either, so
  there is nowhere yet that this baseline would come from in practice.
* Step 9's writer and Section 9.3's scheduling choice (a Worker cron vs.
  analysis/run.py against R2 directly) have not been decided or built.

### Blocked

Nothing yet for steps 5 through 8; none need hardware or an answer to a
Section 16 open question. Steps 9 and 10 (firmware on the physical ESP32)
are blocked until hardware is assembled.

## Next slice

Section 14 step 5: the gate app (web/gate/) and the /api/issue and
/api/return endpoints, so a device can actually be handed to a vehicle
and reclaimed, with trips.issue_id finally getting filled in.
