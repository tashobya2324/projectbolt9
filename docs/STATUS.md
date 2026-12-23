# BOLT Status

What works, what is stubbed, and what is blocked, kept current after every
vertical slice (docs/SRS.md Section 0, rule 2). Most recent slice first.

## Current state, as of December 23, 2026

### Works

Steps 1 through 9 and 11 of the build order (Section 14) are all in
place, plus step 2b (the phone stand in, backfilled now since it was
skipped earlier):

* Rate limits now also cover login (10 attempts per email per 15
  minutes), trip uploads (20 per device per hour) and pins (50 per trip
  lifetime), beyond feedback's existing one.
* `scripts/purge.py` deletes or de-identifies trips older than a given
  number of days, per Section 12; verified by hand against the local
  D1/R2 in both modes (delete and deidentify).
* Every response, static page and API alike, now carries a CSP and other
  security headers (server/src/index.ts, server/wrangler.toml's
  `run_worker_first`).
* An accessibility pass added `aria-live` to the status and error
  elements across all five web apps, so screen readers announce updates
  without a full page reload.

* `sim/vectors/logging_rule.json`, `geofence.json` and
  `state_machine.json` are the language-neutral vectors required by
  Section 8A.6, covering the logging rule, the gate geofence test and the
  Section 8.1 state machine.
* `web/shared/tripLogic.js` implements all three in JavaScript, used
  directly by the phone app; `web/shared/tripLogic.test.mjs` (Node's
  built in test runner) passes all three vector files.
* `firmware/lib/trip_logic`, `trip_format` and `upload_tracker` are the
  C++ port of the same logic, the CSV line formatter, and the upload
  bookkeeping class. `pio test -e native` passes all 9 cases across
  their three Unity test files (`firmware/test/`), confirming the C++
  side matches the JS side's vectors exactly.
* `web/phone/` is the Section 8A phone stand in: a vanilla JS PWA
  (manifest, service worker) with start/stop recording via
  `navigator.geolocation.watchPosition`, a Screen Wake Lock, IndexedDB
  storage batched every 30 s, the shared logging rule and state machine
  driving an automatic gate sync prompt, CSV upload with checksum
  verification, a settings screen, and a replay mode for a CSV or GPX
  file.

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

* cad/ is empty; no slice touching it has started.
* The `esp32` PlatformIO environment itself does not exist yet (only
  `native`); building for real hardware is step 10, blocked on hardware
  and open questions 1 to 2.
* The phone app has no automated tests of its own beyond the shared
  `tripLogic.test.mjs` vectors; its IndexedDB/UI flow has only been
  syntax checked (`node --check`), not run in a browser yet. The user
  reported it was not straightforward to connect to and simulate with a
  real phone; still being diagnosed (the likely cause is that
  geolocation needs a secure context, and the dev server over plain
  `http://<lan-ip>:port` is not one on a device that is not the host).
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

Step 10 (firmware on the physical ESP32) is blocked until hardware is
assembled; see docs/DECISIONS.md for the open questions that also need
an answer before firmware and the pilot can finish. Nothing else is
blocked.

## Next slice

Diagnose the phone app's real-device connection trouble the user
reported, then step 12 (pilot support: evaluation export, documentation,
handover) is the only build order step left that does not need
hardware.
